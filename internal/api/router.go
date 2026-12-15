package api

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/ai"
	"github.com/notulensi/notulensi/internal/aligner"
	"github.com/notulensi/notulensi/internal/api/extdist"
	"github.com/notulensi/notulensi/internal/api/webdist"
	"github.com/notulensi/notulensi/internal/auth"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
	"github.com/notulensi/notulensi/internal/pipeline"
	"github.com/notulensi/notulensi/internal/stt"
)

type Server struct {
	cfg       *config.Config
	store     *db.Store
	groq      *stt.GroqClient
	ai        *ai.Client
	processor *pipeline.Processor
	limiter   *auth.RateLimiter
	log       *slog.Logger
}

func NewServer(
	cfg *config.Config,
	store *db.Store,
	groq *stt.GroqClient,
	aiClient *ai.Client,
	proc *pipeline.Processor,
	log *slog.Logger,
) *Server {
	return &Server{
		cfg:       cfg,
		store:     store,
		groq:      groq,
		ai:        aiClient,
		processor: proc,
		limiter:   auth.NewRateLimiter(10, time.Minute),
		log:       log,
	}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RealIP)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(corsMiddleware)

	// SEO static files
	r.Get("/robots.txt", s.handleRobots)
	r.Get("/sitemap.xml", s.handleSitemap)

	r.Route("/api", func(r chi.Router) {
		r.Get("/health", s.handleHealth)
		r.Get("/system/capabilities", s.handleCapabilities)
		r.Get("/extension/download", s.handleDownloadExtension)
		r.Get("/auth/captcha", s.handleGetCaptcha)
		r.Post("/auth/register", s.handleRegister)
		r.Post("/auth/login", s.handleLogin)

		r.Group(func(r chi.Router) {
			r.Use(auth.Middleware(s.cfg.JWTSecret))
			r.Use(s.requireActiveUser)

			r.Get("/me", s.handleMe)
			r.Put("/me/settings", s.handleUpdateSettings)
			r.Put("/me/groq-key", s.handleUpdateGroqKey)
			r.Post("/me/groq-keys", s.handleAddGroqKeys)
			r.Delete("/me/groq-keys/{keyId}", s.handleDeleteGroqKey)

			r.Get("/meetings", s.handleListMeetings)
			r.Post("/meetings/upload", s.handleUploadMeeting)
			r.Get("/meetings/{id}", s.handleGetMeeting)
			r.Patch("/meetings/{id}", s.handleUpdateMeeting)
			r.Delete("/meetings/{id}", s.handleDeleteMeeting)
			r.Post("/meetings/{id}/reprocess", s.handleReprocessMeeting)
			r.Post("/meetings/{id}/infer-speakers", s.handleInferSpeakers)
			r.Patch("/meetings/{id}/speakers", s.handleRenameSpeaker)
			r.Get("/meetings/{id}/audio", s.handleGetAudio)
			r.Get("/meetings/{id}/chat/sessions", s.handleListMeetingChatSessions)
			r.Post("/meetings/{id}/chat/sessions", s.handleCreateMeetingChatSession)
			r.Delete("/meetings/{id}/chat/sessions", s.handleDeleteAllMeetingChatSessions)
			r.Delete("/meetings/{id}/chat/sessions/{sessionId}", s.handleDeleteChatSession)
			r.Get("/meetings/{id}/chat", s.handleListMeetingChat)
			r.Post("/meetings/{id}/chat", s.handleAskMeeting)

			r.Get("/chat/sessions", s.handleListGlobalChatSessions)
			r.Post("/chat/sessions", s.handleCreateGlobalChatSession)
			r.Delete("/chat/sessions", s.handleDeleteAllGlobalChatSessions)
			r.Delete("/chat/sessions/{sessionId}", s.handleDeleteChatSession)
			r.Get("/chat", s.handleListGlobalChat)
			r.Post("/chat", s.handleAskGlobal)
			r.Get("/search", s.handleSearch)

			// Super Admin routes
			r.Route("/admin", func(r chi.Router) {
				r.Use(s.requireSuperAdmin)
				r.Get("/users", s.handleAdminListUsers)
				r.Post("/users", s.handleAdminCreateUser)
				r.Patch("/users/{id}", s.handleAdminUpdateUser)
				r.Delete("/users/{id}", s.handleAdminDeleteUser)
			})
		})
	})

	// Serve embedded React SPA
	distFS, err := fs.Sub(webdist.FS, "dist")
	if err == nil {
		fileServer := http.FileServer(http.FS(distFS))
		r.NotFound(func(w http.ResponseWriter, req *http.Request) {
			if strings.HasPrefix(req.URL.Path, "/api/") {
				writeError(w, http.StatusNotFound, "endpoint not found")
				return
			}
			cleanPath := strings.TrimPrefix(filepath.ToSlash(req.URL.Path), "/")
			if cleanPath != "" {
				if f, err := distFS.Open(cleanPath); err == nil {
					_ = f.Close()
					fileServer.ServeHTTP(w, req)
					return
				}
			}
			indexBytes, err := fs.ReadFile(distFS, "index.html")
			if err != nil {
				http.Error(w, "UI not built", http.StatusNotFound)
				return
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write(indexBytes)
		})
	}

	return r
}

