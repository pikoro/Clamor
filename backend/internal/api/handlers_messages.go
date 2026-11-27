package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/permissions"
	"github.com/clamor-chat/clamor/internal/snowflake"
	"github.com/go-chi/chi/v5"
)

func (s *Server) handleListMessages(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	guildID, perms, _, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || !permissions.Has(perms, permissions.ReadMessageHistory) {
		writeError(w, http.StatusForbidden, "cannot read message history")
		return
	}

	limit := 50
	if l := r.URL.Query().Get("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 100 {
			limit = parsed
		}
	}

	beforeStr := r.URL.Query().Get("before")
	afterStr := r.URL.Query().Get("after")

	const selectCols = `
		SELECT m.id, m.channel_id, m.author_id, m.webhook_id, m.webhook_name, m.content,
		       m.reply_to_id, m.pinned, m.flags, m.interaction_id, m.embeds, m.components, m.edited_at, m.created_at,
		       u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status, u.is_bot,
		       (SELECT id FROM channels t WHERE t.origin_message_id = m.id AND t.type = 11 LIMIT 1) AS thread_id
		FROM messages m
		LEFT JOIN users u ON u.id = m.author_id`

	var query string
	var args []any
	if beforeStr != "" {
		beforeID, err := snowflake.Parse(beforeStr)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid before cursor")
			return
		}
		query = selectCols + ` WHERE m.channel_id = $1 AND m.id < $2 ORDER BY m.id DESC LIMIT $3`
		args = []any{channelID, beforeID, limit}
	} else if afterStr != "" {
		afterID, err := snowflake.Parse(afterStr)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid after cursor")
			return
		}
		query = selectCols + ` WHERE m.channel_id = $1 AND m.id > $2 ORDER BY m.id ASC LIMIT $3`
		args = []any{channelID, afterID, limit}
	} else {
		query = selectCols + ` WHERE m.channel_id = $1 ORDER BY m.id DESC LIMIT $2`
		args = []any{channelID, limit}
	}

	msgs, err := s.queryMessages(r.Context(), query, args, uid, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load messages")
		return
	}

	if afterStr == "" {
		for i, j := 0, len(msgs)-1; i < j; i, j = i+1, j-1 {
			msgs[i], msgs[j] = msgs[j], msgs[i]
		}
	}

	writeJSON(w, http.StatusOK, msgs)
}

type createMessageAttachment struct {
	Filename    string `json:"filename"`
	ContentType string `json:"content_type"`
	Size        int64  `json:"size"`
	URL         string `json:"url"`
	ObjectKey   string `json:"object_key"`
	Width       int    `json:"width"`
	Height      int    `json:"height"`
}

type createMessagePayload struct {
	Content          string                    `json:"content"`
	ReplyToID        *string                   `json:"reply_to_id"`
	MessageReference *models.MessageReference  `json:"message_reference"`
	Attachments      []createMessageAttachment `json:"attachments"`
	Embeds           []models.Embed            `json:"embeds"`
	Components       []json.RawMessage         `json:"components"`
	Flags            int                       `json:"flags"`
}

