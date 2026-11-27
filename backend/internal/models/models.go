package models

import (
	"encoding/json"
	"time"
)

// Channel type constants matching Discord conventions.
const (
	ChannelTypeText         int16 = 0
	ChannelTypeDM           int16 = 1
	ChannelTypeVoice        int16 = 2
	ChannelTypeGroupDM      int16 = 3
	ChannelTypeCategory     int16 = 4
	ChannelTypeAnnouncement int16 = 5
	ChannelTypePublicThread int16 = 11
)

// Relationship type constants.
const (
	RelationshipFriend          int16 = 1
	RelationshipBlocked         int16 = 2
	RelationshipPendingIncoming int16 = 3
	RelationshipPendingOutgoing int16 = 4
)

// Interaction type constants matching Discord API v10.
const (
	InteractionTypePing               int16 = 1
	InteractionTypeApplicationCommand int16 = 2
	InteractionTypeMessageComponent   int16 = 3
)

type User struct {
	ID           int64     `json:"id,string"`
	Username     string    `json:"username"`
	DisplayName  string    `json:"display_name"`
	GlobalName   string    `json:"global_name,omitempty"`
	Discriminator string   `json:"discriminator,omitempty"`
	Email        string    `json:"email,omitempty"`
	AvatarURL    string    `json:"avatar_url"`
	BannerURL    string    `json:"banner_url"`
	Bio          string    `json:"bio"`
	CustomStatus string    `json:"custom_status"`
	Status       string    `json:"status"`
	Bot          bool      `json:"bot,omitempty"`
	BotOwnerID   *int64    `json:"bot_owner_id,string,omitempty"`
	IsAdmin      bool      `json:"is_admin,omitempty"`
	IsBanned     bool      `json:"is_banned,omitempty"`
	BanReason    string    `json:"ban_reason,omitempty"`
	CreatedAt    time.Time `json:"created_at"`
}

type PublicUser struct {
	ID            int64  `json:"id,string"`
	Username      string `json:"username"`
	DisplayName   string `json:"display_name"`
	GlobalName    string `json:"global_name,omitempty"`
	Discriminator string `json:"discriminator,omitempty"`
	AvatarURL     string `json:"avatar_url"`
	BannerURL     string `json:"banner_url"`
	Bio           string `json:"bio"`
	CustomStatus  string `json:"custom_status"`
	Status        string `json:"status"`
	Bot           bool   `json:"bot,omitempty"`
}

type BotAccount struct {
	ID          int64     `json:"id,string"`
	Username    string    `json:"username"`
	DisplayName string    `json:"display_name"`
	AvatarURL   string    `json:"avatar_url"`
	Bio         string    `json:"bio"`
	Token       string    `json:"token,omitempty"` // Only returned on create / reset
	CreatedAt   time.Time `json:"created_at"`
}

type Relationship struct {
	UserID    int64      `json:"user_id,string"`
	TargetID  int64      `json:"target_id,string"`
	Type      int16      `json:"type"`
	User      PublicUser `json:"user"`
	CreatedAt time.Time  `json:"created_at"`
}

type Guild struct {
	ID              int64         `json:"id,string"`
	Name            string        `json:"name"`
	Description     string        `json:"description"`
	IconURL         string        `json:"icon_url"`
	BannerURL       string        `json:"banner_url"`
	OwnerID         int64         `json:"owner_id,string"`
	SystemChannelID *int64        `json:"system_channel_id,string,omitempty"`
	MemberCount     int           `json:"member_count,omitempty"`
	Channels        []Channel     `json:"channels,omitempty"`
	Roles           []Role        `json:"roles,omitempty"`
	Members         []GuildMember `json:"members,omitempty"`
	CreatedAt       time.Time     `json:"created_at"`
}

type Role struct {
	ID          int64     `json:"id,string"`
	GuildID     int64     `json:"guild_id,string"`
	Name        string    `json:"name"`
	Color       int       `json:"color"`
	Hoist       bool      `json:"hoist"`
	Mentionable bool      `json:"mentionable"`
	Position    int       `json:"position"`
	Permissions int64     `json:"permissions,string"`
	IsEveryone  bool      `json:"is_everyone"`
	CreatedAt   time.Time `json:"created_at"`
}

type GuildMember struct {
	GuildID  int64      `json:"guild_id,string"`
	UserID   int64      `json:"user_id,string"`
	Nickname string     `json:"nickname"`
	Nick     string     `json:"nick,omitempty"`
	Roles    []string   `json:"roles"`
	User     PublicUser `json:"user"`
	JoinedAt time.Time  `json:"joined_at"`
}