func (s *Server) requireActiveUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uid, ok := auth.UserIDFromContext(r.Context())
		if !ok {
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		user, err := s.store.GetUserByID(r.Context(), uid)
		if err != nil || !user.IsActive {
			writeError(w, http.StatusForbidden, "akun tidak aktif atau tidak ditemukan")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) requireSuperAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uid, _ := auth.UserIDFromContext(r.Context())
		user, err := s.store.GetUserByID(r.Context(), uid)
		if err != nil || user.Role != "superadmin" {
			writeError(w, http.StatusForbidden, "hanya super admin yang memiliki akses")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) handleRobots(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = fmt.Fprintf(w, "User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: %s/sitemap.xml\n", s.cfg.AppBaseURL)
}

func (s *Server) handleSitemap(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	_, _ = fmt.Fprintf(w, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>%s/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>
  <url><loc>%s/login</loc><changefreq>monthly</changefreq><priority>0.6</priority></url>
</urlset>`, s.cfg.AppBaseURL, s.cfg.AppBaseURL)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if err := s.store.Ping(r.Context()); err != nil {
		writeError(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

func (s *Server) handleCapabilities(w http.ResponseWriter, r *http.Request) {
	userCount, _ := s.store.CountUsers(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"server_groq_fallback": s.groq.Configured(),
		"embedding_configured": s.cfg.EmbeddingConfigured(),
		"allow_signup":         s.cfg.AllowSignup || userCount == 0,
	})
}

func (s *Server) handleDownloadExtension(w http.ResponseWriter, r *http.Request) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	subFS, err := fs.Sub(extdist.FS, "files")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "extension files unavailable")
		return
	}

	err = fs.WalkDir(subFS, ".", func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil || d.IsDir() {
			return walkErr
		}
		var data []byte
		if p == "config.json" {
			data, _ = json.MarshalIndent(map[string]string{
				"server_url": s.cfg.AppBaseURL,
			}, "", "  ")
		} else {
			data, err = fs.ReadFile(subFS, p)
			if err != nil {
				return err
			}
		}
		fw, err := zw.Create("notulensi-extension/" + p)
		if err != nil {
			return err
		}
		_, err = fw.Write(data)
		return err
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to package extension")
		return
	}
	if err := zw.Close(); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to finalize zip")
		return
	}

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="notulensi-extension.zip"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}

func (s *Server) handleGetCaptcha(w http.ResponseWriter, r *http.Request) {
	q, tok, err := auth.GenerateMathCaptcha(s.cfg.JWTSecret)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "gagal membuat captcha")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"question": q,
		"token":    tok,
	})
}

func (s *Server) checkAuthRateLimit(w http.ResponseWriter, r *http.Request) bool {
	ip := auth.ClientIP(r)
	allowed, retrySec := s.limiter.Allow(ip)
	if !allowed {
		w.Header().Set("Retry-After", fmt.Sprintf("%d", retrySec))
		writeError(w, http.StatusTooManyRequests, fmt.Sprintf("Terlalu banyak percobaan. Coba lagi dalam %d detik.", retrySec))
		return false
	}
	return true
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	if !s.checkAuthRateLimit(w, r) {
		return
	}
	var req struct {
		Email         string `json:"email"`
		Name          string `json:"name"`
		Password      string `json:"password"`
		CaptchaToken  string `json:"captcha_token"`
		CaptchaAnswer string `json:"captcha_answer"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if err := auth.VerifyMathCaptcha(s.cfg.JWTSecret, req.CaptchaToken, req.CaptchaAnswer); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	req.Email = strings.TrimSpace(strings.ToLower(req.Email))
	req.Name = strings.TrimSpace(req.Name)
	if req.Email == "" || !strings.Contains(req.Email, "@") || len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "email valid dan password minimal 6 karakter wajib diisi")
		return
	}
	if req.Name == "" {
		req.Name = strings.Split(req.Email, "@")[0]
	}

	count, err := s.store.CountUsers(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to check users")
		return
	}
	if count > 0 && !s.cfg.AllowSignup {
		writeError(w, http.StatusForbidden, "pendaftaran akun baru sedang ditutup")
		return
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to hash password")
		return
	}

	role := "user"
	if count == 0 && s.cfg.SuperAdminEmail == "" {
		role = "superadmin"
	}

	user, err := s.store.CreateUser(r.Context(), req.Email, req.Name, hash, role)
	if err != nil {
		writeError(w, http.StatusConflict, "email sudah terdaftar")
		return
	}
	tok, err := auth.IssueToken(s.cfg.JWTSecret, user.ID, user.Email)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to issue token")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"token": tok, "user": user})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if !s.checkAuthRateLimit(w, r) {
		return
	}
	var req struct {
		Email         string `json:"email"`
		Password      string `json:"password"`
		CaptchaToken  string `json:"captcha_token"`
		CaptchaAnswer string `json:"captcha_answer"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if err := auth.VerifyMathCaptcha(s.cfg.JWTSecret, req.CaptchaToken, req.CaptchaAnswer); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	user, err := s.store.GetUserByEmail(r.Context(), req.Email)
	if err != nil || !auth.CheckPassword(user.PasswordHash, req.Password) {
		writeError(w, http.StatusUnauthorized, "email atau password salah")
		return
	}
	if !user.IsActive {
		writeError(w, http.StatusForbidden, "akun Anda dinonaktifkan oleh admin")
		return
	}

	tok, err := auth.IssueToken(s.cfg.JWTSecret, user.ID, user.Email)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to issue token")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"token": tok, "user": user})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	user, err := s.store.GetUserByID(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	writeJSON(w, http.StatusOK, user)
}

func (s *Server) handleUpdateSettings(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	var req struct {
		Name              string `json:"name"`
		PreferredLanguage string `json:"preferred_language"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if err := s.store.UpdateUserSettings(r.Context(), uid, strings.TrimSpace(req.Name), strings.TrimSpace(req.PreferredLanguage)); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	user, _ := s.store.GetUserByID(r.Context(), uid)
	writeJSON(w, http.StatusOK, user)
}