func (s *Server) handleCreateMessage(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
		return
	}
	guildID, perms, recipients, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || !permissions.Has(perms, permissions.SendMessages) {
		writeError(w, http.StatusForbidden, "missing SEND_MESSAGES permission")
		return
	}

	var req createMessagePayload
	ct := r.Header.Get("Content-Type")
	if strings.HasPrefix(strings.ToLower(ct), "multipart/form-data") {
		if err := r.ParseMultipartForm(maxUploadSize); err != nil {
			writeError(w, http.StatusBadRequest, "invalid multipart payload")
			return
		}
		if pj := r.FormValue("payload_json"); pj != "" {
			_ = json.Unmarshal([]byte(pj), &req)
		}
		if req.Content == "" {
			req.Content = r.FormValue("content")
		}
		// Discord v10 multipart payload_json includes placeholder attachments (e.g. {"id":0,"filename":"x.png"})
		// with no URL; keep only pre-uploaded Clamor URLs and populate actual uploads from MultipartForm.File.
		preUploaded := req.Attachments[:0]
		for _, a := range req.Attachments {
			if a.URL != "" {
				preUploaded = append(preUploaded, a)
			}
		}
		req.Attachments = preUploaded

		// Upload any files attached under files[n] or file (Discord multipart format)
		if s.storage != nil && r.MultipartForm != nil && len(r.MultipartForm.File) > 0 {
			if !permissions.Has(perms, permissions.AttachFiles) {
				writeError(w, http.StatusForbidden, "missing ATTACH_FILES permission")
				return
			}
			fieldNames := make([]string, 0, len(r.MultipartForm.File))
			for k := range r.MultipartForm.File {
				fieldNames = append(fieldNames, k)
			}
			sort.Strings(fieldNames)

			uploadedByName := make(map[string]string)
			for _, fieldName := range fieldNames {
				for _, fh := range r.MultipartForm.File[fieldName] {
					f, err := fh.Open()
					if err != nil {
						continue
					}
					sniffBuf := make([]byte, 512)
					n, _ := io.ReadFull(f, sniffBuf)
					sniffed := http.DetectContentType(sniffBuf[:n])
					ext := strings.ToLower(filepath.Ext(fh.Filename))
					fCT := sniffed
					if fCT == "" || fCT == "application/octet-stream" {
						if hdrCT := fh.Header.Get("Content-Type"); hdrCT != "" && hdrCT != "application/octet-stream" {
							fCT = hdrCT
						} else if extCT := mime.TypeByExtension(ext); extCT != "" {
							fCT = extCT
						} else {
							fCT = "application/octet-stream"
						}
					}
					// Prevent active HTML/SVG XSS execution on uploaded bot attachments
					lowerCT := strings.ToLower(fCT)
					if strings.HasPrefix(lowerCT, "text/html") || strings.Contains(lowerCT, "svg") || strings.Contains(lowerCT, "javascript") {
						fCT = "application/octet-stream"
					}

					objKey := fmt.Sprintf("uploads/%d%s", s.ids.Next(), ext)
					reader := io.MultiReader(bytes.NewReader(sniffBuf[:n]), f)
					uploadedURL, err := s.storage.Upload(r.Context(), objKey, reader, fh.Size, fCT)
					_ = f.Close()
					if err == nil {
						req.Attachments = append(req.Attachments, createMessageAttachment{
							Filename:    fh.Filename,
							ContentType: fCT,
							Size:        fh.Size,
							URL:         uploadedURL,
							ObjectKey:   objKey,
						})
						uploadedByName[fh.Filename] = uploadedURL
					}
				}
			}

			// Resolve Discord "attachment://<filename>" references inside embeds to uploaded URLs
			if len(uploadedByName) > 0 && len(req.Embeds) > 0 {
				resolveAtt := func(u string) string {
					if strings.HasPrefix(u, "attachment://") {
						name := strings.TrimPrefix(u, "attachment://")
						if resolved, ok := uploadedByName[name]; ok {
							return resolved
						}
					}
					return u
				}
				for i := range req.Embeds {
					if req.Embeds[i].Image != nil {
						req.Embeds[i].Image.URL = resolveAtt(req.Embeds[i].Image.URL)
					}
					if req.Embeds[i].Thumbnail != nil {
						req.Embeds[i].Thumbnail.URL = resolveAtt(req.Embeds[i].Thumbnail.URL)
					}
					if req.Embeds[i].Author != nil {
						req.Embeds[i].Author.IconURL = resolveAtt(req.Embeds[i].Author.IconURL)
					}
					if req.Embeds[i].Footer != nil {
						req.Embeds[i].Footer.IconURL = resolveAtt(req.Embeds[i].Footer.IconURL)
					}
				}
			}
		}
	} else {
		if err := decodeJSON(r, &req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid request body")
			return
		}
	}

	req.Content = strings.TrimSpace(req.Content)
	if req.Content == "" && len(req.Attachments) == 0 && len(req.Embeds) == 0 && len(req.Components) == 0 {
		writeError(w, http.StatusBadRequest, "message content, embed, component, or attachment is required")
		return
	}
	if len(req.Content) > 4000 {
		writeError(w, http.StatusBadRequest, "message exceeds 4000 character limit")
		return
	}

	// Enforce ATTACH_FILES permission and validate attachment URLs belong to this Clamor instance.
	if len(req.Attachments) > 0 {
		if !permissions.Has(perms, permissions.AttachFiles) {
			writeError(w, http.StatusForbidden, "missing ATTACH_FILES permission")
			return
		}
		validPrefix := s.cfg.S3PublicURL
		for _, a := range req.Attachments {
			if !strings.HasPrefix(a.URL, "/api/v1/media/") && (validPrefix == "" || !strings.HasPrefix(a.URL, validPrefix+"/")) {
				writeError(w, http.StatusBadRequest, "invalid attachment URL")
				return
			}
		}
	}

	// Enforce channel slowmode (rate_limit_per_user) for non-moderators.
	if guildID != nil && !permissions.Has(perms, permissions.ManageMessages) && s.redis != nil {
		var slowmodeSec int
		_ = s.db.QueryRow(r.Context(), `SELECT rate_limit_per_user FROM channels WHERE id = $1`, channelID).Scan(&slowmodeSec)
		if slowmodeSec > 0 {
			key := fmt.Sprintf("clamor:slowmode:%d:%d", channelID, uid)
			ok, err := s.redis.SetNX(r.Context(), key, "1", time.Duration(slowmodeSec)*time.Second).Result()
			if err == nil && !ok {
				writeError(w, http.StatusTooManyRequests, fmt.Sprintf("slowmode active: wait %d seconds between messages", slowmodeSec))
				return
			}
		}
	}

	var replyToID *int64
	if req.ReplyToID != nil && *req.ReplyToID != "" {
		if rid, err := snowflake.Parse(*req.ReplyToID); err == nil {
			replyToID = &rid
		}
	} else if req.MessageReference != nil && req.MessageReference.MessageID != "" {
		if rid, err := snowflake.Parse(req.MessageReference.MessageID); err == nil {
			replyToID = &rid
		}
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
	var created models.Message
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO messages (id, channel_id, author_id, content, reply_to_id, embeds, components, flags)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, channel_id, author_id, content, reply_to_id, pinned, flags, created_at
	`, msgID, channelID, uid, req.Content, replyToID, embBytes, compBytes, req.Flags).Scan(
		&created.ID, &created.ChannelID, &created.AuthorID, &created.Content,
		&created.ReplyToID, &created.Pinned, &created.Flags, &created.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create message")
		return
	}

	attachments := make([]models.Attachment, 0, len(req.Attachments))
	for _, a := range req.Attachments {
		attID := s.ids.Next()
		_, err := s.db.Exec(r.Context(), `
			INSERT INTO attachments (id, message_id, filename, content_type, size, url, object_key, width, height)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		`, attID, msgID, a.Filename, a.ContentType, a.Size, a.URL, a.ObjectKey, a.Width, a.Height)
		if err == nil {
			attachments = append(attachments, models.Attachment{
				ID:          attID,
				MessageID:   msgID,
				Filename:    a.Filename,
				ContentType: a.ContentType,
				Size:        a.Size,
				URL:         a.URL,
				ProxyURL:    a.URL,
				Width:       a.Width,
				Height:      a.Height,
			})
		}
	}

	_, _ = s.db.Exec(r.Context(), `UPDATE channels SET last_message_id = $1, updated_at = NOW() WHERE id = $2`, msgID, channelID)

	author, _ := s.loadPublicUser(r.Context(), uid)
	created.GuildID = guildID
	created.Author = &author
	created.Timestamp = created.CreatedAt
	created.Attachments = attachments
	created.Embeds = req.Embeds
	created.Components = req.Components
	created.Reactions = []models.ReactionSummary{}
	created.Mentions = []models.PublicUser{}
	created.MentionRoles = []string{}
	if replyToID != nil {
		created.ReplyTo = s.loadSingleMessageSummary(r.Context(), *replyToID)
		created.MessageReference = &models.MessageReference{
			MessageID: fmt.Sprintf("%d", *replyToID),
			ChannelID: fmt.Sprintf("%d", channelID),
		}
	}

	if guildID != nil {
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventMessageCreate, created)
	} else {
		s.hub.PublishChannelUsersEvent(r.Context(), recipients, gateway.EventMessageCreate, created)
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateMessage(w http.ResponseWriter, r *http.Request) {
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
	guildID, _, recipients, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed {
		writeError(w, http.StatusForbidden, "cannot access channel")
		return
	}

	var authorID *int64
	var curContent string
	var curEmbeds, curComps []byte
	if err := s.db.QueryRow(r.Context(), `
		SELECT author_id, content, embeds, components FROM messages WHERE id = $1 AND channel_id = $2
	`, messageID, channelID).Scan(&authorID, &curContent, &curEmbeds, &curComps); err != nil {
		writeError(w, http.StatusNotFound, "message not found")
		return
	}
	if authorID == nil || *authorID != uid {
		writeError(w, http.StatusForbidden, "you can only edit your own messages")
		return
	}

	var req struct {
		Content    *string            `json:"content"`
		Embeds     *[]models.Embed    `json:"embeds"`
		Components *[]json.RawMessage `json:"components"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	nextContent := curContent
	if req.Content != nil {
		nextContent = strings.TrimSpace(*req.Content)
	}
	nextEmbedsBytes := curEmbeds
	if req.Embeds != nil {
		nextEmbedsBytes, _ = json.Marshal(*req.Embeds)
	}
	nextCompsBytes := curComps
	if req.Components != nil {
		nextCompsBytes, _ = json.Marshal(*req.Components)
	}

	var msg models.Message
	err = s.db.QueryRow(r.Context(), `
		UPDATE messages SET content = $1, embeds = $2, components = $3, edited_at = NOW()
		WHERE id = $4 AND channel_id = $5
		RETURNING id, channel_id, author_id, content, reply_to_id, pinned, edited_at, created_at
	`, nextContent, nextEmbedsBytes, nextCompsBytes, messageID, channelID).Scan(
		&msg.ID, &msg.ChannelID, &msg.AuthorID, &msg.Content, &msg.ReplyToID, &msg.Pinned, &msg.EditedAt, &msg.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update message")
		return
	}

	author, _ := s.loadPublicUser(r.Context(), uid)
	msg.GuildID = guildID
	msg.Author = &author
	msg.Timestamp = msg.CreatedAt
	msg.EditedTimestamp = msg.EditedAt
	_ = json.Unmarshal(nextEmbedsBytes, &msg.Embeds)
	_ = json.Unmarshal(nextCompsBytes, &msg.Components)
	if msg.Embeds == nil {
		msg.Embeds = []models.Embed{}
	}
	if msg.Components == nil {
		msg.Components = []json.RawMessage{}
	}

	if guildID != nil {
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventMessageUpdate, msg)
	} else {
		s.hub.PublishChannelUsersEvent(r.Context(), recipients, gateway.EventMessageUpdate, msg)
	}
	writeJSON(w, http.StatusOK, msg)
}

