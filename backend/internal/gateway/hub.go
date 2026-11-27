package gateway

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/clamor-chat/clamor/internal/auth"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

const redisEventsChannel = "clamor:events"

// VoiceHandler bridges Gateway voice opcodes to the Pion WebRTC SFU.
type VoiceHandler interface {
	HandleVoiceStateUpdate(ctx context.Context, user models.PublicUser, payload VoiceStatePayload) error
	HandleVoiceSignal(ctx context.Context, userID int64, payload VoiceSignalPayload) error
	HandleUserDisconnect(ctx context.Context, userID int64)
	GetGuildVoiceStates(guildID int64) []models.VoiceState
}

type Hub struct {
	db     *pgxpool.Pool
	redis  *redis.Client
	tokens *auth.TokenManager
	voice  VoiceHandler

	mu      sync.RWMutex
	clients map[int64]map[*Client]struct{} // userID -> active WebSocket connections
	guilds  map[int64]map[int64]struct{}   // guildID -> subscribed userIDs

	upgrader websocket.Upgrader
}

func NewHub(db *pgxpool.Pool, rdb *redis.Client, tokens *auth.TokenManager, corsOrigins []string) *Hub {
	allowed := map[string]bool{
		"tauri://localhost":      true,
		"http://tauri.localhost": true,
		"https://tauri.localhost": true,
	}
	for _, o := range corsOrigins {
		allowed[strings.TrimRight(strings.ToLower(o), "/")] = true
	}
	return &Hub{
		db:      db,
		redis:   rdb,
		tokens:  tokens,
		clients: make(map[int64]map[*Client]struct{}),
		guilds:  make(map[int64]map[int64]struct{}),
		upgrader: websocket.Upgrader{
			ReadBufferSize:  4096,
			WriteBufferSize: 4096,
			CheckOrigin: func(r *http.Request) bool {
				origin := strings.TrimRight(strings.ToLower(r.Header.Get("Origin")), "/")
				if origin == "" {
					// Native / bot clients do not send a browser Origin header.
					return true
				}
				if allowed[origin] {
					return true
				}
				// Allow same-host connections (e.g. reverse proxy / custom port).
				host := strings.ToLower(r.Host)
				return origin == "http://"+host || origin == "https://"+host
			},
		},
	}
}

func (h *Hub) SetVoiceHandler(vh VoiceHandler) {
	h.voice = vh
}

// RunRedisSubscriber listens for cross-node events on Redis Pub/Sub and delivers them locally.
func (h *Hub) RunRedisSubscriber(ctx context.Context) {
	if h.redis == nil {
		return
	}
	pubsub := h.redis.Subscribe(ctx, redisEventsChannel)
	defer pubsub.Close()

	ch := pubsub.Channel()
	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-ch:
			if !ok {
				return
			}
			var env PubSubEnvelope
			if err := json.Unmarshal([]byte(msg.Payload), &env); err != nil {
				continue
			}
			h.deliverLocal(env)
		}
	}
}

func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request) {
	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("ws upgrade error: %v", err)
		return
	}
	scheme := "ws"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "wss"
	}
	resumeURL := fmt.Sprintf("%s://%s/ws", scheme, r.Host)
	c := newClient(h, conn, resumeURL)
	go c.writePump()
	go c.readPump()
}

// PublishGuildEvent broadcasts an event to all members of a guild across all backend nodes.
func (h *Hub) PublishGuildEvent(ctx context.Context, guildID int64, event string, data any) {
	h.publish(ctx, "guild", guildID, event, data)
}

// PublishUserEvent sends an event to all active sessions of a specific user across all nodes.
func (h *Hub) PublishUserEvent(ctx context.Context, userID int64, event string, data any) {
	h.publish(ctx, "user", userID, event, data)
}

// PublishChannelUsersEvent sends an event to a list of user IDs (e.g. DM recipients).
func (h *Hub) PublishChannelUsersEvent(ctx context.Context, userIDs []int64, event string, data any) {
	for _, uid := range userIDs {
		h.publish(ctx, "user", uid, event, data)
	}
}

