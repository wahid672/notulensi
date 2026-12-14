package calendar

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

var meetURLRegex = regexp.MustCompile(`https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}`)

type Service struct {
	cfg   *config.Config
	store *db.Store
	log   *slog.Logger
}

func NewService(cfg *config.Config, store *db.Store, log *slog.Logger) *Service {
	return &Service{cfg: cfg, store: store, log: log}
}

func (s *Service) oauthConfig() *oauth2.Config {
	return &oauth2.Config{
		ClientID:     s.cfg.GoogleClientID,
		ClientSecret: s.cfg.GoogleClientSecret,
		RedirectURL:  s.cfg.AppBaseURL + "/api/calendar/callback",
		Scopes: []string{
			"https://www.googleapis.com/auth/calendar.readonly",
			"https://www.googleapis.com/auth/userinfo.email",
		},
		Endpoint: google.Endpoint,
	}
}

func (s *Service) AuthURL(userID uuid.UUID) (string, error) {
	if !s.cfg.GoogleOAuthConfigured() {
		return "", errors.New("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured")
	}
	state := s.signState(userID)
	return s.oauthConfig().AuthCodeURL(state, oauth2.AccessTypeOffline, oauth2.ApprovalForce), nil
}

func (s *Service) HandleCallback(ctx context.Context, code, state string) (uuid.UUID, error) {
	if !s.cfg.GoogleOAuthConfigured() {
		return uuid.Nil, errors.New("Google OAuth is not configured")
	}
	userID, err := s.verifyState(state)
	if err != nil {
		return uuid.Nil, err
	}

	tok, err := s.oauthConfig().Exchange(ctx, code)
	if err != nil {
		return uuid.Nil, fmt.Errorf("exchange code: %w", err)
	}
	var expiry *time.Time
	if !tok.Expiry.IsZero() {
		t := tok.Expiry
		expiry = &t
	}
	if err := s.store.UpdateUserGoogleTokens(ctx, userID, tok.AccessToken, tok.RefreshToken, expiry); err != nil {
		return uuid.Nil, err
	}
	return userID, nil
}

