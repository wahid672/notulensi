package config

import (
	"os"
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

	// Super Admin seeded on startup
	SuperAdminEmail    string
	SuperAdminPassword string
	SuperAdminName     string

	// Groq / LLM defaults (users configure their own Groq API key in Settings; server key is optional fallback)
	GroqAPIKey   string
	GroqSTTModel string
	LLMBaseURL   string
	LLMAPIKey    string
	LLMModel     string

	// Optional Embeddings for pgvector cross-meeting search
	EmbeddingBaseURL string
	EmbeddingAPIKey  string
	EmbeddingModel   string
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
		AppBaseURL:  strings.TrimRight(getEnv("APP_BASE_URL", "https://notulensi.wahidalimudin.web.id"), "/"),
		AllowSignup: getEnvBool("ALLOW_SIGNUP", true),
		AudioDir:    getEnv("AUDIO_DIR", "./data/audio"),

		SuperAdminEmail:    strings.ToLower(strings.TrimSpace(os.Getenv("SUPER_ADMIN_EMAIL"))),
		SuperAdminPassword: strings.TrimSpace(os.Getenv("SUPER_ADMIN_PASSWORD")),
		SuperAdminName:     getEnv("SUPER_ADMIN_NAME", "Super Admin"),

		GroqAPIKey:   groqKey,
		GroqSTTModel: getEnv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
		LLMBaseURL:   strings.TrimRight(getEnv("LLM_BASE_URL", "https://api.groq.com/openai/v1"), "/"),
		LLMAPIKey:    llmKey,
		LLMModel:     getEnv("LLM_MODEL", "openai/gpt-oss-120b"),

		EmbeddingBaseURL: strings.TrimRight(strings.TrimSpace(os.Getenv("EMBEDDING_BASE_URL")), "/"),
		EmbeddingAPIKey:  strings.TrimSpace(os.Getenv("EMBEDDING_API_KEY")),
		EmbeddingModel:   strings.TrimSpace(os.Getenv("EMBEDDING_MODEL")),
	}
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

func getEnvBool(key string, fallback bool) bool {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		b, err := strconvParseBool(v)
		if err == nil {
			return b
		}
	}
	return fallback
}

func strconvParseBool(s string) (bool, error) {
	switch strings.ToLower(s) {
	case "1", "true", "yes", "on":
		return true, nil
	case "0", "false", "no", "off":
		return false, nil
	default:
		return false, os.ErrInvalid
	}
}
