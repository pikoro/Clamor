package sfu

import (
	"context"
	"fmt"
	"log"
	"sync"

	"github.com/clamor-chat/clamor/internal/config"
	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/snowflake"
	"github.com/pion/webrtc/v4"
)

// VoiceAuthorizer checks whether userID is allowed to connect to channelID in guildID.
type VoiceAuthorizer func(ctx context.Context, userID, guildID, channelID int64) bool

// Manager coordinates all active WebRTC SFU voice/video rooms across channels.
type Manager struct {
	hub        *gateway.Hub
	cfg        *config.Config
	api        *webrtc.API
	authorizer VoiceAuthorizer

	mu       sync.RWMutex
	rooms    map[int64]*Room              // channelID -> Room
	userRoom map[int64]int64              // userID -> channelID
	states   map[int64]*models.VoiceState // userID -> current VoiceState
}

func (m *Manager) SetAuthorizer(fn VoiceAuthorizer) {
	m.authorizer = fn
}

func NewManager(hub *gateway.Hub, cfg *config.Config) *Manager {
	se := webrtc.SettingEngine{}
	if cfg.WebRTCPublicIP != "" {
		se.SetNAT1To1IPs([]string{cfg.WebRTCPublicIP}, webrtc.ICECandidateTypeHost)
	}
	if cfg.WebRTCUDPMinPort > 0 && cfg.WebRTCUDPMaxPort >= cfg.WebRTCUDPMinPort {
		if err := se.SetEphemeralUDPPortRange(cfg.WebRTCUDPMinPort, cfg.WebRTCUDPMaxPort); err != nil {
			log.Printf("warning: failed to set WebRTC UDP port range: %v", err)
		}
	}

	me := &webrtc.MediaEngine{}
	if err := me.RegisterDefaultCodecs(); err != nil {
		log.Printf("warning: register default codecs: %v", err)
	}

	api := webrtc.NewAPI(webrtc.WithSettingEngine(se), webrtc.WithMediaEngine(me))

	return &Manager{
		hub:      hub,
		cfg:      cfg,
		api:      api,
		rooms:    make(map[int64]*Room),
		userRoom: make(map[int64]int64),
		states:   make(map[int64]*models.VoiceState),
	}
}

func (m *Manager) iceConfig() webrtc.Configuration {
	servers := make([]webrtc.ICEServer, 0, len(m.cfg.WebRTCICEServers))
	for _, u := range m.cfg.WebRTCICEServers {
		servers = append(servers, webrtc.ICEServer{URLs: []string{u}})
	}
	return webrtc.Configuration{ICEServers: servers}
}

// HandleVoiceStateUpdate joins, moves, updates mute/video state, or leaves a voice channel.
func (m *Manager) HandleVoiceStateUpdate(ctx context.Context, user models.PublicUser, payload gateway.VoiceStatePayload) error {
	guildID, err := snowflake.Parse(payload.GuildID)
	if err != nil {
		return fmt.Errorf("invalid guild_id: %w", err)
	}

	// Leaving voice channel.
	if payload.ChannelID == nil || *payload.ChannelID == "" {
		m.leaveCurrentRoom(ctx, user.ID)
		return nil
	}

	channelID, err := snowflake.Parse(*payload.ChannelID)
	if err != nil {
		return fmt.Errorf("invalid channel_id: %w", err)
	}

	// Enforce guild membership, voice channel type, and CONNECT permission before joining.
	if m.authorizer != nil && !m.authorizer(ctx, user.ID, guildID, channelID) {
		return fmt.Errorf("unauthorized voice channel %d", channelID)
	}

	m.mu.Lock()
	prevChannelID, inRoom := m.userRoom[user.ID]
	if inRoom && prevChannelID != channelID {
		prevRoom := m.rooms[prevChannelID]
		prevState := m.states[user.ID]
		delete(m.userRoom, user.ID)
		delete(m.states, user.ID)
		m.mu.Unlock()

		if prevRoom != nil {
			prevRoom.RemovePeer(user.ID)
			m.cleanupIfEmpty(prevChannelID)
		}
		if prevState != nil {
			m.hub.PublishGuildEvent(ctx, prevState.GuildID, gateway.EventVoiceStateUpdate, map[string]any{
				"guild_id":   fmt.Sprintf("%d", prevState.GuildID),
				"channel_id": nil,
				"user_id":    fmt.Sprintf("%d", user.ID),
			})
		}
		m.mu.Lock()
	}

	room, exists := m.rooms[channelID]
	if !exists {
		room = newRoom(channelID, guildID, m)
		m.rooms[channelID] = room
	}

	state := &models.VoiceState{
		GuildID:    guildID,
		ChannelID:  channelID,
		UserID:     user.ID,
		User:       user,
		SelfMute:   payload.SelfMute,
		SelfDeaf:   payload.SelfDeaf,
		SelfVideo:  payload.SelfVideo,
		SelfStream: payload.SelfStream,
	}
	alreadyInSame := inRoom && prevChannelID == channelID
	m.userRoom[user.ID] = channelID
	m.states[user.ID] = state
	m.mu.Unlock()

	if !alreadyInSame {
		if _, err := room.AddPeer(user.ID); err != nil {
			return fmt.Errorf("add peer to room: %w", err)
		}
	}

	m.hub.PublishGuildEvent(ctx, guildID, gateway.EventVoiceStateUpdate, state)
	return nil
}

// HandleVoiceSignal routes WebRTC SDP offer/answer and ICE candidates to the peer's Room.
func (m *Manager) HandleVoiceSignal(ctx context.Context, userID int64, payload gateway.VoiceSignalPayload) error {
	channelID, err := snowflake.Parse(payload.ChannelID)
	if err != nil {
		return fmt.Errorf("invalid channel_id: %w", err)
	}
	m.mu.RLock()
	room := m.rooms[channelID]
	m.mu.RUnlock()
	if room == nil {
		return fmt.Errorf("voice room %d not found", channelID)
	}
	return room.HandleSignal(userID, payload)
}

func (m *Manager) HandleUserDisconnect(ctx context.Context, userID int64) {
	m.leaveCurrentRoom(ctx, userID)
}

func (m *Manager) leaveCurrentRoom(ctx context.Context, userID int64) {
	m.mu.Lock()
	channelID, ok := m.userRoom[userID]
	if !ok {
		m.mu.Unlock()
		return
	}
	room := m.rooms[channelID]
	state := m.states[userID]
	delete(m.userRoom, userID)
	delete(m.states, userID)
	m.mu.Unlock()

	if room != nil {
		room.RemovePeer(userID)
		m.cleanupIfEmpty(channelID)
	}
	if state != nil {
		m.hub.PublishGuildEvent(ctx, state.GuildID, gateway.EventVoiceStateUpdate, map[string]any{
			"guild_id":   fmt.Sprintf("%d", state.GuildID),
			"channel_id": nil,
			"user_id":    fmt.Sprintf("%d", userID),
		})
	}
}

func (m *Manager) cleanupIfEmpty(channelID int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if room, ok := m.rooms[channelID]; ok && room.PeerCount() == 0 {
		delete(m.rooms, channelID)
	}
}

func (m *Manager) GetGuildVoiceStates(guildID int64) []models.VoiceState {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]models.VoiceState, 0)
	for _, st := range m.states {
		if st.GuildID == guildID {
			out = append(out, *st)
		}
	}
	return out
}

func (m *Manager) Stats() (activeRooms int, activePeers int) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return len(m.rooms), len(m.states)
}
