package gateway

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 75 * time.Second
	maxMessageSize = 512 * 1024
)

type Client struct {
	hub       *Hub
	conn      *websocket.Conn
	send      chan []byte
	userID    int64
	username  string
	isBot     bool
	intents   int64
	sessionID string
	resumeURL string
	guildIDs  []int64
	seq       atomic.Int64
}

func newClient(hub *Hub, conn *websocket.Conn, resumeURL string) *Client {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return &Client{
		hub:       hub,
		conn:      conn,
		send:      make(chan []byte, 256),
		sessionID: hex.EncodeToString(b),
		resumeURL: resumeURL,
	}
}

func (c *Client) sendBytes(b []byte) {
	select {
	case c.send <- b:
	default:
		// Slow consumer; drop packet rather than blocking hub.
	}
}

func (c *Client) sendPacket(op int, event string, data any) {
	var raw json.RawMessage
	if data != nil {
		b, err := json.Marshal(data)
		if err != nil {
			return
		}
		raw = b
	}
	pkt := Packet{Op: op, T: event, D: raw}
	if op == OpDispatch {
		s := c.seq.Add(1)
		pkt.S = &s
	}
	b, err := json.Marshal(pkt)
	if err != nil {
		return
	}
	c.sendBytes(b)
}

func (c *Client) sendDispatchRaw(event string, data json.RawMessage) {
	s := c.seq.Add(1)
	b, err := json.Marshal(Packet{
		Op: OpDispatch,
		S:  &s,
		T:  event,
		D:  data,
	})
	if err != nil {
		return
	}
	c.sendBytes(b)
}

func (c *Client) readPump() {
	defer func() {
		c.hub.unregisterClient(c)
		_ = c.conn.Close()
	}()

	c.conn.SetReadLimit(maxMessageSize)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
		return nil
	})

	// Send HELLO immediately upon connection.
	c.sendPacket(OpHello, "", map[string]any{
		"heartbeat_interval": 30000,
	})

	for {
		_, message, err := c.conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseNormalClosure) {
				log.Printf("ws read error (user=%d): %v", c.userID, err)
			}
			return
		}

		var pkt Packet
		if err := json.Unmarshal(message, &pkt); err != nil {
			continue
		}

		switch pkt.Op {
		case OpHeartbeat:
			_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
			if c.userID != 0 {
				c.hub.setPresence(context.Background(), c.userID, c.hub.GetOnlineStatus(context.Background(), c.userID))
			}
			c.sendPacket(OpHeartbeatAck, "", nil)

		case OpIdentify:
			c.handleIdentify(pkt.D)

		case OpResume:
			c.handleResume(pkt.D)

		case OpPresenceUpdate:
			if c.userID == 0 {
				continue
			}
			c.handlePresenceUpdate(pkt.D)

		case OpVoiceStateUpdate:
			if c.userID == 0 || c.hub.voice == nil {
				continue
			}
			var payload VoiceStatePayload
			if err := json.Unmarshal(pkt.D, &payload); err != nil {
				continue
			}
			ctx := context.Background()
			user, err := c.hub.loadPublicUser(ctx, c.userID)
			if err != nil {
				continue
			}
			if err := c.hub.voice.HandleVoiceStateUpdate(ctx, user, payload); err != nil {
				log.Printf("voice state update error: %v", err)
			}

		case OpVoiceSignal:
			if c.userID == 0 || c.hub.voice == nil {
				continue
			}
			var payload VoiceSignalPayload
			if err := json.Unmarshal(pkt.D, &payload); err != nil {
				continue
			}
			if err := c.hub.voice.HandleVoiceSignal(context.Background(), c.userID, payload); err != nil {
				log.Printf("voice signal error: %v", err)
			}
		}
	}
}

