package api

import (
	"errors"
	"net/http"
	"strings"

	"github.com/clamor-chat/clamor/internal/models"
	"github.com/jackc/pgx/v5"
)

func (s *Server) handleGetMe(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	var user models.User
	err := s.db.QueryRow(r.Context(), `
		SELECT id, username, display_name, email, avatar_url, banner_url, bio, custom_status, status, is_admin, created_at
		FROM users WHERE id = $1
	`, uid).Scan(
		&user.ID, &user.Username, &user.DisplayName, &user.Email,
		&user.AvatarURL, &user.BannerURL, &user.Bio, &user.CustomStatus, &user.Status, &user.IsAdmin, &user.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	writeJSON(w, http.StatusOK, user)
}

type updateMeRequest struct {
	DisplayName  *string `json:"display_name"`
	AvatarURL    *string `json:"avatar_url"`
	BannerURL    *string `json:"banner_url"`
	Bio          *string `json:"bio"`
	CustomStatus *string `json:"custom_status"`
	Status       *string `json:"status"`
}

func (s *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	var req updateMeRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	var cur models.User
	err := s.db.QueryRow(r.Context(), `
		SELECT id, username, display_name, email, avatar_url, banner_url, bio, custom_status, status, created_at
		FROM users WHERE id = $1
	`, uid).Scan(
		&cur.ID, &cur.Username, &cur.DisplayName, &cur.Email,
		&cur.AvatarURL, &cur.BannerURL, &cur.Bio, &cur.CustomStatus, &cur.Status, &cur.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}

	if req.DisplayName != nil {
		cur.DisplayName = strings.TrimSpace(*req.DisplayName)
	}
	if req.AvatarURL != nil {
		cur.AvatarURL = strings.TrimSpace(*req.AvatarURL)
	}
	if req.BannerURL != nil {
		cur.BannerURL = strings.TrimSpace(*req.BannerURL)
	}
	if req.Bio != nil {
		cur.Bio = *req.Bio
	}
	if req.CustomStatus != nil {
		cur.CustomStatus = *req.CustomStatus
	}
	if req.Status != nil {
		switch *req.Status {
		case "online", "idle", "dnd", "offline":
			cur.Status = *req.Status
		}
	}

	_, err = s.db.Exec(r.Context(), `
		UPDATE users
		SET display_name = $1, avatar_url = $2, banner_url = $3, bio = $4, custom_status = $5, status = $6, updated_at = NOW()
		WHERE id = $7
	`, cur.DisplayName, cur.AvatarURL, cur.BannerURL, cur.Bio, cur.CustomStatus, cur.Status, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update profile")
		return
	}

	writeJSON(w, http.StatusOK, cur)
}

func (s *Server) handleGetUser(w http.ResponseWriter, r *http.Request) {
	targetID, err := parseIDParam(r, "userID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	u, err := s.loadPublicUser(r.Context(), targetID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load user")
		return
	}
	writeJSON(w, http.StatusOK, u)
}

func (s *Server) handleGetReadStates(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	rows, err := s.db.Query(r.Context(), `
		SELECT channel_id, last_read_message_id, mention_count
		FROM read_states WHERE user_id = $1
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load read states")
		return
	}
	defer rows.Close()

	states := make([]models.ReadState, 0)
	for rows.Next() {
		var rs models.ReadState
		if err := rows.Scan(&rs.ChannelID, &rs.LastReadMessageID, &rs.MentionCount); err == nil {
			states = append(states, rs)
		}
	}
	writeJSON(w, http.StatusOK, states)
}
