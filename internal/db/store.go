package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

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

// --- Users & Super Admin ---

func (s *Store) CountUsers(ctx context.Context) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM users`).Scan(&n)
	return n, err
}

func (s *Store) CreateUser(ctx context.Context, email, name, passwordHash, role string) (*User, error) {
	if role == "" {
		role = "user"
	}
	u := &User{
		ID:           uuid.New(),
		Email:        strings.ToLower(strings.TrimSpace(email)),
		Name:         strings.TrimSpace(name),
		PasswordHash: passwordHash,
		Role:         role,
		IsActive:     true,
	}
	err := s.pool.QueryRow(ctx, `
		INSERT INTO users (id, email, name, password_hash, role, is_active)
		VALUES ($1, $2, $3, $4, $5, TRUE)
		RETURNING created_at, updated_at
	`, u.ID, u.Email, u.Name, u.PasswordHash, u.Role).Scan(&u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func (s *Store) EnsureSuperAdmin(ctx context.Context, email, name, passwordHash string) error {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	if cleanEmail == "" || passwordHash == "" {
		return nil
	}
	cleanName := strings.TrimSpace(name)
	if cleanName == "" {
		cleanName = "Super Admin"
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO users (id, email, name, password_hash, role, is_active)
		VALUES ($1, $2, $3, $4, 'superadmin', TRUE)
		ON CONFLICT (email) DO UPDATE SET
			name = EXCLUDED.name,
			password_hash = EXCLUDED.password_hash,
			role = 'superadmin',
			is_active = TRUE,
			updated_at = NOW()
	`, uuid.New(), cleanEmail, cleanName, passwordHash)
	return err
}

func (s *Store) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	return s.scanUser(s.pool.QueryRow(ctx, `
		SELECT id, email, name, password_hash, role, is_active, preferred_language, groq_api_key, groq_api_keys, created_at, updated_at
		FROM users WHERE email = $1
	`, strings.ToLower(strings.TrimSpace(email))))
}

func (s *Store) GetUserByID(ctx context.Context, id uuid.UUID) (*User, error) {
	return s.scanUser(s.pool.QueryRow(ctx, `
		SELECT id, email, name, password_hash, role, is_active, preferred_language, groq_api_key, groq_api_keys, created_at, updated_at
		FROM users WHERE id = $1
	`, id))
}

