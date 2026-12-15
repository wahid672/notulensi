package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
	"github.com/notulensi/notulensi/internal/groqkeys"
)

type ChatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type Client struct {
	cfg        *config.Config
	store      *db.Store
	httpClient *http.Client
}

func NewClient(cfg *config.Config, store *db.Store) *Client {
	return &Client{
		cfg:   cfg,
		store: store,
		httpClient: &http.Client{
			Timeout: 90 * time.Second,
		},
	}
}

func (c *Client) Configured() bool {
	return c.cfg.LLMAPIKey != ""
}

func (c *Client) resolveKeys(userKeys []string) []string {
	return groqkeys.Merge(userKeys, c.cfg.LLMAPIKey)
}

// Summarize produces structured notes (overview, key points, decisions, action items, topics).
func (c *Client) Summarize(ctx context.Context, userKeys []string, title, language string, segments []db.TranscriptSegment) (*db.MeetingSummary, error) {
	if len(segments) == 0 {
		return &db.MeetingSummary{
			Overview: "No speech detected in the recording.",
		}, nil
	}
	keys := c.resolveKeys(userKeys)
	if len(keys) == 0 {
		return &db.MeetingSummary{
			Overview: "Transcript completed. Configure your Groq API Key in Settings to enable AI summaries.",
		}, nil
	}

	transcriptText := FormatTranscriptForLLM(segments, 45000)

	langHint := "Write the summary in the same primary language used in the meeting transcript."
	if strings.TrimSpace(language) == "id" {
		langHint = "Write the summary in natural, clear Bahasa Indonesia."
	}

	sysPrompt := fmt.Sprintf(`You are an expert AI meeting notetaker like MeetingChai.
Analyze the meeting transcript and return ONLY a valid JSON object (no markdown fences, no extra prose) with this exact schema:
{
  "overview": "Concise 2-4 sentence executive summary of the meeting",
  "key_points": ["point 1", "point 2"],
  "decisions": ["decision 1"],
  "action_items": [
    {"task": "clear action item", "owner": "person name or Unassigned", "deadline": "mentioned date or empty string"}
  ],
  "topics": ["short topic tag 1", "short topic tag 2"]
}
%s
Only include facts explicitly grounded in the transcript.`, langHint)

	userPrompt := fmt.Sprintf("Meeting Title: %s\n\nTranscript:\n%s", title, transcriptText)

	raw, err := c.chatCompletionWithRotation(ctx, keys, []ChatMessage{
		{Role: "system", Content: sysPrompt},
		{Role: "user", Content: userPrompt},
	}, true)
	if err != nil {
		return nil, err
	}

	cleaned := stripJSONFences(raw)
	var summary db.MeetingSummary
	if err := json.Unmarshal([]byte(cleaned), &summary); err != nil {
		return &db.MeetingSummary{
			Overview: strings.TrimSpace(raw),
		}, nil
	}
	return &summary, nil
}

