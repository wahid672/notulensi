package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/notulensi/notulensi/internal/ai"
	"github.com/notulensi/notulensi/internal/api"
	"github.com/notulensi/notulensi/internal/auth"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
	"github.com/notulensi/notulensi/internal/pipeline"
	"github.com/notulensi/notulensi/internal/stt"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	cfg := config.Load()

	rootCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := db.Connect(rootCtx, cfg.DatabaseURL)
	if err != nil {
		log.Error("database initialization failed", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	store := db.NewStore(pool)

	if cfg.SuperAdminEmail != "" && cfg.SuperAdminPassword != "" {
		hash, err := auth.HashPassword(cfg.SuperAdminPassword)
		if err != nil {
			log.Error("hash super admin password failed", "err", err)
			os.Exit(1)
		}
		if err := store.EnsureSuperAdmin(rootCtx, cfg.SuperAdminEmail, cfg.SuperAdminName, hash); err != nil {
			log.Error("seed super admin failed", "err", err)
			os.Exit(1)
		}
		log.Info("super admin ensured", "email", cfg.SuperAdminEmail)
	}

	groqClient := stt.NewGroqClient(cfg.GroqAPIKey, cfg.GroqSTTModel)
	aiClient := ai.NewClient(cfg, store)
	proc := pipeline.NewProcessor(cfg, store, groqClient, aiClient, log)
	srv := api.NewServer(cfg, store, groqClient, aiClient, proc, log)

	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Router(),
		ReadHeaderTimeout: 15 * time.Second,
	}

	go func() {
		log.Info("Notulensi server listening", "port", cfg.Port, "base_url", cfg.AppBaseURL)
		if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("http server error", "err", err)
			stop()
		}
	}()

	<-rootCtx.Done()
	log.Info("shutting down gracefully...")

	shutCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutCtx)
}
