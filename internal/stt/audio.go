package stt

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

const (
	maxGroqChunkBytes       = 24 * 1024 * 1024 // 24 MB safe margin under Groq 25 MB upload limit
	maxGroqChunkDurationSec = 720              // 12 minutes per chunk to stay safely under Groq 1800s ASPH limit
)

type AudioChunk struct {
	Path      string
	OffsetSec float64
	Cleanup   bool
}

// NormalizeToOpus converts any uploaded audio/video into lightweight 16kHz mono Opus (.ogg).
func NormalizeToOpus(ctx context.Context, srcPath, dstPath string) error {
	if err := os.MkdirAll(filepath.Dir(dstPath), 0o755); err != nil {
		return err
	}
	cmd := exec.CommandContext(
		ctx,
		"ffmpeg", "-y",
		"-i", srcPath,
		"-vn",
		"-ac", "1",
		"-ar", "16000",
		"-c:a", "libopus",
		"-b:a", "32k",
		dstPath,
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("ffmpeg normalize failed: %w (%s)", err, strings.TrimSpace(string(out)))
	}
	return nil
}

// ProbeDuration returns audio duration in seconds via ffprobe (0 if unavailable).
func ProbeDuration(ctx context.Context, path string) float64 {
	cmd := exec.CommandContext(
		ctx,
		"ffprobe",
		"-v", "error",
		"-show_entries", "format=duration",
		"-of", "default=noprint_wrappers=1:nokey=1",
		path,
	)
	out, err := cmd.Output()
	if err != nil {
		return 0
	}
	v, err := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	if err != nil || v < 0 {
		return 0
	}
	return v
}

// PrepareChunks splits audio into <=24MB and <=12-minute segments for Groq Whisper.
func PrepareChunks(ctx context.Context, audioPath string) ([]AudioChunk, func(), error) {
	info, err := os.Stat(audioPath)
	if err != nil {
		return nil, func() {}, err
	}

	dur := ProbeDuration(ctx, audioPath)
	isOgg := strings.EqualFold(filepath.Ext(audioPath), ".ogg")
	if isOgg && info.Size() <= maxGroqChunkBytes && (dur == 0 || dur <= maxGroqChunkDurationSec) {
		return []AudioChunk{{Path: audioPath, OffsetSec: 0, Cleanup: false}}, func() {}, nil
	}

	tmpDir, err := os.MkdirTemp("", "notulensi-chunks-*")
	if err != nil {
		return nil, func() {}, err
	}
	cleanupFn := func() { _ = os.RemoveAll(tmpDir) }

	normalized := audioPath
	if !isOgg {
		normalized = filepath.Join(tmpDir, "normalized.ogg")
		if err := NormalizeToOpus(ctx, audioPath, normalized); err != nil {
			cleanupFn()
			return nil, func() {}, err
		}
		nInfo, statErr := os.Stat(normalized)
		nDur := ProbeDuration(ctx, normalized)
		if statErr == nil && nInfo.Size() <= maxGroqChunkBytes && (nDur == 0 || nDur <= maxGroqChunkDurationSec) {
			return []AudioChunk{{Path: normalized, OffsetSec: 0, Cleanup: true}}, cleanupFn, nil
		}
	}

	// Split into 12-minute (720s) Opus segments so each chunk stays well under Groq's 1800s/hr ASPH limit
	pattern := filepath.Join(tmpDir, "part_%03d.ogg")
	cmd := exec.CommandContext(
		ctx,
		"ffmpeg", "-y",
		"-i", normalized,
		"-f", "segment",
		"-segment_time", strconv.Itoa(maxGroqChunkDurationSec),
		"-ac", "1",
		"-ar", "16000",
		"-c:a", "libopus",
		"-b:a", "32k",
		pattern,
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		cleanupFn()
		return nil, func() {}, fmt.Errorf("ffmpeg segment failed: %w (%s)", err, strings.TrimSpace(string(out)))
	}

	matches, err := filepath.Glob(filepath.Join(tmpDir, "part_*.ogg"))
	if err != nil || len(matches) == 0 {
		cleanupFn()
		return nil, func() {}, fmt.Errorf("no segmented audio parts generated")
	}
	sort.Strings(matches)

	var chunks []AudioChunk
	var offset float64
	for _, p := range matches {
		chunks = append(chunks, AudioChunk{
			Path:      p,
			OffsetSec: offset,
			Cleanup:   true,
		})
		partDur := ProbeDuration(ctx, p)
		if partDur <= 0 {
			partDur = float64(maxGroqChunkDurationSec)
		}
		offset += partDur
	}
	return chunks, cleanupFn, nil
}
