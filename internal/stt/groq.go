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

	"github.com/notulensi/notulensi/internal/groqkeys"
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
	fallbackKey string
	model       string
	httpClient  *http.Client
	endpoint    string
}

func NewGroqClient(fallbackKey, model string) *GroqClient {
	if model == "" {
		model = "whisper-large-v3-turbo"
	}
	return &GroqClient{
		fallbackKey: strings.TrimSpace(fallbackKey),
		model:       model,
		endpoint:    "https://api.groq.com/openai/v1/audio/transcriptions",
		httpClient: &http.Client{
			Timeout: 5 * time.Minute,
		},
	}
}

func (c *GroqClient) Configured() bool {
	return c.fallbackKey != ""
}

// TranscribeFile splits oversized/long audio into <=12-minute chunks and transcribes via Groq Whisper,
// automatically rotating across all provided API keys if any key hits 429/413/401 limits.
func (c *GroqClient) TranscribeFile(ctx context.Context, userKeys []string, audioPath, language string) (*TranscriptionResult, error) {
	candidates := groqkeys.Merge(userKeys, c.fallbackKey)
	if len(candidates) == 0 {
		return nil, errors.New("Groq API key belum diatur (tambahkan Groq API Key di Pengaturan)")
	}

	chunks, cleanup, err := PrepareChunks(ctx, audioPath)
	if err != nil {
		return nil, err
	}
	defer cleanup()

	merged := &TranscriptionResult{}
	var fullText strings.Builder

	for _, ch := range chunks {
		part, err := c.transcribeChunkWithRotation(ctx, candidates, ch.Path, language)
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

func (c *GroqClient) transcribeChunkWithRotation(ctx context.Context, candidates []string, filePath, language string) (*TranscriptionResult, error) {
	ordered := groqkeys.DefaultPool.Order(candidates)
	var lastErr error

	// Pass 1: try every available key once (immediately rotating on 429 / 413 ASPH / 401)
	for _, key := range ordered {
		res, retryAfter, rotate, retryTransient, err := c.transcribeChunk(ctx, key, filePath, language)
		if err == nil {
			groqkeys.DefaultPool.ClearCooldown(key)
			return res, nil
		}
		lastErr = err
		if rotate {
			cool := retryAfter
			if cool <= 0 {
				cool = 5 * time.Minute
			}
			groqkeys.DefaultPool.MarkCooldown(key, cool)
			continue
		}
		if retryTransient {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(2 * time.Second):
			}
			res2, _, rotate2, _, err2 := c.transcribeChunk(ctx, key, filePath, language)
			if err2 == nil {
				groqkeys.DefaultPool.ClearCooldown(key)
				return res2, nil
			}
			lastErr = err2
			if rotate2 {
				groqkeys.DefaultPool.MarkCooldown(key, 5*time.Minute)
			}
		} else {
			return nil, err
		}
	}

	return nil, fmt.Errorf("semua Groq API key (%d) mencapai limit/gagal: %w", len(ordered), lastErr)
}

func (c *GroqClient) transcribeChunk(ctx context.Context, apiKey, filePath, language string) (*TranscriptionResult, time.Duration, bool, bool, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return nil, 0, false, false, err
	}
	defer f.Close()

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)

	part, err := writer.CreateFormFile("file", filepath.Base(filePath))
	if err != nil {
		return nil, 0, false, false, err
	}
	if _, err := io.Copy(part, f); err != nil {
		return nil, 0, false, false, err
	}

	_ = writer.WriteField("model", c.model)
	_ = writer.WriteField("response_format", "verbose_json")
	_ = writer.WriteField("timestamp_granularities[]", "segment")
	_ = writer.WriteField("temperature", "0")
	if strings.TrimSpace(language) != "" {
		_ = writer.WriteField("language", strings.TrimSpace(language))
	}
	if err := writer.Close(); err != nil {
		return nil, 0, false, false, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint, &body)
	if err != nil {
		return nil, 0, false, false, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", writer.FormDataContentType())

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, 0, false, true, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		return nil, 0, false, true, err
	}

	var retryAfter time.Duration
	if ra := resp.Header.Get("Retry-After"); ra != "" {
		if sec, convErr := strconv.Atoi(ra); convErr == nil && sec > 0 {
			retryAfter = time.Duration(sec) * time.Second
		}
	}

	bodyStr := string(respBytes)
	lowerBody := strings.ToLower(bodyStr)

	// Rotate API key on 429, 413 rate_limit_exceeded/ASPH, or 401/403 invalid key
	if resp.StatusCode == http.StatusTooManyRequests ||
		resp.StatusCode == http.StatusUnauthorized ||
		resp.StatusCode == http.StatusForbidden ||
		(resp.StatusCode == http.StatusRequestEntityTooLarge &&
			(strings.Contains(lowerBody, "rate_limit_exceeded") || strings.Contains(lowerBody, "asph") || strings.Contains(lowerBody, "seconds"))) {
		return nil, retryAfter, true, false, fmt.Errorf("groq stt status %d: %s", resp.StatusCode, bodyStr)
	}

	if resp.StatusCode >= 500 {
		return nil, retryAfter, false, true, fmt.Errorf("groq stt status %d: %s", resp.StatusCode, bodyStr)
	}

	if resp.StatusCode >= 300 {
		return nil, 0, false, false, fmt.Errorf("groq stt error %d: %s", resp.StatusCode, bodyStr)
	}

	var parsed TranscriptionResult
	if err := json.Unmarshal(respBytes, &parsed); err != nil {
		return nil, 0, false, false, fmt.Errorf("decode groq stt response: %w", err)
	}
	return &parsed, 0, false, false, nil
}
