package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/permissions"
	"github.com/jackc/pgx/v5"
)

func (s *Server) handleListGuilds(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	rows, err := s.db.Query(r.Context(), `
		SELECT g.id, g.name, g.description, g.icon_url, g.banner_url, g.owner_id, g.system_channel_id, g.created_at,
		       (SELECT COUNT(*) FROM guild_members gm2 WHERE gm2.guild_id = g.id) AS member_count
		FROM guilds g
		JOIN guild_members gm ON gm.guild_id = g.id
		WHERE gm.user_id = $1
		ORDER BY g.created_at ASC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load guilds")
		return
	}
	defer rows.Close()

	guilds := make([]models.Guild, 0)
	for rows.Next() {
		var g models.Guild
		if err := rows.Scan(&g.ID, &g.Name, &g.Description, &g.IconURL, &g.BannerURL, &g.OwnerID, &g.SystemChannelID, &g.CreatedAt, &g.MemberCount); err == nil {
			guilds = append(guilds, g)
		}
	}
	writeJSON(w, http.StatusOK, guilds)
}

func (s *Server) handleCreateGuild(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		IconURL     string `json:"icon_url"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if len(req.Name) < 2 || len(req.Name) > 100 {
		writeError(w, http.StatusBadRequest, "server name must be 2-100 characters")
		return
	}

	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to begin tx")
		return
	}
	defer tx.Rollback(r.Context())

	guildID := s.ids.Next()
	textCatID := s.ids.Next()
	generalID := s.ids.Next()
	voiceCatID := s.ids.Next()
	loungeID := s.ids.Next()

	var g models.Guild
	err = tx.QueryRow(r.Context(), `
		INSERT INTO guilds (id, name, description, icon_url, owner_id, system_channel_id)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, name, description, icon_url, banner_url, owner_id, system_channel_id, created_at
	`, guildID, req.Name, req.Description, req.IconURL, uid, generalID).Scan(
		&g.ID, &g.Name, &g.Description, &g.IconURL, &g.BannerURL, &g.OwnerID, &g.SystemChannelID, &g.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create guild")
		return
	}

	// @everyone role shares guildID as its ID (Discord convention)
	_, err = tx.Exec(r.Context(), `
		INSERT INTO roles (id, guild_id, name, color, position, permissions, is_everyone)
		VALUES ($1, $2, '@everyone', 0, 0, $3, TRUE)
	`, guildID, guildID, permissions.DefaultEveryonePermissions)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create default role")
		return
	}

	// Owner joins guild
	_, err = tx.Exec(r.Context(), `INSERT INTO guild_members (guild_id, user_id) VALUES ($1, $2)`, guildID, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to add owner to guild")
		return
	}

	// Default categories and channels
	_, err = tx.Exec(r.Context(), `
		INSERT INTO channels (id, guild_id, parent_id, type, name, topic, position) VALUES
		($1, $2, NULL, 4, 'Text Channels', '', 0),
		($3, $2, $1,   0, 'general', 'Welcome to the server!', 1),
		($4, $2, NULL, 4, 'Voice Channels', '', 2),
		($5, $2, $4,   2, 'Lounge', '', 3)
	`, textCatID, guildID, generalID, voiceCatID, loungeID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create default channels")
		return
	}

	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to commit guild")
		return
	}

	s.hub.SubscribeUserToGuild(uid, guildID)
	g.MemberCount = 1
	g.Channels, _ = s.loadGuildChannels(r.Context(), guildID)
	g.Roles, _ = s.loadGuildRoles(r.Context(), guildID)

	s.hub.PublishUserEvent(r.Context(), uid, gateway.EventGuildCreate, g)
	writeJSON(w, http.StatusCreated, g)
}

func (s *Server) handleGetGuild(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}

	_, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember {
		writeError(w, http.StatusForbidden, "not a member of this server")
		return
	}

	var g models.Guild
	err = s.db.QueryRow(r.Context(), `
		SELECT id, name, description, icon_url, banner_url, owner_id, system_channel_id, created_at,
		       (SELECT COUNT(*) FROM guild_members WHERE guild_id = $1)
		FROM guilds WHERE id = $1
	`, guildID).Scan(&g.ID, &g.Name, &g.Description, &g.IconURL, &g.BannerURL, &g.OwnerID, &g.SystemChannelID, &g.CreatedAt, &g.MemberCount)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "server not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load server")
		return
	}

	g.Channels, _ = s.loadGuildChannels(r.Context(), guildID)
	g.Roles, _ = s.loadGuildRoles(r.Context(), guildID)
	writeJSON(w, http.StatusOK, g)
}

