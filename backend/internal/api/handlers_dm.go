package api

import (
	"context"
	"net/http"
	"strings"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/snowflake"
)

func (s *Server) handleListDMs(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	rows, err := s.db.Query(r.Context(), `
		SELECT c.id, c.owner_id, c.type, c.name, c.last_message_id, c.created_at
		FROM channels c
		JOIN channel_recipients cr ON cr.channel_id = c.id
		WHERE cr.user_id = $1 AND c.guild_id IS NULL
		ORDER BY COALESCE(c.last_message_id, c.id) DESC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load DMs")
		return
	}
	defer rows.Close()

	dms := make([]models.Channel, 0)
	for rows.Next() {
		var c models.Channel
		if err := rows.Scan(&c.ID, &c.OwnerID, &c.Type, &c.Name, &c.LastMessageID, &c.CreatedAt); err == nil {
			c.Recipients = s.loadChannelRecipients(r.Context(), c.ID)
			dms = append(dms, c)
		}
	}
	writeJSON(w, http.StatusOK, dms)
}

func (s *Server) handleCreateDM(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RecipientIDs []string `json:"recipient_ids"`
		Name         string   `json:"name"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.RecipientIDs) == 0 {
		writeError(w, http.StatusBadRequest, "at least one recipient_id is required")
		return
	}
	s.createDMWithRecipients(w, r, req.RecipientIDs, req.Name)
}

func (s *Server) createDMWithRecipients(w http.ResponseWriter, r *http.Request, recipientIDs []string, name string) {
	uid := userIDFromCtx(r.Context())

	uniqueIDs := map[int64]struct{}{uid: {}}
	for _, sID := range recipientIDs {
		if id, err := snowflake.Parse(sID); err == nil && id != 0 {
			uniqueIDs[id] = struct{}{}
		}
	}
	if len(uniqueIDs) < 2 {
		writeError(w, http.StatusBadRequest, "cannot create a DM with only yourself")
		return
	}

	// If 1-on-1 DM, check if one already exists.
	if len(uniqueIDs) == 2 {
		var otherID int64
		for id := range uniqueIDs {
			if id != uid {
				otherID = id
			}
		}
		var existingID int64
		err := s.db.QueryRow(r.Context(), `
			SELECT c.id FROM channels c
			JOIN channel_recipients cr1 ON cr1.channel_id = c.id AND cr1.user_id = $1
			JOIN channel_recipients cr2 ON cr2.channel_id = c.id AND cr2.user_id = $2
			WHERE c.type = 1 AND c.guild_id IS NULL
			LIMIT 1
		`, uid, otherID).Scan(&existingID)
		if err == nil {
			ch := s.loadDMChannel(r.Context(), existingID)
			writeJSON(w, http.StatusOK, ch)
			return
		}
	}

	chType := models.ChannelTypeDM
	if len(uniqueIDs) > 2 {
		chType = models.ChannelTypeGroupDM
	}

	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to begin tx")
		return
	}
	defer tx.Rollback(r.Context())

	chID := s.ids.Next()
	_, err = tx.Exec(r.Context(), `
		INSERT INTO channels (id, owner_id, type, name)
		VALUES ($1, $2, $3, $4)
	`, chID, uid, chType, strings.TrimSpace(name))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create DM channel")
		return
	}

	recipientList := make([]int64, 0, len(uniqueIDs))
	for id := range uniqueIDs {
		recipientList = append(recipientList, id)
		if _, err := tx.Exec(r.Context(), `INSERT INTO channel_recipients (channel_id, user_id) VALUES ($1, $2)`, chID, id); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to add DM recipient")
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to commit DM")
		return
	}

	ch := s.loadDMChannel(r.Context(), chID)
	s.hub.PublishChannelUsersEvent(r.Context(), recipientList, gateway.EventChannelCreate, ch)
	writeJSON(w, http.StatusCreated, ch)
}

func (s *Server) loadDMChannel(ctx context.Context, channelID int64) models.Channel {
	var c models.Channel
	_ = s.db.QueryRow(ctx, `
		SELECT id, owner_id, type, name, last_message_id, created_at
		FROM channels WHERE id = $1
	`, channelID).Scan(&c.ID, &c.OwnerID, &c.Type, &c.Name, &c.LastMessageID, &c.CreatedAt)
	c.Recipients = s.loadChannelRecipients(ctx, channelID)
	return c
}

func (s *Server) loadChannelRecipients(ctx context.Context, channelID int64) []models.PublicUser {
	rows, err := s.db.Query(ctx, `
		SELECT u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status
		FROM channel_recipients cr
		JOIN users u ON u.id = cr.user_id
		WHERE cr.channel_id = $1
	`, channelID)
	if err != nil {
		return []models.PublicUser{}
	}
	defer rows.Close()
	out := make([]models.PublicUser, 0)
	for rows.Next() {
		var u models.PublicUser
		if err := rows.Scan(&u.ID, &u.Username, &u.DisplayName, &u.AvatarURL, &u.BannerURL, &u.Bio, &u.CustomStatus, &u.Status); err == nil {
			u.Status = s.hub.GetOnlineStatus(ctx, u.ID)
			out = append(out, u)
		}
	}
	return out
}