func (s *Service) SyncUser(ctx context.Context, user *db.User) (int, error) {
	if user.GoogleRefreshToken == "" {
		return 0, nil
	}
	if !s.cfg.GoogleOAuthConfigured() {
		return 0, nil
	}

	tok := &oauth2.Token{
		AccessToken:  user.GoogleAccessToken,
		RefreshToken: user.GoogleRefreshToken,
	}
	if user.GoogleTokenExpiry != nil {
		tok.Expiry = *user.GoogleTokenExpiry
	}

	ts := s.oauthConfig().TokenSource(ctx, tok)
	freshTok, err := ts.Token()
	if err != nil {
		return 0, fmt.Errorf("refresh google token: %w", err)
	}
	if freshTok.AccessToken != user.GoogleAccessToken {
		var exp *time.Time
		if !freshTok.Expiry.IsZero() {
			t := freshTok.Expiry
			exp = &t
		}
		_ = s.store.UpdateUserGoogleTokens(ctx, user.ID, freshTok.AccessToken, freshTok.RefreshToken, exp)
	}

	now := time.Now().UTC()
	q := url.Values{}
	q.Set("timeMin", now.Add(-15*time.Minute).Format(time.RFC3339))
	q.Set("timeMax", now.Add(48*time.Hour).Format(time.RFC3339))
	q.Set("singleEvents", "true")
	q.Set("orderBy", "startTime")
	q.Set("maxResults", "50")

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://www.googleapis.com/calendar/v3/calendars/primary/events?"+q.Encode(), nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+freshTok.AccessToken)

	resp, err := (&http.Client{Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return 0, err
	}
	if resp.StatusCode >= 300 {
		return 0, fmt.Errorf("google calendar api status %d: %s", resp.StatusCode, string(body))
	}

	var payload struct {
		Items []struct {
			ID          string `json:"id"`
			Status      string `json:"status"`
			Summary     string `json:"summary"`
			Location    string `json:"location"`
			Description string `json:"description"`
			HangoutLink string `json:"hangoutLink"`
			Start       struct {
				DateTime string `json:"dateTime"`
			} `json:"start"`
			End struct {
				DateTime string `json:"dateTime"`
			} `json:"end"`
			ConferenceData struct {
				EntryPoints []struct {
					EntryPointType string `json:"entryPointType"`
					URI            string `json:"uri"`
				} `json:"entryPoints"`
			} `json:"conferenceData"`
		} `json:"items"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return 0, err
	}

	synced := 0
	for _, ev := range payload.Items {
		if ev.Status == "cancelled" || ev.Start.DateTime == "" {
			continue
		}
		meetURL := extractMeetURL(ev.HangoutLink, ev.Location, ev.Description, ev.ConferenceData.EntryPoints)
		if meetURL == "" {
			continue
		}
		startTime, err := time.Parse(time.RFC3339, ev.Start.DateTime)
		if err != nil {
			continue
		}
		var endPtr *time.Time
		if ev.End.DateTime != "" {
			if endTime, err := time.Parse(time.RFC3339, ev.End.DateTime); err == nil {
				endPtr = &endTime
			}
		}
		title := strings.TrimSpace(ev.Summary)
		if title == "" {
			title = "Google Meet"
		}
		err = s.store.UpsertCalendarMeeting(ctx, &db.Meeting{
			UserID:          user.ID,
			Title:           title,
			MeetURL:         meetURL,
			CalendarEventID: ev.ID,
			ScheduledStart:  &startTime,
			ScheduledEnd:    endPtr,
			Language:        user.PreferredLanguage,
		})
		if err == nil {
			synced++
		}
	}
	return synced, nil
}

// StartSyncLoop periodically polls connected users' Google Calendars.
func (s *Service) StartSyncLoop(ctx context.Context) {
	if !s.cfg.CalendarSyncEnable || !s.cfg.GoogleOAuthConfigured() {
		return
	}
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()

	s.syncAll(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.syncAll(ctx)
		}
	}
}

func (s *Service) syncAll(ctx context.Context) {
	users, err := s.store.ListGoogleConnectedUsers(ctx)
	if err != nil {
		s.log.Warn("calendar sync: list users failed", "err", err)
		return
	}
	for i := range users {
		n, err := s.SyncUser(ctx, &users[i])
		if err != nil {
			s.log.Warn("calendar sync failed for user", "user_id", users[i].ID, "err", err)
		} else if n > 0 {
			s.log.Debug("calendar synced meetings", "user_id", users[i].ID, "count", n)
		}
	}
}

func extractMeetURL(hangoutLink, location, description string, entryPoints []struct {
	EntryPointType string `json:"entryPointType"`
	URI            string `json:"uri"`
}) string {
	if m := meetURLRegex.FindString(hangoutLink); m != "" {
		return m
	}
	for _, ep := range entryPoints {
		if ep.EntryPointType == "video" {
			if m := meetURLRegex.FindString(ep.URI); m != "" {
				return m
			}
		}
	}
	if m := meetURLRegex.FindString(location); m != "" {
		return m
	}
	return meetURLRegex.FindString(description)
}

func (s *Service) signState(userID uuid.UUID) string {
	payload := fmt.Sprintf("%s.%d", userID.String(), time.Now().Unix())
	mac := hmac.New(sha256.New, []byte(s.cfg.JWTSecret))
	mac.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + sig
}

func (s *Service) verifyState(state string) (uuid.UUID, error) {
	parts := strings.Split(state, ".")
	if len(parts) != 2 {
		return uuid.Nil, errors.New("invalid oauth state")
	}
	rawPayload, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return uuid.Nil, errors.New("invalid oauth state encoding")
	}
	mac := hmac.New(sha256.New, []byte(s.cfg.JWTSecret))
	mac.Write(rawPayload)
	expectedSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expectedSig)) {
		return uuid.Nil, errors.New("invalid oauth state signature")
	}
	fields := strings.Split(string(rawPayload), ".")
	if len(fields) != 2 {
		return uuid.Nil, errors.New("malformed oauth state payload")
	}
	return uuid.Parse(fields[0])
}
