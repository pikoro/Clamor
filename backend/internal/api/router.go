package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/clamor-chat/clamor/internal/auth"
	"github.com/clamor-chat/clamor/internal/config"
	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/metrics"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/permissions"
	"github.com/clamor-chat/clamor/internal/sfu"
	"github.com/clamor-chat/clamor/internal/snowflake"
	"github.com/clamor-chat/clamor/internal/storage"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type Server struct {
	db      *pgxpool.Pool
	redis   *redis.Client
	storage *storage.S3Storage
	tokens  *auth.TokenManager
	ids     *snowflake.Generator
	hub     *gateway.Hub
	sfu     *sfu.Manager
	metrics *metrics.Collector
	cfg     *config.Config
}

func NewServer(
	db *pgxpool.Pool,
	rdb *redis.Client,
	store *storage.S3Storage,
	tokens *auth.TokenManager,
	ids *snowflake.Generator,
	hub *gateway.Hub,
	sfuMgr *sfu.Manager,
	metricsCol *metrics.Collector,
	cfg *config.Config,
) *Server {
	return &Server{
		db:      db,
		redis:   rdb,
		storage: store,
		tokens:  tokens,
		ids:     ids,
		hub:     hub,
		sfu:     sfuMgr,
		metrics: metricsCol,
		cfg:     cfg,
	}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	allowedOrigins := append([]string{
		"tauri://localhost",
		"http://tauri.localhost",
		"https://tauri.localhost",
		"capacitor://localhost",
		"http://localhost",
		"https://localhost",
		"app://clamor",
	}, s.cfg.CORSOrigins...)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "service": "clamor"})
	})

	// WebSocket Gateway endpoint.
	r.Get("/ws", s.hub.ServeWS)

	r.Route("/api/v1", func(r chi.Router) {
		// Public endpoints (rate-limited auth)
		r.Group(func(r chi.Router) {
			r.Use(s.rateLimit("auth", 20, time.Minute))
			r.Post("/auth/register", s.handleRegister)
			r.Post("/auth/login", s.handleLogin)
			r.Post("/auth/refresh", s.handleRefresh)
		})
		r.Post("/auth/logout", s.handleLogout)
		r.Get("/invites/{code}", s.handleGetInvite)
		r.Get("/media/*", s.handleServeMedia)
		r.Post("/webhooks/{webhookID}/{token}", s.handleExecuteWebhook)

		// Authenticated endpoints
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)

			// Current user & profiles
			r.Get("/users/@me", s.handleGetMe)
			r.Patch("/users/@me", s.handleUpdateMe)
			r.Get("/users/@me/read-states", s.handleGetReadStates)
			r.Get("/users/{userID}", s.handleGetUser)

			// Friends & Relationships
			r.Get("/relationships", s.handleListRelationships)
			r.Post("/relationships", s.handleSendFriendRequest)
			r.Put("/relationships/{targetID}", s.handleUpdateRelationship)
			r.Delete("/relationships/{targetID}", s.handleDeleteRelationship)

			// Direct Messages
			r.Get("/dms", s.handleListDMs)
			r.Post("/dms", s.handleCreateDM)

			// Uploads (rate-limited)
			r.With(s.rateLimit("upload", 30, time.Minute)).Post("/uploads", s.handleUpload)

			// Guilds
			r.Get("/guilds", s.handleListGuilds)
			r.Post("/guilds", s.handleCreateGuild)
			r.Get("/guilds/{guildID}", s.handleGetGuild)
			r.Patch("/guilds/{guildID}", s.handleUpdateGuild)
			r.Delete("/guilds/{guildID}", s.handleDeleteGuild)

			// Guild Members & Bans
			r.Get("/guilds/{guildID}/members", s.handleListGuildMembers)
			r.Patch("/guilds/{guildID}/members/{userID}", s.handleUpdateGuildMember)
			r.Delete("/guilds/{guildID}/members/{userID}", s.handleRemoveGuildMember)
			r.Get("/guilds/{guildID}/bans", s.handleListGuildBans)
			r.Put("/guilds/{guildID}/bans/{userID}", s.handleBanMember)
			r.Delete("/guilds/{guildID}/bans/{userID}", s.handleUnbanMember)
			r.Get("/guilds/{guildID}/audit-logs", s.handleListAuditLogs)
			r.Get("/guilds/{guildID}/voice-states", s.handleListVoiceStates)

			// Guild Roles
			r.Get("/guilds/{guildID}/roles", s.handleListRoles)
			r.Post("/guilds/{guildID}/roles", s.handleCreateRole)
			r.Patch("/guilds/{guildID}/roles/{roleID}", s.handleUpdateRole)
			r.Delete("/guilds/{guildID}/roles/{roleID}", s.handleDeleteRole)
			r.Put("/guilds/{guildID}/members/{userID}/roles/{roleID}", s.handleAddMemberRole)
			r.Delete("/guilds/{guildID}/members/{userID}/roles/{roleID}", s.handleRemoveMemberRole)

			// Guild Channels
			r.Get("/guilds/{guildID}/channels", s.handleListGuildChannels)
			r.Post("/guilds/{guildID}/channels", s.handleCreateChannel)
			r.Patch("/channels/{channelID}", s.handleUpdateChannel)
			r.Delete("/channels/{channelID}", s.handleDeleteChannel)
			r.Put("/channels/{channelID}/overwrites/{targetID}", s.handleUpsertOverwrite)
			r.Delete("/channels/{channelID}/overwrites/{targetID}", s.handleDeleteOverwrite)
			r.Post("/channels/{channelID}/typing", s.handleTyping)
			r.Post("/channels/{channelID}/ack", s.handleAckChannel)

			// Threads
			r.Get("/channels/{channelID}/threads", s.handleListThreads)
			r.Post("/channels/{channelID}/messages/{messageID}/threads", s.handleCreateThread)

			// Messages, Pins & Reactions
			r.Get("/channels/{channelID}/messages", s.handleListMessages)
			r.Post("/channels/{channelID}/messages", s.handleCreateMessage)
			r.Patch("/channels/{channelID}/messages/{messageID}", s.handleUpdateMessage)
			r.Delete("/channels/{channelID}/messages/{messageID}", s.handleDeleteMessage)
			r.Get("/channels/{channelID}/pins", s.handleListPinnedMessages)
			r.Put("/channels/{channelID}/pins/{messageID}", s.handlePinMessage)
			r.Delete("/channels/{channelID}/pins/{messageID}", s.handleUnpinMessage)
			r.Put("/channels/{channelID}/messages/{messageID}/reactions/{emoji}", s.handleAddReaction)
			r.Delete("/channels/{channelID}/messages/{messageID}/reactions/{emoji}", s.handleRemoveReaction)

			// Search
			r.Get("/guilds/{guildID}/messages/search", s.handleSearchMessages)

			// Invites
			r.Get("/guilds/{guildID}/invites", s.handleListGuildInvites)
			r.Post("/guilds/{guildID}/invites", s.handleCreateInvite)
			r.Delete("/invites/{code}", s.handleDeleteInvite)
			r.Post("/invites/{code}/accept", s.handleAcceptInvite)

			// Webhooks
			r.Get("/guilds/{guildID}/webhooks", s.handleListGuildWebhooks)
			r.Post("/channels/{channelID}/webhooks", s.handleCreateWebhook)
			r.Delete("/webhooks/{webhookID}", s.handleDeleteWebhook)

			// Bots & Developer Portal
			r.Get("/bots", s.handleListMyBots)
			r.Post("/bots", s.handleCreateBot)
			r.Post("/bots/{botID}/reset-token", s.handleResetBotToken)
			r.Delete("/bots/{botID}", s.handleDeleteBot)
			r.Post("/guilds/{guildID}/bots/{botID}", s.handleAddBotToGuild)

			// Guild Slash Commands & Client Interactions
			r.Get("/guilds/{guildID}/commands", s.handleListGuildAvailableCommands)
			r.Post("/interactions", s.handleTriggerInteraction)

			// Instance Admin Control Panel (requires is_admin = TRUE)
			r.Route("/admin", func(r chi.Router) {
				r.Use(s.requireAdmin)
				r.Get("/overview", s.handleAdminOverview)
				r.Get("/guilds", s.handleAdminListGuilds)
				r.Delete("/guilds/{guildID}", s.handleAdminDeleteGuild)
				r.Get("/users", s.handleAdminListUsers)
				r.Get("/users/{userID}/audit", s.handleAdminUserAudit)
				r.Delete("/users/{userID}", s.handleAdminDeleteUser)
				r.Post("/users/{userID}/ban", s.handleAdminBanUser)
				r.Post("/users/{userID}/unban", s.handleAdminUnbanUser)
				r.Post("/users/{userID}/admin", s.handleAdminSetAdmin)
				r.Get("/bots", s.handleAdminBotStats)
			})
		})
	})

	// Discord API v10 Bot Compatibility Layer (/api/v10)
	r.Route("/api/v10", func(r chi.Router) {
		r.Use(discordRateLimitHeaders)

		// Public Discord v10 endpoints (token-authenticated in path)
		r.Get("/gateway", s.handleDiscordGatewayInfo)
		r.Post("/webhooks/{webhookID}/{token}", s.handleExecuteWebhook)
		r.Patch("/webhooks/{appID}/{token}/messages/@original", s.handleEditOriginalInteractionResponse)
		r.Post("/interactions/{interactionID}/{token}/callback", s.handleInteractionCallback)

		// Authenticated Discord v10 endpoints (Authorization: Bot <token> or Bearer <jwt>)
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)

			r.Get("/gateway/bot", s.handleDiscordGatewayInfo)
			r.Get("/oauth2/applications/@me", s.handleDiscordOAuthAppMe)

			// Users
			r.Get("/users/@me", s.handleGetMe)
			r.Patch("/users/@me", s.handleUpdateMe)
			r.Get("/users/@me/guilds", s.handleListGuilds)
			r.Post("/users/@me/channels", s.handleDiscordCreateDM)
			r.Get("/users/{userID}", s.handleGetUser)

			// Guilds, Channels, Roles, Members, Bans
			r.Get("/guilds/{guildID}", s.handleGetGuild)
			r.Patch("/guilds/{guildID}", s.handleUpdateGuild)
			r.Get("/guilds/{guildID}/channels", s.handleListGuildChannels)
			r.Post("/guilds/{guildID}/channels", s.handleCreateChannel)
			r.Get("/guilds/{guildID}/roles", s.handleListRoles)
			r.Post("/guilds/{guildID}/roles", s.handleCreateRole)
			r.Patch("/guilds/{guildID}/roles/{roleID}", s.handleUpdateRole)
			r.Delete("/guilds/{guildID}/roles/{roleID}", s.handleDeleteRole)
			r.Get("/guilds/{guildID}/members", s.handleListGuildMembers)
			r.Get("/guilds/{guildID}/members/{userID}", s.handleGetGuildMember)
			r.Patch("/guilds/{guildID}/members/{userID}", s.handleUpdateGuildMember)
			r.Delete("/guilds/{guildID}/members/{userID}", s.handleRemoveGuildMember)
			r.Put("/guilds/{guildID}/members/{userID}/roles/{roleID}", s.handleAddMemberRole)
			r.Delete("/guilds/{guildID}/members/{userID}/roles/{roleID}", s.handleRemoveMemberRole)
			r.Get("/guilds/{guildID}/bans", s.handleListGuildBans)
			r.Put("/guilds/{guildID}/bans/{userID}", s.handleBanMember)
			r.Delete("/guilds/{guildID}/bans/{userID}", s.handleUnbanMember)
			r.Get("/guilds/{guildID}/invites", s.handleListGuildInvites)

			// Channels, Messages, Pins, Reactions & Threads
			r.Get("/channels/{channelID}", s.handleGetChannel)
			r.Patch("/channels/{channelID}", s.handleUpdateChannel)
			r.Delete("/channels/{channelID}", s.handleDeleteChannel)
			r.Post("/channels/{channelID}/typing", s.handleTyping)
			r.Get("/channels/{channelID}/messages", s.handleListMessages)
			r.Post("/channels/{channelID}/messages", s.handleCreateMessage)
			r.Get("/channels/{channelID}/messages/{messageID}", s.handleGetSingleMessage)
			r.Patch("/channels/{channelID}/messages/{messageID}", s.handleUpdateMessage)
			r.Delete("/channels/{channelID}/messages/{messageID}", s.handleDeleteMessage)
			r.Get("/channels/{channelID}/pins", s.handleListPinnedMessages)
			r.Put("/channels/{channelID}/pins/{messageID}", s.handlePinMessage)
			r.Delete("/channels/{channelID}/pins/{messageID}", s.handleUnpinMessage)
			r.Put("/channels/{channelID}/messages/{messageID}/reactions/{emoji}/@me", s.handleAddReaction)
			r.Delete("/channels/{channelID}/messages/{messageID}/reactions/{emoji}/@me", s.handleRemoveReaction)
			r.Post("/channels/{channelID}/messages/{messageID}/threads", s.handleCreateThread)
			r.Post("/channels/{channelID}/webhooks", s.handleCreateWebhook)

			// Application Commands (Global & Guild-scoped)
			r.Get("/applications/{appID}/commands", s.handleListApplicationCommands)
			r.Post("/applications/{appID}/commands", s.handleCreateApplicationCommand)
			r.Put("/applications/{appID}/commands", s.handleBulkOverwriteCommands)
			r.Delete("/applications/{appID}/commands/{cmdID}", s.handleDeleteApplicationCommand)
			r.Get("/applications/{appID}/guilds/{guildID}/commands", s.handleListApplicationCommands)
			r.Post("/applications/{appID}/guilds/{guildID}/commands", s.handleCreateApplicationCommand)
			r.Put("/applications/{appID}/guilds/{guildID}/commands", s.handleBulkOverwriteCommands)
			r.Delete("/applications/{appID}/guilds/{guildID}/commands/{cmdID}", s.handleDeleteApplicationCommand)
		})
	})

	return r
}

