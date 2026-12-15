package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("record not found")

type Store struct {
	pool *pgxpool.Pool
}

func NewStore(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

func (s *Store) Ping(ctx context.Context) error {
	return s.pool.Ping(ctx)
}

// --- Users ---

func (s *Store) CountUsers(ctx context.Context) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM users`).Scan(&n)
	return n, err
}

func (s *Store) CreateUser(ctx context.Context, email, name, passwordHash, defaultBotName string) (*User, error) {
	u := &User{
		ID:              uuid.New(),
		Email:           strings.ToLower(strings.TrimSpace(email)),
		Name:            strings.TrimSpace(name),
		PasswordHash:    passwordHash,
		BotName:         defaultBotName,
		AutoJoinEnabled: true,
	}
	err := s.pool.QueryRow(ctx, `
		INSERT INTO users (id, email, name, password_hash, bot_name, auto_join_enabled)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING created_at, updated_at
	`, u.ID, u.Email, u.Name, u.PasswordHash, u.BotName, u.AutoJoinEnabled).Scan(&u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func (s *Store) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	return s.scanUser(s.pool.QueryRow(ctx, `
		SELECT id, email, name, password_hash, bot_name, auto_join_enabled, preferred_language,
		       google_refresh_token, google_access_token, google_token_expiry, bot_storage_state, created_at, updated_at
		FROM users WHERE email = $1
	`, strings.ToLower(strings.TrimSpace(email))))
}

func (s *Store) GetUserByID(ctx context.Context, id uuid.UUID) (*User, error) {
	return s.scanUser(s.pool.QueryRow(ctx, `
		SELECT id, email, name, password_hash, bot_name, auto_join_enabled, preferred_language,
		       google_refresh_token, google_access_token, google_token_expiry, bot_storage_state, created_at, updated_at
		FROM users WHERE id = $1
	`, id))
}

func (s *Store) ListGoogleConnectedUsers(ctx context.Context) ([]User, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, email, name, password_hash, bot_name, auto_join_enabled, preferred_language,
		       google_refresh_token, google_access_token, google_token_expiry, bot_storage_state, created_at, updated_at
		FROM users
		WHERE google_refresh_token <> '' AND auto_join_enabled = TRUE
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []User
	for rows.Next() {
		u, err := scanUserRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *u)
	}
	return out, rows.Err()
}

func (s *Store) UpdateUserSettings(ctx context.Context, userID uuid.UUID, name, botName, preferredLang string, autoJoin bool) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE users
		SET name = $2, bot_name = $3, preferred_language = $4, auto_join_enabled = $5, updated_at = NOW()
		WHERE id = $1
	`, userID, name, botName, preferredLang, autoJoin)
	return err
}

func (s *Store) UpdateUserGoogleTokens(ctx context.Context, userID uuid.UUID, accessToken, refreshToken string, expiry *time.Time) error {
	if refreshToken != "" {
		_, err := s.pool.Exec(ctx, `
			UPDATE users
			SET google_access_token = $2, google_refresh_token = $3, google_token_expiry = $4, updated_at = NOW()
			WHERE id = $1
		`, userID, accessToken, refreshToken, expiry)
		return err
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE users
		SET google_access_token = $2, google_token_expiry = $3, updated_at = NOW()
		WHERE id = $1
	`, userID, accessToken, expiry)
	return err
}

func (s *Store) UpdateUserBotSession(ctx context.Context, userID uuid.UUID, storageState string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE users SET bot_storage_state = $2, updated_at = NOW()
		WHERE id = $1
	`, userID, storageState)
	return err
}

