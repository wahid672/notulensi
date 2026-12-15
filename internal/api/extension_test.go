package api

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/notulensi/notulensi/internal/config"
)

func TestHandleDownloadExtension(t *testing.T) {
	srv := &Server{
		cfg: &config.Config{AppBaseURL: "https://notulensi.wahidalimudin.web.id"},
	}

	req := httptest.NewRequest(http.MethodGet, "/api/extension/download", nil)
	rec := httptest.NewRecorder()
	srv.handleDownloadExtension(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/zip" {
		t.Fatalf("unexpected content-type: %s", ct)
	}

	zr, err := zip.NewReader(bytes.NewReader(rec.Body.Bytes()), int64(rec.Body.Len()))
	if err != nil {
		t.Fatalf("open zip: %v", err)
	}

	found := map[string]bool{}
	for _, f := range zr.File {
		found[f.Name] = true
		if f.Name == "notulensi-extension/config.json" {
			rc, err := f.Open()
			if err != nil {
				t.Fatal(err)
			}
			raw, _ := io.ReadAll(rc)
			_ = rc.Close()
			var cfg map[string]string
			if err := json.Unmarshal(raw, &cfg); err != nil {
				t.Fatalf("invalid config.json: %v", err)
			}
			if cfg["server_url"] != "https://notulensi.wahidalimudin.web.id" {
				t.Fatalf("unexpected server_url: %q", cfg["server_url"])
			}
		}
	}

	for _, reqFile := range []string{
		"notulensi-extension/manifest.json",
		"notulensi-extension/background.js",
		"notulensi-extension/offscreen.js",
		"notulensi-extension/popup.js",
		"notulensi-extension/content.js",
		"notulensi-extension/config.json",
		"notulensi-extension/icon128.png",
	} {
		if !found[reqFile] {
			t.Fatalf("missing file in zip: %s", reqFile)
		}
	}
}
