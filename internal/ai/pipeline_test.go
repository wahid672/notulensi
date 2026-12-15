package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/config"
	"github.com/notulensi/notulensi/internal/db"
)

func TestInferSpeakers(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		resp := map[string]any{
			"choices": []map[string]any{
				{
					"message": map[string]string{
						"content": `{"items":[{"seq":0,"speaker":"Wahid"},{"seq":1,"speaker":"Budi"}]}`,
					},
				},
			},
		}
		_ = json.NewEncoder(w).Encode(resp)
	}))
	defer srv.Close()

	cfg := &config.Config{
		LLMBaseURL: srv.URL,
		LLMModel:   "openai/gpt-oss-120b",
	}
	client := NewClient(cfg, nil)

	mid := uuid.New()
	in := []db.TranscriptSegment{
		{MeetingID: mid, Seq: 0, SpeakerName: "Speaker", StartSec: 0, EndSec: 2, Text: "Halo Budi, progresnya gimana?"},
		{MeetingID: mid, Seq: 1, SpeakerName: "Speaker", StartSec: 2.5, EndSec: 5, Text: "Sudah beres Mas Wahid."},
	}

	got := client.InferSpeakers(context.Background(), []string{"test-key"}, "Daily Sync", in)
	if len(got) != 2 {
		t.Fatalf("expected 2 segments, got %d", len(got))
	}
	if got[0].SpeakerName != "Wahid" || got[1].SpeakerName != "Budi" {
		t.Fatalf("unexpected inferred speakers: %+v", got)
	}
}