func (s *Server) handleDeleteMessage(w http.ResponseWriter, r *http.Request) {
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
	guildID, perms, recipients, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed {
		writeError(w, http.StatusForbidden, "cannot access channel")
		return
	}

	var authorID *int64
	if err := s.db.QueryRow(r.Context(), `SELECT author_id FROM messages WHERE id = $1 AND channel_id = $2`, messageID, channelID).Scan(&authorID); err != nil {
		writeError(w, http.StatusNotFound, "message not found")
		return
	}
	isAuthor := authorID != nil && *authorID == uid
	if !isAuthor && !permissions.Has(perms, permissions.ManageMessages) {
		writeError(w, http.StatusForbidden, "missing MANAGE_MESSAGES permission")
		return
	}

	_, err = s.db.Exec(r.Context(), `DELETE FROM messages WHERE id = $1 AND channel_id = $2`, messageID, channelID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete message")
		return
	}

	payload := map[string]string{
		"id":         fmt.Sprintf("%d", messageID),
		"channel_id": fmt.Sprintf("%d", channelID),
	}
	if guildID != nil {
		payload["guild_id"] = fmt.Sprintf("%d", *guildID)
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventMessageDelete, payload)
	} else {
		s.hub.PublishChannelUsersEvent(r.Context(), recipients, gateway.EventMessageDelete, payload)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleListPinnedMessages(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	channelID, err := parseIDParam(r, "channelID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel id")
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
		       NULL::bigint AS thread_id
		FROM messages m
		LEFT JOIN users u ON u.id = m.author_id
		WHERE m.channel_id = $1 AND m.pinned = TRUE
		ORDER BY m.id DESC
	`
	msgs, err := s.queryMessages(r.Context(), query, []any{channelID}, uid, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load pinned messages")
		return
	}
	writeJSON(w, http.StatusOK, msgs)
}

func (s *Server) handlePinMessage(w http.ResponseWriter, r *http.Request) {
	s.setMessagePinned(w, r, true)
}

func (s *Server) handleUnpinMessage(w http.ResponseWriter, r *http.Request) {
	s.setMessagePinned(w, r, false)
}

func (s *Server) setMessagePinned(w http.ResponseWriter, r *http.Request, pinned bool) {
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
	guildID, perms, recipients, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || !permissions.Has(perms, permissions.ManageMessages) {
		writeError(w, http.StatusForbidden, "missing MANAGE_MESSAGES permission")
		return
	}

	_, err = s.db.Exec(r.Context(), `UPDATE messages SET pinned = $1 WHERE id = $2 AND channel_id = $3`, pinned, messageID, channelID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update pin state")
		return
	}

	payload := map[string]any{
		"id":         fmt.Sprintf("%d", messageID),
		"channel_id": fmt.Sprintf("%d", channelID),
		"pinned":     pinned,
	}
	if guildID != nil {
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventMessageUpdate, payload)
	} else {
		s.hub.PublishChannelUsersEvent(r.Context(), recipients, gateway.EventMessageUpdate, payload)
	}
	w.WriteHeader(http.StatusNoContent)
}

func extractEmojiParam(r *http.Request) string {
	if raw := chi.URLParam(r, "emoji"); raw != "" {
		if decoded, err := url.PathUnescape(raw); err == nil {
			return decoded
		}
		return raw
	}
	parts := strings.Split(r.URL.Path, "/reactions/")
	if len(parts) == 2 {
		seg := strings.Split(parts[1], "/")[0]
		if decoded, err := url.PathUnescape(seg); err == nil {
			return decoded
		}
		return seg
	}
	return ""
}

func (s *Server) handleAddReaction(w http.ResponseWriter, r *http.Request) {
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
	emoji := extractEmojiParam(r)
	if emoji == "" {
		writeError(w, http.StatusBadRequest, "emoji required")
		return
	}

	guildID, perms, recipients, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed || !permissions.Has(perms, permissions.AddReactions) {
		writeError(w, http.StatusForbidden, "missing ADD_REACTIONS permission")
		return
	}

	_, err = s.db.Exec(r.Context(), `
		INSERT INTO reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)
		ON CONFLICT DO NOTHING
	`, messageID, uid, emoji)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to add reaction")
		return
	}

	payload := map[string]any{
		"message_id": fmt.Sprintf("%d", messageID),
		"channel_id": fmt.Sprintf("%d", channelID),
		"user_id":    fmt.Sprintf("%d", uid),
		"emoji":      emoji,
	}
	if guildID != nil {
		payload["guild_id"] = fmt.Sprintf("%d", *guildID)
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventMessageReactionAdd, payload)
	} else {
		s.hub.PublishChannelUsersEvent(r.Context(), recipients, gateway.EventMessageReactionAdd, payload)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleRemoveReaction(w http.ResponseWriter, r *http.Request) {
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
	emoji := extractEmojiParam(r)

	guildID, _, recipients, allowed, err := s.channelAccess(r.Context(), channelID, uid)
	if err != nil || !allowed {
		writeError(w, http.StatusForbidden, "cannot access channel")
		return
	}

	_, _ = s.db.Exec(r.Context(), `DELETE FROM reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3`, messageID, uid, emoji)

	payload := map[string]any{
		"message_id": fmt.Sprintf("%d", messageID),
		"channel_id": fmt.Sprintf("%d", channelID),
		"user_id":    fmt.Sprintf("%d", uid),
		"emoji":      emoji,
	}
	if guildID != nil {
		payload["guild_id"] = fmt.Sprintf("%d", *guildID)
		s.hub.PublishGuildEvent(r.Context(), *guildID, gateway.EventMessageReactionDel, payload)
	} else {
		s.hub.PublishChannelUsersEvent(r.Context(), recipients, gateway.EventMessageReactionDel, payload)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) queryMessages(ctx context.Context, query string, args []any, viewerID int64, guildID *int64) ([]models.Message, error) {
	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	msgs := make([]models.Message, 0)
	msgIDs := make([]int64, 0)
	msgIdx := make(map[int64]int)

	for rows.Next() {
		var m models.Message
		var embBytes, compBytes []byte
		var uID *int64
		var uName, uDisplay, uAvatar, uBanner, uBio, uCustom, uStatus *string
		var uIsBot *bool
		if err := rows.Scan(
			&m.ID, &m.ChannelID, &m.AuthorID, &m.WebhookID, &m.WebhookName, &m.Content,
			&m.ReplyToID, &m.Pinned, &m.Flags, &m.InteractionID, &embBytes, &compBytes, &m.EditedAt, &m.CreatedAt,
			&uID, &uName, &uDisplay, &uAvatar, &uBanner, &uBio, &uCustom, &uStatus, &uIsBot,
			&m.ThreadID,
		); err != nil {
			continue
		}
		m.GuildID = guildID
		m.Timestamp = m.CreatedAt
		m.EditedTimestamp = m.EditedAt
		m.Attachments = []models.Attachment{}
		m.Reactions = []models.ReactionSummary{}
		m.Mentions = []models.PublicUser{}
		m.MentionRoles = []string{}
		_ = json.Unmarshal(embBytes, &m.Embeds)
		_ = json.Unmarshal(compBytes, &m.Components)
		if m.Embeds == nil {
			m.Embeds = []models.Embed{}
		}
		if m.Components == nil {
			m.Components = []json.RawMessage{}
		}
		if uID != nil && uName != nil {
			botFlag := uIsBot != nil && *uIsBot
			m.Author = &models.PublicUser{
				ID:            *uID,
				Username:      *uName,
				DisplayName:   derefStr(uDisplay),
				GlobalName:    derefStr(uDisplay),
				Discriminator: "0",
				AvatarURL:     derefStr(uAvatar),
				BannerURL:     derefStr(uBanner),
				Bio:           derefStr(uBio),
				CustomStatus:  derefStr(uCustom),
				Status:        derefStr(uStatus),
				Bot:           botFlag,
			}
		} else if m.WebhookName != "" {
			m.Author = &models.PublicUser{
				ID:          0,
				Username:    m.WebhookName,
				DisplayName: m.WebhookName,
				Bot:         true,
			}
		}
		msgIdx[m.ID] = len(msgs)
		msgIDs = append(msgIDs, m.ID)
		msgs = append(msgs, m)
	}

	if len(msgIDs) == 0 {
		return msgs, nil
	}

	attRows, err := s.db.Query(ctx, `
		SELECT id, message_id, filename, content_type, size, url, width, height
		FROM attachments WHERE message_id = ANY($1)
	`, msgIDs)
	if err == nil {
		defer attRows.Close()
		for attRows.Next() {
			var a models.Attachment
			if err := attRows.Scan(&a.ID, &a.MessageID, &a.Filename, &a.ContentType, &a.Size, &a.URL, &a.Width, &a.Height); err == nil {
				if idx, ok := msgIdx[a.MessageID]; ok {
					msgs[idx].Attachments = append(msgs[idx].Attachments, a)
				}
			}
		}
	}

	rxRows, err := s.db.Query(ctx, `
		SELECT message_id, emoji, COUNT(*)::int, BOOL_OR(user_id = $2)
		FROM reactions WHERE message_id = ANY($1)
		GROUP BY message_id, emoji
	`, msgIDs, viewerID)
	if err == nil {
		defer rxRows.Close()
		for rxRows.Next() {
			var mid int64
			var rs models.ReactionSummary
			if err := rxRows.Scan(&mid, &rs.Emoji, &rs.Count, &rs.Me); err == nil {
				if idx, ok := msgIdx[mid]; ok {
					msgs[idx].Reactions = append(msgs[idx].Reactions, rs)
				}
			}
		}
	}

	for i := range msgs {
		if msgs[i].ReplyToID != nil {
			msgs[i].ReplyTo = s.loadSingleMessageSummary(ctx, *msgs[i].ReplyToID)
			msgs[i].MessageReference = &models.MessageReference{
				MessageID: fmt.Sprintf("%d", *msgs[i].ReplyToID),
				ChannelID: fmt.Sprintf("%d", msgs[i].ChannelID),
			}
		}
	}

	return msgs, nil
}

func (s *Server) loadSingleMessageSummary(ctx context.Context, messageID int64) *models.Message {
	var m models.Message
	var uID *int64
	var uName, uDisplay, uAvatar *string
	err := s.db.QueryRow(ctx, `
		SELECT m.id, m.channel_id, m.author_id, m.content, m.created_at,
		       u.id, u.username, u.display_name, u.avatar_url
		FROM messages m
		LEFT JOIN users u ON u.id = m.author_id
		WHERE m.id = $1
	`, messageID).Scan(&m.ID, &m.ChannelID, &m.AuthorID, &m.Content, &m.CreatedAt, &uID, &uName, &uDisplay, &uAvatar)
	if err != nil {
		return nil
	}
	if uID != nil && uName != nil {
		m.Author = &models.PublicUser{
			ID:          *uID,
			Username:    *uName,
			DisplayName: derefStr(uDisplay),
			AvatarURL:   derefStr(uAvatar),
		}
	}
	return &m
}