type GuildBan struct {
	GuildID   int64      `json:"guild_id,string"`
	UserID    int64      `json:"user_id,string"`
	BannedBy  *int64     `json:"banned_by,string,omitempty"`
	Reason    string     `json:"reason"`
	User      PublicUser `json:"user"`
	CreatedAt time.Time  `json:"created_at"`
}

type ChannelOverwrite struct {
	ChannelID  int64 `json:"channel_id,string"`
	TargetID   int64 `json:"target_id,string"`
	TargetType int16 `json:"target_type"`
	Allow      int64 `json:"allow,string"`
	Deny       int64 `json:"deny,string"`
}

type Channel struct {
	ID               int64              `json:"id,string"`
	GuildID          *int64             `json:"guild_id,string,omitempty"`
	ParentID         *int64             `json:"parent_id,string,omitempty"`
	OwnerID          *int64             `json:"owner_id,string,omitempty"`
	Type             int16              `json:"type"`
	Name             string             `json:"name"`
	Topic            string             `json:"topic"`
	Position         int                `json:"position"`
	NSFW             bool               `json:"nsfw"`
	RateLimitPerUser int                `json:"rate_limit_per_user"`
	Bitrate          int                `json:"bitrate"`
	UserLimit        int                `json:"user_limit"`
	LastMessageID    *int64             `json:"last_message_id,string,omitempty"`
	OriginMessageID  *int64             `json:"origin_message_id,string,omitempty"`
	Recipients       []PublicUser       `json:"recipients,omitempty"`
	Overwrites       []ChannelOverwrite `json:"overwrites,omitempty"`
	CreatedAt        time.Time          `json:"created_at"`
}

type Attachment struct {
	ID          int64  `json:"id,string"`
	MessageID   int64  `json:"message_id,string,omitempty"`
	Filename    string `json:"filename"`
	ContentType string `json:"content_type"`
	Size        int64  `json:"size"`
	URL         string `json:"url"`
	ProxyURL    string `json:"proxy_url,omitempty"`
	ObjectKey   string `json:"-"`
	Width       int    `json:"width,omitempty"`
	Height      int    `json:"height,omitempty"`
}

type ReactionSummary struct {
	Emoji string `json:"emoji"`
	Count int    `json:"count"`
	Me    bool   `json:"me"`
}

// Discord-compatible Rich Embed types.
type EmbedFooter struct {
	Text    string `json:"text"`
	IconURL string `json:"icon_url,omitempty"`
}

type EmbedMedia struct {
	URL string `json:"url"`
}

type EmbedAuthor struct {
	Name    string `json:"name"`
	URL     string `json:"url,omitempty"`
	IconURL string `json:"icon_url,omitempty"`
}

type EmbedField struct {
	Name   string `json:"name"`
	Value  string `json:"value"`
	Inline bool   `json:"inline,omitempty"`
}

type Embed struct {
	Title       string       `json:"title,omitempty"`
	Type        string       `json:"type,omitempty"`
	Description string       `json:"description,omitempty"`
	URL         string       `json:"url,omitempty"`
	Timestamp   string       `json:"timestamp,omitempty"`
	Color       int          `json:"color,omitempty"`
	Footer      *EmbedFooter `json:"footer,omitempty"`
	Image       *EmbedMedia  `json:"image,omitempty"`
	Thumbnail   *EmbedMedia  `json:"thumbnail,omitempty"`
	Author      *EmbedAuthor `json:"author,omitempty"`
	Fields      []EmbedField `json:"fields,omitempty"`
}

type MessageReference struct {
	MessageID string `json:"message_id,omitempty"`
	ChannelID string `json:"channel_id,omitempty"`
	GuildID   string `json:"guild_id,omitempty"`
}

