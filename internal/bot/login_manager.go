package bot

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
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

type LoginState struct {
	Active   bool   `json:"active"`
	Status   string `json:"status"` // "idle" | "starting" | "ready" | "success" | "error"
	URL      string `json:"url,omitempty"`
	ImageB64 string `json:"image_b64,omitempty"`
	Error    string `json:"error,omitempty"`
}

type LoginInput struct {
	Type string  `json:"type"` // "click" | "type" | "key"
	X    float64 `json:"x,omitempty"`
	Y    float64 `json:"y,omitempty"`
	Text string  `json:"text,omitempty"`
	Key  string  `json:"key,omitempty"`
}

type loginSession struct {
	mu     sync.Mutex
	state  LoginState
	cancel context.CancelFunc
	stdin  io.WriteCloser
}

type loginEvent struct {
	Event        string `json:"event"`
	URL          string `json:"url,omitempty"`
	Image        string `json:"image,omitempty"`
	StorageState string `json:"storage_state,omitempty"`
	Message      string `json:"message,omitempty"`
}

// LoginManager runs interactive Playwright Google sign-in sessions for the Settings UI.
type LoginManager struct {
	cfg   *config.Config
	store *db.Store
	log   *slog.Logger

	mu       sync.Mutex
	sessions map[uuid.UUID]*loginSession
}

func NewLoginManager(cfg *config.Config, store *db.Store, log *slog.Logger) *LoginManager {
	return &LoginManager{
		cfg:      cfg,
		store:    store,
		log:      log,
		sessions: make(map[uuid.UUID]*loginSession),
	}
}

func (lm *LoginManager) Start(userID uuid.UUID) error {
	if runtime.GOOS != "linux" {
		return errors.New("interactive browser login requires Linux container runtime")
	}

	lm.Stop(userID)

	scriptPath := filepath.Join(filepath.Dir(lm.cfg.BotScriptPath), "google-login.mjs")
	profileDir := filepath.Join(os.TempDir(), "meet-login-"+strings.ReplaceAll(userID.String(), "-", "")[:12])
	_ = os.MkdirAll(profileDir, 0o755)

	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Minute)
	cmd := exec.CommandContext(ctx, "node", scriptPath, "--profile-dir", profileDir)

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		cancel()
		return err
	}
	stdin, err := cmd.StdinPipe()
	if err != nil {
		cancel()
		return err
	}
	stderr, _ := cmd.StderrPipe()

	if err := cmd.Start(); err != nil {
		cancel()
		return err
	}

	sess := &loginSession{
		state:  LoginState{Active: true, Status: "starting"},
		cancel: cancel,
		stdin:  stdin,
	}

	lm.mu.Lock()
	lm.sessions[userID] = sess
	lm.mu.Unlock()

	go func() {
		sc := bufio.NewScanner(stderr)
		for sc.Scan() {
			lm.log.Info("google-login stderr", "user_id", userID, "line", sc.Text())
		}
	}()

	go func() {
		defer func() {
			cancel()
			_ = os.RemoveAll(profileDir)
			sess.mu.Lock()
			sess.state.Active = false
			if sess.state.Status == "starting" || sess.state.Status == "ready" {
				sess.state.Status = "idle"
			}
			sess.mu.Unlock()
		}()

		sc := bufio.NewScanner(stdout)
		// Increase buffer for base64 JPEG frames (up to 4 MB)
		sc.Buffer(make([]byte, 64*1024), 4*1024*1024)

		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if line == "" {
				continue
			}
			var ev loginEvent
			if err := json.Unmarshal([]byte(line), &ev); err != nil {
				continue
			}

			switch ev.Event {
			case "frame":
				sess.mu.Lock()
				sess.state.Active = true
				sess.state.Status = "ready"
				sess.state.URL = ev.URL
				sess.state.ImageB64 = ev.Image
				sess.mu.Unlock()

			case "logged_in":
				if err := lm.store.UpdateUserBotSession(context.Background(), userID, ev.StorageState); err != nil {
					lm.log.Error("save bot login state failed", "user_id", userID, "err", err)
					sess.mu.Lock()
					sess.state.Status = "error"
					sess.state.Error = err.Error()
					sess.mu.Unlock()
				} else {
					lm.log.Info("saved interactive Google Meet bot session", "user_id", userID)
					sess.mu.Lock()
					sess.state.Status = "success"
					sess.state.Active = false
					sess.mu.Unlock()
				}

			case "error":
				sess.mu.Lock()
				sess.state.Status = "error"
				sess.state.Error = ev.Message
				sess.state.Active = false
				sess.mu.Unlock()
			}
		}

		_ = cmd.Wait()
	}()

	return nil
}

func (lm *LoginManager) State(userID uuid.UUID) LoginState {
	lm.mu.Lock()
	sess, ok := lm.sessions[userID]
	lm.mu.Unlock()
	if !ok {
		return LoginState{Active: false, Status: "idle"}
	}
	sess.mu.Lock()
	defer sess.mu.Unlock()
	return sess.state
}

func (lm *LoginManager) SendInput(userID uuid.UUID, input LoginInput) error {
	lm.mu.Lock()
	sess, ok := lm.sessions[userID]
	lm.mu.Unlock()
	if !ok {
		return errors.New("no active login session")
	}
	b, err := json.Marshal(input)
	if err != nil {
		return err
	}
	sess.mu.Lock()
	defer sess.mu.Unlock()
	if !sess.state.Active || sess.stdin == nil {
		return errors.New("login session is not active")
	}
	_, err = sess.stdin.Write(append(b, '\n'))
	return err
}

func (lm *LoginManager) Stop(userID uuid.UUID) {
	lm.mu.Lock()
	sess, ok := lm.sessions[userID]
	if ok {
		delete(lm.sessions, userID)
	}
	lm.mu.Unlock()
	if !ok {
		return
	}
	sess.mu.Lock()
	if sess.stdin != nil {
		_, _ = sess.stdin.Write([]byte(`{"type":"stop"}` + "\n"))
	}
	sess.mu.Unlock()
	sess.cancel()
}