func (c *Client) handleIdentify(raw json.RawMessage) {
	var payload IdentifyPayload
	if err := json.Unmarshal(raw, &payload); err != nil || payload.Token == "" {
		_ = c.conn.Close()
		return
	}
	ctx := context.Background()
	userID, username, isBot, err := c.hub.authenticateToken(ctx, payload.Token)
	if err != nil {
		_ = c.conn.Close()
		return
	}

	guildIDs, err := c.hub.loadUserGuildIDs(ctx, userID)
	if err != nil {
		guildIDs = []int64{}
	}

	c.userID = userID
	c.username = username
	c.isBot = isBot
	c.intents = payload.Intents
	c.guildIDs = guildIDs
	c.hub.registerClient(c, userID, guildIDs)

	user, _ := c.hub.loadPublicUser(ctx, userID)
	status := user.Status
	if status == "" || status == "offline" {
		status = "online"
	}
	c.hub.setPresence(ctx, userID, status)

	// Collect current voice states across user's guilds.
	voiceStates := make([]any, 0)
	if c.hub.voice != nil {
		for _, gid := range guildIDs {
			for _, vs := range c.hub.voice.GetGuildVoiceStates(gid) {
				voiceStates = append(voiceStates, vs)
			}
		}
	}

	// Discord Gateway v10 guild stubs inside READY
	guildStubs := make([]map[string]any, 0, len(guildIDs))
	for _, gid := range guildIDs {
		guildStubs = append(guildStubs, map[string]any{
			"id":          fmt.Sprintf("%d", gid),
			"unavailable": true,
		})
	}

	c.sendPacket(OpDispatch, EventReady, map[string]any{
		"v":                  10,
		"session_id":         c.sessionID,
		"resume_gateway_url": c.resumeURL,
		"shard":              []int{0, 1},
		"user":               user,
		"guilds":             guildStubs,
		"private_channels":   []any{},
		"application": map[string]any{
			"id":    fmt.Sprintf("%d", userID),
			"flags": 0,
		},
		"voice_states": voiceStates,
	})

	// Discord bots expect full GUILD_CREATE dispatches immediately after READY to populate caches.
	if isBot {
		for _, gid := range guildIDs {
			if fullGuild, err := c.hub.loadFullGuildForGateway(ctx, gid); err == nil {
				c.sendPacket(OpDispatch, EventGuildCreate, fullGuild)
			}
		}
	}

	for _, gid := range guildIDs {
		c.hub.PublishGuildEvent(ctx, gid, EventPresenceUpdate, map[string]any{
			"user_id":       fmt.Sprintf("%d", userID),
			"status":        status,
			"custom_status": user.CustomStatus,
		})
	}
}

func (c *Client) handleResume(raw json.RawMessage) {
	var payload ResumePayload
	if err := json.Unmarshal(raw, &payload); err != nil || payload.Token == "" {
		_ = c.conn.Close()
		return
	}
	ctx := context.Background()
	userID, username, isBot, err := c.hub.authenticateToken(ctx, payload.Token)
	if err != nil {
		_ = c.conn.Close()
		return
	}
	guildIDs, _ := c.hub.loadUserGuildIDs(ctx, userID)
	c.userID = userID
	c.username = username
	c.isBot = isBot
	c.guildIDs = guildIDs
	if payload.SessionID != "" {
		c.sessionID = payload.SessionID
	}
	c.seq.Store(payload.Seq)
	c.hub.registerClient(c, userID, guildIDs)
	c.sendPacket(OpDispatch, EventResumed, map[string]any{})
}

func (c *Client) handlePresenceUpdate(raw json.RawMessage) {
	var payload PresencePayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return
	}
	switch payload.Status {
	case "online", "idle", "dnd", "offline":
	default:
		payload.Status = "online"
	}
	ctx := context.Background()
	_, _ = c.hub.db.Exec(ctx, `UPDATE users SET status = $1, custom_status = $2, updated_at = NOW() WHERE id = $3`,
		payload.Status, payload.CustomStatus, c.userID)
	c.hub.setPresence(ctx, c.userID, payload.Status)

	for _, gid := range c.guildIDs {
		c.hub.PublishGuildEvent(ctx, gid, EventPresenceUpdate, map[string]any{
			"user_id":       fmt.Sprintf("%d", c.userID),
			"status":        payload.Status,
			"custom_status": payload.CustomStatus,
		})
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(30 * time.Second)
	defer func() {
		ticker.Stop()
		_ = c.conn.Close()
	}()

	for {
		select {
		case msg, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if !ok {
				_ = c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