type Message struct {
	ID               int64             `json:"id,string"`
	ChannelID        int64             `json:"channel_id,string"`
	GuildID          *int64            `json:"guild_id,string,omitempty"`
	AuthorID         *int64            `json:"author_id,string,omitempty"`
	WebhookID        *int64            `json:"webhook_id,string,omitempty"`
	WebhookName      string            `json:"webhook_name,omitempty"`
	Author           *PublicUser       `json:"author,omitempty"`
	Content          string            `json:"content"`
	Type             int               `json:"type"`
	TTS              bool              `json:"tts"`
	MentionEveryone  bool              `json:"mention_everyone"`
	Mentions         []PublicUser      `json:"mentions"`
	MentionRoles     []string          `json:"mention_roles"`
	ReplyToID        *int64            `json:"reply_to_id,string,omitempty"`
	MessageReference *MessageReference `json:"message_reference,omitempty"`
	ReplyTo          *Message          `json:"reply_to,omitempty"`
	Pinned           bool              `json:"pinned"`
	Flags            int               `json:"flags,omitempty"`
	InteractionID    *int64            `json:"interaction_id,string,omitempty"`
	Attachments      []Attachment      `json:"attachments"`
	Embeds           []Embed           `json:"embeds"`
	Components       []json.RawMessage `json:"components"`
	Reactions        []ReactionSummary `json:"reactions"`
	ThreadID         *int64            `json:"thread_id,string,omitempty"`
	Timestamp        time.Time         `json:"timestamp"`
	EditedTimestamp  *time.Time        `json:"edited_timestamp,omitempty"`
	EditedAt         *time.Time        `json:"edited_at,omitempty"`
	CreatedAt        time.Time         `json:"created_at"`
}

type ApplicationCommandOption struct {
	Type        int                        `json:"type"` // 3=STRING, 4=INTEGER, 5=BOOLEAN, 6=USER, 7=CHANNEL, 10=NUMBER
	Name        string                     `json:"name"`
	Description string                     `json:"description"`
	Required    bool                       `json:"required,omitempty"`
	Choices     []map[string]any           `json:"choices,omitempty"`
	Options     []ApplicationCommandOption `json:"options,omitempty"`
}

type ApplicationCommand struct {
	ID                       int64                      `json:"id,string"`
	ApplicationID            int64                      `json:"application_id,string"`
	GuildID                  *int64                     `json:"guild_id,string,omitempty"`
	Type                     int16                      `json:"type"`
	Name                     string                     `json:"name"`
	Description              string                     `json:"description"`
	Options                  []ApplicationCommandOption `json:"options,omitempty"`
	DefaultMemberPermissions string                     `json:"default_member_permissions,omitempty"`
	BotName                  string                     `json:"bot_name,omitempty"`
	BotAvatar                string                     `json:"bot_avatar,omitempty"`
	CreatedAt                time.Time                  `json:"created_at"`
}

type ReadState struct {
	ChannelID         int64 `json:"channel_id,string"`
	LastReadMessageID int64 `json:"last_read_message_id,string"`
	MentionCount      int   `json:"mention_count"`
}

type Invite struct {
	Code        string      `json:"code"`
	GuildID     int64       `json:"guild_id,string"`
	GuildName   string      `json:"guild_name,omitempty"`
	GuildIcon   string      `json:"guild_icon,omitempty"`
	ChannelID   *int64      `json:"channel_id,string,omitempty"`
	InviterID   *int64      `json:"inviter_id,string,omitempty"`
	Inviter     *PublicUser `json:"inviter,omitempty"`
	MaxUses     int         `json:"max_uses"`
	Uses        int         `json:"uses"`
	MemberCount int         `json:"member_count,omitempty"`
	ExpiresAt   *time.Time  `json:"expires_at,omitempty"`
	CreatedAt   time.Time   `json:"created_at"`
}

type Webhook struct {
	ID        int64     `json:"id,string"`
	GuildID   int64     `json:"guild_id,string"`
	ChannelID int64     `json:"channel_id,string"`
	CreatorID *int64    `json:"creator_id,string,omitempty"`
	Name      string    `json:"name"`
	AvatarURL string    `json:"avatar_url"`
	Token     string    `json:"token"`
	CreatedAt time.Time `json:"created_at"`
}

type AuditLogEntry struct {
	ID         int64          `json:"id,string"`
	GuildID    int64          `json:"guild_id,string"`
	ActorID    *int64         `json:"actor_id,string,omitempty"`
	Actor      *PublicUser    `json:"actor,omitempty"`
	Action     string         `json:"action"`
	TargetID   *int64         `json:"target_id,string,omitempty"`
	TargetType string         `json:"target_type"`
	Reason     string         `json:"reason"`
	Changes    map[string]any `json:"changes"`
	CreatedAt  time.Time      `json:"created_at"`
}

type VoiceState struct {
	GuildID    int64      `json:"guild_id,string"`
	ChannelID  int64      `json:"channel_id,string"`
	UserID     int64      `json:"user_id,string"`
	User       PublicUser `json:"user"`
	SelfMute   bool       `json:"self_mute"`
	SelfDeaf   bool       `json:"self_deaf"`
	SelfVideo  bool       `json:"self_video"`
	SelfStream bool       `json:"self_stream"`
}