func (s *Store) DisconnectGoogle(ctx context.Context, userID uuid.UUID) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE users
		SET google_access_token = '', google_refresh_token = '', google_token_expiry = NULL, updated_at = NOW()
		WHERE id = $1
	`, userID)
	return err
}

type rowScanner interface {
	Scan(dest ...any) error
}

func (s *Store) scanUser(row rowScanner) (*User, error) {
	u, err := scanUserRow(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return u, err
}

func scanUserRow(row rowScanner) (*User, error) {
	var u User
	err := row.Scan(
		&u.ID, &u.Email, &u.Name, &u.PasswordHash, &u.BotName, &u.AutoJoinEnabled,
		&u.PreferredLanguage, &u.GoogleRefreshToken, &u.GoogleAccessToken, &u.GoogleTokenExpiry,
		&u.BotStorageState, &u.CreatedAt, &u.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	u.GoogleConnected = u.GoogleRefreshToken != ""
	u.BotSessionSaved = strings.TrimSpace(u.BotStorageState) != ""
	return &u, nil
}

// --- Meetings ---

func (s *Store) CreateMeeting(ctx context.Context, m *Meeting) error {
	if m.ID == uuid.Nil {
		m.ID = uuid.New()
	}
	if m.Status == "" {
		m.Status = "scheduled"
	}
	if m.Source == "" {
		m.Source = "manual"
	}
	return s.pool.QueryRow(ctx, `
		INSERT INTO meetings (
			id, user_id, title, meet_url, calendar_event_id, source, status,
			scheduled_start, scheduled_end, language, audio_path
		)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
		RETURNING created_at, updated_at
	`, m.ID, m.UserID, m.Title, m.MeetURL, m.CalendarEventID, m.Source, m.Status,
		m.ScheduledStart, m.ScheduledEnd, m.Language, m.AudioPath).Scan(&m.CreatedAt, &m.UpdatedAt)
}

func (s *Store) UpsertCalendarMeeting(ctx context.Context, m *Meeting) error {
	if m.ID == uuid.Nil {
		m.ID = uuid.New()
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO meetings (
			id, user_id, title, meet_url, calendar_event_id, source, status,
			scheduled_start, scheduled_end, language
		)
		VALUES ($1, $2, $3, $4, $5, 'calendar', 'scheduled', $6, $7, $8)
		ON CONFLICT (user_id, calendar_event_id) WHERE calendar_event_id <> ''
		DO UPDATE SET
			title = EXCLUDED.title,
			meet_url = EXCLUDED.meet_url,
			scheduled_start = EXCLUDED.scheduled_start,
			scheduled_end = EXCLUDED.scheduled_end,
			updated_at = NOW()
		WHERE meetings.status = 'scheduled'
	`, m.ID, m.UserID, m.Title, m.MeetURL, m.CalendarEventID, m.ScheduledStart, m.ScheduledEnd, m.Language)
	return err
}

func (s *Store) GetMeeting(ctx context.Context, userID, meetingID uuid.UUID) (*Meeting, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT id, user_id, title, meet_url, calendar_event_id, source, status, error_message,
		       scheduled_start, scheduled_end, started_at, ended_at, duration_sec, language,
		       audio_path, summary_json, created_at, updated_at
		FROM meetings
		WHERE id = $1 AND user_id = $2
	`, meetingID, userID)
	m, err := scanMeetingRow(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return m, err
}

func (s *Store) GetMeetingByID(ctx context.Context, meetingID uuid.UUID) (*Meeting, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT id, user_id, title, meet_url, calendar_event_id, source, status, error_message,
		       scheduled_start, scheduled_end, started_at, ended_at, duration_sec, language,
		       audio_path, summary_json, created_at, updated_at
		FROM meetings
		WHERE id = $1
	`, meetingID)
	m, err := scanMeetingRow(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return m, err
}

func (s *Store) ListMeetings(ctx context.Context, userID uuid.UUID, query string) ([]Meeting, error) {
	var rows pgx.Rows
	var err error
	if strings.TrimSpace(query) == "" {
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, title, meet_url, calendar_event_id, source, status, error_message,
			       scheduled_start, scheduled_end, started_at, ended_at, duration_sec, language,
			       audio_path, summary_json, created_at, updated_at
			FROM meetings
			WHERE user_id = $1
			ORDER BY COALESCE(scheduled_start, created_at) DESC
			LIMIT 100
		`, userID)
	} else {
		pattern := "%" + strings.TrimSpace(query) + "%"
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, title, meet_url, calendar_event_id, source, status, error_message,
			       scheduled_start, scheduled_end, started_at, ended_at, duration_sec, language,
			       audio_path, summary_json, created_at, updated_at
			FROM meetings
			WHERE user_id = $1 AND (title ILIKE $2 OR COALESCE(summary_json->>'overview', '') ILIKE $2)
			ORDER BY COALESCE(scheduled_start, created_at) DESC
			LIMIT 100
		`, userID, pattern)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Meeting
	for rows.Next() {
		m, err := scanMeetingRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *m)
	}
	return out, rows.Err()
}