func (s *Server) handleUpdateGuild(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}

	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageGuild) {
		writeError(w, http.StatusForbidden, "missing MANAGE_GUILD permission")
		return
	}

	var req struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
		IconURL     *string `json:"icon_url"`
		BannerURL   *string `json:"banner_url"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	var g models.Guild
	err = s.db.QueryRow(r.Context(), `
		SELECT id, name, description, icon_url, banner_url, owner_id, system_channel_id, created_at
		FROM guilds WHERE id = $1
	`, guildID).Scan(&g.ID, &g.Name, &g.Description, &g.IconURL, &g.BannerURL, &g.OwnerID, &g.SystemChannelID, &g.CreatedAt)
	if err != nil {
		writeError(w, http.StatusNotFound, "server not found")
		return
	}

	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		g.Name = strings.TrimSpace(*req.Name)
	}
	if req.Description != nil {
		g.Description = *req.Description
	}
	if req.IconURL != nil {
		g.IconURL = *req.IconURL
	}
	if req.BannerURL != nil {
		g.BannerURL = *req.BannerURL
	}

	_, err = s.db.Exec(r.Context(), `
		UPDATE guilds SET name = $1, description = $2, icon_url = $3, banner_url = $4, updated_at = NOW()
		WHERE id = $5
	`, g.Name, g.Description, g.IconURL, g.BannerURL, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update server")
		return
	}

	s.recordAuditLog(r.Context(), guildID, uid, "GUILD_UPDATE", &guildID, "guild", "", map[string]any{"name": g.Name})
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildUpdate, g)
	writeJSON(w, http.StatusOK, g)
}

func (s *Server) handleDeleteGuild(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}

	var ownerID int64
	if err := s.db.QueryRow(r.Context(), `SELECT owner_id FROM guilds WHERE id = $1`, guildID).Scan(&ownerID); err != nil {
		writeError(w, http.StatusNotFound, "server not found")
		return
	}
	if ownerID != uid {
		writeError(w, http.StatusForbidden, "only the server owner can delete this server")
		return
	}

	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildDelete, map[string]string{"id": fmt.Sprintf("%d", guildID)})
	_, err = s.db.Exec(r.Context(), `DELETE FROM guilds WHERE id = $1`, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete server")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleListGuildMembers(w http.ResponseWriter, r *http.Request) {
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
		SELECT gm.guild_id, gm.user_id, gm.nickname, gm.joined_at,
		       u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status
		FROM guild_members gm
		JOIN users u ON u.id = gm.user_id
		WHERE gm.guild_id = $1
		ORDER BY gm.joined_at ASC
	`, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load members")
		return
	}
	defer rows.Close()

	memberIdx := make(map[int64]int)
	members := make([]models.GuildMember, 0)
	for rows.Next() {
		var m models.GuildMember
		if err := rows.Scan(
			&m.GuildID, &m.UserID, &m.Nickname, &m.JoinedAt,
			&m.User.ID, &m.User.Username, &m.User.DisplayName, &m.User.AvatarURL,
			&m.User.BannerURL, &m.User.Bio, &m.User.CustomStatus, &m.User.Status,
		); err == nil {
			m.Roles = []string{}
			m.User.Status = s.hub.GetOnlineStatus(r.Context(), m.User.ID)
			memberIdx[m.UserID] = len(members)
			members = append(members, m)
		}
	}

	roleRows, err := s.db.Query(r.Context(), `SELECT user_id, role_id FROM member_roles WHERE guild_id = $1`, guildID)
	if err == nil {
		defer roleRows.Close()
		for roleRows.Next() {
			var mUID, rID int64
			if err := roleRows.Scan(&mUID, &rID); err == nil {
				if idx, ok := memberIdx[mUID]; ok {
					members[idx].Roles = append(members[idx].Roles, fmt.Sprintf("%d", rID))
				}
			}
		}
	}

	writeJSON(w, http.StatusOK, members)
}

