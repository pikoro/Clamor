package api

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/clamor-chat/clamor/internal/gateway"
)

// GET /api/v1/admin/overview — live CPU/Mem/Disk/Net telemetry + 60-sample history + instance totals.
func (s *Server) handleAdminOverview(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	wsConns, onlineUsers := s.hub.Stats()
	voiceRooms, voicePeers := s.sfu.Stats()

	var totalUsers, bannedUsers, totalBots, totalGuilds, totalChannels, totalMessages, totalAttachments, totalCommands, totalInteractions int64
	var totalUploadBytes int64
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM users WHERE is_bot = FALSE`).Scan(&totalUsers)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM users WHERE is_banned = TRUE`).Scan(&bannedUsers)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM users WHERE is_bot = TRUE`).Scan(&totalBots)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM guilds`).Scan(&totalGuilds)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM channels`).Scan(&totalChannels)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM messages`).Scan(&totalMessages)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*), COALESCE(SUM(size), 0) FROM attachments`).Scan(&totalAttachments, &totalUploadBytes)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM application_commands`).Scan(&totalCommands)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM interactions`).Scan(&totalInteractions)

	writeJSON(w, http.StatusOK, map[string]any{
		"node_id":      s.cfg.NodeID,
		"debug_mode":   s.cfg.DebugMode,
		"current":      s.metrics.Latest(),
		"history":      s.metrics.History(),
		"ws_conns":     wsConns,
		"online_users": onlineUsers,
		"voice_rooms":  voiceRooms,
		"voice_peers":  voicePeers,
		"totals": map[string]any{
			"users":        totalUsers,
			"banned_users": bannedUsers,
			"bots":         totalBots,
			"guilds":       totalGuilds,
			"channels":     totalChannels,
			"messages":     totalMessages,
			"attachments":  totalAttachments,
			"upload_bytes": totalUploadBytes,
			"commands":     totalCommands,
			"interactions": totalInteractions,
		},
	})
}

// GET /api/v1/admin/guilds — all servers on this instance with channel breakdowns and stats.
func (s *Server) handleAdminListGuilds(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	rows, err := s.db.Query(ctx, `
		SELECT g.id, g.name, g.description, g.icon_url, g.owner_id, u.username, g.created_at,
		       (SELECT COUNT(*) FROM guild_members gm WHERE gm.guild_id = g.id) AS member_count,
		       (SELECT COUNT(*) FROM channels c WHERE c.guild_id = g.id) AS channel_count,
		       (SELECT COUNT(*) FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.guild_id = g.id) AS message_count,
		       (SELECT COUNT(*) FROM attachments a JOIN messages m ON m.id = a.message_id JOIN channels c ON c.id = m.channel_id WHERE c.guild_id = g.id) AS upload_count
		FROM guilds g
		LEFT JOIN users u ON u.id = g.owner_id
		ORDER BY g.created_at DESC
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load servers")
		return
	}
	defer rows.Close()

	type channelStat struct {
		ID           string `json:"id"`
		Name         string `json:"name"`
		Type         int16  `json:"type"`
		MessageCount int64  `json:"message_count"`
	}
	type guildStat struct {
		ID           string        `json:"id"`
		Name         string        `json:"name"`
		Description  string        `json:"description"`
		IconURL      string        `json:"icon_url"`
		OwnerID      string        `json:"owner_id"`
		OwnerName    string        `json:"owner_username"`
		MemberCount  int64         `json:"member_count"`
		ChannelCount int64         `json:"channel_count"`
		MessageCount int64         `json:"message_count"`
		UploadCount  int64         `json:"upload_count"`
		VoiceUsers   int           `json:"voice_users"`
		CreatedAt    time.Time     `json:"created_at"`
		Channels     []channelStat `json:"channels"`
	}

	guilds := make([]guildStat, 0)
	guildIDs := make([]int64, 0)
	guildIdx := make(map[int64]int)

	for rows.Next() {
		var gid, ownerID int64
		var ownerName *string
		var gs guildStat
		if err := rows.Scan(
			&gid, &gs.Name, &gs.Description, &gs.IconURL, &ownerID, &ownerName, &gs.CreatedAt,
			&gs.MemberCount, &gs.ChannelCount, &gs.MessageCount, &gs.UploadCount,
		); err != nil {
			continue
		}
		gs.ID = fmt.Sprintf("%d", gid)
		gs.OwnerID = fmt.Sprintf("%d", ownerID)
		gs.OwnerName = derefStr(ownerName)
		gs.VoiceUsers = len(s.sfu.GetGuildVoiceStates(gid))
		gs.Channels = []channelStat{}
		guildIdx[gid] = len(guilds)
		guildIDs = append(guildIDs, gid)
		guilds = append(guilds, gs)
	}

	if len(guildIDs) > 0 {
		chRows, err := s.db.Query(ctx, `
			SELECT c.id, c.guild_id, c.name, c.type,
			       (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id) AS msg_count
			FROM channels c
			WHERE c.guild_id = ANY($1)
			ORDER BY c.position ASC, c.id ASC
		`, guildIDs)
		if err == nil {
			defer chRows.Close()
			for chRows.Next() {
				var cid, gid int64
				var cs channelStat
				if err := chRows.Scan(&cid, &gid, &cs.Name, &cs.Type, &cs.MessageCount); err == nil {
					cs.ID = fmt.Sprintf("%d", cid)
					if idx, ok := guildIdx[gid]; ok {
						guilds[idx].Channels = append(guilds[idx].Channels, cs)
					}
				}
			}
		}
	}

	writeJSON(w, http.StatusOK, guilds)
}