// ListDueScheduledMeetings returns calendar meetings starting within the next window (or slightly past start) that haven't been joined yet.
func (s *Store) ListDueScheduledMeetings(ctx context.Context, leadTime time.Duration) ([]Meeting, error) {
	now := time.Now()
	upper := now.Add(leadTime)
	lower := now.Add(-15 * time.Minute)
	rows, err := s.pool.Query(ctx, `
		SELECT m.id, m.user_id, m.title, m.meet_url, m.calendar_event_id, m.source, m.status, m.error_message,
		       m.scheduled_start, m.scheduled_end, m.started_at, m.ended_at, m.duration_sec, m.language,
		       m.audio_path, m.summary_json, m.created_at, m.updated_at
		FROM meetings m
		JOIN users u ON u.id = m.user_id
		WHERE m.status = 'scheduled'
		  AND m.meet_url <> ''
		  AND u.auto_join_enabled = TRUE
		  AND m.scheduled_start IS NOT NULL
		  AND m.scheduled_start <= $1
		  AND m.scheduled_start >= $2
		ORDER BY m.scheduled_start ASC
	`, upper, lower)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Meeting
	for rows.Next() {
		m, err := scanMeetingRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *m)
	}
	return out, rows.Err()
}

func (s *Store) UpdateMeetingStatus(ctx context.Context, meetingID uuid.UUID, status, errMsg string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE meetings
		SET status = $2,
		    error_message = $3,
		    started_at = CASE WHEN $2 = 'in_call' AND started_at IS NULL THEN NOW() ELSE started_at END,
		    ended_at = CASE WHEN $2 IN ('completed', 'failed', 'processing') AND ended_at IS NULL AND started_at IS NOT NULL THEN NOW() ELSE ended_at END,
		    updated_at = NOW()
		WHERE id = $1
	`, meetingID, status, errMsg)
	return err
}

func (s *Store) UpdateMeetingTitle(ctx context.Context, userID, meetingID uuid.UUID, title string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE meetings SET title = $3, updated_at = NOW()
		WHERE id = $1 AND user_id = $2
	`, meetingID, userID, strings.TrimSpace(title))
	return err
}

func (s *Store) UpdateMeetingAudio(ctx context.Context, meetingID uuid.UUID, audioPath string, durationSec float64) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE meetings SET audio_path = $2, duration_sec = $3, updated_at = NOW()
		WHERE id = $1
	`, meetingID, audioPath, durationSec)
	return err
}

func (s *Store) SaveMeetingResults(ctx context.Context, meetingID uuid.UUID, language string, durationSec float64, summary *MeetingSummary) error {
	summaryBytes, err := json.Marshal(summary)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		UPDATE meetings
		SET status = 'completed',
		    error_message = '',
		    language = COALESCE(NULLIF($2, ''), language),
		    duration_sec = CASE WHEN $3 > 0 THEN $3 ELSE duration_sec END,
		    summary_json = $4,
		    updated_at = NOW()
		WHERE id = $1
	`, meetingID, language, durationSec, summaryBytes)
	return err
}

func (s *Store) DeleteMeeting(ctx context.Context, userID, meetingID uuid.UUID) (string, error) {
	var audioPath string
	err := s.pool.QueryRow(ctx, `
		DELETE FROM meetings WHERE id = $1 AND user_id = $2
		RETURNING audio_path
	`, meetingID, userID).Scan(&audioPath)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return audioPath, err
}

