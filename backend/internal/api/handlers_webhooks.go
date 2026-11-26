package api

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/permissions"
	"github.com/go-chi/chi/v5"
)

func (s *Server) handleListGuildWebhooks(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageWebhooks) {
		writeError(w, http.StatusForbidden, "missing MANAGE_WEBHOOKS permission")
		return
	}

	rows, err := s.db.Query(r.Context(), `
		SELECT id, guild_id, channel_id, creator_id, name, avatar_url, token, created_at
		FROM webhooks WHERE guild_id = $1 ORDER BY created_at DESC
	`, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load webhooks")
		return
	}
	defer rows.Close()

	hooks := make([]models.Webhook, 0)
	for rows.Next() {
		var h models.Webhook
		if err := rows.Scan(&h.ID, &h.GuildID, &h.ChannelID, &h.CreatorID, &h.Name, &h.AvatarURL, &h.Token, &h.CreatedAt); err == nil {
			hooks = append(hooks, h)
		}
	}
	writeJSON(w, http.StatusOK, hooks)
}

func (s *Server) handleCreateWebhook(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	guildID, perms, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || guildID == nil || !permissions.Has(perms, permissions.ManageWebhooks) {
		writeError(w, http.StatusForbidden, "missing MANAGE_WEBHOOKS permission")
		return
	}

	var req struct {
		Name      string `json:"name"`
		AvatarURL string `json:"avatar_url"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		req.Name = "Clamor Hook"
	}

	tokenBytes := make([]byte, 24)
	_, _ = rand.Read(tokenBytes)
	token := hex.EncodeToString(tokenBytes)

	var h models.Webhook
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO webhooks (id, guild_id, channel_id, creator_id, name, avatar_url, token)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id, guild_id, channel_id, creator_id, name, avatar_url, token, created_at
	`, s.ids.Next(), *guildID, channelID, uid, req.Name, req.AvatarURL, token).Scan(
		&h.ID, &h.GuildID, &h.ChannelID, &h.CreatorID, &h.Name, &h.AvatarURL, &h.Token, &h.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create webhook")
		return
	}
	writeJSON(w, http.StatusCreated, h)
}

func (s *Server) handleDeleteWebhook(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	webhookID, err := parseIDParam(r, "webhookID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid webhook id")
		return
	}
	var guildID int64
	if err := s.db.QueryRow(r.Context(), `SELECT guild_id FROM webhooks WHERE id = $1`, webhookID).Scan(&guildID); err != nil {
		writeError(w, http.StatusNotFound, "webhook not found")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageWebhooks) {
		writeError(w, http.StatusForbidden, "missing MANAGE_WEBHOOKS permission")
		return
	}
	_, _ = s.db.Exec(r.Context(), `DELETE FROM webhooks WHERE id = $1`, webhookID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleExecuteWebhook(w http.ResponseWriter, r *http.Request) {
	webhookID, err := parseIDParam(r, "webhookID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid webhook id")
		return
	}
	token := chi.URLParam(r, "token")

	var req struct {
		Content    string            `json:"content"`
		Username   string            `json:"username"`
		Embeds     []models.Embed    `json:"embeds"`
		Components []json.RawMessage `json:"components"`
		Flags      int               `json:"flags"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	// Support Discord interaction followup messages sent to POST /api/v10/webhooks/{appID}/{interactionToken}
	var interactionID, appID, intChannelID int64
	var intGuildID *int64
	if err := s.db.QueryRow(r.Context(), `
		SELECT id, application_id, guild_id, channel_id FROM interactions WHERE application_id = $1 AND token = $2
	`, webhookID, token).Scan(&interactionID, &appID, &intGuildID, &intChannelID); err == nil {
		msg, err := s.insertBotMessage(r, appID, intChannelID, intGuildID, &interactionID, strings.TrimSpace(req.Content), req.Embeds, req.Components, req.Flags)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to send followup message")
			return
		}
		writeJSON(w, http.StatusOK, msg)
		return
	}

	var guildID, channelID int64
	var hookName, avatarURL string
	err = s.db.QueryRow(r.Context(), `
		SELECT guild_id, channel_id, name, avatar_url FROM webhooks WHERE id = $1 AND token = $2
	`, webhookID, token).Scan(&guildID, &channelID, &hookName, &avatarURL)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid webhook token")
		return
	}

	if strings.TrimSpace(req.Content) == "" && len(req.Embeds) == 0 {
		writeError(w, http.StatusBadRequest, "content or embeds required")
		return
	}
	displayName := hookName
	if strings.TrimSpace(req.Username) != "" {
		displayName = strings.TrimSpace(req.Username)
	}
	if req.Embeds == nil {
		req.Embeds = []models.Embed{}
	}
	if req.Components == nil {
		req.Components = []json.RawMessage{}
	}
	embBytes, _ := json.Marshal(req.Embeds)
	compBytes, _ := json.Marshal(req.Components)

	msgID := s.ids.Next()
	var msg models.Message
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO messages (id, channel_id, webhook_id, webhook_name, content, embeds, components)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id, channel_id, webhook_id, webhook_name, content, pinned, created_at
	`, msgID, channelID, webhookID, displayName, strings.TrimSpace(req.Content), embBytes, compBytes).Scan(
		&msg.ID, &msg.ChannelID, &msg.WebhookID, &msg.WebhookName, &msg.Content, &msg.Pinned, &msg.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to send webhook message")
		return
	}

	msg.GuildID = &guildID
	msg.Timestamp = msg.CreatedAt
	msg.Attachments = []models.Attachment{}
	msg.Embeds = req.Embeds
	msg.Components = req.Components
	msg.Reactions = []models.ReactionSummary{}
	msg.Mentions = []models.PublicUser{}
	msg.MentionRoles = []string{}
	msg.Author = &models.PublicUser{
		ID:          webhookID,
		Username:    displayName,
		DisplayName: displayName,
		AvatarURL:   avatarURL,
		Bot:         true,
	}

	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventMessageCreate, msg)
	writeJSON(w, http.StatusCreated, msg)
}
