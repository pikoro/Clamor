package api

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/snowflake"
	"github.com/go-chi/chi/v5"
)

type upsertCommandRequest struct {
	Type                     int16                             `json:"type"`
	Name                     string                            `json:"name"`
	Description              string                            `json:"description"`
	Options                  []models.ApplicationCommandOption `json:"options"`
	DefaultMemberPermissions string                            `json:"default_member_permissions"`
}

func (s *Server) authorizeAppID(r *http.Request) (int64, bool) {
	uid := userIDFromCtx(r.Context())
	appID, err := parseIDParam(r, "appID")
	if err != nil {
		return 0, false
	}
	if uid == appID {
		return appID, true
	}
	// Also allow the bot's owner to manage its commands
	var ownerID *int64
	if err := s.db.QueryRow(r.Context(), `SELECT bot_owner_id FROM users WHERE id = $1 AND is_bot = TRUE`, appID).Scan(&ownerID); err == nil && ownerID != nil && *ownerID == uid {
		return appID, true
	}
	return 0, false
}

func (s *Server) handleListApplicationCommands(w http.ResponseWriter, r *http.Request) {
	appID, ok := s.authorizeAppID(r)
	if !ok {
		writeError(w, http.StatusForbidden, "unauthorized application")
		return
	}

	var guildID *int64
	if gStr := chi.URLParam(r, "guildID"); gStr != "" {
		if gid, err := snowflake.Parse(gStr); err == nil {
			guildID = &gid
		}
	}

	var query string
	var args []any
	if guildID != nil {
		query = `SELECT id, application_id, guild_id, type, name, description, options, default_member_permissions, created_at
		         FROM application_commands WHERE application_id = $1 AND guild_id = $2 ORDER BY name ASC`
		args = []any{appID, *guildID}
	} else {
		query = `SELECT id, application_id, guild_id, type, name, description, options, default_member_permissions, created_at
		         FROM application_commands WHERE application_id = $1 AND guild_id IS NULL ORDER BY name ASC`
		args = []any{appID}
	}

	rows, err := s.db.Query(r.Context(), query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load commands")
		return
	}
	defer rows.Close()

	cmds := make([]models.ApplicationCommand, 0)
	for rows.Next() {
		var c models.ApplicationCommand
		var optBytes []byte
		if err := rows.Scan(&c.ID, &c.ApplicationID, &c.GuildID, &c.Type, &c.Name, &c.Description, &optBytes, &c.DefaultMemberPermissions, &c.CreatedAt); err == nil {
			_ = json.Unmarshal(optBytes, &c.Options)
			cmds = append(cmds, c)
		}
	}
	writeJSON(w, http.StatusOK, cmds)
}

func (s *Server) handleCreateApplicationCommand(w http.ResponseWriter, r *http.Request) {
	appID, ok := s.authorizeAppID(r)
	if !ok {
		writeError(w, http.StatusForbidden, "unauthorized application")
		return
	}

	var guildID *int64
	if gStr := chi.URLParam(r, "guildID"); gStr != "" {
		if gid, err := snowflake.Parse(gStr); err == nil {
			guildID = &gid
		}
	}

	var req upsertCommandRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	cmd, err := s.upsertCommand(r, appID, guildID, req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, cmd)
}

