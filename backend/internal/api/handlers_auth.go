package api

import (
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/clamor-chat/clamor/internal/auth"
	"github.com/clamor-chat/clamor/internal/models"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var usernameRegex = regexp.MustCompile(`^[a-zA-Z0-9_.-]{2,32}$`)

type registerRequest struct {
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Email       string `json:"email"`
	Password    string `json:"password"`
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type refreshRequest struct {
	RefreshToken string `json:"refresh_token"`
}

type authResponse struct {
	AccessToken  string      `json:"access_token"`
	RefreshToken string      `json:"refresh_token"`
	User         models.User `json:"user"`
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	req.Username = strings.TrimSpace(req.Username)
	req.DisplayName = strings.TrimSpace(req.DisplayName)
	req.Email = strings.TrimSpace(strings.ToLower(req.Email))

	if !usernameRegex.MatchString(req.Username) {
		writeError(w, http.StatusBadRequest, "username must be 2-32 chars (letters, numbers, _ . -)")
		return
	}
	if !strings.Contains(req.Email, "@") || len(req.Email) < 5 {
		writeError(w, http.StatusBadRequest, "valid email is required")
		return
	}
	if len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "password must be at least 6 characters")
		return
	}
	if req.DisplayName == "" {
		req.DisplayName = req.Username
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to hash password")
		return
	}

	// Promote to instance admin if first human user or listed in ADMIN_EMAILS.
	var existingHumans int
	_ = s.db.QueryRow(r.Context(), `SELECT COUNT(*) FROM users WHERE is_bot = FALSE`).Scan(&existingHumans)
	isAdmin := existingHumans == 0
	for _, ae := range s.cfg.AdminEmails {
		if ae == req.Email {
			isAdmin = true
			break
		}
	}

	userID := s.ids.Next()
	var user models.User
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO users (id, username, display_name, email, password_hash, status, is_admin)
		VALUES ($1, $2, $3, $4, $5, 'online', $6)
		RETURNING id, username, display_name, email, avatar_url, banner_url, bio, custom_status, status, is_admin, created_at
	`, userID, req.Username, req.DisplayName, req.Email, hash, isAdmin).Scan(
		&user.ID, &user.Username, &user.DisplayName, &user.Email,
		&user.AvatarURL, &user.BannerURL, &user.Bio, &user.CustomStatus, &user.Status, &user.IsAdmin, &user.CreatedAt,
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "username or email already taken")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to create user")
		return
	}

	resp, err := s.issueTokens(r, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to issue tokens")
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	identifier := strings.TrimSpace(strings.ToLower(req.Email))
	var user models.User
	var passwordHash string
	err := s.db.QueryRow(r.Context(), `
		SELECT id, username, display_name, email, password_hash, avatar_url, banner_url, bio, custom_status, status, is_admin, is_banned, ban_reason, created_at
		FROM users
		WHERE LOWER(email) = $1 OR LOWER(username) = $1
	`, identifier).Scan(
		&user.ID, &user.Username, &user.DisplayName, &user.Email, &passwordHash,
		&user.AvatarURL, &user.BannerURL, &user.Bio, &user.CustomStatus, &user.Status, &user.IsAdmin, &user.IsBanned, &user.BanReason, &user.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusUnauthorized, "invalid credentials")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to query user")
		return
	}

	ok, err := auth.VerifyPassword(req.Password, passwordHash)
	if err != nil || !ok {
		writeError(w, http.StatusUnauthorized, "invalid credentials")
		return
	}
	if user.IsBanned {
		writeError(w, http.StatusForbidden, "this account has been suspended by an instance administrator")
		return
	}

	resp, err := s.issueTokens(r, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to issue tokens")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleRefresh(w http.ResponseWriter, r *http.Request) {
	var req refreshRequest
	if err := decodeJSON(r, &req); err != nil || req.RefreshToken == "" {
		writeError(w, http.StatusBadRequest, "refresh_token required")
		return
	}

	tokenHash := auth.HashToken(req.RefreshToken)
	var tokenID, userID int64
	var expiresAt time.Time
	var revokedAt *time.Time
	err := s.db.QueryRow(r.Context(), `
		SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1
	`, tokenHash).Scan(&tokenID, &userID, &expiresAt, &revokedAt)
	if errors.Is(err, pgx.ErrNoRows) || revokedAt != nil || time.Now().After(expiresAt) {
		writeError(w, http.StatusUnauthorized, "invalid or expired refresh token")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to verify refresh token")
		return
	}

	// Rotate refresh token
	_, _ = s.db.Exec(r.Context(), `UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, tokenID)

	var user models.User
	err = s.db.QueryRow(r.Context(), `
		SELECT id, username, display_name, email, avatar_url, banner_url, bio, custom_status, status, created_at
		FROM users WHERE id = $1
	`, userID).Scan(
		&user.ID, &user.Username, &user.DisplayName, &user.Email,
		&user.AvatarURL, &user.BannerURL, &user.Bio, &user.CustomStatus, &user.Status, &user.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "user not found")
		return
	}

	resp, err := s.issueTokens(r, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to issue tokens")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	var req refreshRequest
	if err := decodeJSON(r, &req); err == nil && req.RefreshToken != "" {
		tokenHash := auth.HashToken(req.RefreshToken)
		_, _ = s.db.Exec(r.Context(), `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1`, tokenHash)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) issueTokens(r *http.Request, user models.User) (*authResponse, error) {
	accessToken, err := s.tokens.GenerateAccessToken(user.ID, user.Username)
	if err != nil {
		return nil, err
	}
	rawRefresh, hashRefresh, expiresAt, err := s.tokens.GenerateRefreshToken()
	if err != nil {
		return nil, err
	}
	_, err = s.db.Exec(r.Context(), `
		INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at)
		VALUES ($1, $2, $3, $4)
	`, s.ids.Next(), user.ID, hashRefresh, expiresAt)
	if err != nil {
		return nil, err
	}
	return &authResponse{
		AccessToken:  accessToken,
		RefreshToken: rawRefresh,
		User:         user,
	}, nil
}