// memberGuildPermissions computes a user's base guild permissions and verifies membership.
func (s *Server) memberGuildPermissions(ctx context.Context, guildID, userID int64) (int64, bool, error) {
	var ownerID int64
	err := s.db.QueryRow(ctx, `SELECT owner_id FROM guilds WHERE id = $1`, guildID).Scan(&ownerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}

	var isMember bool
	if err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM guild_members WHERE guild_id = $1 AND user_id = $2)`, guildID, userID).Scan(&isMember); err != nil {
		return 0, false, err
	}
	if !isMember {
		return 0, false, nil
	}
	if ownerID == userID {
		return permissions.AllPermissions, true, nil
	}

	var everyonePerms int64
	_ = s.db.QueryRow(ctx, `SELECT permissions FROM roles WHERE guild_id = $1 AND is_everyone = TRUE`, guildID).Scan(&everyonePerms)

	rows, err := s.db.Query(ctx, `
		SELECT r.permissions FROM roles r
		JOIN member_roles mr ON mr.role_id = r.id
		WHERE mr.guild_id = $1 AND mr.user_id = $2
	`, guildID, userID)
	if err != nil {
		return 0, false, err
	}
	defer rows.Close()

	var rolePerms []int64
	for rows.Next() {
		var p int64
		if err := rows.Scan(&p); err == nil {
			rolePerms = append(rolePerms, p)
		}
	}

	return permissions.ComputeBase(false, everyonePerms, rolePerms), true, nil
}

// channelAccess verifies whether userID can access channelID and returns (guildID, effectivePerms, recipientIDs, allowed).
func (s *Server) channelAccess(ctx context.Context, channelID, userID int64) (*int64, int64, []int64, bool, error) {
	var guildID *int64
	var chType int16
	err := s.db.QueryRow(ctx, `SELECT guild_id, type FROM channels WHERE id = $1`, channelID).Scan(&guildID, &chType)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, 0, nil, false, nil
	}
	if err != nil {
		return nil, 0, nil, false, err
	}

	// DM / Group DM channel
	if guildID == nil {
		rows, err := s.db.Query(ctx, `SELECT user_id FROM channel_recipients WHERE channel_id = $1`, channelID)
		if err != nil {
			return nil, 0, nil, false, err
		}
		defer rows.Close()
		var recipients []int64
		isRecipient := false
		for rows.Next() {
			var uid int64
			if err := rows.Scan(&uid); err == nil {
				recipients = append(recipients, uid)
				if uid == userID {
					isRecipient = true
				}
			}
		}
		if !isRecipient {
			return nil, 0, nil, false, nil
		}
		return nil, permissions.AllPermissions, recipients, true, nil
	}

	basePerms, isMember, err := s.memberGuildPermissions(ctx, *guildID, userID)
	if err != nil || !isMember {
		return guildID, 0, nil, false, err
	}

	// Fetch member's role IDs
	roleRows, err := s.db.Query(ctx, `SELECT role_id FROM member_roles WHERE guild_id = $1 AND user_id = $2`, *guildID, userID)
	if err != nil {
		return guildID, 0, nil, false, err
	}
	var roleIDs []int64
	for roleRows.Next() {
		var rid int64
		if err := roleRows.Scan(&rid); err == nil {
			roleIDs = append(roleIDs, rid)
		}
	}
	roleRows.Close()

	// Fetch channel overwrites
	owRows, err := s.db.Query(ctx, `SELECT target_id, target_type, allow, deny FROM channel_overwrites WHERE channel_id = $1`, channelID)
	if err != nil {
		return guildID, 0, nil, false, err
	}
	var overwrites []permissions.Overwrite
	for owRows.Next() {
		var ow permissions.Overwrite
		if err := owRows.Scan(&ow.TargetID, &ow.TargetType, &ow.Allow, &ow.Deny); err == nil {
			overwrites = append(overwrites, ow)
		}
	}
	owRows.Close()

	eff := permissions.ComputeChannel(basePerms, *guildID, userID, roleIDs, overwrites)
	return guildID, eff, nil, permissions.Has(eff, permissions.ViewChannel), nil
}

func (s *Server) recordAuditLog(ctx context.Context, guildID, actorID int64, action string, targetID *int64, targetType, reason string, changes map[string]any) {
	if changes == nil {
		changes = map[string]any{}
	}
	b, _ := json.Marshal(changes)
	_, _ = s.db.Exec(ctx, `
		INSERT INTO audit_logs (id, guild_id, actor_id, action, target_id, target_type, reason, changes)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`, s.ids.Next(), guildID, actorID, action, targetID, targetType, reason, b)
}

// CanJoinVoiceChannel verifies that userID is a guild member with VIEW_CHANNEL and CONNECT on a voice channel.
func (s *Server) CanJoinVoiceChannel(ctx context.Context, userID, guildID, channelID int64) bool {
	var chType int16
	var chGuildID *int64
	if err := s.db.QueryRow(ctx, `SELECT type, guild_id FROM channels WHERE id = $1`, channelID).Scan(&chType, &chGuildID); err != nil {
		return false
	}
	if chType != models.ChannelTypeVoice || chGuildID == nil || *chGuildID != guildID {
		return false
	}
	gID, effPerms, _, allowed, err := s.channelAccess(ctx, channelID, userID)
	if err != nil || !allowed || gID == nil || *gID != guildID {
		return false
	}
	return permissions.Has(effPerms, permissions.Connect)
}

func (s *Server) loadPublicUser(ctx context.Context, userID int64) (models.PublicUser, error) {
	var u models.PublicUser
	err := s.db.QueryRow(ctx, `
		SELECT id, username, display_name, avatar_url, banner_url, bio, custom_status, status, is_bot
		FROM users WHERE id = $1
	`, userID).Scan(&u.ID, &u.Username, &u.DisplayName, &u.AvatarURL, &u.BannerURL, &u.Bio, &u.CustomStatus, &u.Status, &u.Bot)
	if err == nil {
		u.GlobalName = u.DisplayName
		u.Discriminator = "0"
		u.Status = s.hub.GetOnlineStatus(ctx, u.ID)
	}
	return u, err
}
