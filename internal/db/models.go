package db

import (
	"time"

	"github.com/google/uuid"
)

type GroqKeyEntry struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Key   string `json:"key,omitempty"`
	Mask  string `json:"mask,omitempty"`
}

type User struct {
	ID                uuid.UUID      `json:"id"`
	Email             string         `json:"email"`
	Name              string         `json:"name"`
	PasswordHash      string         `json:"-"`
	Role              string         `json:"role"` // "superadmin" | "user"
	IsActive          bool           `json:"is_active"`
	PreferredLanguage string         `json:"preferred_language"`
	GroqAPIKey        string         `json:"-"`
	GroqAPIKeysRaw    []GroqKeyEntry `json:"-"`
	GroqKeys          []GroqKeyEntry `json:"groq_keys"`
	GroqKeySet        bool           `json:"groq_key_set"`
	GroqKeyMask       string         `json:"groq_key_mask,omitempty"`
	MeetingCount      int            `json:"meeting_count,omitempty"`
	CreatedAt         time.Time      `json:"created_at"`
	UpdatedAt         time.Time      `json:"updated_at"`
}

// EffectiveGroqKeys returns all raw non-empty Groq keys in configured order.
func (u *User) EffectiveGroqKeys() []string {
	var keys []string
	seen := make(map[string]bool)
	for _, entry := range u.GroqAPIKeysRaw {
		if entry.Key != "" && !seen[entry.Key] {
			keys = append(keys, entry.Key)
			seen[entry.Key] = true
		}
	}
	if u.GroqAPIKey != "" && !seen[u.GroqAPIKey] {
		keys = append(keys, u.GroqAPIKey)
	}
	return keys
}

type ActionItem struct {
	Task     string `json:"task"`
	Owner    string `json:"owner"`
	Deadline string `json:"deadline,omitempty"`
}

type MeetingSummary struct {
	Overview    string       `json:"overview"`
	KeyPoints   []string     `json:"key_points"`
	Decisions   []string     `json:"decisions"`
	ActionItems []ActionItem `json:"action_items"`
	Topics      []string     `json:"topics"`
}

type Meeting struct {
	ID           uuid.UUID       `json:"id"`
	UserID       uuid.UUID       `json:"user_id"`
	Title        string          `json:"title"`
	Source       string          `json:"source"` // "extension" | "upload"
	Status       string          `json:"status"` // "processing" | "completed" | "failed"
	ErrorMessage string          `json:"error_message,omitempty"`
	DurationSec  float64         `json:"duration_sec"`
	Language     string          `json:"language"`
	AudioPath    string          `json:"-"`
	HasAudio     bool            `json:"has_audio"`
	Summary      *MeetingSummary `json:"summary,omitempty"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

type TranscriptSegment struct {
	ID          int64     `json:"id"`
	MeetingID   uuid.UUID `json:"meeting_id"`
	Seq         int       `json:"seq"`
	SpeakerName string    `json:"speaker_name"`
	StartSec    float64   `json:"start_sec"`
	EndSec      float64   `json:"end_sec"`
	Text        string    `json:"text"`
}

type TranscriptChunk struct {
	ID         int64     `json:"id"`
	MeetingID  uuid.UUID `json:"meeting_id"`
	UserID     uuid.UUID `json:"user_id"`
	ChunkIndex int       `json:"chunk_index"`
	StartSec   float64   `json:"start_sec"`
	EndSec     float64   `json:"end_sec"`
	Content    string    `json:"content"`
	Embedding  []float32 `json:"-"`
}

type SearchHit struct {
	MeetingID    uuid.UUID `json:"meeting_id"`
	MeetingTitle string    `json:"meeting_title"`
	StartSec     float64   `json:"start_sec"`
	EndSec       float64   `json:"end_sec"`
	Content      string    `json:"content"`
	Score        float64   `json:"score"`
}

type ChatSession struct {
	ID        uuid.UUID  `json:"id"`
	UserID    uuid.UUID  `json:"user_id"`
	MeetingID *uuid.UUID `json:"meeting_id,omitempty"`
	Title     string     `json:"title"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
}

type ChatMessage struct {
	ID        int64      `json:"id"`
	UserID    uuid.UUID  `json:"user_id"`
	MeetingID *uuid.UUID `json:"meeting_id,omitempty"`
	SessionID *uuid.UUID `json:"session_id,omitempty"`
	Role      string     `json:"role"`
	Content   string     `json:"content"`
	CreatedAt time.Time  `json:"created_at"`
}
