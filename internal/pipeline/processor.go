package pipeline

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/ai"
	"github.com/notulensi/notulensi/internal/aligner"
	"github.com/notulensi/notulensi/internal/bot"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
	"github.com/notulensi/notulensi/internal/stt"
)

type Processor struct {
	cfg    *config.Config
	store  *db.Store
	groq   *stt.GroqClient
	ai     *ai.Client
	botMgr *bot.Manager
	log    *slog.Logger
}

func NewProcessor(cfg *config.Config, store *db.Store, groq *stt.GroqClient, aiClient *ai.Client, log *slog.Logger) *Processor {
	p := &Processor{
		cfg:   cfg,
		store: store,
		groq:  groq,
		ai:    aiClient,
		log:   log,
	}
	p.botMgr = bot.NewManager(cfg, store, log, p.HandleBotFinished)
	return p
}

func (p *Processor) BotManager() *bot.Manager {
	return p.botMgr
}

// HandleBotFinished is called after a Google Meet bot exits.
func (p *Processor) HandleBotFinished(ctx context.Context, meetingID uuid.UUID, audioPath string, spans []bot.SpeakerSpan, botErr string) {
	info, statErr := os.Stat(audioPath)
	if statErr != nil || info.Size() < 1024 {
		msg := botErr
		if msg == "" {
			msg = "no audio recorded (bot could not join or meeting had no audio)"
		}
		_ = p.store.UpdateMeetingStatus(ctx, meetingID, "failed", msg)
		return
	}

	dur := stt.ProbeDuration(ctx, audioPath)
	_ = p.store.UpdateMeetingAudio(ctx, meetingID, audioPath, dur)

	if err := p.ProcessAudio(ctx, meetingID, audioPath, spans); err != nil {
		p.log.Error("process bot audio failed", "meeting_id", meetingID, "err", err)
		_ = p.store.UpdateMeetingStatus(ctx, meetingID, "failed", err.Error())
	}
}

// ProcessAudio runs Groq Whisper STT, Speaker Alignment, LLM Summarization, and RAG Indexing.
func (p *Processor) ProcessAudio(ctx context.Context, meetingID uuid.UUID, audioPath string, spans []bot.SpeakerSpan) error {
	if err := p.store.UpdateMeetingStatus(ctx, meetingID, "processing", ""); err != nil {
		return err
	}

	meeting, err := p.store.GetMeetingByID(ctx, meetingID)
	if err != nil {
		return err
	}

	res, err := p.groq.TranscribeFile(ctx, audioPath, meeting.Language)
	if err != nil {
		return fmt.Errorf("transcription failed: %w", err)
	}

	segments := aligner.Align(meetingID, res.Segments, spans)
	if err := p.store.ReplaceTranscriptSegments(ctx, meetingID, segments); err != nil {
		return fmt.Errorf("save transcript: %w", err)
	}

	lang := res.Language
	if lang == "" {
		lang = meeting.Language
	}

	summary, err := p.ai.Summarize(ctx, meeting.Title, lang, segments)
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

// StartAutoJoinLoop checks upcoming scheduled calendar meetings and dispatches bots automatically.
func (p *Processor) StartAutoJoinLoop(ctx context.Context) {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			p.dispatchDueMeetings(ctx)
		}
	}
}

func (p *Processor) dispatchDueMeetings(ctx context.Context) {
	due, err := p.store.ListDueScheduledMeetings(ctx, 2*time.Minute)
	if err != nil {
		p.log.Warn("list due meetings failed", "err", err)
		return
	}
	for i := range due {
		m := due[i]
		if p.botMgr.IsActive(m.ID) {
			continue
		}
		user, err := p.store.GetUserByID(ctx, m.UserID)
		if err != nil {
			continue
		}
		botName := strings.TrimSpace(user.BotName)
		if botName == "" {
			botName = p.cfg.DefaultBotName
		}
		p.log.Info("auto-joining scheduled meeting", "meeting_id", m.ID, "title", m.Title)
		if err := p.botMgr.StartBot(ctx, &m, botName, user.BotStorageState); err != nil {
			p.log.Warn("auto-join start bot failed", "meeting_id", m.ID, "err", err)
			_ = p.store.UpdateMeetingStatus(ctx, m.ID, "failed", err.Error())
		}
	}
}
