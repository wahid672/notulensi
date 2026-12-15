package stt

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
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

	res, err := client.TranscribeFile(context.Background(), nil, tmpFile, "id")
	if err != nil {
		t.Fatalf("TranscribeFile failed: %v", err)
	}
	if res.Language != "id" || len(res.Segments) != 1 || res.Segments[0].Text != "Halo dunia" {
		t.Fatalf("unexpected result: %+v", res)
	}
}

func TestGroqClientAutoRotatesOn413And429(t *testing.T) {
	var calls int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&calls, 1)
		auth := r.Header.Get("Authorization")
		if auth == "Bearer key-exhausted" {
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			_, _ = w.Write([]byte(`{"error":{"message":"Limit 1800 ASPH","type":"seconds","code":"rate_limit_exceeded"}}`))
			return
		}
		if auth == "Bearer key-backup" {
			_ = json.NewEncoder(w).Encode(TranscriptionResult{
				Language: "id",
				Duration: 20.0,
				Text:     "Sukses rotasi",
				Segments: []Segment{{Start: 0, End: 3, Text: "Sukses rotasi"}},
			})
			return
		}
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer srv.Close()

	tmpFile := filepath.Join(t.TempDir(), "sample.ogg")
	if err := os.WriteFile(tmpFile, []byte("OggS-dummy-audio-data"), 0o644); err != nil {
		t.Fatal(err)
	}

	client := NewGroqClient("", "whisper-large-v3-turbo")
	client.endpoint = srv.URL

	res, err := client.TranscribeFile(context.Background(), []string{"key-exhausted", "key-backup"}, tmpFile, "id")
	if err != nil {
		t.Fatalf("expected auto-rotation to succeed, got err: %v", err)
	}
	if res.Text != "Sukses rotasi" || atomic.LoadInt32(&calls) != 2 {
		t.Fatalf("unexpected result or call count: res=%+v calls=%d", res, calls)
	}
}

func TestParseDurationHelpers(t *testing.T) {
	if v := parsePositiveSeconds("N/A\n"); v != 0 {
		t.Fatalf("expected 0 for N/A, got %v", v)
	}
	if v := parsePositiveSeconds("1897.42\n"); v != 1897.42 {
		t.Fatalf("expected 1897.42, got %v", v)
	}
	if v := parseLastFFmpegTime("size=N/A time=00:31:37.12 bitrate=N/A"); v < 1897 || v > 1898 {
		t.Fatalf("expected ~1897.12s, got %v", v)
	}
}