// InferSpeakers infers speaker turns/names from transcript context when no hardware/DOM speaker spans exist.
func (c *Client) InferSpeakers(ctx context.Context, userKeys []string, title string, segments []db.TranscriptSegment) []db.TranscriptSegment {
	if len(segments) == 0 {
		return segments
	}
	keys := c.resolveKeys(userKeys)
	if len(keys) == 0 {
		return segments
	}

	out := make([]db.TranscriptSegment, len(segments))
	copy(out, segments)

	const batchSize = 60
	knownSpeakers := make([]string, 0, 8)
	seenSpeaker := make(map[string]bool)

	for start := 0; start < len(out); start += batchSize {
		end := start + batchSize
		if end > len(out) {
			end = len(out)
		}

		var promptBuf strings.Builder
		promptBuf.WriteString(fmt.Sprintf("Meeting Title: %s\n", title))
		if len(knownSpeakers) > 0 {
			promptBuf.WriteString("Speakers identified so far: " + strings.Join(knownSpeakers, ", ") + "\n")
		}
		if start > 0 {
			ctxStart := start - 5
			if ctxStart < 0 {
				ctxStart = 0
			}
			promptBuf.WriteString("\nPrevious context (already labeled, do NOT return these):\n")
			for i := ctxStart; i < start; i++ {
				promptBuf.WriteString(fmt.Sprintf("[%s] %s: %s\n", FormatTimestamp(out[i].StartSec), out[i].SpeakerName, out[i].Text))
			}
		}

		promptBuf.WriteString("\nSegments to label:\n")
		for i := start; i < end; i++ {
			promptBuf.WriteString(fmt.Sprintf(`{"seq":%d,"time":"%s","text":%q}`+"\n", i, FormatTimestamp(out[i].StartSec), out[i].Text))
		}

		sysPrompt := `You are an expert conversation diarization assistant.
Given consecutive transcript segments from a meeting, infer who is speaking on each segment based on conversational turns, questions/answers, greetings, and context.
Rules:
1. Reuse consistent labels across segments: if a speaker's actual name is clearly revealed in context (e.g. someone greets them by name before they reply, or they introduce themselves), use that name (e.g. "Budi"). Otherwise use consistent generic labels like "Pembicara 1", "Pembicara 2", "Pembicara 3".
2. Keep the same speaker label across consecutive segments if it is clearly a continuation of the same person's thought.
3. Return ONLY a valid JSON object matching this schema (no markdown fences):
{"items":[{"seq":0,"speaker":"Pembicara 1"}]}`

		raw, err := c.chatCompletionWithRotation(ctx, keys, []ChatMessage{
			{Role: "system", Content: sysPrompt},
			{Role: "user", Content: promptBuf.String()},
		}, true)
		if err != nil {
			continue
		}

		var parsed struct {
			Items []struct {
				Seq     int    `json:"seq"`
				Speaker string `json:"speaker"`
			} `json:"items"`
		}
		if err := json.Unmarshal([]byte(stripJSONFences(raw)), &parsed); err != nil {
			continue
		}

		for _, item := range parsed.Items {
			if item.Seq < start || item.Seq >= end {
				continue
			}
			sp := strings.TrimSpace(item.Speaker)
			if sp == "" {
				continue
			}
			out[item.Seq].SpeakerName = sp
			if !seenSpeaker[sp] {
				seenSpeaker[sp] = true
				knownSpeakers = append(knownSpeakers, sp)
			}
		}
	}

	return out
}

// BuildAndStoreChunks splits transcript segments into searchable chunks for FTS and optional pgvector embeddings.
func (c *Client) BuildAndStoreChunks(ctx context.Context, userID, meetingID uuid.UUID, segments []db.TranscriptSegment) error {
	if len(segments) == 0 {
		return nil
	}

	var chunks []db.TranscriptChunk
	var buf strings.Builder
	chunkStart := segments[0].StartSec
	chunkEnd := segments[0].EndSec

	flush := func() {
		txt := strings.TrimSpace(buf.String())
		if txt == "" {
			return
		}
		chunks = append(chunks, db.TranscriptChunk{
			MeetingID:  meetingID,
			UserID:     userID,
			ChunkIndex: len(chunks),
			StartSec:   chunkStart,
			EndSec:     chunkEnd,
			Content:    txt,
		})
		buf.Reset()
	}

	for _, seg := range segments {
		line := fmt.Sprintf("[%s] %s: %s\n", FormatTimestamp(seg.StartSec), seg.SpeakerName, seg.Text)
		if buf.Len() > 0 && buf.Len()+len(line) > 1200 {
			flush()
			chunkStart = seg.StartSec
		}
		if buf.Len() == 0 {
			chunkStart = seg.StartSec
		}
		buf.WriteString(line)
		chunkEnd = seg.EndSec
	}
	flush()

	if c.cfg.EmbeddingConfigured() {
		for i := range chunks {
			if vec, err := c.embedText(ctx, chunks[i].Content); err == nil && len(vec) == 1536 {
				chunks[i].Embedding = vec
			}
		}
	}

	return c.store.ReplaceTranscriptChunks(ctx, meetingID, chunks)
}