func (s *Server) handleUpdateGroqKey(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	var req struct {
		GroqAPIKey string `json:"groq_api_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if err := s.store.UpdateUserGroqKey(r.Context(), uid, strings.TrimSpace(req.GroqAPIKey)); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	user, _ := s.store.GetUserByID(r.Context(), uid)
	writeJSON(w, http.StatusOK, user)
}

func (s *Server) handleAddGroqKeys(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	var req struct {
		Label      string `json:"label"`
		GroqAPIKey string `json:"groq_api_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	rawLines := strings.FieldsFunc(req.GroqAPIKey, func(r rune) bool {
		return r == '\n' || r == '\r' || r == ','
	})
	added := 0
	var lastErr error
	for i, line := range rawLines {
		k := strings.TrimSpace(line)
		if k == "" {
			continue
		}
		lbl := strings.TrimSpace(req.Label)
		if lbl != "" && len(rawLines) > 1 {
			lbl = fmt.Sprintf("%s #%d", lbl, i+1)
		}
		if err := s.store.AddUserGroqKey(r.Context(), uid, lbl, k); err != nil {
			lastErr = err
		} else {
			added++
		}
	}
	if added == 0 {
		msg := "masukkan minimal 1 Groq API key"
		if lastErr != nil {
			msg = lastErr.Error()
		}
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	user, _ := s.store.GetUserByID(r.Context(), uid)
	writeJSON(w, http.StatusOK, user)
}

func (s *Server) handleDeleteGroqKey(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	keyID := chi.URLParam(r, "keyId")
	if err := s.store.DeleteUserGroqKey(r.Context(), uid, keyID); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	user, _ := s.store.GetUserByID(r.Context(), uid)
	writeJSON(w, http.StatusOK, user)
}

