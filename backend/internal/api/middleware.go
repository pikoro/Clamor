package api

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/clamor-chat/clamor/internal/auth"
)

type ctxKey string

const (
	ctxUserIDKey ctxKey = "user_id"
	ctxIsBotKey  ctxKey = "is_bot"
)

func (s *Server) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		header := strings.TrimSpace(r.Header.Get("Authorization"))
		if header == "" {
			writeError(w, http.StatusUnauthorized, "missing authorization token")
			return
		}

		// Discord Bot token authentication: "Bot <token>"
		if strings.HasPrefix(header, "Bot ") {
			rawTok := strings.TrimSpace(strings.TrimPrefix(header, "Bot "))
			hash := auth.HashToken(rawTok)
			var botID int64
			err := s.db.QueryRow(r.Context(), `
				SELECT u.id
				FROM bot_tokens bt
				JOIN users u ON u.id = bt.bot_user_id
				WHERE bt.token_hash = $1 AND u.is_bot = TRUE
			`, hash).Scan(&botID)
			if err != nil {
				writeError(w, http.StatusUnauthorized, "invalid bot token")
				return
			}
			ctx := context.WithValue(r.Context(), ctxUserIDKey, botID)
			ctx = context.WithValue(ctx, ctxIsBotKey, true)
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}

		// Standard User JWT authentication: "Bearer <jwt>"
		if !strings.HasPrefix(header, "Bearer ") {
			writeError(w, http.StatusUnauthorized, "invalid authorization scheme")
			return
		}
		token := strings.TrimPrefix(header, "Bearer ")
		claims, err := s.tokens.ParseAccessToken(token)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "invalid or expired token")
			return
		}
		var isBanned bool
		if err := s.db.QueryRow(r.Context(), `SELECT is_banned FROM users WHERE id = $1`, claims.UserID).Scan(&isBanned); err != nil || isBanned {
			writeError(w, http.StatusForbidden, "account suspended")
			return
		}
		ctx := context.WithValue(r.Context(), ctxUserIDKey, claims.UserID)
		ctx = context.WithValue(ctx, ctxIsBotKey, false)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (s *Server) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uid := userIDFromCtx(r.Context())
		var isAdmin bool
		if err := s.db.QueryRow(r.Context(), `SELECT is_admin FROM users WHERE id = $1 AND is_banned = FALSE`, uid).Scan(&isAdmin); err != nil || !isAdmin {
			writeError(w, http.StatusForbidden, "instance administrator privileges required")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// discordRateLimitHeaders emits Discord v10-compatible rate limit headers so bot libraries
// (discord.js, discord.py, discordgo, serenity) track buckets without warnings.
func discordRateLimitHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-RateLimit-Limit", "50")
		w.Header().Set("X-RateLimit-Remaining", "49")
		w.Header().Set("X-RateLimit-Reset", fmt.Sprintf("%d.000", time.Now().Add(time.Second).Unix()))
		w.Header().Set("X-RateLimit-Reset-After", "1.000")
		w.Header().Set("X-RateLimit-Bucket", "clamor-default")
		next.ServeHTTP(w, r)
	})
}

// rateLimit applies a Redis-backed fixed-window rate limit per client IP.
func (s *Server) rateLimit(bucket string, limit int64, window time.Duration) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if s.redis != nil {
				host, _, err := net.SplitHostPort(r.RemoteAddr)
				if err != nil {
					host = r.RemoteAddr
				}
				key := fmt.Sprintf("clamor:rl:%s:%s", bucket, host)
				count, err := s.redis.Incr(r.Context(), key).Result()
				if err == nil {
					if count == 1 {
						_ = s.redis.Expire(r.Context(), key, window).Err()
					}
					if count > limit {
						writeError(w, http.StatusTooManyRequests, "rate limit exceeded; please try again shortly")
						return
					}
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

func userIDFromCtx(ctx context.Context) int64 {
	if v, ok := ctx.Value(ctxUserIDKey).(int64); ok {
		return v
	}
	return 0
}

func isBotFromCtx(ctx context.Context) bool {
	if v, ok := ctx.Value(ctxIsBotKey).(bool); ok {
		return v
	}
	return false
}
