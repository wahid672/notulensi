package stt

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestGroqClientTranscribeSmallOgg(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-key" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if err := r.ParseMultipartForm(10 << 20); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if r.FormValue("model") != "whisper-large-v3-turbo" {
			t.Fatalf("unexpected model: %s", r.FormValue("model"))
		}
		_ = json.NewEncoder(w).Encode(TranscriptionResult{
			Language: "id",
			Duration: 12.5,
			Text:     "Halo dunia",
			Segments: []Segment{
				{Start: 0.0, End: 2.5, Text: "Halo dunia"},
			},
		})
	}))
	defer srv.Close()

	tmpFile := filepath.Join(t.TempDir(), "sample.ogg")
	if err := os.WriteFile(tmpFile, []byte("OggS-dummy-audio-data"), 0o644); err != nil {
		t.Fatal(err)
	}

	client := NewGroqClient("test-key", "whisper-large-v3-turbo")
	client.endpoint = srv.URL

	res, err := client.TranscribeFile(context.Background(), "", tmpFile, "id")
	if err != nil {
		t.Fatalf("TranscribeFile failed: %v", err)
	}
	if res.Language != "id" || len(res.Segments) != 1 || res.Segments[0].Text != "Halo dunia" {
		t.Fatalf("unexpected result: %+v", res)
	}
}
