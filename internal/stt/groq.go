package stt

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type Segment struct {
	Start float64 `json:"start"`
	End   float64 `json:"end"`
	Text  string  `json:"text"`
}

type TranscriptionResult struct {
	Language string    `json:"language"`
	Duration float64   `json:"duration"`
	Text     string    `json:"text"`
	Segments []Segment `json:"segments"`
}

type GroqClient struct {
	apiKey     string
	model      string
	httpClient *http.Client
	endpoint   string
}

func NewGroqClient(apiKey, model string) *GroqClient {
	if model == "" {
		model = "whisper-large-v3-turbo"
	}
	return &GroqClient{
		apiKey:   strings.TrimSpace(apiKey),
		model:    model,
		endpoint: "https://api.groq.com/openai/v1/audio/transcriptions",
		httpClient: &http.Client{
			Timeout: 5 * time.Minute,
		},
	}
}

func (c *GroqClient) Configured() bool {
	return c.apiKey != ""
}

// TranscribeFile splits oversized audio if needed and transcribes via Groq Whisper API.
// If apiKeyOverride is non-empty, it takes precedence over the server fallback key.
func (c *GroqClient) TranscribeFile(ctx context.Context, apiKeyOverride, audioPath, language string) (*TranscriptionResult, error) {
	key := strings.TrimSpace(apiKeyOverride)
	if key == "" {
		key = c.apiKey
	}
	if key == "" {
		return nil, errors.New("Groq API key is not configured (set your Groq API Key in Settings)")
	}

	chunks, cleanup, err := PrepareChunks(ctx, audioPath)
	if err != nil {
		return nil, err
	}
	defer cleanup()

	merged := &TranscriptionResult{}
	var fullText strings.Builder

	for _, ch := range chunks {
		part, err := c.transcribeChunkWithRetry(ctx, key, ch.Path, language)
		if err != nil {
			return nil, err
		}
		if merged.Language == "" && part.Language != "" {
			merged.Language = part.Language
		}
		merged.Duration += part.Duration
		if txt := strings.TrimSpace(part.Text); txt != "" {
			if fullText.Len() > 0 {
				fullText.WriteByte(' ')
			}
			fullText.WriteString(txt)
		}
		if len(part.Segments) > 0 {
			for _, seg := range part.Segments {
				t := strings.TrimSpace(seg.Text)
				if t == "" {
					continue
				}
				merged.Segments = append(merged.Segments, Segment{
					Start: seg.Start + ch.OffsetSec,
					End:   seg.End + ch.OffsetSec,
					Text:  t,
				})
			}
		} else if strings.TrimSpace(part.Text) != "" {
			merged.Segments = append(merged.Segments, Segment{
				Start: ch.OffsetSec,
				End:   ch.OffsetSec + part.Duration,
				Text:  strings.TrimSpace(part.Text),
			})
		}
	}

	merged.Text = fullText.String()
	return merged, nil
}

func (c *GroqClient) transcribeChunkWithRetry(ctx context.Context, apiKey, filePath, language string) (*TranscriptionResult, error) {
	var lastErr error
	for attempt := 0; attempt < 4; attempt++ {
		res, retryAfter, retryable, err := c.transcribeChunk(ctx, apiKey, filePath, language)
		if err == nil {
			return res, nil
		}
		lastErr = err
		if !retryable || attempt == 3 {
			break
		}
		wait := retryAfter
		if wait <= 0 {
			wait = time.Duration(1<<attempt) * 2 * time.Second
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(wait):
		}
	}
	return nil, lastErr
}

func (c *GroqClient) transcribeChunk(ctx context.Context, apiKey, filePath, language string) (*TranscriptionResult, time.Duration, bool, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return nil, 0, false, err
	}
	defer f.Close()

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)

	part, err := writer.CreateFormFile("file", filepath.Base(filePath))
	if err != nil {
		return nil, 0, false, err
	}
	if _, err := io.Copy(part, f); err != nil {
		return nil, 0, false, err
	}

	_ = writer.WriteField("model", c.model)
	_ = writer.WriteField("response_format", "verbose_json")
	_ = writer.WriteField("timestamp_granularities[]", "segment")
	_ = writer.WriteField("temperature", "0")
	if strings.TrimSpace(language) != "" {
		_ = writer.WriteField("language", strings.TrimSpace(language))
	}
	if err := writer.Close(); err != nil {
		return nil, 0, false, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint, &body)
	if err != nil {
		return nil, 0, false, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", writer.FormDataContentType())

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, 0, true, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		return nil, 0, true, err
	}

	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
		var retryAfter time.Duration
		if ra := resp.Header.Get("Retry-After"); ra != "" {
			if sec, convErr := strconv.Atoi(ra); convErr == nil && sec > 0 {
				retryAfter = time.Duration(sec) * time.Second
			}
		}
		return nil, retryAfter, true, fmt.Errorf("groq stt status %d: %s", resp.StatusCode, string(respBytes))
	}

	if resp.StatusCode >= 300 {
		return nil, 0, false, fmt.Errorf("groq stt error %d: %s", resp.StatusCode, string(respBytes))
	}

	var parsed TranscriptionResult
	if err := json.Unmarshal(respBytes, &parsed); err != nil {
		return nil, 0, false, fmt.Errorf("decode groq stt response: %w", err)
	}
	return &parsed, 0, false, nil
}