func (s *Store) UpdateUserSettings(ctx context.Context, userID uuid.UUID, name, preferredLang string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE users
		SET name = $2, preferred_language = $3, updated_at = NOW()
		WHERE id = $1
	`, userID, name, preferredLang)
	return err
}

func (s *Store) AddUserGroqKey(ctx context.Context, userID uuid.UUID, label, rawKey string) error {
	cleanKey := strings.TrimSpace(rawKey)
	if cleanKey == "" {
		return errors.New("API key tidak boleh kosong")
	}
	u, err := s.GetUserByID(ctx, userID)
	if err != nil {
		return err
	}
	entries := append([]GroqKeyEntry{}, u.GroqAPIKeysRaw...)
	for _, e := range entries {
		if e.Key == cleanKey {
			return errors.New("API key tersebut sudah terdaftar")
		}
	}
	cleanLabel := strings.TrimSpace(label)
	if cleanLabel == "" {
		cleanLabel = fmt.Sprintf("Groq Key #%d", len(entries)+1)
	}
	entries = append(entries, GroqKeyEntry{
		ID:    uuid.NewString(),
		Label: cleanLabel,
		Key:   cleanKey,
	})
	return s.saveGroqKeys(ctx, userID, entries)
}

func (s *Store) DeleteUserGroqKey(ctx context.Context, userID uuid.UUID, keyID string) error {
	u, err := s.GetUserByID(ctx, userID)
	if err != nil {
		return err
	}
	var kept []GroqKeyEntry
	for _, e := range u.GroqAPIKeysRaw {
		if e.ID != keyID {
			kept = append(kept, e)
		}
	}
	return s.saveGroqKeys(ctx, userID, kept)
}

func (s *Store) UpdateUserGroqKey(ctx context.Context, userID uuid.UUID, groqAPIKey string) error {
	k := strings.TrimSpace(groqAPIKey)
	if k == "" {
		return s.saveGroqKeys(ctx, userID, nil)
	}
	return s.saveGroqKeys(ctx, userID, []GroqKeyEntry{{
		ID:    uuid.NewString(),
		Label: "Primary Key",
		Key:   k,
	}})
}

func (s *Store) saveGroqKeys(ctx context.Context, userID uuid.UUID, entries []GroqKeyEntry) error {
	if entries == nil {
		entries = []GroqKeyEntry{}
	}
	b, err := json.Marshal(entries)
	if err != nil {
		return err
	}
	firstKey := ""
	if len(entries) > 0 {
		firstKey = entries[0].Key
	}
	_, err = s.pool.Exec(ctx, `
		UPDATE users
		SET groq_api_key = $2, groq_api_keys = $3, updated_at = NOW()
		WHERE id = $1
	`, userID, firstKey, b)
	return err
}

func (s *Store) ListUsersWithStats(ctx context.Context) ([]User, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT u.id, u.email, u.name, u.password_hash, u.role, u.is_active,
		       u.preferred_language, u.groq_api_key, u.groq_api_keys, u.created_at, u.updated_at,
		       COUNT(m.id)::int AS meeting_count
		FROM users u
		LEFT JOIN meetings m ON m.user_id = u.id
		GROUP BY u.id
		ORDER BY u.created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []User
	for rows.Next() {
		var u User
		var keysBytes []byte
		if err := rows.Scan(
			&u.ID, &u.Email, &u.Name, &u.PasswordHash, &u.Role, &u.IsActive,
			&u.PreferredLanguage, &u.GroqAPIKey, &keysBytes, &u.CreatedAt, &u.UpdatedAt, &u.MeetingCount,
		); err != nil {
			return nil, err
		}
		decorateUser(&u, keysBytes)
		out = append(out, u)
	}
	return out, rows.Err()
}

func (s *Store) AdminUpdateUser(ctx context.Context, userID uuid.UUID, name, role string, isActive bool, newPasswordHash string) error {
	if newPasswordHash != "" {
		_, err := s.pool.Exec(ctx, `
			UPDATE users
			SET name = $2, role = $3, is_active = $4, password_hash = $5, updated_at = NOW()
			WHERE id = $1
		`, userID, name, role, isActive, newPasswordHash)
		return err
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE users
		SET name = $2, role = $3, is_active = $4, updated_at = NOW()
		WHERE id = $1
	`, userID, name, role, isActive)
	return err
}

