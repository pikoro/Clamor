package gateway

import "encoding/json"

// Gateway Opcodes matching Discord's Gateway v10 protocol.
const (
	OpDispatch         = 0  // Server -> Client: event dispatch
	OpHeartbeat        = 1  // Client -> Server: keepalive ping
	OpIdentify         = 2  // Client -> Server: authenticate session
	OpPresenceUpdate   = 3  // Client -> Server: update status/custom_status
	OpVoiceStateUpdate = 4  // Client -> Server: join/leave/update voice state
	OpVoiceSignal      = 5  // Bidirectional: WebRTC SDP offer/answer & ICE candidates
	OpResume           = 6  // Client -> Server: resume dropped session
	OpHello            = 10 // Server -> Client: initial handshake
	OpHeartbeatAck     = 11 // Server -> Client: heartbeat acknowledgement
)

// Dispatch event names.
const (
	EventReady              = "READY"
	EventResumed            = "RESUMED"
	EventGuildCreate        = "GUILD_CREATE"
	EventGuildUpdate        = "GUILD_UPDATE"
	EventGuildDelete        = "GUILD_DELETE"
	EventGuildMemberAdd     = "GUILD_MEMBER_ADD"
	EventGuildMemberUpdate  = "GUILD_MEMBER_UPDATE"
	EventGuildMemberRemove  = "GUILD_MEMBER_REMOVE"
	EventGuildRoleCreate    = "GUILD_ROLE_CREATE"
	EventGuildRoleUpdate    = "GUILD_ROLE_UPDATE"
	EventGuildRoleDelete    = "GUILD_ROLE_DELETE"
	EventChannelCreate      = "CHANNEL_CREATE"
	EventChannelUpdate      = "CHANNEL_UPDATE"
	EventChannelDelete      = "CHANNEL_DELETE"
	EventMessageCreate      = "MESSAGE_CREATE"
	EventMessageUpdate      = "MESSAGE_UPDATE"
	EventMessageDelete      = "MESSAGE_DELETE"
	EventMessageReactionAdd = "MESSAGE_REACTION_ADD"
	EventMessageReactionDel = "MESSAGE_REACTION_REMOVE"
	EventTypingStart        = "TYPING_START"
	EventPresenceUpdate     = "PRESENCE_UPDATE"
	EventVoiceStateUpdate   = "VOICE_STATE_UPDATE"
	EventRelationshipUpdate = "RELATIONSHIP_UPDATE"
	EventRelationshipRemove = "RELATIONSHIP_REMOVE"
	EventInteractionCreate  = "INTERACTION_CREATE"
)

type Packet struct {
	Op int             `json:"op"`
	D  json.RawMessage `json:"d,omitempty"`
	S  *int64          `json:"s,omitempty"`
	T  string          `json:"t,omitempty"`
}

type IdentifyPayload struct {
	Token   string `json:"token"`
	Intents int64  `json:"intents,omitempty"`
}

type ResumePayload struct {
	Token     string `json:"token"`
	SessionID string `json:"session_id"`
	Seq       int64  `json:"seq"`
}

type PresencePayload struct {
	Status       string `json:"status"`
	CustomStatus string `json:"custom_status"`
}

type VoiceStatePayload struct {
	GuildID    string  `json:"guild_id"`
	ChannelID  *string `json:"channel_id"`
	SelfMute   bool    `json:"self_mute"`
	SelfDeaf   bool    `json:"self_deaf"`
	SelfVideo  bool    `json:"self_video"`
	SelfStream bool    `json:"self_stream"`
}

type VoiceSignalPayload struct {
	ChannelID string          `json:"channel_id"`
	Type      string          `json:"type"` // "offer" | "answer" | "candidate" | "renegotiate"
	SDP       string          `json:"sdp,omitempty"`
	Candidate json.RawMessage `json:"candidate,omitempty"`
}

// PubSubEnvelope is published to Redis so all Clamor backend nodes fan out events.
type PubSubEnvelope struct {
	TargetType string          `json:"target_type"` // "guild" | "user" | "all"
	TargetID   int64           `json:"target_id"`
	Event      string          `json:"event"`
	Data       json.RawMessage `json:"data"`
}
