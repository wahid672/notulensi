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
	"github.com/notulensi/notulensi/internal/bot"
	"github.com/notulensi/notulensi/internal/calendar"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
	"github.com/notulensi/notulensi/internal/pipeline"
	"github.com/notulensi/notulensi/internal/stt"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	cfg := config.Load()

	if cfg.GroqAPIKey == "" {
		log.Warn("GROQ_API_KEY is empty — transcription and summarization will fail until configured")
	}

	rootCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := db.Connect(rootCtx, cfg.DatabaseURL)
	if err != nil {
		log.Error("database initialization failed", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	store := db.NewStore(pool)
	groqClient := stt.NewGroqClient(cfg.GroqAPIKey, cfg.GroqSTTModel)
	aiClient := ai.NewClient(cfg, store)
	calSvc := calendar.NewService(cfg, store, log)
	proc := pipeline.NewProcessor(cfg, store, groqClient, aiClient, log)
	loginMgr := bot.NewLoginManager(cfg, store, log)
	srv := api.NewServer(cfg, store, groqClient, aiClient, calSvc, proc, loginMgr, log)

	go calSvc.StartSyncLoop(rootCtx)
	go proc.StartAutoJoinLoop(rootCtx)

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
