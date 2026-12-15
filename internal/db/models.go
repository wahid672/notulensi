package db

import (
	"time"

	"github.com/google/uuid"
)

type User struct {
	ID                 uuid.UUID  `json:"id"`
	Email              string     `json:"email"`
	Name               string     `json:"name"`
	PasswordHash       string     `json:"-"`
	BotName            string     `json:"bot_name"`
	AutoJoinEnabled    bool       `json:"auto_join_enabled"`
	PreferredLanguage  string     `json:"preferred_language"`
	GoogleRefreshToken string     `json:"-"`
	GoogleAccessToken  string     `json:"-"`
	GoogleTokenExpiry  *time.Time `json:"-"`
	GoogleConnected    bool       `json:"google_connected"`
	BotStorageState    string     `json:"-"`
	BotSessionSaved    bool       `json:"bot_session_saved"`
	CreatedAt          time.Time  `json:"created_at"`
	UpdatedAt          time.Time  `json:"updated_at"`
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
	ID              uuid.UUID       `json:"id"`
	UserID          uuid.UUID       `json:"user_id"`
	Title           string          `json:"title"`
	MeetURL         string          `json:"meet_url"`
	CalendarEventID string          `json:"calendar_event_id,omitempty"`
	Source          string          `json:"source"`
	Status          string          `json:"status"`
	ErrorMessage    string          `json:"error_message,omitempty"`
	ScheduledStart  *time.Time      `json:"scheduled_start,omitempty"`
	ScheduledEnd    *time.Time      `json:"scheduled_end,omitempty"`
	StartedAt       *time.Time      `json:"started_at,omitempty"`
	EndedAt         *time.Time      `json:"ended_at,omitempty"`
	DurationSec     float64         `json:"duration_sec"`
	Language        string          `json:"language"`
	AudioPath       string          `json:"-"`
	HasAudio        bool            `json:"has_audio"`
	Summary         *MeetingSummary `json:"summary,omitempty"`
	CreatedAt       time.Time       `json:"created_at"`
	UpdatedAt       time.Time       `json:"updated_at"`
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

type ChatMessage struct {
	ID        int64      `json:"id"`
	UserID    uuid.UUID  `json:"user_id"`
	MeetingID *uuid.UUID `json:"meeting_id,omitempty"`
	Role      string     `json:"role"`
	Content   string     `json:"content"`
	CreatedAt time.Time  `json:"created_at"`
}