// AskMeeting answers a user question grounded in a single meeting's transcript & summary.
func (c *Client) AskMeeting(ctx context.Context, userKeys []string, meeting *db.Meeting, segments []db.TranscriptSegment, history []db.ChatMessage, question string) (string, error) {
	keys := c.resolveKeys(userKeys)
	if len(keys) == 0 {
		return "", errors.New("Groq API key is not configured (please add your Groq API Key in Settings)")
	}

	transcriptCtx := FormatTranscriptForLLM(segments, 40000)
	if len(segments) > 0 && len(transcriptCtx) >= 39000 {
		// If very long meeting, also pull top FTS chunks for the question
		hits, _ := c.store.SearchChunksFTS(ctx, meeting.UserID, &meeting.ID, question, 6)
		if len(hits) > 0 {
			var b strings.Builder
			b.WriteString("Most relevant excerpts:\n")
			for _, h := range hits {
				b.WriteString(fmt.Sprintf("--- [%s - %s] ---\n%s\n", FormatTimestamp(h.StartSec), FormatTimestamp(h.EndSec), h.Content))
			}
			b.WriteString("\nOpening transcript context:\n")
			b.WriteString(FormatTranscriptForLLM(segments, 24000))
			transcriptCtx = b.String()
		}
	}

	var sumText string
	if meeting.Summary != nil {
		b, _ := json.Marshal(meeting.Summary)
		sumText = string(b)
	}

	sysPrompt := fmt.Sprintf(`You are Notulensi Ask AI, an accurate meeting assistant.
Answer the user's question based strictly on this meeting's transcript and summary.
Always cite speaker names and timestamps like [04:12] when referencing what was said.
If something was not discussed in the meeting, clearly say so. Respond in the same language as the user's question.

Meeting Title: %s
Summary JSON: %s

Transcript:
%s`, meeting.Title, sumText, transcriptCtx)

	msgs := []ChatMessage{{Role: "system", Content: sysPrompt}}
	startIdx := 0
	if len(history) > 10 {
		startIdx = len(history) - 10
	}
	for _, h := range history[startIdx:] {
		msgs = append(msgs, ChatMessage{Role: h.Role, Content: h.Content})
	}
	msgs = append(msgs, ChatMessage{Role: "user", Content: question})

	return c.chatCompletionWithRotation(ctx, keys, msgs, false)
}

// AskGlobal searches across all user's meetings (pgvector if configured + Postgres FTS + recent overviews).
func (c *Client) AskGlobal(ctx context.Context, userKeys []string, userID uuid.UUID, history []db.ChatMessage, question string) (string, []db.SearchHit, error) {
	keys := c.resolveKeys(userKeys)
	if len(keys) == 0 {
		return "", nil, errors.New("Groq API key is not configured (please add your Groq API Key in Settings)")
	}

	var hits []db.SearchHit
	if c.cfg.EmbeddingConfigured() {
		if qVec, err := c.embedText(ctx, question); err == nil && len(qVec) == 1536 {
			if vecHits, err := c.store.SearchChunksVector(ctx, userID, nil, qVec, 8); err == nil {
				hits = append(hits, vecHits...)
			}
		}
	}

	if ftsHits, err := c.store.SearchChunksFTS(ctx, userID, nil, question, 8); err == nil {
		seen := make(map[string]bool)
		for _, h := range hits {
			seen[fmt.Sprintf("%s:%.1f", h.MeetingID, h.StartSec)] = true
		}
		for _, h := range ftsHits {
			k := fmt.Sprintf("%s:%.1f", h.MeetingID, h.StartSec)
			if !seen[k] {
				hits = append(hits, h)
				seen[k] = true
			}
		}
	}

	recentMeetings, _ := c.store.ListRecentMeetingOverviews(ctx, userID, 10)

	var ctxBuilder strings.Builder
	if len(hits) > 0 {
		ctxBuilder.WriteString("Relevant transcript excerpts across your meetings:\n")
		for i, h := range hits {
			if i >= 10 {
				break
			}
			ctxBuilder.WriteString(fmt.Sprintf("\n[Source %d | Meeting: %q | Time: %s - %s]\n%s\n",
				i+1, h.MeetingTitle, FormatTimestamp(h.StartSec), FormatTimestamp(h.EndSec), h.Content))
		}
	}
	if len(recentMeetings) > 0 {
		ctxBuilder.WriteString("\nRecent meeting summaries:\n")
		for _, m := range recentMeetings {
			overview := ""
			if m.Summary != nil {
				overview = m.Summary.Overview
			}
			ctxBuilder.WriteString(fmt.Sprintf("- %s (%s): %s\n", m.Title, m.CreatedAt.Format("2006-01-02"), overview))
		}
	}

	sysPrompt := fmt.Sprintf(`You are Notulensi Second Brain, an AI assistant that answers questions across the user's meeting history.
Use the retrieved meeting excerpts and summaries below to answer accurately.
Always mention which meeting title and timestamp [MM:SS] your answer comes from.
If the records do not contain enough information, state that honestly. Reply in the same language as the user's question.

%s`, ctxBuilder.String())

	msgs := []ChatMessage{{Role: "system", Content: sysPrompt}}
	startIdx := 0
	if len(history) > 8 {
		startIdx = len(history) - 8
	}
	for _, h := range history[startIdx:] {
		msgs = append(msgs, ChatMessage{Role: h.Role, Content: h.Content})
	}
	msgs = append(msgs, ChatMessage{Role: "user", Content: question})

	answer, err := c.chatCompletionWithRotation(ctx, keys, msgs, false)
	return answer, hits, err
}

