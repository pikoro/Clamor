package config

import (
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port            string
	NodeID          int64
	Env             string
	DebugMode       bool
	CORSOrigins     []string
	AdminEmails     []string
	JWTSecret       string
	AccessTokenTTL  time.Duration
	RefreshTokenTTL time.Duration
	DatabaseURL     string
	RedisURL        string

	S3Endpoint  string
	S3AccessKey string
	S3SecretKey string
	S3Bucket    string
	S3UseSSL    bool
	S3PublicURL string

	WebRTCPublicIP   string
	WebRTCICEServers []string
	WebRTCUDPMinPort uint16
	WebRTCUDPMaxPort uint16
}

func Load() *Config {
	return &Config{
		Port:             getEnv("PORT", "8080"),
		NodeID:           getEnvInt64("NODE_ID", 1),
		Env:              getEnv("ENV", "development"),
		DebugMode:        getEnvBool("DEBUG_MODE", false),
		CORSOrigins:      splitCSV(getEnv("CORS_ORIGINS", "http://localhost:5173,http://localhost:3000,http://localhost")),
		AdminEmails:      splitCSV(strings.ToLower(getEnv("ADMIN_EMAILS", ""))),
		JWTSecret:        getEnv("JWT_SECRET", "clamor-dev-secret-change-in-production"),
		AccessTokenTTL:   getEnvDuration("ACCESS_TOKEN_TTL", 15*time.Minute),
		RefreshTokenTTL:  getEnvDuration("REFRESH_TOKEN_TTL", 30*24*time.Hour),
		DatabaseURL:      getEnv("DATABASE_URL", "postgres://clamor:clamor@localhost:5432/clamor?sslmode=disable"),
		RedisURL:         getEnv("REDIS_URL", "redis://localhost:6379/0"),
		S3Endpoint:       getEnv("S3_ENDPOINT", "localhost:9000"),
		S3AccessKey:      getEnv("S3_ACCESS_KEY", "clamor"),
		S3SecretKey:      getEnv("S3_SECRET_KEY", "clamorsecret"),
		S3Bucket:         getEnv("S3_BUCKET", "clamor-uploads"),
		S3UseSSL:         getEnvBool("S3_USE_SSL", false),
		S3PublicURL:      strings.TrimRight(getEnv("S3_PUBLIC_URL", "http://localhost:8080/api/v1/media"), "/"),
		WebRTCPublicIP:   getEnv("WEBRTC_PUBLIC_IP", ""),
		WebRTCICEServers: splitCSV(getEnv("WEBRTC_ICE_SERVERS", "stun:stun.l.google.com:19302")),
		WebRTCUDPMinPort: uint16(getEnvInt64("WEBRTC_UDP_MIN_PORT", 50000)),
		WebRTCUDPMaxPort: uint16(getEnvInt64("WEBRTC_UDP_MAX_PORT", 50100)),
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func getEnvInt64(key string, fallback int64) int64 {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil {
			return n
		}
	}
	return fallback
}

func getEnvBool(key string, fallback bool) bool {
	if v := os.Getenv(key); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			return b
		}
	}
	return fallback
}

func getEnvDuration(key string, fallback time.Duration) time.Duration {
	if v := os.Getenv(key); v != "" {
		if d, err := time.ParseDuration(v); err == nil {
			return d
		}
	}
	return fallback
}

func splitCSV(s string) []string {
	parts := strings.Split(s, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}
