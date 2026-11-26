package api

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/permissions"
	"github.com/clamor-chat/clamor/internal/snowflake"
)

func (s *Server) handleListGuildChannels(w http.ResponseWriter, r *http.Request) {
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
	channels, err := s.loadGuildChannels(r.Context(), guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load channels")
		return
	}
	// Filter out channels where the user is denied VIEW_CHANNEL via overwrites.
	visible := make([]models.Channel, 0, len(channels))
	for _, ch := range channels {
		if ch.Type == models.ChannelTypeCategory {
			visible = append(visible, ch)
			continue
		}
		if _, _, _, allowed, err := s.channelAccess(r.Context(), ch.ID, uid); err == nil && allowed {
			visible = append(visible, ch)
		}
	}
	writeJSON(w, http.StatusOK, visible)
}

func (s *Server) handleCreateChannel(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageChannels) {
		writeError(w, http.StatusForbidden, "missing MANAGE_CHANNELS permission")
		return
	}

	var req struct {
		Name     string  `json:"name"`
		Topic    string  `json:"topic"`
		Type     int16   `json:"type"`
		ParentID *string `json:"parent_id"`
		NSFW     bool    `json:"nsfw"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len(req.Name) > 100 {
		writeError(w, http.StatusBadRequest, "channel name must be 1-100 characters")
		return
	}
	if req.Type == models.ChannelTypeText || req.Type == models.ChannelTypeAnnouncement {
		req.Name = strings.ToLower(strings.ReplaceAll(req.Name, " ", "-"))
	}

	var parentID *int64
	if req.ParentID != nil && *req.ParentID != "" {
		if pid, err := snowflake.Parse(*req.ParentID); err == nil {
			parentID = &pid
		}
	}

	var maxPos int
	_ = s.db.QueryRow(r.Context(), `SELECT COALESCE(MAX(position), 0) FROM channels WHERE guild_id = $1`, guildID).Scan(&maxPos)

	var ch models.Channel
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO channels (id, guild_id, parent_id, type, name, topic, position, nsfw)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, guild_id, parent_id, owner_id, type, name, topic, position, nsfw,
		          rate_limit_per_user, bitrate, user_limit, last_message_id, origin_message_id, created_at
	`, s.ids.Next(), guildID, parentID, req.Type, req.Name, req.Topic, maxPos+1, req.NSFW).Scan(
		&ch.ID, &ch.GuildID, &ch.ParentID, &ch.OwnerID, &ch.Type, &ch.Name, &ch.Topic,
		&ch.Position, &ch.NSFW, &ch.RateLimitPerUser, &ch.Bitrate, &ch.UserLimit,
		&ch.LastMessageID, &ch.OriginMessageID, &ch.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create channel")
		return
	}

	s.recordAuditLog(r.Context(), guildID, uid, "CHANNEL_CREATE", &ch.ID, "channel", "", map[string]any{"name": ch.Name, "type": ch.Type})
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventChannelCreate, ch)
	writeJSON(w, http.StatusCreated, ch)
}