func (c *Client) chatCompletionWithRotation(ctx context.Context, candidates []string, messages []ChatMessage, jsonMode bool) (string, error) {
	ordered := groqkeys.DefaultPool.Order(candidates)
	var lastErr error
	for _, key := range ordered {
		ans, rotate, err := c.chatCompletion(ctx, key, messages, jsonMode)
		if err == nil {
			groqkeys.DefaultPool.ClearCooldown(key)
			return ans, nil
		}
		lastErr = err
		if rotate {
			groqkeys.DefaultPool.MarkCooldown(key, 5*time.Minute)
			continue
		}
		return "", err
	}
	return "", fmt.Errorf("semua Groq API key (%d) mencapai limit/gagal: %w", len(ordered), lastErr)
}

func (c *Client) chatCompletion(ctx context.Context, apiKey string, messages []ChatMessage, jsonMode bool) (string, bool, error) {
	payload := map[string]any{
		"model":       c.cfg.LLMModel,
		"messages":    messages,
		"temperature": 0.2,
	}
	if jsonMode {
		payload["response_format"] = map[string]string{"type": "json_object"}
	}
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return "", false, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.LLMBaseURL+"/chat/completions", bytes.NewReader(rawBody))
	if err != nil {
		return "", false, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", true, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return "", true, err
	}

	// Fallback if provider rejects response_format json_object
	if resp.StatusCode == http.StatusBadRequest && jsonMode {
		delete(payload, "response_format")
		retryBody, _ := json.Marshal(payload)
		req2, _ := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.LLMBaseURL+"/chat/completions", bytes.NewReader(retryBody))
		req2.Header.Set("Authorization", "Bearer "+apiKey)
		req2.Header.Set("Content-Type", "application/json")
		resp2, err2 := c.httpClient.Do(req2)
		if err2 != nil {
			return "", true, err2
		}
		defer resp2.Body.Close()
		respBytes, _ = io.ReadAll(io.LimitReader(resp2.Body, 4<<20))
		resp.StatusCode = resp2.StatusCode
	}

	if resp.StatusCode >= 300 {
		msg := strings.TrimSpace(string(respBytes))
		if len(msg) > 500 {
			msg = msg[:500] + "..."
		}
		rotate := resp.StatusCode == http.StatusTooManyRequests ||
			resp.StatusCode == http.StatusRequestEntityTooLarge ||
			resp.StatusCode == http.StatusUnauthorized ||
			resp.StatusCode == http.StatusForbidden
		return "", rotate, fmt.Errorf("llm status %d: %s", resp.StatusCode, msg)
	}

	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(respBytes, &parsed); err != nil {
		return "", false, err
	}
	if len(parsed.Choices) == 0 {
		return "", false, errors.New("llm returned empty choices")
	}
	return strings.TrimSpace(parsed.Choices[0].Message.Content), false, nil
}

func (c *Client) embedText(ctx context.Context, text string) ([]float32, error) {
	payload := map[string]any{
		"model": c.cfg.EmbeddingModel,
		"input": text,
	}
	rawBody, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.EmbeddingBaseURL+"/embeddings", bytes.NewReader(rawBody))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.cfg.EmbeddingAPIKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return nil, fmt.Errorf("embedding status %d", resp.StatusCode)
	}
	var parsed struct {
		Data []struct {
			Embedding []float32 `json:"embedding"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, err
	}
	if len(parsed.Data) == 0 {
		return nil, errors.New("empty embedding")
	}
	return parsed.Data[0].Embedding, nil
}

func FormatTranscriptForLLM(segments []db.TranscriptSegment, maxChars int) string {
	var b strings.Builder
	for _, s := range segments {
		line := fmt.Sprintf("[%s] %s: %s\n", FormatTimestamp(s.StartSec), s.SpeakerName, s.Text)
		if maxChars > 0 && b.Len()+len(line) > maxChars {
			b.WriteString("\n[... transcript truncated ...]\n")
			break
		}
		b.WriteString(line)
	}
	return b.String()
}

func FormatTimestamp(sec float64) string {
	if sec < 0 {
		sec = 0
	}
	total := int(sec)
	h := total / 3600
	m := (total % 3600) / 60
	s := total % 60
	if h > 0 {
		return fmt.Sprintf("%02d:%02d:%02d", h, m, s)
	}
	return fmt.Sprintf("%02d:%02d", m, s)
}

func stripJSONFences(s string) string {
	s = strings.TrimSpace(s)
	s = strings.TrimPrefix(s, "```json")
	s = strings.TrimPrefix(s, "```")
	s = strings.TrimSuffix(s, "```")
	return strings.TrimSpace(s)
}