func (s *Server) handleUpdateGuildMember(w http.ResponseWriter, r *http.Request) {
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

	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember {
		writeError(w, http.StatusForbidden, "not a member")
		return
	}
	if targetID == uid {
		if !permissions.Has(perms, permissions.ChangeNickname) {
			writeError(w, http.StatusForbidden, "missing CHANGE_NICKNAME permission")
			return
		}
	} else if !permissions.Has(perms, permissions.ManageNicknames) {
		writeError(w, http.StatusForbidden, "missing MANAGE_NICKNAMES permission")
		return
	}

	var req struct {
		Nickname string `json:"nickname"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	_, err = s.db.Exec(r.Context(), `UPDATE guild_members SET nickname = $1 WHERE guild_id = $2 AND user_id = $3`,
		strings.TrimSpace(req.Nickname), guildID, targetID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update nickname")
		return
	}

	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildMemberUpdate, map[string]any{
		"guild_id": fmt.Sprintf("%d", guildID),
		"user_id":  fmt.Sprintf("%d", targetID),
		"nickname": strings.TrimSpace(req.Nickname),
	})
	writeJSON(w, http.StatusOK, map[string]string{"nickname": strings.TrimSpace(req.Nickname)})
}

func (s *Server) handleRemoveGuildMember(w http.ResponseWriter, r *http.Request) {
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

	var ownerID int64
	if err := s.db.QueryRow(r.Context(), `SELECT owner_id FROM guilds WHERE id = $1`, guildID).Scan(&ownerID); err != nil {
		writeError(w, http.StatusNotFound, "server not found")
		return
	}
	if targetID == ownerID {
		writeError(w, http.StatusBadRequest, "server owner cannot leave or be kicked; delete the server instead")
		return
	}

	if targetID != uid {
		perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
		if err != nil || !isMember || !permissions.Has(perms, permissions.KickMembers) {
			writeError(w, http.StatusForbidden, "missing KICK_MEMBERS permission")
			return
		}
		actorPos, isOwner := s.memberHighestRolePosition(r.Context(), guildID, uid)
		targetPos, _ := s.memberHighestRolePosition(r.Context(), guildID, targetID)
		if !isOwner && targetPos >= actorPos {
			writeError(w, http.StatusForbidden, "cannot kick a member with an equal or higher role")
			return
		}
		s.recordAuditLog(r.Context(), guildID, uid, "MEMBER_KICK", &targetID, "user", "", nil)
	}

	_, err = s.db.Exec(r.Context(), `DELETE FROM guild_members WHERE guild_id = $1 AND user_id = $2`, guildID, targetID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to remove member")
		return
	}

	s.hub.UnsubscribeUserFromGuild(targetID, guildID)
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildMemberRemove, map[string]string{
		"guild_id": fmt.Sprintf("%d", guildID),
		"user_id":  fmt.Sprintf("%d", targetID),
	})
	s.hub.PublishUserEvent(r.Context(), targetID, gateway.EventGuildDelete, map[string]string{"id": fmt.Sprintf("%d", guildID)})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleListGuildBans(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.BanMembers) {
		writeError(w, http.StatusForbidden, "missing BAN_MEMBERS permission")
		return
	}

	rows, err := s.db.Query(r.Context(), `
		SELECT b.guild_id, b.user_id, b.banned_by, b.reason, b.created_at,
		       u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status
		FROM guild_bans b
		JOIN users u ON u.id = b.user_id
		WHERE b.guild_id = $1
		ORDER BY b.created_at DESC
	`, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load bans")
		return
	}
	defer rows.Close()

	bans := make([]models.GuildBan, 0)
	for rows.Next() {
		var b models.GuildBan
		if err := rows.Scan(
			&b.GuildID, &b.UserID, &b.BannedBy, &b.Reason, &b.CreatedAt,
			&b.User.ID, &b.User.Username, &b.User.DisplayName, &b.User.AvatarURL,
			&b.User.BannerURL, &b.User.Bio, &b.User.CustomStatus, &b.User.Status,
		); err == nil {
			bans = append(bans, b)
		}
	}
	writeJSON(w, http.StatusOK, bans)
}

func (s *Server) handleBanMember(w http.ResponseWriter, r *http.Request) {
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
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.BanMembers) {
		writeError(w, http.StatusForbidden, "missing BAN_MEMBERS permission")
		return
	}

	var ownerID int64
	_ = s.db.QueryRow(r.Context(), `SELECT owner_id FROM guilds WHERE id = $1`, guildID).Scan(&ownerID)
	if targetID == ownerID {
		writeError(w, http.StatusBadRequest, "cannot ban server owner")
		return
	}
	actorPos, isOwner := s.memberHighestRolePosition(r.Context(), guildID, uid)
	targetPos, _ := s.memberHighestRolePosition(r.Context(), guildID, targetID)
	if !isOwner && targetPos >= actorPos {
		writeError(w, http.StatusForbidden, "cannot ban a member with an equal or higher role")
		return
	}

	var req struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &req)

	_, err = s.db.Exec(r.Context(), `
		INSERT INTO guild_bans (guild_id, user_id, banned_by, reason)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (guild_id, user_id) DO UPDATE SET reason = EXCLUDED.reason, banned_by = EXCLUDED.banned_by
	`, guildID, targetID, uid, req.Reason)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to ban member")
		return
	}
	_, _ = s.db.Exec(r.Context(), `DELETE FROM guild_members WHERE guild_id = $1 AND user_id = $2`, guildID, targetID)

	s.recordAuditLog(r.Context(), guildID, uid, "MEMBER_BAN", &targetID, "user", req.Reason, nil)
	s.hub.UnsubscribeUserFromGuild(targetID, guildID)
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildMemberRemove, map[string]string{
		"guild_id": fmt.Sprintf("%d", guildID),
		"user_id":  fmt.Sprintf("%d", targetID),
	})
	s.hub.PublishUserEvent(r.Context(), targetID, gateway.EventGuildDelete, map[string]string{"id": fmt.Sprintf("%d", guildID)})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleUnbanMember(w http.ResponseWriter, r *http.Request) {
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
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.BanMembers) {
		writeError(w, http.StatusForbidden, "missing BAN_MEMBERS permission")
		return
	}
	_, _ = s.db.Exec(r.Context(), `DELETE FROM guild_bans WHERE guild_id = $1 AND user_id = $2`, guildID, targetID)
	s.recordAuditLog(r.Context(), guildID, uid, "MEMBER_UNBAN", &targetID, "user", "", nil)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleListAuditLogs(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ViewAuditLog) {
		writeError(w, http.StatusForbidden, "missing VIEW_AUDIT_LOG permission")
		return
	}

	rows, err := s.db.Query(r.Context(), `
		SELECT a.id, a.guild_id, a.actor_id, a.action, a.target_id, a.target_type, a.reason, a.changes, a.created_at,
		       u.id, u.username, u.display_name, u.avatar_url
		FROM audit_logs a
		LEFT JOIN users u ON u.id = a.actor_id
		WHERE a.guild_id = $1
		ORDER BY a.id DESC
		LIMIT 100
	`, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load audit logs")
		return
	}
	defer rows.Close()

	logs := make([]models.AuditLogEntry, 0)
	for rows.Next() {
		var entry models.AuditLogEntry
		var changesBytes []byte
		var actorUID *int64
		var actorUsername, actorDisplay, actorAvatar *string
		if err := rows.Scan(
			&entry.ID, &entry.GuildID, &entry.ActorID, &entry.Action, &entry.TargetID, &entry.TargetType,
			&entry.Reason, &changesBytes, &entry.CreatedAt,
			&actorUID, &actorUsername, &actorDisplay, &actorAvatar,
		); err == nil {
			_ = json.Unmarshal(changesBytes, &entry.Changes)
			if actorUID != nil && actorUsername != nil {
				entry.Actor = &models.PublicUser{
					ID:          *actorUID,
					Username:    *actorUsername,
					DisplayName: derefStr(actorDisplay),
					AvatarURL:   derefStr(actorAvatar),
				}
			}
			logs = append(logs, entry)
		}
	}
	writeJSON(w, http.StatusOK, logs)
}

func (s *Server) handleListVoiceStates(w http.ResponseWriter, r *http.Request) {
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
	writeJSON(w, http.StatusOK, s.sfu.GetGuildVoiceStates(guildID))
}

func (s *Server) loadGuildChannels(ctx context.Context, guildID int64) ([]models.Channel, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, guild_id, parent_id, owner_id, type, name, topic, position, nsfw,
		       rate_limit_per_user, bitrate, user_limit, last_message_id, origin_message_id, created_at
		FROM channels
		WHERE guild_id = $1 AND type != 11
		ORDER BY position ASC, id ASC
	`, guildID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	channels := make([]models.Channel, 0)
	for rows.Next() {
		var c models.Channel
		if err := rows.Scan(
			&c.ID, &c.GuildID, &c.ParentID, &c.OwnerID, &c.Type, &c.Name, &c.Topic,
			&c.Position, &c.NSFW, &c.RateLimitPerUser, &c.Bitrate, &c.UserLimit,
			&c.LastMessageID, &c.OriginMessageID, &c.CreatedAt,
		); err == nil {
			channels = append(channels, c)
		}
	}
	return channels, nil
}

func (s *Server) loadGuildRoles(ctx context.Context, guildID int64) ([]models.Role, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, guild_id, name, color, hoist, mentionable, position, permissions, is_everyone, created_at
		FROM roles
		WHERE guild_id = $1
		ORDER BY position DESC, id ASC
	`, guildID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	roles := make([]models.Role, 0)
	for rows.Next() {
		var rl models.Role
		if err := rows.Scan(
			&rl.ID, &rl.GuildID, &rl.Name, &rl.Color, &rl.Hoist, &rl.Mentionable,
			&rl.Position, &rl.Permissions, &rl.IsEveryone, &rl.CreatedAt,
		); err == nil {
			roles = append(roles, rl)
		}
	}
	return roles, nil
}

func derefStr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