func scanMeetingRow(row rowScanner) (*Meeting, error) {
	var m Meeting
	var summaryBytes []byte
	err := row.Scan(
		&m.ID, &m.UserID, &m.Title, &m.MeetURL, &m.CalendarEventID, &m.Source, &m.Status, &m.ErrorMessage,
		&m.ScheduledStart, &m.ScheduledEnd, &m.StartedAt, &m.EndedAt, &m.DurationSec, &m.Language,
		&m.AudioPath, &summaryBytes, &m.CreatedAt, &m.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	m.HasAudio = m.AudioPath != ""
	if len(summaryBytes) > 0 {
		var sum MeetingSummary
		if err := json.Unmarshal(summaryBytes, &sum); err == nil {
			m.Summary = &sum
		}
	}
	return &m, nil
}

// --- Transcripts & Chunks ---

func (s *Store) ReplaceTranscriptSegments(ctx context.Context, meetingID uuid.UUID, segments []TranscriptSegment) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `DELETE FROM transcript_segments WHERE meeting_id = $1`, meetingID); err != nil {
		return err
	}
	for i, seg := range segments {
		if _, err := tx.Exec(ctx, `
			INSERT INTO transcript_segments (meeting_id, seq, speaker_name, start_sec, end_sec, text)
			VALUES ($1, $2, $3, $4, $5, $6)
		`, meetingID, i, seg.SpeakerName, seg.StartSec, seg.EndSec, seg.Text); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Store) ListTranscriptSegments(ctx context.Context, meetingID uuid.UUID) ([]TranscriptSegment, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, meeting_id, seq, speaker_name, start_sec, end_sec, text
		FROM transcript_segments
		WHERE meeting_id = $1
		ORDER BY seq ASC
	`, meetingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []TranscriptSegment
	for rows.Next() {
		var seg TranscriptSegment
		if err := rows.Scan(&seg.ID, &seg.MeetingID, &seg.Seq, &seg.SpeakerName, &seg.StartSec, &seg.EndSec, &seg.Text); err != nil {
			return nil, err
		}
		out = append(out, seg)
	}
	return out, rows.Err()
}

func (s *Store) ReplaceTranscriptChunks(ctx context.Context, meetingID uuid.UUID, chunks []TranscriptChunk) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, `DELETE FROM transcript_chunks WHERE meeting_id = $1`, meetingID); err != nil {
		return err
	}
	for _, c := range chunks {
		var vecLiteral *string
		if len(c.Embedding) > 0 {
			lit := formatVectorLiteral(c.Embedding)
			vecLiteral = &lit
		}
		if vecLiteral != nil {
			_, err = tx.Exec(ctx, `
				INSERT INTO transcript_chunks (meeting_id, user_id, chunk_index, start_sec, end_sec, content, embedding)
				VALUES ($1, $2, $3, $4, $5, $6, $7::vector)
			`, meetingID, c.UserID, c.ChunkIndex, c.StartSec, c.EndSec, c.Content, *vecLiteral)
		} else {
			_, err = tx.Exec(ctx, `
				INSERT INTO transcript_chunks (meeting_id, user_id, chunk_index, start_sec, end_sec, content)
				VALUES ($1, $2, $3, $4, $5, $6)
			`, meetingID, c.UserID, c.ChunkIndex, c.StartSec, c.EndSec, c.Content)
		}
		if err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Store) SearchChunksFTS(ctx context.Context, userID uuid.UUID, meetingID *uuid.UUID, query string, limit int) ([]SearchHit, error) {
	if limit <= 0 {
		limit = 8
	}
	var rows pgx.Rows
	var err error
	if meetingID != nil {
		rows, err = s.pool.Query(ctx, `
			SELECT c.meeting_id, m.title, c.start_sec, c.end_sec, c.content,
			       ts_rank(c.tsv, websearch_to_tsquery('simple', $3)) AS score
			FROM transcript_chunks c
			JOIN meetings m ON m.id = c.meeting_id
			WHERE c.user_id = $1 AND c.meeting_id = $2
			  AND c.tsv @@ websearch_to_tsquery('simple', $3)
			ORDER BY score DESC
			LIMIT $4
		`, userID, *meetingID, query, limit)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT c.meeting_id, m.title, c.start_sec, c.end_sec, c.content,
			       ts_rank(c.tsv, websearch_to_tsquery('simple', $2)) AS score
			FROM transcript_chunks c
			JOIN meetings m ON m.id = c.meeting_id
			WHERE c.user_id = $1
			  AND c.tsv @@ websearch_to_tsquery('simple', $2)
			ORDER BY score DESC
			LIMIT $3
		`, userID, query, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var hits []SearchHit
	for rows.Next() {
		var h SearchHit
		if err := rows.Scan(&h.MeetingID, &h.MeetingTitle, &h.StartSec, &h.EndSec, &h.Content, &h.Score); err != nil {
			return nil, err
		}
		hits = append(hits, h)
	}
	return hits, rows.Err()
}

