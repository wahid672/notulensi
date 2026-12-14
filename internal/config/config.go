package config

import (
	"os"
	"strconv"
	"strings"
)

// Config holds runtime configuration loaded from environment variables.
type Config struct {
	Port        string
	DatabaseURL string
	JWTSecret   string
	AppBaseURL  string
	AllowSignup bool
	AudioDir    string

	// Groq / STT
	GroqAPIKey   string
	GroqSTTModel string

	// LLM (defaults to Groq OpenAI-compatible endpoint)
	LLMBaseURL string
	LLMAPIKey  string
	LLMModel   string

	// Optional Embeddings for pgvector semantic search
	EmbeddingBaseURL string
	EmbeddingAPIKey  string
	EmbeddingModel   string

	// Google Calendar OAuth2
	GoogleClientID     string
	GoogleClientSecret string

	// Bot worker configuration
	BotScriptPath      string
	MaxConcurrentBots  int
	DefaultBotName     string
	BotJoinTimeoutSec  int
	BotMaxDurationMin  int
	CalendarSyncEnable bool
}

// Load reads environment variables and applies sensible defaults.
func Load() *Config {
	groqKey := strings.TrimSpace(os.Getenv("GROQ_API_KEY"))
	llmKey := strings.TrimSpace(os.Getenv("LLM_API_KEY"))
	if llmKey == "" {
		llmKey = groqKey
	}

	return &Config{
		Port:        getEnv("PORT", "8080"),
		DatabaseURL: getEnv("DATABASE_URL", "postgres://notulensi:notulensi_secret_change_me@localhost:5432/notulensi?sslmode=disable"),
		JWTSecret:   getEnv("JWT_SECRET", "dev-insecure-jwt-secret-change-in-production"),
		AppBaseURL:  strings.TrimRight(getEnv("APP_BASE_URL", "http://localhost:8080"), "/"),
		AllowSignup: getEnvBool("ALLOW_SIGNUP", true),
		AudioDir:    getEnv("AUDIO_DIR", "./data/audio"),

		GroqAPIKey:   groqKey,
		GroqSTTModel: getEnv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),

		LLMBaseURL: strings.TrimRight(getEnv("LLM_BASE_URL", "https://api.groq.com/openai/v1"), "/"),
		LLMAPIKey:  llmKey,
		LLMModel:   getEnv("LLM_MODEL", "llama-3.3-70b-versatile"),

		EmbeddingBaseURL: strings.TrimRight(strings.TrimSpace(os.Getenv("EMBEDDING_BASE_URL")), "/"),
		EmbeddingAPIKey:  strings.TrimSpace(os.Getenv("EMBEDDING_API_KEY")),
		EmbeddingModel:   strings.TrimSpace(os.Getenv("EMBEDDING_MODEL")),

		GoogleClientID:     strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID")),
		GoogleClientSecret: strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_SECRET")),

		BotScriptPath:      getEnv("BOT_SCRIPT_PATH", "./bot/meet-bot.mjs"),
		MaxConcurrentBots:  getEnvInt("MAX_CONCURRENT_BOTS", 2),
		DefaultBotName:     getEnv("DEFAULT_BOT_NAME", "Notulensi Bot"),
		BotJoinTimeoutSec:  getEnvInt("BOT_JOIN_TIMEOUT_SEC", 300),
		BotMaxDurationMin:  getEnvInt("BOT_MAX_DURATION_MIN", 180),
		CalendarSyncEnable: getEnvBool("CALENDAR_SYNC_ENABLE", true),
	}
}

func (c *Config) GoogleOAuthConfigured() bool {
	return c.GoogleClientID != "" && c.GoogleClientSecret != ""
}

func (c *Config) EmbeddingConfigured() bool {
	return c.EmbeddingBaseURL != "" && c.EmbeddingAPIKey != "" && c.EmbeddingModel != ""
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return fallback
}

func getEnvBool(key string, fallback bool) bool {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		b, err := strconv.ParseBool(v)
		if err == nil {
			return b
		}
	}
	return fallback
}
