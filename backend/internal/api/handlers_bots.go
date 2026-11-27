package api

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/clamor-chat/clamor/internal/auth"
	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/permissions"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func generateBotToken(botID int64) (raw string, hash string, err error) {
	b := make([]byte, 32)
	if _, err = rand.Read(b); err != nil {
		return "", "", err
	}
	// Discord-like 3-part token format: base64(botID).base64(ts).random
	idPart := base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf("%d", botID)))
	randPart := base64.RawURLEncoding.EncodeToString(b)
	raw = fmt.Sprintf("%s.CLAMOR.%s", idPart, randPart)
	hash = auth.HashToken(raw)
	return raw, hash, nil
}

// GET /api/v1/bots — list bots owned by the authenticated user.
func (s *Server) handleListMyBots(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	rows, err := s.db.Query(r.Context(), `
		SELECT id, username, display_name, avatar_url, bio, created_at
		FROM users
		WHERE is_bot = TRUE AND bot_owner_id = $1
		ORDER BY created_at DESC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load bots")
		return
	}
	defer rows.Close()

	bots := make([]models.BotAccount, 0)
	for rows.Next() {
		var b models.BotAccount
		if err := rows.Scan(&b.ID, &b.Username, &b.DisplayName, &b.AvatarURL, &b.Bio, &b.CreatedAt); err == nil {
			bots = append(bots, b)
		}
	}
	writeJSON(w, http.StatusOK, bots)
}

// POST /api/v1/bots — create a new bot account and return its initial Bot token.
func (s *Server) handleCreateBot(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	var req struct {
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
		AvatarURL   string `json:"avatar_url"`
		Bio         string `json:"bio"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	if !usernameRegex.MatchString(req.Username) {
		writeError(w, http.StatusBadRequest, "bot username must be 2-32 chars (letters, numbers, _ . -)")
		return
	}
	if strings.TrimSpace(req.DisplayName) == "" {
		req.DisplayName = req.Username
	}

	botID := s.ids.Next()
	rawTok, hashTok, err := generateBotToken(botID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to generate token")
		return
	}

	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to begin tx")
		return
	}
	defer tx.Rollback(r.Context())

	syntheticEmail := fmt.Sprintf("bot_%d@bots.clamor.local", botID)
	var bot models.BotAccount
	err = tx.QueryRow(r.Context(), `
		INSERT INTO users (id, username, display_name, email, password_hash, avatar_url, bio, status, is_bot, bot_owner_id)
		VALUES ($1, $2, $3, $4, 'BOT_NO_PASSWORD', $5, $6, 'offline', TRUE, $7)
		RETURNING id, username, display_name, avatar_url, bio, created_at
	`, botID, req.Username, strings.TrimSpace(req.DisplayName), syntheticEmail, req.AvatarURL, req.Bio, uid).Scan(
		&bot.ID, &bot.Username, &bot.DisplayName, &bot.AvatarURL, &bot.Bio, &bot.CreatedAt,
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "bot username already taken")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to create bot")
		return
	}

	_, err = tx.Exec(r.Context(), `
		INSERT INTO bot_tokens (id, bot_user_id, token_hash) VALUES ($1, $2, $3)
	`, s.ids.Next(), botID, hashTok)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save bot token")
		return
	}

	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to commit bot")
		return
	}

	bot.Token = rawTok
	writeJSON(w, http.StatusCreated, bot)
}

