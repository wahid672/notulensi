ALTER TABLE users
    ADD COLUMN IF NOT EXISTS groq_api_keys JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Backfill existing single groq_api_key into groq_api_keys array
UPDATE users
SET groq_api_keys = jsonb_build_array(
    jsonb_build_object(
        'id', id::text,
        'label', 'Primary Key',
        'key', groq_api_key
    )
)
WHERE groq_api_key <> '' AND jsonb_array_length(groq_api_keys) = 0;

CREATE TABLE IF NOT EXISTS chat_sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'Percakapan Baru',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions (user_id, meeting_id, updated_at DESC);

ALTER TABLE chat_messages
    ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES chat_sessions(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages (session_id, id);

-- Migrate existing chat_messages without session_id into default sessions
DO $$
DECLARE
    grp RECORD;
    new_sid UUID;
BEGIN
    FOR grp IN
        SELECT DISTINCT user_id, meeting_id
        FROM chat_messages
        WHERE session_id IS NULL
    LOOP
        new_sid := md5(grp.user_id::text || ':' || COALESCE(grp.meeting_id::text, 'global'))::uuid;
        INSERT INTO chat_sessions (id, user_id, meeting_id, title)
        VALUES (new_sid, grp.user_id, grp.meeting_id, 'Percakapan Sebelumnya')
        ON CONFLICT (id) DO NOTHING;

        UPDATE chat_messages
        SET session_id = new_sid
        WHERE user_id = grp.user_id
          AND ((meeting_id IS NULL AND grp.meeting_id IS NULL) OR meeting_id = grp.meeting_id)
          AND session_id IS NULL;
    END LOOP;
END $$;