// SendDirectPacket sends a raw gateway packet (like VOICE_SIGNAL) to a user on this node.
func (h *Hub) SendDirectPacket(userID int64, op int, event string, data any) {
	raw, err := json.Marshal(data)
	if err != nil {
		return
	}
	pktBytes, err := json.Marshal(Packet{Op: op, T: event, D: raw})
	if err != nil {
		return
	}

	h.mu.RLock()
	conns := h.clients[userID]
	for c := range conns {
		c.sendBytes(pktBytes)
	}
	h.mu.RUnlock()
}

func (h *Hub) publish(ctx context.Context, targetType string, targetID int64, event string, data any) {
	raw, err := json.Marshal(data)
	if err != nil {
		return
	}
	env := PubSubEnvelope{
		TargetType: targetType,
		TargetID:   targetID,
		Event:      event,
		Data:       raw,
	}

	if h.redis != nil {
		b, err := json.Marshal(env)
		if err == nil {
			if err := h.redis.Publish(ctx, redisEventsChannel, b).Err(); err == nil {
				return
			}
		}
	}
	h.deliverLocal(env)
}

func (h *Hub) deliverLocal(env PubSubEnvelope) {
	h.mu.RLock()
	defer h.mu.RUnlock()

	switch env.TargetType {
	case "user":
		for c := range h.clients[env.TargetID] {
			c.sendDispatchRaw(env.Event, env.Data)
		}
	case "guild":
		for uid := range h.guilds[env.TargetID] {
			for c := range h.clients[uid] {
				c.sendDispatchRaw(env.Event, env.Data)
			}
		}
	case "all":
		for _, conns := range h.clients {
			for c := range conns {
				c.sendDispatchRaw(env.Event, env.Data)
			}
		}
	}
}

func (h *Hub) registerClient(c *Client, userID int64, guildIDs []int64) {
	h.mu.Lock()
	if h.clients[userID] == nil {
		h.clients[userID] = make(map[*Client]struct{})
	}
	h.clients[userID][c] = struct{}{}
	for _, gid := range guildIDs {
		if h.guilds[gid] == nil {
			h.guilds[gid] = make(map[int64]struct{})
		}
		h.guilds[gid][userID] = struct{}{}
	}
	h.mu.Unlock()

	h.setPresence(context.Background(), userID, "online")
}

// SubscribeUserToGuild adds a connected user to a guild's real-time fanout room.
func (h *Hub) SubscribeUserToGuild(userID, guildID int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, online := h.clients[userID]; !online {
		return
	}
	if h.guilds[guildID] == nil {
		h.guilds[guildID] = make(map[int64]struct{})
	}
	h.guilds[guildID][userID] = struct{}{}
}

// UnsubscribeUserFromGuild removes a user from a guild's real-time fanout room.
func (h *Hub) UnsubscribeUserFromGuild(userID, guildID int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if members, ok := h.guilds[guildID]; ok {
		delete(members, userID)
		if len(members) == 0 {
			delete(h.guilds, guildID)
		}
	}
}

func (h *Hub) unregisterClient(c *Client) {
	if c.userID == 0 {
		return
	}
	userID := c.userID
	guildIDs := c.guildIDs

	h.mu.Lock()
	var remaining int
	if conns, ok := h.clients[userID]; ok {
		delete(conns, c)
		remaining = len(conns)
		if remaining == 0 {
			delete(h.clients, userID)
			for _, gid := range guildIDs {
				if members, ok := h.guilds[gid]; ok {
					delete(members, userID)
					if len(members) == 0 {
						delete(h.guilds, gid)
					}
				}
			}
		}
	}
	h.mu.Unlock()

	if remaining == 0 {
		ctx := context.Background()
		h.clearPresence(ctx, userID)
		if h.voice != nil {
			h.voice.HandleUserDisconnect(ctx, userID)
		}
		for _, gid := range guildIDs {
			h.PublishGuildEvent(ctx, gid, EventPresenceUpdate, map[string]any{
				"user_id": fmt.Sprintf("%d", userID),
				"status":  "offline",
			})
		}
	}
}

func (h *Hub) setPresence(ctx context.Context, userID int64, status string) {
	if h.redis == nil {
		return
	}
	_ = h.redis.Set(ctx, fmt.Sprintf("clamor:presence:%d", userID), status, 90*time.Second).Err()
}

func (h *Hub) clearPresence(ctx context.Context, userID int64) {
	if h.redis == nil {
		return
	}
	_ = h.redis.Del(ctx, fmt.Sprintf("clamor:presence:%d", userID)).Err()
}