func (s *Server) handleUpdateChannel(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}

	guildID, perms, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || guildID == nil || !permissions.Has(perms, permissions.ManageChannels) {
		writeError(w, http.StatusForbidden, "missing MANAGE_CHANNELS permission")
		return
	}

	var ch models.Channel
	err = s.db.QueryRow(r.Context(), `
		SELECT id, guild_id, parent_id, owner_id, type, name, topic, position, nsfw,
		       rate_limit_per_user, bitrate, user_limit, last_message_id, origin_message_id, created_at
		FROM channels WHERE id = $1
	`, channelID).Scan(
		&ch.ID, &ch.GuildID, &ch.ParentID, &ch.OwnerID, &ch.Type, &ch.Name, &ch.Topic,
		&ch.Position, &ch.NSFW, &ch.RateLimitPerUser, &ch.Bitrate, &ch.UserLimit,
		&ch.LastMessageID, &ch.OriginMessageID, &ch.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusNotFound, "channel not found")
		return
	}

	var req struct {
		Name             *string `json:"name"`
		Topic            *string `json:"topic"`
		Position         *int    `json:"position"`
		NSFW             *bool   `json:"nsfw"`
		RateLimitPerUser *int    `json:"rate_limit_per_user"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		ch.Name = strings.TrimSpace(*req.Name)
	}
	if req.Topic != nil {
		ch.Topic = *req.Topic
	}
	if req.Position != nil {
		ch.Position = *req.Position
	}
	if req.NSFW != nil {
		ch.NSFW = *req.NSFW
	}
	if req.RateLimitPerUser != nil {
		ch.RateLimitPerUser = *req.RateLimitPerUser
	}

	_, err = s.db.Exec(r.Context(), `
		UPDATE channels SET name = $1, topic = $2, position = $3, nsfw = $4, rate_limit_per_user = $5, updated_at = NOW()
		WHERE id = $6
	`, ch.Name, ch.Topic, ch.Position, ch.NSFW, ch.RateLimitPerUser, channelID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update channel")
		return
	}

	s.recordAuditLog(r.Context(), *guildID, uid, "CHANNEL_UPDATE", &ch.ID, "channel", "", map[string]any{"name": ch.Name})
	s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventChannelUpdate, ch)
	writeJSON(w, http.StatusOK, ch)
}

func (s *Server) handleDeleteChannel(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	guildID, perms, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || guildID == nil || !permissions.Has(perms, permissions.ManageChannels) {
		writeError(w, http.StatusForbidden, "missing MANAGE_CHANNELS permission")
		return
	}

	_, err = s.db.Exec(r.Context(), `DELETE FROM channels WHERE id = $1`, channelID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete channel")
		return
	}

	s.recordAuditLog(r.Context(), *guildID, uid, "CHANNEL_DELETE", &channelID, "channel", "", nil)
	s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventChannelDelete, map[string]string{
		"id":       fmt.Sprintf("%d", channelID),
		"guild_id": fmt.Sprintf("%d", *guildID),
	})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleUpsertOverwrite(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	targetID, err := parseIDParam(r, "targetID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid target id")
		return
	}
	guildID, perms, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || guildID == nil || !permissions.Has(perms, permissions.ManageRoles) {
		writeError(w, http.StatusForbidden, "missing MANAGE_ROLES permission")
		return
	}

	var req struct {
		TargetType int16  `json:"target_type"`
		Allow      string `json:"allow"`
		Deny       string `json:"deny"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	allow, _ := strconv.ParseInt(req.Allow, 10, 64)
	deny, _ := strconv.ParseInt(req.Deny, 10, 64)

	_, err = s.db.Exec(r.Context(), `
		INSERT INTO channel_overwrites (channel_id, target_id, target_type, allow, deny)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (channel_id, target_id) DO UPDATE SET allow = EXCLUDED.allow, deny = EXCLUDED.deny
	`, channelID, targetID, req.TargetType, allow, deny)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save overwrite")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleDeleteOverwrite(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	targetID, err := parseIDParam(r, "targetID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid target id")
		return
	}
	guildID, perms, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || guildID == nil || !permissions.Has(perms, permissions.ManageRoles) {
		writeError(w, http.StatusForbidden, "missing MANAGE_ROLES permission")
		return
	}
	_, _ = s.db.Exec(r.Context(), `DELETE FROM channel_overwrites WHERE channel_id = $1 AND target_id = $2`, channelID, targetID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleTyping(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	guildID, _, recipients, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed {
		writeError(w, http.StatusForbidden, "cannot access channel")
		return
	}

	user, _ := s.loadPublicUser(r.Context(), uid)
	payload := map[string]any{
		"channel_id": fmt.Sprintf("%d", channelID),
		"user_id":    fmt.Sprintf("%d", uid),
		"username":   user.DisplayName,
		"timestamp":  time.Now().Unix(),
	}
	if guildID != nil {
		payload["guild_id"] = fmt.Sprintf("%d", *guildID)
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventTypingStart, payload)
	} else {
		s.hub.PublishChannelUsersEvent(r.Context(), recipients, gateway.EventTypingStart, payload)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAckChannel(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	if _, _, _, allowed, err := s.channelAccess(r.Context(), channelID, uid); err != nil || !allowed {
		writeError(w, http.StatusForbidden, "cannot access channel")
		return
	}
	var req struct {
		MessageID string `json:"message_id"`
	}
	_ = decodeJSON(r, &req)
	msgID, _ := snowflake.Parse(req.MessageID)
	if msgID == 0 {
		_ = s.db.QueryRow(r.Context(), `SELECT COALESCE(last_message_id, 0) FROM channels WHERE id = $1`, channelID).Scan(&msgID)
	}

	_, err = s.db.Exec(r.Context(), `
		INSERT INTO read_states (user_id, channel_id, last_read_message_id, mention_count, updated_at)
		VALUES ($1, $2, $3, 0, NOW())
		ON CONFLICT (user_id, channel_id) DO UPDATE
		SET last_read_message_id = GREATEST(read_states.last_read_message_id, EXCLUDED.last_read_message_id),
		    mention_count = 0,
		    updated_at = NOW()
	`, uid, channelID, msgID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to ack channel")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleCreateThread(w http.ResponseWriter, r *http.Request) {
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
	guildID, perms, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || guildID == nil || !permissions.Has(perms, permissions.CreatePublicThreads) {
		writeError(w, http.StatusForbidden, "missing CREATE_PUBLIC_THREADS permission")
		return
	}

	var req struct {
		Name string `json:"name"`
	}
	_ = decodeJSON(r, &req)
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		req.Name = "Thread"
	}

	// Return existing thread for this message if one already exists.
	var existing models.Channel
	err = s.db.QueryRow(r.Context(), `
		SELECT id, guild_id, parent_id, owner_id, type, name, topic, position, nsfw,
		       rate_limit_per_user, bitrate, user_limit, last_message_id, origin_message_id, created_at
		FROM channels WHERE origin_message_id = $1 AND type = 11
	`, messageID).Scan(
		&existing.ID, &existing.GuildID, &existing.ParentID, &existing.OwnerID, &existing.Type, &existing.Name,
		&existing.Topic, &existing.Position, &existing.NSFW, &existing.RateLimitPerUser, &existing.Bitrate,
		&existing.UserLimit, &existing.LastMessageID, &existing.OriginMessageID, &existing.CreatedAt,
	)
	if err == nil {
		writeJSON(w, http.StatusOK, existing)
		return
	}

	var thread models.Channel
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO channels (id, guild_id, parent_id, owner_id, type, name, origin_message_id)
		VALUES ($1, $2, $3, $4, 11, $5, $6)
		RETURNING id, guild_id, parent_id, owner_id, type, name, topic, position, nsfw,
		          rate_limit_per_user, bitrate, user_limit, last_message_id, origin_message_id, created_at
	`, s.ids.Next(), *guildID, channelID, uid, req.Name, messageID).Scan(
		&thread.ID, &thread.GuildID, &thread.ParentID, &thread.OwnerID, &thread.Type, &thread.Name,
		&thread.Topic, &thread.Position, &thread.NSFW, &thread.RateLimitPerUser, &thread.Bitrate,
		&thread.UserLimit, &thread.LastMessageID, &thread.OriginMessageID, &thread.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create thread")
		return
	}

	s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventChannelCreate, thread)
	writeJSON(w, http.StatusCreated, thread)
}

func (s *Server) handleListThreads(w http.ResponseWriter, r *http.Request) {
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

	rows, err := s.db.Query(r.Context(), `
		SELECT id, guild_id, parent_id, owner_id, type, name, topic, position, nsfw,
		       rate_limit_per_user, bitrate, user_limit, last_message_id, origin_message_id, created_at
		FROM channels WHERE parent_id = $1 AND type = 11
		ORDER BY id DESC
	`, channelID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load threads")
		return
	}
	defer rows.Close()

	threads := make([]models.Channel, 0)
	for rows.Next() {
		var t models.Channel
		if err := rows.Scan(
			&t.ID, &t.GuildID, &t.ParentID, &t.OwnerID, &t.Type, &t.Name, &t.Topic,
			&t.Position, &t.NSFW, &t.RateLimitPerUser, &t.Bitrate, &t.UserLimit,
			&t.LastMessageID, &t.OriginMessageID, &t.CreatedAt,
		); err == nil {
			threads = append(threads, t)
		}
	}
	writeJSON(w, http.StatusOK, threads)
}