func (s *Store) SearchChunksVector(ctx context.Context, userID uuid.UUID, meetingID *uuid.UUID, embedding []float32, limit int) ([]SearchHit, error) {
	if len(embedding) == 0 {
		return nil, nil
	}
	if limit <= 0 {
		limit = 8
	}
	vec := formatVectorLiteral(embedding)
	var rows pgx.Rows
	var err error
	if meetingID != nil {
		rows, err = s.pool.Query(ctx, `
			SELECT c.meeting_id, m.title, c.start_sec, c.end_sec, c.content,
			       1 - (c.embedding <=> $3::vector) AS score
			FROM transcript_chunks c
			JOIN meetings m ON m.id = c.meeting_id
			WHERE c.user_id = $1 AND c.meeting_id = $2 AND c.embedding IS NOT NULL
			ORDER BY c.embedding <=> $3::vector ASC
			LIMIT $4
		`, userID, *meetingID, vec, limit)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT c.meeting_id, m.title, c.start_sec, c.end_sec, c.content,
			       1 - (c.embedding <=> $2::vector) AS score
			FROM transcript_chunks c
			JOIN meetings m ON m.id = c.meeting_id
			WHERE c.user_id = $1 AND c.embedding IS NOT NULL
			ORDER BY c.embedding <=> $2::vector ASC
			LIMIT $3
		`, userID, vec, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var hits []SearchHit
	for rows.Next() {
		var h SearchHit
		if err := rows.Scan(&h.MeetingID, &h.MeetingTitle, &h.StartSec, &h.EndSec, &h.Content, &h.Score); err != nil {
			return nil, err
		}
		hits = append(hits, h)
	}
	return hits, rows.Err()
}

func (s *Store) ListRecentMeetingOverviews(ctx context.Context, userID uuid.UUID, limit int) ([]Meeting, error) {
	if limit <= 0 {
		limit = 10
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, user_id, title, meet_url, calendar_event_id, source, status, error_message,
		       scheduled_start, scheduled_end, started_at, ended_at, duration_sec, language,
		       audio_path, summary_json, created_at, updated_at
		FROM meetings
		WHERE user_id = $1 AND status = 'completed'
		ORDER BY created_at DESC
		LIMIT $2
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Meeting
	for rows.Next() {
		m, err := scanMeetingRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *m)
	}
	return out, rows.Err()
}

// --- Chat Messages ---

func (s *Store) AppendChatMessage(ctx context.Context, userID uuid.UUID, meetingID *uuid.UUID, role, content string) (*ChatMessage, error) {
	msg := &ChatMessage{
		UserID:    userID,
		MeetingID: meetingID,
		Role:      role,
		Content:   content,
	}
	err := s.pool.QueryRow(ctx, `
		INSERT INTO chat_messages (user_id, meeting_id, role, content)
		VALUES ($1, $2, $3, $4)
		RETURNING id, created_at
	`, userID, meetingID, role, content).Scan(&msg.ID, &msg.CreatedAt)
	return msg, err
}

func (s *Store) ListChatMessages(ctx context.Context, userID uuid.UUID, meetingID *uuid.UUID, limit int) ([]ChatMessage, error) {
	if limit <= 0 {
		limit = 40
	}
	var rows pgx.Rows
	var err error
	if meetingID != nil {
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, meeting_id, role, content, created_at
			FROM chat_messages
			WHERE user_id = $1 AND meeting_id = $2
			ORDER BY id ASC
			LIMIT $3
		`, userID, *meetingID, limit)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, meeting_id, role, content, created_at
			FROM chat_messages
			WHERE user_id = $1 AND meeting_id IS NULL
			ORDER BY id ASC
			LIMIT $2
		`, userID, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []ChatMessage
	for rows.Next() {
		var m ChatMessage
		if err := rows.Scan(&m.ID, &m.UserID, &m.MeetingID, &m.Role, &m.Content, &m.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func formatVectorLiteral(v []float32) string {
	var b strings.Builder
	b.Grow(len(v) * 10)
	b.WriteByte('[')
	for i, val := range v {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(fmt.Sprintf("%.6f", val))
	}
	b.WriteByte(']')
	return b.String()
}
