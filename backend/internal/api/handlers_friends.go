package api

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/jackc/pgx/v5"
)

func (s *Server) handleListRelationships(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	rows, err := s.db.Query(r.Context(), `
		SELECT rel.user_id, rel.target_id, rel.type, rel.created_at,
		       u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status
		FROM relationships rel
		JOIN users u ON u.id = rel.target_id
		WHERE rel.user_id = $1
		ORDER BY rel.created_at DESC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load relationships")
		return
	}
	defer rows.Close()

	out := make([]models.Relationship, 0)
	for rows.Next() {
		var rel models.Relationship
		if err := rows.Scan(
			&rel.UserID, &rel.TargetID, &rel.Type, &rel.CreatedAt,
			&rel.User.ID, &rel.User.Username, &rel.User.DisplayName, &rel.User.AvatarURL,
			&rel.User.BannerURL, &rel.User.Bio, &rel.User.CustomStatus, &rel.User.Status,
		); err == nil {
			rel.User.Status = s.hub.GetOnlineStatus(r.Context(), rel.User.ID)
			out = append(out, rel)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleSendFriendRequest(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	var req struct {
		Username string `json:"username"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Username) == "" {
		writeError(w, http.StatusBadRequest, "username is required")
		return
	}

	var targetID int64
	err := s.db.QueryRow(r.Context(), `SELECT id FROM users WHERE LOWER(username) = LOWER($1)`, strings.TrimSpace(req.Username)).Scan(&targetID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "database error")
		return
	}
	if targetID == uid {
		writeError(w, http.StatusBadRequest, "cannot send friend request to yourself")
		return
	}

	// Prevent sending a friend request to someone who has blocked you.
	var reverseType int16
	if err := s.db.QueryRow(r.Context(), `SELECT type FROM relationships WHERE user_id = $1 AND target_id = $2`, targetID, uid).Scan(&reverseType); err == nil {
		if reverseType == models.RelationshipBlocked {
			writeError(w, http.StatusForbidden, "unable to send friend request to this user")
			return
		}
	}

	// Check if target already sent us a request -> accept immediately.
	var existing int16
	err = s.db.QueryRow(r.Context(), `SELECT type FROM relationships WHERE user_id = $1 AND target_id = $2`, uid, targetID).Scan(&existing)
	if err == nil {
		if existing == models.RelationshipFriend {
			writeError(w, http.StatusConflict, "already friends")
			return
		}
		if existing == models.RelationshipPendingIncoming {
			s.acceptFriendPair(r, uid, targetID)
			writeJSON(w, http.StatusOK, map[string]string{"status": "friends"})
			return
		}
	}

	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to begin tx")
		return
	}
	defer tx.Rollback(r.Context())

	_, err = tx.Exec(r.Context(), `
		INSERT INTO relationships (user_id, target_id, type) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, target_id) DO UPDATE SET type = EXCLUDED.type
	`, uid, targetID, models.RelationshipPendingOutgoing)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create outgoing request")
		return
	}
	_, err = tx.Exec(r.Context(), `
		INSERT INTO relationships (user_id, target_id, type) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, target_id) DO UPDATE SET type = EXCLUDED.type
	`, targetID, uid, models.RelationshipPendingIncoming)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create incoming request")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to commit")
		return
	}

	me, _ := s.loadPublicUser(r.Context(), uid)
	target, _ := s.loadPublicUser(r.Context(), targetID)

	s.hub.PublishUserEvent(r.Context(), uid, gateway.EventRelationshipUpdate, models.Relationship{
		UserID: uid, TargetID: targetID, Type: models.RelationshipPendingOutgoing, User: target,
	})
	s.hub.PublishUserEvent(r.Context(), targetID, gateway.EventRelationshipUpdate, models.Relationship{
		UserID: targetID, TargetID: uid, Type: models.RelationshipPendingIncoming, User: me,
	})

	writeJSON(w, http.StatusCreated, map[string]string{"status": "pending"})
}

func (s *Server) handleUpdateRelationship(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	targetID, err := parseIDParam(r, "targetID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid target id")
		return
	}

	var req struct {
		Type int16 `json:"type"` // 1=accept friend, 2=block
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request")
		return
	}

	if req.Type == models.RelationshipFriend {
		var existingType int16
		err := s.db.QueryRow(r.Context(), `SELECT type FROM relationships WHERE user_id = $1 AND target_id = $2`, uid, targetID).Scan(&existingType)
		if err != nil || existingType != models.RelationshipPendingIncoming {
			writeError(w, http.StatusForbidden, "no incoming friend request from this user")
			return
		}
		s.acceptFriendPair(r, uid, targetID)
		writeJSON(w, http.StatusOK, map[string]string{"status": "friends"})
		return
	}

	if req.Type == models.RelationshipBlocked {
		_, _ = s.db.Exec(r.Context(), `DELETE FROM relationships WHERE user_id = $1 AND target_id = $2`, targetID, uid)
		_, err = s.db.Exec(r.Context(), `
			INSERT INTO relationships (user_id, target_id, type) VALUES ($1, $2, $3)
			ON CONFLICT (user_id, target_id) DO UPDATE SET type = EXCLUDED.type
		`, uid, targetID, models.RelationshipBlocked)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to block user")
			return
		}
		target, _ := s.loadPublicUser(r.Context(), targetID)
		s.hub.PublishUserEvent(r.Context(), uid, gateway.EventRelationshipUpdate, models.Relationship{
			UserID: uid, TargetID: targetID, Type: models.RelationshipBlocked, User: target,
		})
		writeJSON(w, http.StatusOK, map[string]string{"status": "blocked"})
		return
	}

	writeError(w, http.StatusBadRequest, "unsupported relationship type")
}

func (s *Server) acceptFriendPair(r *http.Request, uid, targetID int64) {
	_, _ = s.db.Exec(r.Context(), `
		INSERT INTO relationships (user_id, target_id, type) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, target_id) DO UPDATE SET type = EXCLUDED.type
	`, uid, targetID, models.RelationshipFriend)
	_, _ = s.db.Exec(r.Context(), `
		INSERT INTO relationships (user_id, target_id, type) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, target_id) DO UPDATE SET type = EXCLUDED.type
	`, targetID, uid, models.RelationshipFriend)

	me, _ := s.loadPublicUser(r.Context(), uid)
	target, _ := s.loadPublicUser(r.Context(), targetID)

	s.hub.PublishUserEvent(r.Context(), uid, gateway.EventRelationshipUpdate, models.Relationship{
		UserID: uid, TargetID: targetID, Type: models.RelationshipFriend, User: target,
	})
	s.hub.PublishUserEvent(r.Context(), targetID, gateway.EventRelationshipUpdate, models.Relationship{
		UserID: targetID, TargetID: uid, Type: models.RelationshipFriend, User: me,
	})
}

func (s *Server) handleDeleteRelationship(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	targetID, err := parseIDParam(r, "targetID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid target id")
		return
	}
	_, _ = s.db.Exec(r.Context(), `DELETE FROM relationships WHERE (user_id = $1 AND target_id = $2) OR (user_id = $2 AND target_id = $1)`, uid, targetID)

	s.hub.PublishUserEvent(r.Context(), uid, gateway.EventRelationshipRemove, map[string]string{"target_id": fmt.Sprintf("%d", targetID)})
	s.hub.PublishUserEvent(r.Context(), targetID, gateway.EventRelationshipRemove, map[string]string{"target_id": fmt.Sprintf("%d", uid)})
	w.WriteHeader(http.StatusNoContent)
}