// --- Super Admin User Management ---

func (s *Server) handleAdminListUsers(w http.ResponseWriter, r *http.Request) {
	users, err := s.store.ListUsersWithStats(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if users == nil {
		users = []db.User{}
	}
	writeJSON(w, http.StatusOK, users)
}

func (s *Server) handleAdminCreateUser(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email    string `json:"email"`
		Name     string `json:"name"`
		Password string `json:"password"`
		Role     string `json:"role"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	req.Email = strings.TrimSpace(strings.ToLower(req.Email))
	req.Name = strings.TrimSpace(req.Name)
	if req.Email == "" || !strings.Contains(req.Email, "@") || len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "email valid dan password min 6 karakter wajib diisi")
		return
	}
	if req.Name == "" {
		req.Name = strings.Split(req.Email, "@")[0]
	}
	role := "user"
	if req.Role == "superadmin" {
		role = "superadmin"
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to hash password")
		return
	}
	u, err := s.store.CreateUser(r.Context(), req.Email, req.Name, hash, role)
	if err != nil {
		writeError(w, http.StatusConflict, "email sudah terdaftar")
		return
	}
	writeJSON(w, http.StatusCreated, u)
}

func (s *Server) handleAdminUpdateUser(w http.ResponseWriter, r *http.Request) {
	adminID, _ := auth.UserIDFromContext(r.Context())
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	existing, err := s.store.GetUserByID(r.Context(), targetID)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}

	var req struct {
		Name     string `json:"name"`
		Role     string `json:"role"`
		IsActive *bool  `json:"is_active"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = existing.Name
	}
	role := existing.Role
	if req.Role == "user" || req.Role == "superadmin" {
		role = req.Role
	}
	isActive := existing.IsActive
	if req.IsActive != nil {
		isActive = *req.IsActive
	}
	if targetID == adminID {
		role = "superadmin"
		isActive = true
	}

	var passHash string
	if strings.TrimSpace(req.Password) != "" {
		if len(req.Password) < 6 {
			writeError(w, http.StatusBadRequest, "password baru minimal 6 karakter")
			return
		}
		passHash, err = auth.HashPassword(req.Password)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to hash password")
			return
		}
	}

	if err := s.store.AdminUpdateUser(r.Context(), targetID, name, role, isActive, passHash); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	updated, _ := s.store.GetUserByID(r.Context(), targetID)
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleAdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	adminID, _ := auth.UserIDFromContext(r.Context())
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	if targetID == adminID {
		writeError(w, http.StatusBadRequest, "tidak dapat menghapus akun sendiri")
		return
	}
	audioPaths, err := s.store.AdminDeleteUser(r.Context(), targetID)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "user not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	for _, p := range audioPaths {
		_ = os.Remove(p)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

// --- Meetings ---

func (s *Server) handleListMeetings(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	q := r.URL.Query().Get("q")
	meetings, err := s.store.ListMeetings(r.Context(), uid, q)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if meetings == nil {
		meetings = []db.Meeting{}
	}
	writeJSON(w, http.StatusOK, meetings)
}

