package bot

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
)

// SpeakerSpan represents a period when a specific participant was actively speaking.
type SpeakerSpan struct {
	Speaker  string  `json:"speaker"`
	StartSec float64 `json:"start_sec"`
	EndSec   float64 `json:"end_sec"`
}

// CompletionHandler is invoked after the bot finishes recording audio for a meeting.
type CompletionHandler func(ctx context.Context, meetingID uuid.UUID, audioPath string, spans []SpeakerSpan, botErr string)

type botEvent struct {
	Event   string `json:"event"`
	Name    string `json:"name,omitempty"`
	Message string `json:"message,omitempty"`
	Reason  string `json:"reason,omitempty"`
	TsMs    int64  `json:"ts_ms,omitempty"`
}

type runningSession struct {
	meetingID uuid.UUID
	cancel    context.CancelFunc
	stopFn    func()
}

// Manager orchestrates headless Google Meet bot processes and isolated PulseAudio/FFmpeg capture.
type Manager struct {
	cfg        *config.Config
	store      *db.Store
	log        *slog.Logger
	onComplete CompletionHandler

	sem      chan struct{}
	mu       sync.Mutex
	sessions map[uuid.UUID]*runningSession
}

func NewManager(cfg *config.Config, store *db.Store, log *slog.Logger, onComplete CompletionHandler) *Manager {
	return &Manager{
		cfg:        cfg,
		store:      store,
		log:        log,
		onComplete: onComplete,
		sem:        make(chan struct{}, cfg.MaxConcurrentBots),
		sessions:   make(map[uuid.UUID]*runningSession),
	}
}

func (m *Manager) IsActive(meetingID uuid.UUID) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	_, ok := m.sessions[meetingID]
	return ok
}

func (m *Manager) ActiveCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.sessions)
}

func (m *Manager) StopBot(meetingID uuid.UUID) bool {
	m.mu.Lock()
	sess, ok := m.sessions[meetingID]
	m.mu.Unlock()
	if !ok {
		return false
	}
	if sess.stopFn != nil {
		sess.stopFn()
	}
	sess.cancel()
	return true
}

// StartBot launches a Google Meet bot session asynchronously.
func (m *Manager) StartBot(parentCtx context.Context, meeting *db.Meeting, botName, botStorageState string) error {
	if runtime.GOOS != "linux" {
		return errors.New("live Meet bot requires Linux + PulseAudio + Chromium (run via Docker image)")
	}
	if strings.TrimSpace(meeting.MeetURL) == "" {
		return errors.New("meeting URL is empty")
	}
	if botName == "" {
		botName = m.cfg.DefaultBotName
	}

	m.mu.Lock()
	if _, exists := m.sessions[meeting.ID]; exists {
		m.mu.Unlock()
		return errors.New("bot already running for this meeting")
	}

	select {
	case m.sem <- struct{}{}:
	default:
		m.mu.Unlock()
		return fmt.Errorf("max concurrent bots (%d) reached; try again shortly", m.cfg.MaxConcurrentBots)
	}

	ctx, cancel := context.WithCancel(parentCtx)
	sess := &runningSession{
		meetingID: meeting.ID,
		cancel:    cancel,
	}
	m.sessions[meeting.ID] = sess
	m.mu.Unlock()

	if err := m.store.UpdateMeetingStatus(parentCtx, meeting.ID, "joining", ""); err != nil {
		m.log.Warn("failed to set joining status", "meeting_id", meeting.ID, "err", err)
	}

	go func() {
		defer func() {
			cancel()
			m.mu.Lock()
			delete(m.sessions, meeting.ID)
			m.mu.Unlock()
			<-m.sem
		}()

		m.runSession(ctx, sess, meeting, botName, botStorageState)
	}()

	return nil
}

