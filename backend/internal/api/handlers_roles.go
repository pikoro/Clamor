package api

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/permissions"
)

// memberHighestRolePosition returns a member's highest role position and whether they are the guild owner.
func (s *Server) memberHighestRolePosition(ctx context.Context, guildID, userID int64) (pos int, isOwner bool) {
	var ownerID int64
	if err := s.db.QueryRow(ctx, `SELECT owner_id FROM guilds WHERE id = $1`, guildID).Scan(&ownerID); err == nil && ownerID == userID {
		return 1<<30, true
	}
	_ = s.db.QueryRow(ctx, `
		SELECT COALESCE(MAX(r.position), 0)
		FROM roles r
		JOIN member_roles mr ON mr.role_id = r.id
		WHERE mr.guild_id = $1 AND mr.user_id = $2
	`, guildID, userID).Scan(&pos)
	return pos, false
}

func (s *Server) handleListRoles(w http.ResponseWriter, r *http.Request) {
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
	roles, err := s.loadGuildRoles(r.Context(), guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load roles")
		return
	}
	writeJSON(w, http.StatusOK, roles)
}

func (s *Server) handleCreateRole(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageRoles) {
		writeError(w, http.StatusForbidden, "missing MANAGE_ROLES permission")
		return
	}

	var req struct {
		Name        string `json:"name"`
		Color       int    `json:"color"`
		Hoist       bool   `json:"hoist"`
		Mentionable bool   `json:"mentionable"`
		Permissions string `json:"permissions"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		req.Name = "new role"
	}
	permBits := permissions.DefaultEveryonePermissions
	if req.Permissions != "" {
		if parsed, err := strconv.ParseInt(req.Permissions, 10, 64); err == nil {
			permBits = parsed
		}
	}

	// Prevent privilege escalation: non-owners cannot grant permissions they do not hold.
	_, isOwner := s.memberHighestRolePosition(r.Context(), guildID, uid)
	if !isOwner && (permBits&^perms) != 0 {
		writeError(w, http.StatusForbidden, "cannot grant permissions you do not possess")
		return
	}

	var maxPos int
	_ = s.db.QueryRow(r.Context(), `SELECT COALESCE(MAX(position), 0) FROM roles WHERE guild_id = $1`, guildID).Scan(&maxPos)

	var rl models.Role
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO roles (id, guild_id, name, color, hoist, mentionable, position, permissions, is_everyone)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE)
		RETURNING id, guild_id, name, color, hoist, mentionable, position, permissions, is_everyone, created_at
	`, s.ids.Next(), guildID, req.Name, req.Color, req.Hoist, req.Mentionable, maxPos+1, permBits).Scan(
		&rl.ID, &rl.GuildID, &rl.Name, &rl.Color, &rl.Hoist, &rl.Mentionable,
		&rl.Position, &rl.Permissions, &rl.IsEveryone, &rl.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create role")
		return
	}

	s.recordAuditLog(r.Context(), guildID, uid, "ROLE_CREATE", &rl.ID, "role", "", map[string]any{"name": rl.Name})
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildRoleCreate, rl)
	writeJSON(w, http.StatusCreated, rl)
}