func (s *Server) handleUploadMeeting(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	user, err := s.store.GetUserByID(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 500<<20)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "failed to parse upload (max 500MB)")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "file field is required")
		return
	}
	defer file.Close()

	title := strings.TrimSpace(r.FormValue("title"))
	if title == "" {
		title = strings.TrimSuffix(header.Filename, filepath.Ext(header.Filename))
	}
	lang := strings.TrimSpace(r.FormValue("language"))
	if lang == "" {
		lang = user.PreferredLanguage
	}
	var spans []aligner.SpeakerSpan
	source := "upload"
	if rawSpans := strings.TrimSpace(r.FormValue("speaker_spans")); rawSpans != "" {
		if err := json.Unmarshal([]byte(rawSpans), &spans); err == nil && len(spans) > 0 {
			source = "extension"
		}
	}

	meetingID := uuid.New()
	_ = os.MkdirAll(s.cfg.AudioDir, 0o755)
	ext := strings.ToLower(filepath.Ext(header.Filename))
	if ext == "" {
		ext = ".audio"
	}
	rawPath := filepath.Join(s.cfg.AudioDir, meetingID.String()+"_raw"+ext)
	finalOggPath := filepath.Join(s.cfg.AudioDir, meetingID.String()+".ogg")

	dst, err := os.Create(rawPath)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save uploaded file")
		return
	}
	if _, err := io.Copy(dst, file); err != nil {
		_ = dst.Close()
		_ = os.Remove(rawPath)
		writeError(w, http.StatusInternalServerError, "failed to write uploaded file")
		return
	}
	_ = dst.Close()

	m := &db.Meeting{
		ID:        meetingID,
		UserID:    uid,
		Title:     title,
		Source:    source,
		Status:    "processing",
		Language:  lang,
		AudioPath: rawPath,
	}
	if err := s.store.CreateMeeting(r.Context(), m); err != nil {
		_ = os.Remove(rawPath)
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	go func() {
		bg := context.Background()
		audioToUse := rawPath
		if err := stt.NormalizeToOpus(bg, rawPath, finalOggPath); err == nil {
			_ = os.Remove(rawPath)
			audioToUse = finalOggPath
			dur := stt.ProbeDuration(bg, finalOggPath)
			_ = s.store.UpdateMeetingAudio(bg, meetingID, finalOggPath, dur)
		}
		if err := s.processor.ProcessAudio(bg, meetingID, audioToUse, spans); err != nil {
			s.log.Error("upload processing failed", "meeting_id", meetingID, "err", err)
			_ = s.store.UpdateMeetingStatus(bg, meetingID, "failed", err.Error())
		}
	}()

	writeJSON(w, http.StatusCreated, m)
}

func (s *Server) handleGetMeeting(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	m, err := s.store.GetMeeting(r.Context(), uid, id)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "meeting not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	segments, err := s.store.ListTranscriptSegments(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if segments == nil {
		segments = []db.TranscriptSegment{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"meeting":  m,
		"segments": segments,
	})
}