func (m *Manager) runSession(ctx context.Context, sess *runningSession, meeting *db.Meeting, botName, botStorageState string) {
	shortID := strings.ReplaceAll(meeting.ID.String(), "-", "")[:12]
	sinkName := "meet_" + shortID
	profileDir := filepath.Join(os.TempDir(), "meet-profiles", shortID)
	audioPath := filepath.Join(m.cfg.AudioDir, meeting.ID.String()+".ogg")
	_ = os.MkdirAll(filepath.Dir(audioPath), 0o755)
	_ = os.MkdirAll(profileDir, 0o755)
	defer func() {
		_ = os.RemoveAll(profileDir)
	}()

	// 1. Create isolated PulseAudio null sink for this meeting
	moduleID, err := createPulseSink(sinkName)
	if err != nil {
		m.log.Error("create pulse sink failed", "meeting_id", meeting.ID, "err", err)
		_ = m.store.UpdateMeetingStatus(context.Background(), meeting.ID, "failed", "PulseAudio sink error: "+err.Error())
		return
	}
	defer unloadPulseModule(moduleID)

	// 2. Spawn Node.js Playwright Meet bot
	botArgs := []string{
		m.cfg.BotScriptPath,
		"--url", meeting.MeetURL,
		"--name", botName,
		"--profile-dir", profileDir,
		"--join-timeout-ms", fmt.Sprintf("%d", m.cfg.BotJoinTimeoutSec*1000),
		"--max-duration-ms", fmt.Sprintf("%d", m.cfg.BotMaxDurationMin*60*1000),
	}
	if strings.TrimSpace(botStorageState) != "" {
		cookiesPath := filepath.Join(profileDir, "cookies.json")
		if err := os.WriteFile(cookiesPath, []byte(botStorageState), 0o600); err == nil {
			botArgs = append(botArgs, "--cookies-file", cookiesPath)
		}
	}
	botCmd := exec.CommandContext(ctx, "node", botArgs...)
	botCmd.Env = append(os.Environ(), "PULSE_SINK="+sinkName)

	stdout, err := botCmd.StdoutPipe()
	if err != nil {
		_ = m.store.UpdateMeetingStatus(context.Background(), meeting.ID, "failed", err.Error())
		return
	}
	stderr, _ := botCmd.StderrPipe()
	stdin, _ := botCmd.StdinPipe()

	sess.stopFn = func() {
		if stdin != nil {
			_, _ = stdin.Write([]byte("stop\n"))
		}
	}

	if err := botCmd.Start(); err != nil {
		_ = m.store.UpdateMeetingStatus(context.Background(), meeting.ID, "failed", "start bot: "+err.Error())
		return
	}

	go func() {
		sc := bufio.NewScanner(stderr)
		for sc.Scan() {
			m.log.Info("bot stderr", "meeting_id", meeting.ID, "line", sc.Text())
		}
	}()

	var (
		ffmpegCmd   *exec.Cmd
		recordStart time.Time
		spans       []SpeakerSpan
		lastBotErr  string
	)

	stopFFmpeg := func() {
		if ffmpegCmd == nil || ffmpegCmd.Process == nil {
			return
		}
		_ = ffmpegCmd.Process.Signal(os.Interrupt)
		done := make(chan error, 1)
		go func() { done <- ffmpegCmd.Wait() }()
		select {
		case <-done:
		case <-time.After(8 * time.Second):
			_ = ffmpegCmd.Process.Kill()
			<-done
		}
		ffmpegCmd = nil
	}
	defer stopFFmpeg()

	scanner := bufio.NewScanner(stdout)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var ev botEvent
		if err := json.Unmarshal([]byte(line), &ev); err != nil {
			continue
		}

		switch ev.Event {
		case "waiting_room":
			_ = m.store.UpdateMeetingStatus(context.Background(), meeting.ID, "waiting_room", "")

		case "joined":
			_ = m.store.UpdateMeetingStatus(context.Background(), meeting.ID, "in_call", "")
			recordStart = time.Now()
			ffmpegCmd = exec.Command(
				"ffmpeg",
				"-y",
				"-f", "pulse",
				"-i", sinkName+".monitor",
				"-ac", "1",
				"-ar", "16000",
				"-c:a", "libopus",
				"-b:a", "32k",
				audioPath,
			)
			if err := ffmpegCmd.Start(); err != nil {
				lastBotErr = "failed to start ffmpeg recorder: " + err.Error()
				m.log.Error("ffmpeg start failed", "meeting_id", meeting.ID, "err", err)
			} else {
				m.log.Info("recording started", "meeting_id", meeting.ID, "sink", sinkName)
			}

		case "speaker":
			if recordStart.IsZero() || strings.TrimSpace(ev.Name) == "" {
				continue
			}
			sec := time.Since(recordStart).Seconds()
			if len(spans) > 0 {
				prev := &spans[len(spans)-1]
				if prev.Speaker == ev.Name && sec-prev.EndSec < 3.5 {
					prev.EndSec = sec + 1.5
					continue
				}
				if prev.EndSec > sec {
					prev.EndSec = sec
				}
			}
			spans = append(spans, SpeakerSpan{
				Speaker:  strings.TrimSpace(ev.Name),
				StartSec: sec,
				EndSec:   sec + 2.0,
			})

		case "error":
			lastBotErr = ev.Message
			m.log.Warn("bot event error", "meeting_id", meeting.ID, "msg", ev.Message)
		}
	}

	_ = botCmd.Wait()
	stopFFmpeg()

	if m.onComplete != nil {
		m.onComplete(context.Background(), meeting.ID, audioPath, spans, lastBotErr)
	}
}

func createPulseSink(sinkName string) (string, error) {
	cmd := exec.Command(
		"pactl", "load-module", "module-null-sink",
		"sink_name="+sinkName,
		"sink_properties=device.description="+sinkName,
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("%w: %s", err, strings.TrimSpace(string(out)))
	}
	return strings.TrimSpace(string(out)), nil
}

func unloadPulseModule(moduleID string) {
	if moduleID == "" {
		return
	}
	_ = exec.Command("pactl", "unload-module", moduleID).Run()
}