// GetOnlineStatus checks Redis for a user's live presence, falling back to "offline".
func (h *Hub) GetOnlineStatus(ctx context.Context, userID int64) string {
	if h.redis != nil {
		if val, err := h.redis.Get(ctx, fmt.Sprintf("clamor:presence:%d", userID)).Result(); err == nil && val != "" {
			return val
		}
	}
	h.mu.RLock()
	_, online := h.clients[userID]
	h.mu.RUnlock()
	if online {
		return "online"
	}
	return "offline"
}

// Stats returns live WebSocket connection and online user counts on this node.
func (h *Hub) Stats() (connections int, onlineUsers int) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	onlineUsers = len(h.clients)
	for _, conns := range h.clients {
		connections += len(conns)
	}
	return connections, onlineUsers
}

// DisconnectUser forcibly closes all active WebSocket connections for a user (e.g. global ban).
func (h *Hub) DisconnectUser(userID int64) {
	h.mu.RLock()
	conns := make([]*Client, 0, len(h.clients[userID]))
	for c := range h.clients[userID] {
		conns = append(conns, c)
	}
	h.mu.RUnlock()
	for _, c := range conns {
		_ = c.conn.Close()
	}
}

// authenticateToken validates either a user JWT or a Discord-style Bot token.
func (h *Hub) authenticateToken(ctx context.Context, rawToken string) (int64, string, bool, error) {
	tok := strings.TrimSpace(rawToken)
	tok = strings.TrimPrefix(tok, "Bot ")
	tok = strings.TrimPrefix(tok, "Bearer ")

	if claims, err := h.tokens.ParseAccessToken(tok); err == nil {
		var isBanned bool
		if err := h.db.QueryRow(ctx, `SELECT is_banned FROM users WHERE id = $1`, claims.UserID).Scan(&isBanned); err != nil || isBanned {
			return 0, "", false, fmt.Errorf("account suspended")
		}
		return claims.UserID, claims.Username, false, nil
	}

	// Check bot_tokens table
	hash := auth.HashToken(tok)
	var botID int64
	var username string
	err := h.db.QueryRow(ctx, `
		SELECT u.id, u.username
		FROM bot_tokens bt
		JOIN users u ON u.id = bt.bot_user_id
		WHERE bt.token_hash = $1 AND u.is_bot = TRUE AND u.is_banned = FALSE
	`, hash).Scan(&botID, &username)
	if err != nil {
		return 0, "", false, err
	}
	return botID, username, true, nil
}

func (h *Hub) loadUserGuildIDs(ctx context.Context, userID int64) ([]int64, error) {
	rows, err := h.db.Query(ctx, `SELECT guild_id FROM guild_members WHERE user_id = $1`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var gid int64
		if err := rows.Scan(&gid); err == nil {
			ids = append(ids, gid)
		}
	}
	return ids, nil
}

func (h *Hub) loadPublicUser(ctx context.Context, userID int64) (models.PublicUser, error) {
	var u models.PublicUser
	err := h.db.QueryRow(ctx, `
		SELECT id, username, display_name, avatar_url, banner_url, bio, custom_status, status, is_bot
		FROM users WHERE id = $1
	`, userID).Scan(&u.ID, &u.Username, &u.DisplayName, &u.AvatarURL, &u.BannerURL, &u.Bio, &u.CustomStatus, &u.Status, &u.Bot)
	if err == nil {
		u.GlobalName = u.DisplayName
		u.Discriminator = "0"
	}
	return u, err
}