func (s *Store) AdminDeleteUser(ctx context.Context, userID uuid.UUID) ([]string, error) {
	rows, err := s.pool.Query(ctx, `SELECT audio_path FROM meetings WHERE user_id = $1 AND audio_path <> ''`, userID)
	if err != nil {
		return nil, err
	}
	var audioPaths []string
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err == nil && p != "" {
			audioPaths = append(audioPaths, p)
		}
	}
	rows.Close()

	res, err := s.pool.Exec(ctx, `DELETE FROM users WHERE id = $1`, userID)
	if err != nil {
		return nil, err
	}
	if res.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return audioPaths, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func (s *Store) scanUser(row rowScanner) (*User, error) {
	var u User
	var keysBytes []byte
	err := row.Scan(
		&u.ID, &u.Email, &u.Name, &u.PasswordHash, &u.Role, &u.IsActive,
		&u.PreferredLanguage, &u.GroqAPIKey, &keysBytes, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	decorateUser(&u, keysBytes)
	return &u, nil
}

func maskKey(k string) string {
	if len(k) > 8 {
		return k[:4] + "••••" + k[len(k)-4:]
	}
	return "••••"
}

func decorateUser(u *User, keysBytes []byte) {
	var raw []GroqKeyEntry
	if len(keysBytes) > 0 {
		_ = json.Unmarshal(keysBytes, &raw)
	}
	if len(raw) == 0 && strings.TrimSpace(u.GroqAPIKey) != "" {
		raw = []GroqKeyEntry{{
			ID:    u.ID.String(),
			Label: "Primary Key",
			Key:   strings.TrimSpace(u.GroqAPIKey),
		}}
	}
	u.GroqAPIKeysRaw = raw
	u.GroqKeys = make([]GroqKeyEntry, 0, len(raw))
	for _, e := range raw {
		if strings.TrimSpace(e.Key) == "" {
			continue
		}
		u.GroqKeys = append(u.GroqKeys, GroqKeyEntry{
			ID:    e.ID,
			Label: e.Label,
			Mask:  maskKey(e.Key),
		})
	}
	u.GroqKeySet = len(u.GroqKeys) > 0
	if u.GroqKeySet {
		u.GroqKeyMask = u.GroqKeys[0].Mask
	}
}

// --- Meetings ---

func (s *Store) CreateMeeting(ctx context.Context, m *Meeting) error {
	if m.ID == uuid.Nil {
		m.ID = uuid.New()
	}
	if m.Status == "" {
		m.Status = "processing"
	}
	if m.Source == "" {
		m.Source = "upload"
	}
	return s.pool.QueryRow(ctx, `
		INSERT INTO meetings (id, user_id, title, source, status, language, audio_path)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING created_at, updated_at
	`, m.ID, m.UserID, m.Title, m.Source, m.Status, m.Language, m.AudioPath).Scan(&m.CreatedAt, &m.UpdatedAt)
}

func (s *Store) GetMeeting(ctx context.Context, userID, meetingID uuid.UUID) (*Meeting, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT id, user_id, title, source, status, error_message, duration_sec, language,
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
		SELECT id, user_id, title, source, status, error_message, duration_sec, language,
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
			SELECT id, user_id, title, source, status, error_message, duration_sec, language,
			       audio_path, summary_json, created_at, updated_at
			FROM meetings
			WHERE user_id = $1
			ORDER BY created_at DESC
			LIMIT 100
		`, userID)
	} else {
		pattern := "%" + strings.TrimSpace(query) + "%"
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, title, source, status, error_message, duration_sec, language,
			       audio_path, summary_json, created_at, updated_at
			FROM meetings
			WHERE user_id = $1 AND (title ILIKE $2 OR COALESCE(summary_json->>'overview', '') ILIKE $2)
			ORDER BY created_at DESC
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

func (s *Store) UpdateMeetingStatus(ctx context.Context, meetingID uuid.UUID, status, errMsg string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE meetings
		SET status = $2, error_message = $3, updated_at = NOW()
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
		&m.ID, &m.UserID, &m.Title, &m.Source, &m.Status, &m.ErrorMessage,
		&m.DurationSec, &m.Language, &m.AudioPath, &summaryBytes, &m.CreatedAt, &m.UpdatedAt,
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

func (s *Store) RenameMeetingSpeaker(ctx context.Context, meetingID uuid.UUID, segmentID int64, oldSpeaker, newSpeaker string, applyToAll bool) error {
	cleanNew := strings.TrimSpace(newSpeaker)
	if cleanNew == "" {
		return errors.New("nama pembicara tidak boleh kosong")
	}
	if applyToAll && strings.TrimSpace(oldSpeaker) != "" {
		_, err := s.pool.Exec(ctx, `
			UPDATE transcript_segments
			SET speaker_name = $3
			WHERE meeting_id = $1 AND speaker_name = $2
		`, meetingID, strings.TrimSpace(oldSpeaker), cleanNew)
		return err
	}
	if segmentID <= 0 {
		return errors.New("segment_id atau old_speaker wajib diisi")
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE transcript_segments
		SET speaker_name = $3
		WHERE meeting_id = $1 AND id = $2
	`, meetingID, segmentID, cleanNew)
	return err
}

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
		SELECT id, user_id, title, source, status, error_message, duration_sec, language,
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

// --- Chat Sessions & Messages ---

func (s *Store) CreateChatSession(ctx context.Context, userID uuid.UUID, meetingID *uuid.UUID, title string) (*ChatSession, error) {
	cleanTitle := strings.TrimSpace(title)
	if cleanTitle == "" {
		cleanTitle = "Percakapan Baru"
	}
	sess := &ChatSession{
		ID:        uuid.New(),
		UserID:    userID,
		MeetingID: meetingID,
		Title:     cleanTitle,
	}
	err := s.pool.QueryRow(ctx, `
		INSERT INTO chat_sessions (id, user_id, meeting_id, title)
		VALUES ($1, $2, $3, $4)
		RETURNING created_at, updated_at
	`, sess.ID, sess.UserID, sess.MeetingID, sess.Title).Scan(&sess.CreatedAt, &sess.UpdatedAt)
	return sess, err
}

