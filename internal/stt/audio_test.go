package stt

import (
	"context"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestFFmpegSegmentResetTimestamps(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not in PATH")
	}

	dir := t.TempDir()
	full := filepath.Join(dir, "full.ogg")
	gen := exec.Command("ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "15", "-c:a", "libopus", "-b:a", "32k", full)
	if out, err := gen.CombinedOutput(); err != nil {
		t.Fatalf("generate ogg failed: %v (%s)", err, string(out))
	}

	pattern := filepath.Join(dir, "part_%03d.ogg")
	seg := exec.Command("ffmpeg", "-y", "-i", full, "-f", "segment", "-segment_time", "5", "-reset_timestamps", "1", "-ac", "1", "-ar", "16000", "-c:a", "libopus", "-b:a", "32k", pattern)
	if out, err := seg.CombinedOutput(); err != nil {
		t.Fatalf("segment failed: %v (%s)", err, string(out))
	}

	matches, err := filepath.Glob(filepath.Join(dir, "part_*.ogg"))
	if err != nil || len(matches) < 3 {
		t.Fatalf("expected >=3 segments, got %v (err=%v)", matches, err)
	}
	for _, m := range matches {
		d := ProbeDuration(context.Background(), m)
		if d > 6.0 {
			t.Fatalf("segment %s retained cumulative duration %v instead of resetting timestamps", m, d)
		}
	}
}
