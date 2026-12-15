package pipeline

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/ai"
	"github.com/notulensi/notulensi/internal/aligner"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
	"github.com/notulensi/notulensi/internal/stt"
)

type Processor struct {
	cfg   *config.Config
	store *db.Store
	groq  *stt.GroqClient
	ai    *ai.Client
	log   *slog.Logger
}

func NewProcessor(cfg *config.Config, store *db.Store, groq *stt.GroqClient, aiClient *ai.Client, log *slog.Logger) *Processor {
	return &Processor{
		cfg:   cfg,
		store: store,
		groq:  groq,
		ai:    aiClient,
		log:   log,
	}
}

// ProcessAudio runs Groq Whisper STT, Speaker Alignment, LLM Summarization, and RAG Indexing
// using the meeting owner's personal Groq API Key (or server fallback key if set).
func (p *Processor) ProcessAudio(ctx context.Context, meetingID uuid.UUID, audioPath string, spans []aligner.SpeakerSpan) error {
	if err := p.store.UpdateMeetingStatus(ctx, meetingID, "processing", ""); err != nil {
		return err
	}

	meeting, err := p.store.GetMeetingByID(ctx, meetingID)
	if err != nil {
		return err
	}

	user, err := p.store.GetUserByID(ctx, meeting.UserID)
	if err != nil {
		return err
	}

	userKeys := user.EffectiveGroqKeys()

	res, err := p.groq.TranscribeFile(ctx, userKeys, audioPath, meeting.Language)
	if err != nil {
		return fmt.Errorf("transcription failed: %w", err)
	}

	segments := aligner.Align(meetingID, res.Segments, spans)
	if len(spans) == 0 && len(segments) > 0 {
		segments = p.ai.InferSpeakers(ctx, userKeys, meeting.Title, segments)
	}
	if err := p.store.ReplaceTranscriptSegments(ctx, meetingID, segments); err != nil {
		return fmt.Errorf("save transcript: %w", err)
	}

	lang := res.Language
	if lang == "" {
		lang = meeting.Language
	}

	summary, err := p.ai.Summarize(ctx, userKeys, meeting.Title, lang, segments)
	if err != nil {
		p.log.Warn("ai summarize failed; saving fallback", "meeting_id", meetingID, "err", err)
		summary = &db.MeetingSummary{
			Overview: "Transcription succeeded, but AI summarization failed: " + err.Error(),
		}
	}

	if err := p.ai.BuildAndStoreChunks(ctx, meeting.UserID, meetingID, segments); err != nil {
		p.log.Warn("store search chunks failed", "meeting_id", meetingID, "err", err)
	}

	dur := res.Duration
	if dur <= 0 {
		dur = stt.ProbeDuration(ctx, audioPath)
	}
	return p.store.SaveMeetingResults(ctx, meetingID, lang, dur, summary)
}
