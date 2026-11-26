package api

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/clamor-chat/clamor/internal/permissions"
	"github.com/clamor-chat/clamor/internal/snowflake"
)

func (s *Server) handleSearchMessages(w http.ResponseWriter, r *http.Request) {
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

	// Restrict search strictly to channels the user can view and read history in.
	guildChannels, _ := s.loadGuildChannels(r.Context(), guildID)
	readableIDs := make([]int64, 0, len(guildChannels))
	for _, ch := range guildChannels {
		if _, perms, _, allowed, err := s.channelAccess(r.Context(), ch.ID, uid); err == nil && allowed && permissions.Has(perms, permissions.ReadMessageHistory) {
			readableIDs = append(readableIDs, ch.ID)
		}
	}
	if len(readableIDs) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"total_results": 0, "messages": []any{}})
		return
	}

	q := strings.TrimSpace(r.URL.Query().Get("q"))
	channelFilter := r.URL.Query().Get("channel_id")
	authorFilter := r.URL.Query().Get("author_id")
	hasFilter := r.URL.Query().Get("has")

	conditions := []string{"c.guild_id = $1", "m.channel_id = ANY($2)"}
	args := []any{guildID, readableIDs}
	argIdx := 3

	if q != "" {
		conditions = append(conditions, fmt.Sprintf("(m.search_vector @@ plainto_tsquery('english', $%d) OR m.content ILIKE $%d)", argIdx, argIdx+1))
		args = append(args, q, "%"+q+"%")
		argIdx += 2
	}
	if channelFilter != "" {
		if cid, err := snowflake.Parse(channelFilter); err == nil {
			conditions = append(conditions, fmt.Sprintf("m.channel_id = $%d", argIdx))
			args = append(args, cid)
			argIdx++
		}
	}
	if authorFilter != "" {
		if aid, err := snowflake.Parse(authorFilter); err == nil {
			conditions = append(conditions, fmt.Sprintf("m.author_id = $%d", argIdx))
			args = append(args, aid)
			argIdx++
		}
	}
	if hasFilter == "attachment" {
		conditions = append(conditions, "EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id)")
	}

	query := fmt.Sprintf(`
		SELECT m.id, m.channel_id, m.author_id, m.webhook_id, m.webhook_name, m.content,
		       m.reply_to_id, m.pinned, m.flags, m.interaction_id, m.embeds, m.components, m.edited_at, m.created_at,
		       u.id, u.username, u.display_name, u.avatar_url, u.banner_url, u.bio, u.custom_status, u.status, u.is_bot,
		       NULL::bigint AS thread_id
		FROM messages m
		JOIN channels c ON c.id = m.channel_id
		LEFT JOIN users u ON u.id = m.author_id
		WHERE %s
		ORDER BY m.id DESC
		LIMIT 50
	`, strings.Join(conditions, " AND "))

	msgs, err := s.queryMessages(r.Context(), query, args, uid, &guildID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "search failed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"total_results": len(msgs),
		"messages":      msgs,
	})
}