func (s *Store) ListChatSessions(ctx context.Context, userID uuid.UUID, meetingID *uuid.UUID) ([]ChatSession, error) {
	var rows pgx.Rows
	var err error
	if meetingID != nil {
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, meeting_id, title, created_at, updated_at
			FROM chat_sessions
			WHERE user_id = $1 AND meeting_id = $2
			ORDER BY updated_at DESC
			LIMIT 50
		`, userID, *meetingID)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, meeting_id, title, created_at, updated_at
			FROM chat_sessions
			WHERE user_id = $1 AND meeting_id IS NULL
			ORDER BY updated_at DESC
			LIMIT 50
		`, userID)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []ChatSession
	for rows.Next() {
		var cs ChatSession
		if err := rows.Scan(&cs.ID, &cs.UserID, &cs.MeetingID, &cs.Title, &cs.CreatedAt, &cs.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, cs)
	}
	return out, rows.Err()
}

func (s *Store) GetChatSession(ctx context.Context, userID, sessionID uuid.UUID) (*ChatSession, error) {
	var cs ChatSession
	err := s.pool.QueryRow(ctx, `
		SELECT id, user_id, meeting_id, title, created_at, updated_at
		FROM chat_sessions
		WHERE id = $1 AND user_id = $2
	`, sessionID, userID).Scan(&cs.ID, &cs.UserID, &cs.MeetingID, &cs.Title, &cs.CreatedAt, &cs.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &cs, err
}

func (s *Store) UpdateChatSessionTitle(ctx context.Context, userID, sessionID uuid.UUID, title string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE chat_sessions SET title = $3, updated_at = NOW()
		WHERE id = $1 AND user_id = $2
	`, sessionID, userID, strings.TrimSpace(title))
	return err
}

func (s *Store) DeleteChatSession(ctx context.Context, userID, sessionID uuid.UUID) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM chat_sessions WHERE id = $1 AND user_id = $2`, sessionID, userID)
	return err
}

func (s *Store) DeleteAllChatSessions(ctx context.Context, userID uuid.UUID, meetingID *uuid.UUID) error {
	if meetingID != nil {
		_, err := s.pool.Exec(ctx, `DELETE FROM chat_sessions WHERE user_id = $1 AND meeting_id = $2`, userID, *meetingID)
		return err
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM chat_sessions WHERE user_id = $1 AND meeting_id IS NULL`, userID)
	return err
}

func (s *Store) AppendChatMessage(ctx context.Context, userID uuid.UUID, meetingID, sessionID *uuid.UUID, role, content string) (*ChatMessage, error) {
	msg := &ChatMessage{
		UserID:    userID,
		MeetingID: meetingID,
		SessionID: sessionID,
		Role:      role,
		Content:   content,
	}
	err := s.pool.QueryRow(ctx, `
		INSERT INTO chat_messages (user_id, meeting_id, session_id, role, content)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id, created_at
	`, userID, meetingID, sessionID, role, content).Scan(&msg.ID, &msg.CreatedAt)
	if err == nil && sessionID != nil {
		_, _ = s.pool.Exec(ctx, `UPDATE chat_sessions SET updated_at = NOW() WHERE id = $1`, *sessionID)
	}
	return msg, err
}

func (s *Store) ListChatMessagesBySession(ctx context.Context, userID, sessionID uuid.UUID, limit int) ([]ChatMessage, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, user_id, meeting_id, session_id, role, content, created_at
		FROM chat_messages
		WHERE user_id = $1 AND session_id = $2
		ORDER BY id ASC
		LIMIT $3
	`, userID, sessionID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []ChatMessage
	for rows.Next() {
		var m ChatMessage
		if err := rows.Scan(&m.ID, &m.UserID, &m.MeetingID, &m.SessionID, &m.Role, &m.Content, &m.CreatedAt); err != nil {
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