// PUT /api/v10/applications/{appID}/commands (and guild variant) — bulk overwrite commands (standard discord.js / discord.py registration flow).
func (s *Server) handleBulkOverwriteCommands(w http.ResponseWriter, r *http.Request) {
	appID, ok := s.authorizeAppID(r)
	if !ok {
		writeError(w, http.StatusForbidden, "unauthorized application")
		return
	}

	var guildID *int64
	if gStr := chi.URLParam(r, "guildID"); gStr != "" {
		if gid, err := snowflake.Parse(gStr); err == nil {
			guildID = &gid
		}
	}

	var reqs []upsertCommandRequest
	if err := decodeJSON(r, &reqs); err != nil {
		writeError(w, http.StatusBadRequest, "expected JSON array of commands")
		return
	}

	if guildID != nil {
		_, _ = s.db.Exec(r.Context(), `DELETE FROM application_commands WHERE application_id = $1 AND guild_id = $2`, appID, *guildID)
	} else {
		_, _ = s.db.Exec(r.Context(), `DELETE FROM application_commands WHERE application_id = $1 AND guild_id IS NULL`, appID)
	}

	out := make([]models.ApplicationCommand, 0, len(reqs))
	for _, req := range reqs {
		if cmd, err := s.upsertCommand(r, appID, guildID, req); err == nil {
			out = append(out, *cmd)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleDeleteApplicationCommand(w http.ResponseWriter, r *http.Request) {
	appID, ok := s.authorizeAppID(r)
	if !ok {
		writeError(w, http.StatusForbidden, "unauthorized application")
		return
	}
	cmdID, err := parseIDParam(r, "cmdID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid command id")
		return
	}
	_, _ = s.db.Exec(r.Context(), `DELETE FROM application_commands WHERE id = $1 AND application_id = $2`, cmdID, appID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) upsertCommand(r *http.Request, appID int64, guildID *int64, req upsertCommandRequest) (*models.ApplicationCommand, error) {
	name := strings.ToLower(strings.TrimSpace(req.Name))
	if name == "" || len(name) > 32 {
		return nil, fmt.Errorf("command name must be 1-32 characters")
	}
	cmdType := req.Type
	if cmdType == 0 {
		cmdType = 1
	}
	if req.Options == nil {
		req.Options = []models.ApplicationCommandOption{}
	}
	optBytes, _ := json.Marshal(req.Options)

	// Delete existing command with same (app, guild, name) to upsert cleanly
	if guildID != nil {
		_, _ = s.db.Exec(r.Context(), `DELETE FROM application_commands WHERE application_id = $1 AND guild_id = $2 AND LOWER(name) = $3`, appID, *guildID, name)
	} else {
		_, _ = s.db.Exec(r.Context(), `DELETE FROM application_commands WHERE application_id = $1 AND guild_id IS NULL AND LOWER(name) = $2`, appID, name)
	}

	var cmd models.ApplicationCommand
	err := s.db.QueryRow(r.Context(), `
		INSERT INTO application_commands (id, application_id, guild_id, type, name, description, options, default_member_permissions)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, application_id, guild_id, type, name, description, default_member_permissions, created_at
	`, s.ids.Next(), appID, guildID, cmdType, name, req.Description, optBytes, req.DefaultMemberPermissions).Scan(
		&cmd.ID, &cmd.ApplicationID, &cmd.GuildID, &cmd.Type, &cmd.Name, &cmd.Description, &cmd.DefaultMemberPermissions, &cmd.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	cmd.Options = req.Options
	return &cmd, nil
}

// GET /api/v1/guilds/{guildID}/commands — returns all slash commands available to members of this guild (for `/` autocomplete).
func (s *Server) handleListGuildAvailableCommands(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	_, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember {
		writeError(w, http.StatusForbidden, "not a member")
		return
	}

	rows, err := s.db.Query(r.Context(), `
		SELECT c.id, c.application_id, c.guild_id, c.type, c.name, c.description, c.options, c.default_member_permissions, c.created_at,
		       u.display_name, u.avatar_url
		FROM application_commands c
		JOIN guild_members gm ON gm.guild_id = $1 AND gm.user_id = c.application_id
		JOIN users u ON u.id = c.application_id
		WHERE c.guild_id = $1 OR c.guild_id IS NULL
		ORDER BY c.name ASC
	`, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load guild commands")
		return
	}
	defer rows.Close()

	cmds := make([]models.ApplicationCommand, 0)
	for rows.Next() {
		var c models.ApplicationCommand
		var optBytes []byte
		if err := rows.Scan(
			&c.ID, &c.ApplicationID, &c.GuildID, &c.Type, &c.Name, &c.Description, &optBytes,
			&c.DefaultMemberPermissions, &c.CreatedAt, &c.BotName, &c.BotAvatar,
		); err == nil {
			_ = json.Unmarshal(optBytes, &c.Options)
			cmds = append(cmds, c)
		}
	}
	writeJSON(w, http.StatusOK, cmds)
}

// POST /api/v1/interactions — invoked by Clamor clients when a user runs a /slash command or clicks a message button/select.
func (s *Server) handleTriggerInteraction(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	var req struct {
		Type          int16           `json:"type"` // 2 = APPLICATION_COMMAND, 3 = MESSAGE_COMPONENT
		ApplicationID string          `json:"application_id"`
		ChannelID     string          `json:"channel_id"`
		GuildID       *string         `json:"guild_id"`
		MessageID     *string         `json:"message_id"`
		Data          json.RawMessage `json:"data"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid interaction payload")
		return
	}
	appID, err := snowflake.Parse(req.ApplicationID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid application_id")
		return
	}
	channelID, err := snowflake.Parse(req.ChannelID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel_id")
		return
	}
	guildID, _, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed {
		writeError(w, http.StatusForbidden, "cannot access channel")
		return
	}

	// Verify application_id is a valid bot account and (for guild channels) a member of that guild.
	var isBot bool
	if err := s.db.QueryRow(r.Context(), `SELECT is_bot FROM users WHERE id = $1`, appID).Scan(&isBot); err != nil || !isBot {
		writeError(w, http.StatusBadRequest, "invalid bot application_id")
		return
	}
	if guildID != nil {
		var botInGuild bool
		_ = s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM guild_members WHERE guild_id = $1 AND user_id = $2)`, *guildID, appID).Scan(&botInGuild)
		if !botInGuild {
			writeError(w, http.StatusForbidden, "bot is not a member of this server")
			return
		}
	}

	var msgID *int64
	if req.MessageID != nil && *req.MessageID != "" {
		if mid, err := snowflake.Parse(*req.MessageID); err == nil {
			msgID = &mid
		}
	}
	if len(req.Data) == 0 {
		req.Data = json.RawMessage(`{}`)
	}

	interactionID := s.ids.Next()
	tokBytes := make([]byte, 32)
	_, _ = rand.Read(tokBytes)
	token := hex.EncodeToString(tokBytes)
	expiresAt := time.Now().Add(15 * time.Minute)

	_, err = s.db.Exec(r.Context(), `
		INSERT INTO interactions (id, token, application_id, guild_id, channel_id, user_id, message_id, type, data, expires_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
	`, interactionID, token, appID, guildID, channelID, uid, msgID, req.Type, req.Data, expiresAt)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to record interaction")
		return
	}

	invoker, _ := s.loadPublicUser(r.Context(), uid)
	payload := map[string]any{
		"id":             fmt.Sprintf("%d", interactionID),
		"application_id": fmt.Sprintf("%d", appID),
		"type":           req.Type,
		"token":          token,
		"version":        1,
		"channel_id":     fmt.Sprintf("%d", channelID),
		"data":           json.RawMessage(req.Data),
		"user":           invoker,
	}
	if guildID != nil {
		payload["guild_id"] = fmt.Sprintf("%d", *guildID)
		payload["member"] = map[string]any{
			"user":  invoker,
			"roles": []string{},
		}
	}
	if msgID != nil {
		payload["message"] = map[string]any{
			"id":         fmt.Sprintf("%d", *msgID),
			"channel_id": fmt.Sprintf("%d", channelID),
		}
	}

	// Dispatch INTERACTION_CREATE directly to the bot over the Gateway!
	s.hub.PublishUserEvent(r.Context(), appID, gateway.EventInteractionCreate, payload)

	writeJSON(w, http.StatusAccepted, map[string]any{
		"id": fmt.Sprintf("%d", interactionID),
	})
}

// POST /api/v10/interactions/{interactionID}/{token}/callback — Discord bot responds to an interaction.
func (s *Server) handleInteractionCallback(w http.ResponseWriter, r *http.Request) {
	interactionID, err := parseIDParam(r, "interactionID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid interaction id")
		return
	}
	token := chi.URLParam(r, "token")

	var appID, channelID int64
	var guildID, origMsgID *int64
	var expiresAt time.Time
	err = s.db.QueryRow(r.Context(), `
		SELECT application_id, guild_id, channel_id, message_id, expires_at
		FROM interactions WHERE id = $1 AND token = $2
	`, interactionID, token).Scan(&appID, &guildID, &channelID, &origMsgID, &expiresAt)
	if err != nil || time.Now().After(expiresAt) {
		writeError(w, http.StatusUnauthorized, "invalid or expired interaction token")
		return
	}

	var req struct {
		Type int `json:"type"` // 1=PONG, 4=CHANNEL_MESSAGE_WITH_SOURCE, 5=DEFERRED, 6=DEFERRED_UPDATE, 7=UPDATE_MESSAGE
		Data struct {
			Content    string            `json:"content"`
			Embeds     []models.Embed    `json:"embeds"`
			Components []json.RawMessage `json:"components"`
			Flags      int               `json:"flags"`
		} `json:"data"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid callback body")
		return
	}

	switch req.Type {
	case 1: // PONG
		writeJSON(w, http.StatusOK, map[string]int{"type": 1})
		return
	case 5, 6: // DEFERRED
		_, _ = s.db.Exec(r.Context(), `UPDATE interactions SET responded = TRUE WHERE id = $1`, interactionID)
		w.WriteHeader(http.StatusNoContent)
		return
	case 7: // UPDATE_MESSAGE
		if origMsgID != nil {
			s.updateBotInteractionMessage(r, *origMsgID, channelID, guildID, appID, req.Data.Content, req.Data.Embeds, req.Data.Components)
		}
		_, _ = s.db.Exec(r.Context(), `UPDATE interactions SET responded = TRUE WHERE id = $1`, interactionID)
		w.WriteHeader(http.StatusNoContent)
		return
	default: // 4 = CHANNEL_MESSAGE_WITH_SOURCE
		msg, err := s.insertBotMessage(r, appID, channelID, guildID, &interactionID, req.Data.Content, req.Data.Embeds, req.Data.Components, req.Data.Flags)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to create interaction response")
			return
		}
		_, _ = s.db.Exec(r.Context(), `UPDATE interactions SET responded = TRUE, response_message_id = $1 WHERE id = $2`, msg.ID, interactionID)
		w.WriteHeader(http.StatusNoContent)
	}
}

// PATCH /api/v10/webhooks/{appID}/{token}/messages/@original — edit deferred or original interaction reply.
func (s *Server) handleEditOriginalInteractionResponse(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	var interactionID, appID, channelID int64
	var guildID, respMsgID *int64
	err := s.db.QueryRow(r.Context(), `
		SELECT id, application_id, guild_id, channel_id, response_message_id
		FROM interactions WHERE token = $1
	`, token).Scan(&interactionID, &appID, &guildID, &channelID, &respMsgID)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid interaction token")
		return
	}

	var req struct {
		Content    string            `json:"content"`
		Embeds     []models.Embed    `json:"embeds"`
		Components []json.RawMessage `json:"components"`
		Flags      int               `json:"flags"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	if respMsgID == nil {
		msg, err := s.insertBotMessage(r, appID, channelID, guildID, &interactionID, req.Content, req.Embeds, req.Components, req.Flags)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to create deferred response")
			return
		}
		_, _ = s.db.Exec(r.Context(), `UPDATE interactions SET response_message_id = $1 WHERE id = $2`, msg.ID, interactionID)
		writeJSON(w, http.StatusOK, msg)
		return
	}

	msg := s.updateBotInteractionMessage(r, *respMsgID, channelID, guildID, appID, req.Content, req.Embeds, req.Components)
	writeJSON(w, http.StatusOK, msg)
}

func (s *Server) insertBotMessage(
	r *http.Request,
	botID, channelID int64,
	guildID, interactionID *int64,
	content string,
	embeds []models.Embed,
	components []json.RawMessage,
	flags int,
) (*models.Message, error) {
	if embeds == nil {
		embeds = []models.Embed{}
	}
	if components == nil {
		components = []json.RawMessage{}
	}
	embBytes, _ := json.Marshal(embeds)
	compBytes, _ := json.Marshal(components)

	msgID := s.ids.Next()
	var msg models.Message
	err := s.db.QueryRow(r.Context(), `
		INSERT INTO messages (id, channel_id, author_id, content, embeds, components, interaction_id, flags)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, channel_id, author_id, content, pinned, flags, interaction_id, created_at
	`, msgID, channelID, botID, content, embBytes, compBytes, interactionID, flags).Scan(
		&msg.ID, &msg.ChannelID, &msg.AuthorID, &msg.Content, &msg.Pinned, &msg.Flags, &msg.InteractionID, &msg.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	_, _ = s.db.Exec(r.Context(), `UPDATE channels SET last_message_id = $1, updated_at = NOW() WHERE id = $2`, msgID, channelID)

	author, _ := s.loadPublicUser(r.Context(), botID)
	msg.GuildID = guildID
	msg.Author = &author
	msg.Timestamp = msg.CreatedAt
	msg.Attachments = []models.Attachment{}
	msg.Embeds = embeds
	msg.Components = components
	msg.Reactions = []models.ReactionSummary{}
	msg.Mentions = []models.PublicUser{}
	msg.MentionRoles = []string{}

	if guildID != nil {
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventMessageCreate, msg)
	}
	return &msg, nil
}

func (s *Server) updateBotInteractionMessage(
	r *http.Request,
	msgID, channelID int64,
	guildID *int64,
	botID int64,
	content string,
	embeds []models.Embed,
	components []json.RawMessage,
) *models.Message {
	if embeds == nil {
		embeds = []models.Embed{}
	}
	if components == nil {
		components = []json.RawMessage{}
	}
	embBytes, _ := json.Marshal(embeds)
	compBytes, _ := json.Marshal(components)

	var msg models.Message
	_ = s.db.QueryRow(r.Context(), `
		UPDATE messages SET content = $1, embeds = $2, components = $3, edited_at = NOW()
		WHERE id = $4 AND channel_id = $5
		RETURNING id, channel_id, author_id, content, pinned, edited_at, created_at
	`, content, embBytes, compBytes, msgID, channelID).Scan(
		&msg.ID, &msg.ChannelID, &msg.AuthorID, &msg.Content, &msg.Pinned, &msg.EditedAt, &msg.CreatedAt,
	)
	author, _ := s.loadPublicUser(r.Context(), botID)
	msg.GuildID = guildID
	msg.Author = &author
	msg.Timestamp = msg.CreatedAt
	msg.EditedTimestamp = msg.EditedAt
	msg.Embeds = embeds
	msg.Components = components
	msg.Attachments = []models.Attachment{}
	msg.Reactions = []models.ReactionSummary{}
	msg.Mentions = []models.PublicUser{}
	msg.MentionRoles = []string{}

	if guildID != nil {
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventMessageUpdate, msg)
	}
	return &msg
}
