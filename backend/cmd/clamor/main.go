package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/clamor-chat/clamor/internal/api"
	"github.com/clamor-chat/clamor/internal/auth"
	"github.com/clamor-chat/clamor/internal/config"
	"github.com/clamor-chat/clamor/internal/db"
	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/clamor-chat/clamor/internal/metrics"
	"github.com/clamor-chat/clamor/internal/sfu"
	"github.com/clamor-chat/clamor/internal/snowflake"
	"github.com/clamor-chat/clamor/internal/storage"
	"github.com/redis/go-redis/v9"
)

func main() {
	cfg := config.Load()
	if cfg.Env == "production" && (len(cfg.JWTSecret) < 32 ||
		cfg.JWTSecret == "clamor-dev-secret-change-in-production" ||
		strings.HasPrefix(cfg.JWTSecret, "CHANGE_ME")) {
		log.Fatalf("security error: JWT_SECRET must be set to a strong secret (>= 32 chars) in production")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Snowflake ID generator
	ids, err := snowflake.NewGenerator(cfg.NodeID)
	if err != nil {
		log.Fatalf("snowflake init: %v", err)
	}

	// PostgreSQL + embedded migrations
	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("database connect: %v", err)
	}
	defer pool.Close()

	if err := db.Migrate(ctx, pool); err != nil {
		log.Fatalf("database migrate: %v", err)
	}
	log.Println("database migrations applied successfully")

	// Redis for Pub/Sub fanout and presence
	var rdb *redis.Client
	if opt, err := redis.ParseURL(cfg.RedisURL); err == nil {
		client := redis.NewClient(opt)
		if err := client.Ping(ctx).Err(); err != nil {
			log.Printf("warning: redis ping failed (%v); running in single-node mode", err)
		} else {
			rdb = client
			log.Println("connected to Redis")
		}
	}

	// MinIO / S3 storage
	var store *storage.S3Storage
	if cfg.S3Endpoint != "" {
		s3Store, err := storage.NewS3Storage(
			ctx,
			cfg.S3Endpoint,
			cfg.S3AccessKey,
			cfg.S3SecretKey,
			cfg.S3Bucket,
			cfg.S3PublicURL,
			cfg.S3UseSSL,
		)
		if err != nil {
			log.Printf("warning: S3 storage init failed: %v", err)
		} else {
			store = s3Store
			log.Println("connected to S3/MinIO storage")
		}
	}

	tokens := auth.NewTokenManager(cfg.JWTSecret, cfg.AccessTokenTTL, cfg.RefreshTokenTTL)
	hub := gateway.NewHub(pool, rdb, tokens, cfg.CORSOrigins)
	sfuMgr := sfu.NewManager(hub, cfg)
	hub.SetVoiceHandler(sfuMgr)

	metricsCol := metrics.NewCollector()
	go metricsCol.Run(ctx)

	go hub.RunRedisSubscriber(ctx)

	srv := api.NewServer(pool, rdb, store, tokens, ids, hub, sfuMgr, metricsCol, cfg)
	sfuMgr.SetAuthorizer(srv.CanJoinVoiceChannel)
	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Router(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("Clamor backend listening on :%s (node_id=%d)", cfg.Port, cfg.NodeID)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	log.Println("shutting down Clamor backend...")
	cancel()
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()
	_ = httpServer.Shutdown(shutdownCtx)
}