func (s *Server) handleUpdateMeeting(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	var req struct {
		Title string `json:"title"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Title) == "" {
		writeError(w, http.StatusBadRequest, "title is required")
		return
	}
	if err := s.store.UpdateMeetingTitle(r.Context(), uid, id, req.Title); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	m, _ := s.store.GetMeeting(r.Context(), uid, id)
	writeJSON(w, http.StatusOK, m)
}

func (s *Server) handleDeleteMeeting(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	audioPath, err := s.store.DeleteMeeting(r.Context(), uid, id)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			writeError(w, http.StatusNotFound, "meeting not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if audioPath != "" {
		_ = os.Remove(audioPath)
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleReprocessMeeting(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	m, err := s.store.GetMeeting(r.Context(), uid, id)
	if err != nil {
		writeError(w, http.StatusNotFound, "meeting not found")
		return
	}
	if m.AudioPath == "" {
		writeError(w, http.StatusBadRequest, "no audio file available for this meeting")
		return
	}
	if _, err := os.Stat(m.AudioPath); err != nil {
		writeError(w, http.StatusNotFound, "audio file missing on disk")
		return
	}
	_ = s.store.UpdateMeetingStatus(r.Context(), id, "processing", "")
	go func() {
		if err := s.processor.ProcessAudio(context.Background(), id, m.AudioPath, nil); err != nil {
			_ = s.store.UpdateMeetingStatus(context.Background(), id, "failed", err.Error())
		}
	}()
	writeJSON(w, http.StatusAccepted, map[string]string{"status": "processing"})
}

func (s *Server) handleInferSpeakers(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	m, err := s.store.GetMeeting(r.Context(), uid, id)
	if err != nil {
		writeError(w, http.StatusNotFound, "meeting not found")
		return
	}
	user, err := s.store.GetUserByID(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	segments, err := s.store.ListTranscriptSegments(r.Context(), id)
	if err != nil || len(segments) == 0 {
		writeError(w, http.StatusBadRequest, "belum ada transkrip untuk dianalisis")
		return
	}

	updated := s.ai.InferSpeakers(r.Context(), user.EffectiveGroqKeys(), m.Title, segments)
	if err := s.store.ReplaceTranscriptSegments(r.Context(), id, updated); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	saved, _ := s.store.ListTranscriptSegments(r.Context(), id)
	go func() {
		_ = s.ai.BuildAndStoreChunks(context.Background(), uid, id, saved)
	}()
	writeJSON(w, http.StatusOK, saved)
}

func (s *Server) handleRenameSpeaker(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	if _, err := s.store.GetMeeting(r.Context(), uid, id); err != nil {
		writeError(w, http.StatusNotFound, "meeting not found")
		return
	}
	var req struct {
		SegmentID  int64  `json:"segment_id"`
		OldSpeaker string `json:"old_speaker"`
		NewSpeaker string `json:"new_speaker"`
		ApplyToAll bool   `json:"apply_to_all"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if err := s.store.RenameMeetingSpeaker(r.Context(), id, req.SegmentID, req.OldSpeaker, req.NewSpeaker, req.ApplyToAll); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	saved, err := s.store.ListTranscriptSegments(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	go func() {
		_ = s.ai.BuildAndStoreChunks(context.Background(), uid, id, saved)
	}()
	writeJSON(w, http.StatusOK, saved)
}

func (s *Server) handleGetAudio(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	m, err := s.store.GetMeeting(r.Context(), uid, id)
	if err != nil || m.AudioPath == "" {
		writeError(w, http.StatusNotFound, "audio not found")
		return
	}
	if _, err := os.Stat(m.AudioPath); err != nil {
		writeError(w, http.StatusNotFound, "audio file missing")
		return
	}
	http.ServeFile(w, r, m.AudioPath)
}

func (s *Server) handleListMeetingChatSessions(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	sessions, err := s.store.ListChatSessions(r.Context(), uid, &id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if sessions == nil {
		sessions = []db.ChatSession{}
	}
	writeJSON(w, http.StatusOK, sessions)
}

func (s *Server) handleCreateMeetingChatSession(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	if _, err := s.store.GetMeeting(r.Context(), uid, id); err != nil {
		writeError(w, http.StatusNotFound, "meeting not found")
		return
	}
	sess, err := s.store.CreateChatSession(r.Context(), uid, &id, "Percakapan Baru")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, sess)
}

func (s *Server) handleDeleteAllMeetingChatSessions(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	if err := s.store.DeleteAllChatSessions(r.Context(), uid, &id); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleListGlobalChatSessions(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	sessions, err := s.store.ListChatSessions(r.Context(), uid, nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if sessions == nil {
		sessions = []db.ChatSession{}
	}
	writeJSON(w, http.StatusOK, sessions)
}

func (s *Server) handleCreateGlobalChatSession(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	sess, err := s.store.CreateChatSession(r.Context(), uid, nil, "Percakapan Baru")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, sess)
}

func (s *Server) handleDeleteAllGlobalChatSessions(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	if err := s.store.DeleteAllChatSessions(r.Context(), uid, nil); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleDeleteChatSession(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	sid, err := uuid.Parse(chi.URLParam(r, "sessionId"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	if err := s.store.DeleteChatSession(r.Context(), uid, sid); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) resolveSession(ctx context.Context, uid uuid.UUID, meetingID *uuid.UUID, rawSessionID, fallbackTitle string) (*db.ChatSession, error) {
	if strings.TrimSpace(rawSessionID) != "" {
		sid, err := uuid.Parse(strings.TrimSpace(rawSessionID))
		if err == nil {
			if sess, err := s.store.GetChatSession(ctx, uid, sid); err == nil {
				return sess, nil
			}
		}
	}
	title := strings.TrimSpace(fallbackTitle)
	if len(title) > 48 {
		title = title[:48] + "..."
	}
	return s.store.CreateChatSession(ctx, uid, meetingID, title)
}

func (s *Server) handleListMeetingChat(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	if _, err := s.store.GetMeeting(r.Context(), uid, id); err != nil {
		writeError(w, http.StatusNotFound, "meeting not found")
		return
	}
	rawSid := strings.TrimSpace(r.URL.Query().Get("session_id"))
	var sid uuid.UUID
	if rawSid != "" {
		sid, err = uuid.Parse(rawSid)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid session_id")
			return
		}
	} else {
		sessions, _ := s.store.ListChatSessions(r.Context(), uid, &id)
		if len(sessions) == 0 {
			writeJSON(w, http.StatusOK, []db.ChatMessage{})
			return
		}
		sid = sessions[0].ID
	}

	msgs, err := s.store.ListChatMessagesBySession(r.Context(), uid, sid, 60)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if msgs == nil {
		msgs = []db.ChatMessage{}
	}
	writeJSON(w, http.StatusOK, msgs)
}

func (s *Server) handleAskMeeting(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	user, err := s.store.GetUserByID(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid meeting id")
		return
	}
	m, err := s.store.GetMeeting(r.Context(), uid, id)
	if err != nil {
		writeError(w, http.StatusNotFound, "meeting not found")
		return
	}
	var req struct {
		Question  string `json:"question"`
		SessionID string `json:"session_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Question) == "" {
		writeError(w, http.StatusBadRequest, "question is required")
		return
	}
	q := strings.TrimSpace(req.Question)

	sess, err := s.resolveSession(r.Context(), uid, &id, req.SessionID, q)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	history, _ := s.store.ListChatMessagesBySession(r.Context(), uid, sess.ID, 20)
	segments, _ := s.store.ListTranscriptSegments(r.Context(), id)

	answer, err := s.ai.AskMeeting(r.Context(), user.EffectiveGroqKeys(), m, segments, history, q)
	if err != nil {
		s.log.Error("ask meeting failed", "meeting_id", id, "err", err)
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	if len(history) == 0 && sess.Title == "Percakapan Baru" {
		newTitle := q
		if len(newTitle) > 48 {
			newTitle = newTitle[:48] + "..."
		}
		_ = s.store.UpdateChatSessionTitle(r.Context(), uid, sess.ID, newTitle)
		sess.Title = newTitle
	}

	_, _ = s.store.AppendChatMessage(r.Context(), uid, &id, &sess.ID, "user", q)
	assistantMsg, _ := s.store.AppendChatMessage(r.Context(), uid, &id, &sess.ID, "assistant", answer)
	writeJSON(w, http.StatusOK, map[string]any{
		"session": sess,
		"message": assistantMsg,
	})
}

func (s *Server) handleListGlobalChat(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	rawSid := strings.TrimSpace(r.URL.Query().Get("session_id"))
	var sid uuid.UUID
	var err error
	if rawSid != "" {
		sid, err = uuid.Parse(rawSid)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid session_id")
			return
		}
	} else {
		sessions, _ := s.store.ListChatSessions(r.Context(), uid, nil)
		if len(sessions) == 0 {
			writeJSON(w, http.StatusOK, []db.ChatMessage{})
			return
		}
		sid = sessions[0].ID
	}

	msgs, err := s.store.ListChatMessagesBySession(r.Context(), uid, sid, 60)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if msgs == nil {
		msgs = []db.ChatMessage{}
	}
	writeJSON(w, http.StatusOK, msgs)
}

func (s *Server) handleAskGlobal(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	user, err := s.store.GetUserByID(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}
	var req struct {
		Question  string `json:"question"`
		SessionID string `json:"session_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Question) == "" {
		writeError(w, http.StatusBadRequest, "question is required")
		return
	}
	q := strings.TrimSpace(req.Question)

	sess, err := s.resolveSession(r.Context(), uid, nil, req.SessionID, q)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	history, _ := s.store.ListChatMessagesBySession(r.Context(), uid, sess.ID, 20)
	answer, hits, err := s.ai.AskGlobal(r.Context(), user.EffectiveGroqKeys(), uid, history, q)
	if err != nil {
		s.log.Error("ask global failed", "user_id", uid, "err", err)
		writeError(w, http.StatusUnprocessableEntity, err.Error())
		return
	}

	if len(history) == 0 && sess.Title == "Percakapan Baru" {
		newTitle := q
		if len(newTitle) > 48 {
			newTitle = newTitle[:48] + "..."
		}
		_ = s.store.UpdateChatSessionTitle(r.Context(), uid, sess.ID, newTitle)
		sess.Title = newTitle
	}

	_, _ = s.store.AppendChatMessage(r.Context(), uid, nil, &sess.ID, "user", q)
	assistantMsg, _ := s.store.AppendChatMessage(r.Context(), uid, nil, &sess.ID, "assistant", answer)
	writeJSON(w, http.StatusOK, map[string]any{
		"session": sess,
		"message": assistantMsg,
		"sources": hits,
	})
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserIDFromContext(r.Context())
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if q == "" {
		writeJSON(w, http.StatusOK, []db.SearchHit{})
		return
	}
	hits, err := s.store.SearchChunksFTS(r.Context(), uid, nil, q, 15)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if hits == nil {
		hits = []db.SearchHit{}
	}
	writeJSON(w, http.StatusOK, hits)
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": fmt.Sprintf("%s", msg)})
}