func (s *Server) handleUpdateRole(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	roleID, err := parseIDParam(r, "roleID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid role id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageRoles) {
		writeError(w, http.StatusForbidden, "missing MANAGE_ROLES permission")
		return
	}

	var rl models.Role
	err = s.db.QueryRow(r.Context(), `
		SELECT id, guild_id, name, color, hoist, mentionable, position, permissions, is_everyone, created_at
		FROM roles WHERE id = $1 AND guild_id = $2
	`, roleID, guildID).Scan(
		&rl.ID, &rl.GuildID, &rl.Name, &rl.Color, &rl.Hoist, &rl.Mentionable,
		&rl.Position, &rl.Permissions, &rl.IsEveryone, &rl.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusNotFound, "role not found")
		return
	}

	actorPos, isOwner := s.memberHighestRolePosition(r.Context(), guildID, uid)
	if !isOwner && !rl.IsEveryone && rl.Position >= actorPos {
		writeError(w, http.StatusForbidden, "cannot modify a role equal to or higher than your highest role")
		return
	}

	var req struct {
		Name        *string `json:"name"`
		Color       *int    `json:"color"`
		Hoist       *bool   `json:"hoist"`
		Mentionable *bool   `json:"mentionable"`
		Position    *int    `json:"position"`
		Permissions *string `json:"permissions"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	if req.Name != nil && !rl.IsEveryone {
		rl.Name = strings.TrimSpace(*req.Name)
	}
	if req.Color != nil {
		rl.Color = *req.Color
	}
	if req.Hoist != nil {
		rl.Hoist = *req.Hoist
	}
	if req.Mentionable != nil {
		rl.Mentionable = *req.Mentionable
	}
	if req.Position != nil && !rl.IsEveryone {
		if !isOwner && *req.Position >= actorPos {
			writeError(w, http.StatusForbidden, "cannot move role equal to or above your highest role")
			return
		}
		rl.Position = *req.Position
	}
	if req.Permissions != nil {
		if parsed, err := strconv.ParseInt(*req.Permissions, 10, 64); err == nil {
			if !isOwner && (parsed&^perms) != 0 {
				writeError(w, http.StatusForbidden, "cannot grant permissions you do not possess")
				return
			}
			rl.Permissions = parsed
		}
	}

	_, err = s.db.Exec(r.Context(), `
		UPDATE roles SET name = $1, color = $2, hoist = $3, mentionable = $4, position = $5, permissions = $6
		WHERE id = $7 AND guild_id = $8
	`, rl.Name, rl.Color, rl.Hoist, rl.Mentionable, rl.Position, rl.Permissions, roleID, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update role")
		return
	}

	s.recordAuditLog(r.Context(), guildID, uid, "ROLE_UPDATE", &rl.ID, "role", "", map[string]any{"name": rl.Name})
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildRoleUpdate, rl)
	writeJSON(w, http.StatusOK, rl)
}

func (s *Server) handleDeleteRole(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	roleID, err := parseIDParam(r, "roleID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid role id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageRoles) {
		writeError(w, http.StatusForbidden, "missing MANAGE_ROLES permission")
		return
	}

	var isEveryone bool
	var rolePos int
	if err := s.db.QueryRow(r.Context(), `SELECT is_everyone, position FROM roles WHERE id = $1 AND guild_id = $2`, roleID, guildID).Scan(&isEveryone, &rolePos); err != nil {
		writeError(w, http.StatusNotFound, "role not found")
		return
	}
	if isEveryone {
		writeError(w, http.StatusBadRequest, "cannot delete @everyone role")
		return
	}
	actorPos, isOwner := s.memberHighestRolePosition(r.Context(), guildID, uid)
	if !isOwner && rolePos >= actorPos {
		writeError(w, http.StatusForbidden, "cannot delete a role equal to or higher than your highest role")
		return
	}

	_, err = s.db.Exec(r.Context(), `DELETE FROM roles WHERE id = $1 AND guild_id = $2`, roleID, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete role")
		return
	}

	s.recordAuditLog(r.Context(), guildID, uid, "ROLE_DELETE", &roleID, "role", "", nil)
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildRoleDelete, map[string]string{
		"guild_id": fmt.Sprintf("%d", guildID),
		"role_id":  fmt.Sprintf("%d", roleID),
	})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAddMemberRole(w http.ResponseWriter, r *http.Request) {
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
	roleID, err := parseIDParam(r, "roleID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid role id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageRoles) {
		writeError(w, http.StatusForbidden, "missing MANAGE_ROLES permission")
		return
	}

	var rolePos int
	var rolePerms int64
	if err := s.db.QueryRow(r.Context(), `SELECT position, permissions FROM roles WHERE id = $1 AND guild_id = $2`, roleID, guildID).Scan(&rolePos, &rolePerms); err != nil {
		writeError(w, http.StatusNotFound, "role not found in this guild")
		return
	}
	actorPos, isOwner := s.memberHighestRolePosition(r.Context(), guildID, uid)
	if !isOwner && (rolePos >= actorPos || (rolePerms&^perms) != 0) {
		writeError(w, http.StatusForbidden, "cannot assign a role equal to or higher than your own")
		return
	}

	_, err = s.db.Exec(r.Context(), `
		INSERT INTO member_roles (guild_id, user_id, role_id) VALUES ($1, $2, $3)
		ON CONFLICT DO NOTHING
	`, guildID, targetID, roleID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to assign role")
		return
	}

	s.broadcastMemberRoles(r, guildID, targetID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleRemoveMemberRole(w http.ResponseWriter, r *http.Request) {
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
	roleID, err := parseIDParam(r, "roleID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid role id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageRoles) {
		writeError(w, http.StatusForbidden, "missing MANAGE_ROLES permission")
		return
	}

	var rolePos int
	if err := s.db.QueryRow(r.Context(), `SELECT position FROM roles WHERE id = $1 AND guild_id = $2`, roleID, guildID).Scan(&rolePos); err != nil {
		writeError(w, http.StatusNotFound, "role not found in this guild")
		return
	}
	actorPos, isOwner := s.memberHighestRolePosition(r.Context(), guildID, uid)
	if !isOwner && rolePos >= actorPos {
		writeError(w, http.StatusForbidden, "cannot remove a role equal to or higher than your own")
		return
	}

	_, _ = s.db.Exec(r.Context(), `DELETE FROM member_roles WHERE guild_id = $1 AND user_id = $2 AND role_id = $3`, guildID, targetID, roleID)
	s.broadcastMemberRoles(r, guildID, targetID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) broadcastMemberRoles(r *http.Request, guildID, targetID int64) {
	rows, err := s.db.Query(r.Context(), `SELECT role_id FROM member_roles WHERE guild_id = $1 AND user_id = $2`, guildID, targetID)
	if err != nil {
		return
	}
	defer rows.Close()
	roles := make([]string, 0)
	for rows.Next() {
		var rid int64
		if err := rows.Scan(&rid); err == nil {
			roles = append(roles, fmt.Sprintf("%d", rid))
		}
	}
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildMemberUpdate, map[string]any{
		"guild_id": fmt.Sprintf("%d", guildID),
		"user_id":  fmt.Sprintf("%d", targetID),
		"roles":    roles,
	})
}