// loadFullGuildForGateway loads a Discord v10-compatible GUILD_CREATE payload for bot clients (including Discord.Net).
func (h *Hub) loadFullGuildForGateway(ctx context.Context, guildID int64) (map[string]any, error) {
	var g models.Guild
	err := h.db.QueryRow(ctx, `
		SELECT id, name, description, icon_url, banner_url, owner_id, system_channel_id, created_at,
		       (SELECT COUNT(*) FROM guild_members WHERE guild_id = $1)
		FROM guilds WHERE id = $1
	`, guildID).Scan(&g.ID, &g.Name, &g.Description, &g.IconURL, &g.BannerURL, &g.OwnerID, &g.SystemChannelID, &g.CreatedAt, &g.MemberCount)
	if err != nil {
		return nil, err
	}

	channels := make([]models.Channel, 0)
	chRows, err := h.db.Query(ctx, `
		SELECT id, guild_id, parent_id, owner_id, type, name, topic, position, nsfw,
		       rate_limit_per_user, bitrate, user_limit, last_message_id, origin_message_id, created_at
		FROM channels WHERE guild_id = $1 ORDER BY position ASC, id ASC
	`, guildID)
	if err == nil {
		defer chRows.Close()
		for chRows.Next() {
			var c models.Channel
			if err := chRows.Scan(
				&c.ID, &c.GuildID, &c.ParentID, &c.OwnerID, &c.Type, &c.Name, &c.Topic,
				&c.Position, &c.NSFW, &c.RateLimitPerUser, &c.Bitrate, &c.UserLimit,
				&c.LastMessageID, &c.OriginMessageID, &c.CreatedAt,
			); err == nil {
				c.Overwrites = []models.ChannelOverwrite{}
				channels = append(channels, c)
			}
		}
	}

	roles := make([]models.Role, 0)
	rRows, err := h.db.Query(ctx, `
		SELECT id, guild_id, name, color, hoist, mentionable, position, permissions, is_everyone, created_at
		FROM roles WHERE guild_id = $1 ORDER BY position DESC, id ASC
	`, guildID)
	if err == nil {
		defer rRows.Close()
		for rRows.Next() {
			var rl models.Role
			if err := rRows.Scan(&rl.ID, &rl.GuildID, &rl.Name, &rl.Color, &rl.Hoist, &rl.Mentionable, &rl.Position, &rl.Permissions, &rl.IsEveryone, &rl.CreatedAt); err == nil {
				roles = append(roles, rl)
			}
		}
	}

	members := make([]models.GuildMember, 0)
	mRows, err := h.db.Query(ctx, `
		SELECT gm.guild_id, gm.user_id, gm.nickname, gm.joined_at,
		       u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status, u.is_bot
		FROM guild_members gm
		JOIN users u ON u.id = gm.user_id
		WHERE gm.guild_id = $1
		LIMIT 200
	`, guildID)
	if err == nil {
		defer mRows.Close()
		for mRows.Next() {
			var m models.GuildMember
			if err := mRows.Scan(
				&m.GuildID, &m.UserID, &m.Nickname, &m.JoinedAt,
				&m.User.ID, &m.User.Username, &m.User.DisplayName, &m.User.AvatarURL,
				&m.User.BannerURL, &m.User.Bio, &m.User.CustomStatus, &m.User.Status, &m.User.Bot,
			); err == nil {
				m.Nick = m.Nickname
				m.Roles = []string{}
				m.User.GlobalName = m.User.DisplayName
				m.User.Discriminator = "0"
				members = append(members, m)
			}
		}
	}

	var sysChanID any
	if g.SystemChannelID != nil {
		sysChanID = fmt.Sprintf("%d", *g.SystemChannelID)
	}

	return map[string]any{
		"id":                            fmt.Sprintf("%d", g.ID),
		"name":                          g.Name,
		"description":                   g.Description,
		"icon":                          nil,
		"icon_url":                      g.IconURL,
		"splash":                        nil,
		"discovery_splash":              nil,
		"owner_id":                      fmt.Sprintf("%d", g.OwnerID),
		"afk_channel_id":                nil,
		"afk_timeout":                   300,
		"verification_level":            0,
		"default_message_notifications": 0,
		"explicit_content_filter":       0,
		"roles":                         roles,
		"emojis":                        []any{},
		"stickers":                      []any{},
		"features":                      []string{},
		"mfa_level":                     0,
		"application_id":                nil,
		"system_channel_id":             sysChanID,
		"system_channel_flags":          0,
		"rules_channel_id":              nil,
		"preferred_locale":              "en-US",
		"public_updates_channel_id":     nil,
		"nsfw_level":                    0,
		"premium_tier":                  0,
		"premium_progress_bar_enabled":  false,
		"joined_at":                     g.CreatedAt,
		"large":                         false,
		"unavailable":                   false,
		"member_count":                  g.MemberCount,
		"voice_states":                  []any{},
		"members":                       members,
		"channels":                      channels,
		"threads":                       []any{},
		"presences":                     []any{},
		"stage_instances":               []any{},
		"guild_scheduled_events":        []any{},
	}, nil
}