// POST /api/v1/bots/{botID}/reset-token — rotate a bot's token.
func (s *Server) handleResetBotToken(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	botID, err := parseIDParam(r, "botID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid bot id")
		return
	}

	var exists bool
	_ = s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM users WHERE id = $1 AND is_bot = TRUE AND bot_owner_id = $2)`, botID, uid).Scan(&exists)
	if !exists {
		writeError(w, http.StatusForbidden, "bot not found or not owned by you")
		return
	}

	rawTok, hashTok, err := generateBotToken(botID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to generate token")
		return
	}

	_, _ = s.db.Exec(r.Context(), `DELETE FROM bot_tokens WHERE bot_user_id = $1`, botID)
	_, err = s.db.Exec(r.Context(), `INSERT INTO bot_tokens (id, bot_user_id, token_hash) VALUES ($1, $2, $3)`, s.ids.Next(), botID, hashTok)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to store token")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"token": rawTok})
}

// DELETE /api/v1/bots/{botID}
func (s *Server) handleDeleteBot(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	botID, err := parseIDParam(r, "botID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid bot id")
		return
	}
	tag, err := s.db.Exec(r.Context(), `DELETE FROM users WHERE id = $1 AND is_bot = TRUE AND bot_owner_id = $2`, botID, uid)
	if err != nil || tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "bot not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// POST /api/v1/guilds/{guildID}/bots/{botID} — add a bot to a guild (requires MANAGE_GUILD).
func (s *Server) handleAddBotToGuild(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	botID, err := parseIDParam(r, "botID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid bot id")
		return
	}

	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageGuild) {
		writeError(w, http.StatusForbidden, "missing MANAGE_GUILD permission")
		return
	}

	var isBot bool
	if err := s.db.QueryRow(r.Context(), `SELECT is_bot FROM users WHERE id = $1`, botID).Scan(&isBot); err != nil || !isBot {
		writeError(w, http.StatusNotFound, "bot user not found")
		return
	}

	_, err = s.db.Exec(r.Context(), `
		INSERT INTO guild_members (guild_id, user_id) VALUES ($1, $2)
		ON CONFLICT DO NOTHING
	`, guildID, botID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to add bot to server")
		return
	}

	s.hub.SubscribeUserToGuild(botID, guildID)
	botUser, _ := s.loadPublicUser(r.Context(), botID)
	member := models.GuildMember{
		GuildID:  guildID,
		UserID:   botID,
		Roles:    []string{},
		User:     botUser,
		JoinedAt: time.Now(),
	}
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildMemberAdd, member)

	// Send full GUILD_CREATE to the bot if it's currently online on the Gateway
	var g models.Guild
	_ = s.db.QueryRow(r.Context(), `
		SELECT id, name, description, icon_url, banner_url, owner_id, system_channel_id, created_at
		FROM guilds WHERE id = $1
	`, guildID).Scan(&g.ID, &g.Name, &g.Description, &g.IconURL, &g.BannerURL, &g.OwnerID, &g.SystemChannelID, &g.CreatedAt)
	g.Channels, _ = s.loadGuildChannels(r.Context(), guildID)
	g.Roles, _ = s.loadGuildRoles(r.Context(), guildID)
	s.hub.PublishUserEvent(r.Context(), botID, gateway.EventGuildCreate, g)

	writeJSON(w, http.StatusCreated, member)
}

// --- Discord API v10 Compatibility Handlers ---

func (s *Server) handleDiscordGatewayInfo(w http.ResponseWriter, r *http.Request) {
	scheme := "ws"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "wss"
	}
	wsURL := fmt.Sprintf("%s://%s/ws", scheme, r.Host)
	writeJSON(w, http.StatusOK, map[string]any{
		"url":    wsURL,
		"shards": 1,
		"session_start_limit": map[string]any{
			"total":           1000,
			"remaining":       1000,
			"reset_after":     14400000,
			"max_concurrency": 1,
		},
	})
}

func (s *Server) handleGetChannel(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	_, _, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed {
		writeError(w, http.StatusForbidden, "cannot access channel")
		return
	}
	var c models.Channel
	err = s.db.QueryRow(r.Context(), `
		SELECT id, guild_id, parent_id, owner_id, type, name, topic, position, nsfw,
		       rate_limit_per_user, bitrate, user_limit, last_message_id, origin_message_id, created_at
		FROM channels WHERE id = $1
	`, channelID).Scan(
		&c.ID, &c.GuildID, &c.ParentID, &c.OwnerID, &c.Type, &c.Name, &c.Topic,
		&c.Position, &c.NSFW, &c.RateLimitPerUser, &c.Bitrate, &c.UserLimit,
		&c.LastMessageID, &c.OriginMessageID, &c.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusNotFound, "channel not found")
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) handleGetGuildMember(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	targetID, err := parseIDParam(r, "userID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	_, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember {
		writeError(w, http.StatusForbidden, "not a member")
		return
	}

	var m models.GuildMember
	err = s.db.QueryRow(r.Context(), `
		SELECT gm.guild_id, gm.user_id, gm.nickname, gm.joined_at,
		       u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status, u.is_bot
		FROM guild_members gm
		JOIN users u ON u.id = gm.user_id
		WHERE gm.guild_id = $1 AND gm.user_id = $2
	`, guildID, targetID).Scan(
		&m.GuildID, &m.UserID, &m.Nickname, &m.JoinedAt,
		&m.User.ID, &m.User.Username, &m.User.DisplayName, &m.User.AvatarURL,
		&m.User.BannerURL, &m.User.Bio, &m.User.CustomStatus, &m.User.Status, &m.User.Bot,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "member not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load member")
		return
	}
	m.Nick = m.Nickname
	m.User.GlobalName = m.User.DisplayName
	m.User.Discriminator = "0"
	m.Roles = []string{}
	roleRows, err := s.db.Query(r.Context(), `SELECT role_id FROM member_roles WHERE guild_id = $1 AND user_id = $2`, guildID, targetID)
	if err == nil {
		defer roleRows.Close()
		for roleRows.Next() {
			var rid int64
			if err := roleRows.Scan(&rid); err == nil {
				m.Roles = append(m.Roles, fmt.Sprintf("%d", rid))
			}
		}
	}
	writeJSON(w, http.StatusOK, m)
}

func (s *Server) handleGetSingleMessage(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	messageID, err := parseIDParam(r, "messageID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid message id")
		return
	}
	guildID, _, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed {
		writeError(w, http.StatusForbidden, "cannot access channel")
		return
	}
	query := `
		SELECT m.id, m.channel_id, m.author_id, m.webhook_id, m.webhook_name, m.content,
		       m.reply_to_id, m.pinned, m.flags, m.interaction_id, m.embeds, m.components, m.edited_at, m.created_at,
		       u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status, u.is_bot,
		       (SELECT id FROM channels t WHERE t.origin_message_id = m.id AND t.type = 11 LIMIT 1) AS thread_id
		FROM messages m
		LEFT JOIN users u ON u.id = m.author_id
		WHERE m.channel_id = $1 AND m.id = $2
	`
	msgs, err := s.queryMessages(r.Context(), query, []any{channelID, messageID}, uid, guildID)
	if err != nil || len(msgs) == 0 {
		writeError(w, http.StatusNotFound, "message not found")
		return
	}
	writeJSON(w, http.StatusOK, msgs[0])
}

// GET /api/v10/oauth2/applications/@me — required by Discord.Net / NadekoBot on startup.
func (s *Server) handleDiscordOAuthAppMe(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	var username, displayName, bio string
	var ownerID *int64
	err := s.db.QueryRow(r.Context(), `
		SELECT username, display_name, bio, bot_owner_id FROM users WHERE id = $1
	`, uid).Scan(&username, &displayName, &bio, &ownerID)
	if err != nil {
		writeError(w, http.StatusNotFound, "application not found")
		return
	}
	name := displayName
	if name == "" {
		name = username
	}
	var ownerObj map[string]any
	if ownerID != nil {
		if owner, err := s.loadPublicUser(r.Context(), *ownerID); err == nil {
			ownerObj = map[string]any{
				"id":            fmt.Sprintf("%d", owner.ID),
				"username":      owner.Username,
				"discriminator": "0",
				"global_name":   owner.DisplayName,
				"avatar":        nil,
				"bot":           false,
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id":                     fmt.Sprintf("%d", uid),
		"name":                   name,
		"icon":                   nil,
		"description":            bio,
		"bot_public":             true,
		"bot_require_code_grant": false,
		"verify_key":             "0000000000000000000000000000000000000000000000000000000000000000",
		"owner":                  ownerObj,
		"flags":                  0,
	})
}

// POST /api/v10/users/@me/channels — Discord-compatible DM creation accepting { recipient_id }.
func (s *Server) handleDiscordCreateDM(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RecipientID  string   `json:"recipient_id"`
		RecipientIDs []string `json:"recipient_ids"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	ids := req.RecipientIDs
	if req.RecipientID != "" {
		ids = append(ids, req.RecipientID)
	}
	if len(ids) == 0 {
		writeError(w, http.StatusBadRequest, "recipient_id required")
		return
	}
	s.createDMWithRecipients(w, r, ids, "")
}
