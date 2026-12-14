CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    bot_name TEXT NOT NULL DEFAULT 'Notulensi Bot',
    auto_join_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    preferred_language TEXT NOT NULL DEFAULT '',
    google_refresh_token TEXT NOT NULL DEFAULT '',
    google_access_token TEXT NOT NULL DEFAULT '',
    google_token_expiry TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS meetings (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    meet_url TEXT NOT NULL DEFAULT '',
    calendar_event_id TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual', -- 'manual' | 'calendar' | 'upload'
    status TEXT NOT NULL DEFAULT 'scheduled', -- 'scheduled' | 'joining' | 'waiting_room' | 'in_call' | 'processing' | 'completed' | 'failed'
    error_message TEXT NOT NULL DEFAULT '',
    scheduled_start TIMESTAMPTZ,
    scheduled_end TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    duration_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
    language TEXT NOT NULL DEFAULT '',
    audio_path TEXT NOT NULL DEFAULT '',
    summary_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_meetings_user_created ON meetings (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meetings_status_sched ON meetings (status, scheduled_start);
CREATE UNIQUE INDEX IF NOT EXISTS idx_meetings_user_cal_event
    ON meetings (user_id, calendar_event_id)
    WHERE calendar_event_id <> '';

CREATE TABLE IF NOT EXISTS transcript_segments (
    id BIGSERIAL PRIMARY KEY,
    meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    speaker_name TEXT NOT NULL,
    start_sec DOUBLE PRECISION NOT NULL,
    end_sec DOUBLE PRECISION NOT NULL,
    text TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_segments_meeting_seq ON transcript_segments (meeting_id, seq);

CREATE TABLE IF NOT EXISTS transcript_chunks (
    id BIGSERIAL PRIMARY KEY,
    meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL,
    start_sec DOUBLE PRECISION NOT NULL,
    end_sec DOUBLE PRECISION NOT NULL,
    content TEXT NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
    embedding vector(1536)
);

CREATE INDEX IF NOT EXISTS idx_chunks_meeting ON transcript_chunks (meeting_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_chunks_user ON transcript_chunks (user_id);
CREATE INDEX IF NOT EXISTS idx_chunks_tsv ON transcript_chunks USING GIN (tsv);

CREATE TABLE IF NOT EXISTS chat_messages (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE, -- NULL means global Ask AI chat
    role TEXT NOT NULL, -- 'user' | 'assistant'
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_user_meeting ON chat_messages (user_id, meeting_id, id);