// DELETE /api/v1/admin/guilds/{guildID} — instance admin deletes a server.
func (s *Server) handleAdminDeleteGuild(w http.ResponseWriter, r *http.Request) {
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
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

// GET /api/v1/admin/users — searchable list of all users across all servers.
func (s *Server) handleAdminListUsers(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	like := "%" + q + "%"

	rows, err := s.db.Query(ctx, `
		SELECT u.id, u.username, u.display_name, u.email, u.avatar_url, u.is_admin, u.is_bot, u.is_banned, u.ban_reason, u.created_at,
		       (SELECT COUNT(*) FROM guild_members gm WHERE gm.user_id = u.id) AS guild_count,
		       (SELECT COUNT(*) FROM messages m WHERE m.author_id = u.id) AS message_count,
		       (SELECT COUNT(*) FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.author_id = u.id) AS upload_count,
		       (SELECT COALESCE(SUM(a.size), 0) FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.author_id = u.id) AS upload_bytes
		FROM users u
		WHERE ($1 = '' OR u.username ILIKE $2 OR u.display_name ILIKE $2 OR u.email ILIKE $2)
		ORDER BY u.created_at DESC
		LIMIT 200
	`, q, like)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load users")
		return
	}
	defer rows.Close()

	type adminUser struct {
		ID           string    `json:"id"`
		Username     string    `json:"username"`
		DisplayName  string    `json:"display_name"`
		Email        string    `json:"email"`
		AvatarURL    string    `json:"avatar_url"`
		Status       string    `json:"status"`
		IsAdmin      bool      `json:"is_admin"`
		IsBot        bool      `json:"is_bot"`
		IsBanned     bool      `json:"is_banned"`
		BanReason    string    `json:"ban_reason"`
		GuildCount   int64     `json:"guild_count"`
		MessageCount int64     `json:"message_count"`
		UploadCount  int64     `json:"upload_count"`
		UploadBytes  int64     `json:"upload_bytes"`
		CreatedAt    time.Time `json:"created_at"`
	}

	users := make([]adminUser, 0)
	for rows.Next() {
		var uid int64
		var au adminUser
		if err := rows.Scan(
			&uid, &au.Username, &au.DisplayName, &au.Email, &au.AvatarURL,
			&au.IsAdmin, &au.IsBot, &au.IsBanned, &au.BanReason, &au.CreatedAt,
			&au.GuildCount, &au.MessageCount, &au.UploadCount, &au.UploadBytes,
		); err == nil {
			au.ID = fmt.Sprintf("%d", uid)
			au.Status = s.hub.GetOnlineStatus(ctx, uid)
			users = append(users, au)
		}
	}
	writeJSON(w, http.StatusOK, users)
}

