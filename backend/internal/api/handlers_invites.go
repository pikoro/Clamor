package api

import (
	"crypto/rand"
	"encoding/base32"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/clamor-chat/clamor/internal/permissions"
	"github.com/clamor-chat/clamor/internal/snowflake"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func generateInviteCode() string {
	b := make([]byte, 5)
	_, _ = rand.Read(b)
	return strings.TrimRight(base32.StdEncoding.EncodeToString(b), "=")
}

func (s *Server) handleListGuildInvites(w http.ResponseWriter, r *http.Request) {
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

	rows, err := s.db.Query(r.Context(), `
		SELECT i.code, i.guild_id, i.channel_id, i.inviter_id, i.max_uses, i.uses, i.expires_at, i.created_at,
		       u.id, u.username, u.display_name, u.avatar_url
		FROM invites i
		LEFT JOIN users u ON u.id = i.inviter_id
		WHERE i.guild_id = $1
		ORDER BY i.created_at DESC
	`, guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load invites")
		return
	}
	defer rows.Close()

	invites := make([]models.Invite, 0)
	for rows.Next() {
		var inv models.Invite
		var uID *int64
		var uName, uDisplay, uAvatar *string
		if err := rows.Scan(
			&inv.Code, &inv.GuildID, &inv.ChannelID, &inv.InviterID, &inv.MaxUses, &inv.Uses, &inv.ExpiresAt, &inv.CreatedAt,
			&uID, &uName, &uDisplay, &uAvatar,
		); err == nil {
			if uID != nil && uName != nil {
				inv.Inviter = &models.PublicUser{
					ID:          *uID,
					Username:    *uName,
					DisplayName: derefStr(uDisplay),
					AvatarURL:   derefStr(uAvatar),
				}
			}
			invites = append(invites, inv)
		}
	}
	writeJSON(w, http.StatusOK, invites)
}

func (s *Server) handleCreateInvite(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	guildID, err := parseIDParam(r, "guildID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid guild id")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.CreateInstantInvite) {
		writeError(w, http.StatusForbidden, "missing CREATE_INSTANT_INVITE permission")
		return
	}

	var req struct {
		ChannelID *string `json:"channel_id"`
		MaxUses   int     `json:"max_uses"`
		MaxAgeSec int     `json:"max_age_seconds"`
	}
	_ = decodeJSON(r, &req)

	var channelID *int64
	if req.ChannelID != nil && *req.ChannelID != "" {
		if cid, err := snowflake.Parse(*req.ChannelID); err == nil {
			channelID = &cid
		}
	}
	var expiresAt *time.Time
	if req.MaxAgeSec > 0 {
		t := time.Now().Add(time.Duration(req.MaxAgeSec) * time.Second)
		expiresAt = &t
	}

	code := generateInviteCode()
	var inv models.Invite
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO invites (code, guild_id, channel_id, inviter_id, max_uses, expires_at)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING code, guild_id, channel_id, inviter_id, max_uses, uses, expires_at, created_at
	`, code, guildID, channelID, uid, req.MaxUses, expiresAt).Scan(
		&inv.Code, &inv.GuildID, &inv.ChannelID, &inv.InviterID, &inv.MaxUses, &inv.Uses, &inv.ExpiresAt, &inv.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create invite")
		return
	}
	writeJSON(w, http.StatusCreated, inv)
}

func (s *Server) handleGetInvite(w http.ResponseWriter, r *http.Request) {
	code := strings.ToUpper(strings.TrimSpace(chi.URLParam(r, "code")))
	var inv models.Invite
	err := s.db.QueryRow(r.Context(), `
		SELECT i.code, i.guild_id, g.name, g.icon_url, i.channel_id, i.inviter_id, i.max_uses, i.uses, i.expires_at, i.created_at,
		       (SELECT COUNT(*) FROM guild_members WHERE guild_id = g.id)
		FROM invites i
		JOIN guilds g ON g.id = i.guild_id
		WHERE UPPER(i.code) = $1
	`, code).Scan(
		&inv.Code, &inv.GuildID, &inv.GuildName, &inv.GuildIcon, &inv.ChannelID, &inv.InviterID,
		&inv.MaxUses, &inv.Uses, &inv.ExpiresAt, &inv.CreatedAt, &inv.MemberCount,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "invite not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load invite")
		return
	}
	writeJSON(w, http.StatusOK, inv)
}

func (s *Server) handleAcceptInvite(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	code := strings.ToUpper(strings.TrimSpace(chi.URLParam(r, "code")))

	var guildID int64
	var maxUses, uses int
	var expiresAt *time.Time
	err := s.db.QueryRow(r.Context(), `
		SELECT guild_id, max_uses, uses, expires_at FROM invites WHERE UPPER(code) = $1
	`, code).Scan(&guildID, &maxUses, &uses, &expiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "invalid invite code")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to lookup invite")
		return
	}
	if expiresAt != nil && time.Now().After(*expiresAt) {
		writeError(w, http.StatusGone, "invite has expired")
		return
	}
	if maxUses > 0 && uses >= maxUses {
		writeError(w, http.StatusGone, "invite has reached max uses")
		return
	}

	// Check ban
	var isBanned bool
	_ = s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM guild_bans WHERE guild_id = $1 AND user_id = $2)`, guildID, uid).Scan(&isBanned)
	if isBanned {
		writeError(w, http.StatusForbidden, "you are banned from this server")
		return
	}

	tag, err := s.db.Exec(r.Context(), `
		INSERT INTO guild_members (guild_id, user_id) VALUES ($1, $2)
		ON CONFLICT DO NOTHING
	`, guildID, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to join server")
		return
	}

	if tag.RowsAffected() > 0 {
		_, _ = s.db.Exec(r.Context(), `UPDATE invites SET uses = uses + 1 WHERE UPPER(code) = $1`, code)
	}

	s.hub.SubscribeUserToGuild(uid, guildID)

	var g models.Guild
	_ = s.db.QueryRow(r.Context(), `
		SELECT id, name, description, icon_url, banner_url, owner_id, system_channel_id, created_at,
		       (SELECT COUNT(*) FROM guild_members WHERE guild_id = $1)
		FROM guilds WHERE id = $1
	`, guildID).Scan(&g.ID, &g.Name, &g.Description, &g.IconURL, &g.BannerURL, &g.OwnerID, &g.SystemChannelID, &g.CreatedAt, &g.MemberCount)
	g.Channels, _ = s.loadGuildChannels(r.Context(), guildID)
	g.Roles, _ = s.loadGuildRoles(r.Context(), guildID)

	user, _ := s.loadPublicUser(r.Context(), uid)
	s.hub.PublishGuildEvent(r.Context(), guildID, gateway.EventGuildMemberAdd, models.GuildMember{
		GuildID:  guildID,
		UserID:   uid,
		Roles:    []string{},
		User:     user,
		JoinedAt: time.Now(),
	})
	s.hub.PublishUserEvent(r.Context(), uid, gateway.EventGuildCreate, g)
	writeJSON(w, http.StatusOK, g)
}

func (s *Server) handleDeleteInvite(w http.ResponseWriter, r *http.Request) {
	uid := userIDFromCtx(r.Context())
	code := strings.ToUpper(strings.TrimSpace(chi.URLParam(r, "code")))

	var guildID int64
	if err := s.db.QueryRow(r.Context(), `SELECT guild_id FROM invites WHERE UPPER(code) = $1`, code).Scan(&guildID); err != nil {
		writeError(w, http.StatusNotFound, "invite not found")
		return
	}
	perms, isMember, err := s.memberGuildPermissions(r.Context(), guildID, uid)
	if err != nil || !isMember || !permissions.Has(perms, permissions.ManageGuild) {
		writeError(w, http.StatusForbidden, "missing MANAGE_GUILD permission")
		return
	}
	_, _ = s.db.Exec(r.Context(), `DELETE FROM invites WHERE UPPER(code) = $1`, code)
	w.WriteHeader(http.StatusNoContent)
}