// GET /api/v1/admin/users/{userID}/audit — per-user dossier: servers, messages, uploads, and audit actions.
func (s *Server) handleAdminUserAudit(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	targetID, err := parseIDParam(r, "userID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}

	var username, displayName, email, avatarURL, banReason string
	var isAdmin, isBot, isBanned bool
	var createdAt time.Time
	err = s.db.QueryRow(ctx, `
		SELECT username, display_name, email, avatar_url, is_admin, is_bot, is_banned, ban_reason, created_at
		FROM users WHERE id = $1
	`, targetID).Scan(&username, &displayName, &email, &avatarURL, &isAdmin, &isBot, &isBanned, &banReason, &createdAt)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}

	// 1. Guild memberships
	type guildMembership struct {
		GuildID   string    `json:"guild_id"`
		GuildName string    `json:"guild_name"`
		Nickname  string    `json:"nickname"`
		JoinedAt  time.Time `json:"joined_at"`
	}
	guilds := make([]guildMembership, 0)
	gRows, err := s.db.Query(ctx, `
		SELECT g.id, g.name, gm.nickname, gm.joined_at
		FROM guild_members gm
		JOIN guilds g ON g.id = gm.guild_id
		WHERE gm.user_id = $1
		ORDER BY gm.joined_at DESC
	`, targetID)
	if err == nil {
		defer gRows.Close()
		for gRows.Next() {
			var gid int64
			var gm guildMembership
			if err := gRows.Scan(&gid, &gm.GuildName, &gm.Nickname, &gm.JoinedAt); err == nil {
				gm.GuildID = fmt.Sprintf("%d", gid)
				guilds = append(guilds, gm)
			}
		}
	}

	// 2. Recent messages
	type auditMsg struct {
		ID          string    `json:"id"`
		GuildName   string    `json:"guild_name"`
		ChannelName string    `json:"channel_name"`
		Content     string    `json:"content"`
		CreatedAt   time.Time `json:"created_at"`
	}
	messages := make([]auditMsg, 0)
	mRows, err := s.db.Query(ctx, `
		SELECT m.id, COALESCE(g.name, 'Direct Message'), COALESCE(c.name, 'DM'), m.content, m.created_at
		FROM messages m
		JOIN channels c ON c.id = m.channel_id
		LEFT JOIN guilds g ON g.id = c.guild_id
		WHERE m.author_id = $1
		ORDER BY m.id DESC
		LIMIT 50
	`, targetID)
	if err == nil {
		defer mRows.Close()
		for mRows.Next() {
			var mid int64
			var am auditMsg
			if err := mRows.Scan(&mid, &am.GuildName, &am.ChannelName, &am.Content, &am.CreatedAt); err == nil {
				am.ID = fmt.Sprintf("%d", mid)
				messages = append(messages, am)
			}
		}
	}

	// 3. Recent uploads / attachments
	type auditUpload struct {
		ID          string    `json:"id"`
		Filename    string    `json:"filename"`
		ContentType string    `json:"content_type"`
		Size        int64     `json:"size"`
		URL         string    `json:"url"`
		GuildName   string    `json:"guild_name"`
		ChannelName string    `json:"channel_name"`
		CreatedAt   time.Time `json:"created_at"`
	}
	uploads := make([]auditUpload, 0)
	uRows, err := s.db.Query(ctx, `
		SELECT a.id, a.filename, a.content_type, a.size, a.url,
		       COALESCE(g.name, 'Direct Message'), COALESCE(c.name, 'DM'), a.created_at
		FROM attachments a
		JOIN messages m ON m.id = a.message_id
		JOIN channels c ON c.id = m.channel_id
		LEFT JOIN guilds g ON g.id = c.guild_id
		WHERE m.author_id = $1
		ORDER BY a.id DESC
		LIMIT 50
	`, targetID)
	if err == nil {
		defer uRows.Close()
		for uRows.Next() {
			var aid int64
			var au auditUpload
			if err := uRows.Scan(&aid, &au.Filename, &au.ContentType, &au.Size, &au.URL, &au.GuildName, &au.ChannelName, &au.CreatedAt); err == nil {
				au.ID = fmt.Sprintf("%d", aid)
				uploads = append(uploads, au)
			}
		}
	}

	// 4. Recent audit log actions (performed by or targeting this user)
	type auditAction struct {
		ID         string    `json:"id"`
		GuildName  string    `json:"guild_name"`
		Action     string    `json:"action"`
		Role       string    `json:"role"` // "actor" | "target"
		TargetType string    `json:"target_type"`
		Reason     string    `json:"reason"`
		CreatedAt  time.Time `json:"created_at"`
	}
	actions := make([]auditAction, 0)
	aRows, err := s.db.Query(ctx, `
		SELECT a.id, COALESCE(g.name, ''), a.action,
		       CASE WHEN a.actor_id = $1 THEN 'actor' ELSE 'target' END,
		       a.target_type, a.reason, a.created_at
		FROM audit_logs a
		LEFT JOIN guilds g ON g.id = a.guild_id
		WHERE a.actor_id = $1 OR a.target_id = $1
		ORDER BY a.id DESC
		LIMIT 50
	`, targetID)
	if err == nil {
		defer aRows.Close()
		for aRows.Next() {
			var aid int64
			var aa auditAction
			if err := aRows.Scan(&aid, &aa.GuildName, &aa.Action, &aa.Role, &aa.TargetType, &aa.Reason, &aa.CreatedAt); err == nil {
				aa.ID = fmt.Sprintf("%d", aid)
				actions = append(actions, aa)
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"user": map[string]any{
			"id":           fmt.Sprintf("%d", targetID),
			"username":     username,
			"display_name": displayName,
			"email":        email,
			"avatar_url":   avatarURL,
			"status":       s.hub.GetOnlineStatus(ctx, targetID),
			"is_admin":     isAdmin,
			"is_bot":       isBot,
			"is_banned":    isBanned,
			"ban_reason":   banReason,
			"created_at":   createdAt,
		},
		"guilds":   guilds,
		"messages": messages,
		"uploads":  uploads,
		"actions":  actions,
	})
}

// POST /api/v1/admin/users/{userID}/ban — globally ban a user from the Clamor instance.
func (s *Server) handleAdminBanUser(w http.ResponseWriter, r *http.Request) {
	actorID := userIDFromCtx(r.Context())
	targetID, err := parseIDParam(r, "userID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	if targetID == actorID {
		writeError(w, http.StatusBadRequest, "you cannot ban yourself")
		return
	}
	var req struct {
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &req)

	_, err = s.db.Exec(r.Context(), `
		UPDATE users SET is_banned = TRUE, ban_reason = $1, banned_at = NOW(), updated_at = NOW()
		WHERE id = $2
	`, strings.TrimSpace(req.Reason), targetID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to ban user")
		return
	}
	// Revoke all refresh tokens & forcibly disconnect active WebSockets immediately.
	_, _ = s.db.Exec(r.Context(), `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1`, targetID)
	s.hub.DisconnectUser(targetID)

	writeJSON(w, http.StatusOK, map[string]any{"banned": true})
}

// POST /api/v1/admin/users/{userID}/unban — remove a global instance ban.
func (s *Server) handleAdminUnbanUser(w http.ResponseWriter, r *http.Request) {
	targetID, err := parseIDParam(r, "userID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	_, err = s.db.Exec(r.Context(), `
		UPDATE users SET is_banned = FALSE, ban_reason = '', banned_at = NULL, updated_at = NOW()
		WHERE id = $1
	`, targetID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to unban user")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"banned": false})
}

// DELETE /api/v1/admin/users/{userID} — permanently delete a user (and any servers/bots they own).
// Only available when DEBUG_MODE=true in the server environment.
func (s *Server) handleAdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	if !s.cfg.DebugMode {
		writeError(w, http.StatusForbidden, "user deletion is only available when DEBUG_MODE=true")
		return
	}
	actorID := userIDFromCtx(r.Context())
	targetID, err := parseIDParam(r, "userID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	if targetID == actorID {
		writeError(w, http.StatusBadRequest, "you cannot delete yourself")
		return
	}

	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to start transaction")
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// guilds.owner_id uses ON DELETE RESTRICT, so remove any guilds owned by this user first.
	if _, err := tx.Exec(ctx, `DELETE FROM guilds WHERE owner_id = $1`, targetID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete user-owned servers")
		return
	}

	if r.URL.Query().Get("purge_messages") == "true" {
		if _, err := tx.Exec(ctx, `DELETE FROM messages WHERE author_id = $1`, targetID); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to purge user messages")
			return
		}
	}

	res, err := tx.Exec(ctx, `DELETE FROM users WHERE id = $1`, targetID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete user")
		return
	}
	if res.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}

	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to commit user deletion")
		return
	}

	s.hub.DisconnectUser(targetID)
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// POST /api/v1/admin/users/{userID}/admin — grant or revoke instance admin status.
func (s *Server) handleAdminSetAdmin(w http.ResponseWriter, r *http.Request) {
	actorID := userIDFromCtx(r.Context())
	targetID, err := parseIDParam(r, "userID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	if targetID == actorID {
		writeError(w, http.StatusBadRequest, "cannot change your own admin status")
		return
	}
	var req struct {
		IsAdmin bool `json:"is_admin"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	_, err = s.db.Exec(r.Context(), `UPDATE users SET is_admin = $1, updated_at = NOW() WHERE id = $2 AND is_bot = FALSE`, req.IsAdmin, targetID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update admin flag")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"is_admin": req.IsAdmin})
}

// GET /api/v1/admin/bots — instance-wide bot statistics, commands, and interaction counts.
func (s *Server) handleAdminBotStats(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	rows, err := s.db.Query(ctx, `
		SELECT b.id, b.username, b.display_name, b.avatar_url, b.is_banned, b.created_at,
		       COALESCE(owner.username, 'system') AS owner_username,
		       (SELECT COUNT(*) FROM guild_members gm WHERE gm.user_id = b.id) AS guild_count,
		       (SELECT COUNT(*) FROM application_commands ac WHERE ac.application_id = b.id) AS command_count,
		       (SELECT COUNT(*) FROM messages m WHERE m.author_id = b.id) AS message_count,
		       (SELECT COUNT(*) FROM interactions i WHERE i.application_id = b.id) AS interaction_total,
		       (SELECT COUNT(*) FROM interactions i WHERE i.application_id = b.id AND i.created_at >= NOW() - INTERVAL '24 hours') AS interaction_24h
		FROM users b
		LEFT JOIN users owner ON owner.id = b.bot_owner_id
		WHERE b.is_bot = TRUE
		ORDER BY b.created_at DESC
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load bot stats")
		return
	}
	defer rows.Close()

	type botStat struct {
		ID               string    `json:"id"`
		Username         string    `json:"username"`
		DisplayName      string    `json:"display_name"`
		AvatarURL        string    `json:"avatar_url"`
		OwnerUsername    string    `json:"owner_username"`
		Status           string    `json:"status"`
		IsBanned         bool      `json:"is_banned"`
		GuildCount       int64     `json:"guild_count"`
		CommandCount     int64     `json:"command_count"`
		MessageCount     int64     `json:"message_count"`
		InteractionTotal int64     `json:"interaction_total"`
		Interaction24h   int64     `json:"interaction_24h"`
		Commands         []string  `json:"commands"`
		CreatedAt        time.Time `json:"created_at"`
	}

	bots := make([]botStat, 0)
	botIdx := make(map[int64]int)
	botIDs := make([]int64, 0)
	onlineBots := 0

	for rows.Next() {
		var bid int64
		var bs botStat
		if err := rows.Scan(
			&bid, &bs.Username, &bs.DisplayName, &bs.AvatarURL, &bs.IsBanned, &bs.CreatedAt,
			&bs.OwnerUsername, &bs.GuildCount, &bs.CommandCount, &bs.MessageCount,
			&bs.InteractionTotal, &bs.Interaction24h,
		); err != nil {
			continue
		}
		bs.ID = fmt.Sprintf("%d", bid)
		bs.Status = s.hub.GetOnlineStatus(ctx, bid)
		if bs.Status != "offline" {
			onlineBots++
		}
		bs.Commands = []string{}
		botIdx[bid] = len(bots)
		botIDs = append(botIDs, bid)
		bots = append(bots, bs)
	}

	if len(botIDs) > 0 {
		cRows, err := s.db.Query(ctx, `SELECT application_id, name FROM application_commands WHERE application_id = ANY($1) ORDER BY name ASC`, botIDs)
		if err == nil {
			defer cRows.Close()
			for cRows.Next() {
				var appID int64
				var name string
				if err := cRows.Scan(&appID, &name); err == nil {
					if idx, ok := botIdx[appID]; ok {
						bots[idx].Commands = append(bots[idx].Commands, "/"+name)
					}
				}
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"total_bots":  len(bots),
		"online_bots": onlineBots,
		"bots":        bots,
	})
}
