package stt

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

const (
	maxGroqChunkBytes       = 24 * 1024 * 1024 // 24 MB safe margin under Groq 25 MB upload limit
	maxGroqChunkDurationSec = 600              // 10 minutes per chunk (well below Groq 1800s ASPH cap)
	tinyAudioBypassBytes    = 64 * 1024        // <64 KB cannot exceed 10 minutes
)

var ffmpegTimeRegex = regexp.MustCompile(`(?:Duration:|time=)\s*(\d+):(\d+):(\d+(?:\.\d+)?)`)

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

// ProbeDuration returns audio duration in seconds via ffprobe, falling back to ffmpeg decode scan.
func ProbeDuration(ctx context.Context, path string) float64 {
	for _, entry := range []string{"format=duration", "stream=duration"} {
		cmd := exec.CommandContext(
			ctx,
			"ffprobe",
			"-v", "error",
			"-show_entries", entry,
			"-of", "default=noprint_wrappers=1:nokey=1",
			path,
		)
		if out, err := cmd.Output(); err == nil {
			if v := parsePositiveSeconds(string(out)); v > 0 {
				return v
			}
		}
	}

	// Fallback for Ogg/WebM streams lacking header duration: scan with ffmpeg null muxer
	cmd := exec.CommandContext(ctx, "ffmpeg", "-v", "info", "-i", path, "-f", "null", "-")
	out, _ := cmd.CombinedOutput()
	return parseLastFFmpegTime(string(out))
}

func parsePositiveSeconds(raw string) float64 {
	for _, line := range strings.Split(raw, "\n") {
		s := strings.TrimSpace(line)
		if s == "" || strings.EqualFold(s, "N/A") {
			continue
		}
		if v, err := strconv.ParseFloat(s, 64); err == nil && v > 0 {
			return v
		}
	}
	return 0
}

func parseLastFFmpegTime(output string) float64 {
	matches := ffmpegTimeRegex.FindAllStringSubmatch(output, -1)
	var last float64
	for _, m := range matches {
		if len(m) != 4 {
			continue
		}
		h, _ := strconv.ParseFloat(m[1], 64)
		minVal, _ := strconv.ParseFloat(m[2], 64)
		sec, _ := strconv.ParseFloat(m[3], 64)
		total := h*3600 + minVal*60 + sec
		if total > last {
			last = total
		}
	}
	return last
}

// PrepareChunks splits audio into <=24MB and <=10-minute segments for Groq Whisper.
func PrepareChunks(ctx context.Context, audioPath string) ([]AudioChunk, func(), error) {
	info, err := os.Stat(audioPath)
	if err != nil {
		return nil, func() {}, err
	}

	isOgg := strings.EqualFold(filepath.Ext(audioPath), ".ogg")
	if isOgg && info.Size() < tinyAudioBypassBytes {
		return []AudioChunk{{Path: audioPath, OffsetSec: 0, Cleanup: false}}, func() {}, nil
	}

	dur := ProbeDuration(ctx, audioPath)
	if isOgg && info.Size() <= maxGroqChunkBytes && dur > 0 && dur <= maxGroqChunkDurationSec {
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
		if statErr == nil && nInfo.Size() <= maxGroqChunkBytes && nDur > 0 && nDur <= maxGroqChunkDurationSec {
			return []AudioChunk{{Path: normalized, OffsetSec: 0, Cleanup: true}}, cleanupFn, nil
		}
	}

	// Split into 10-minute (600s) Opus segments with reset_timestamps=1 so Ogg granule positions start at 0
	pattern := filepath.Join(tmpDir, "part_%03d.ogg")
	cmd := exec.CommandContext(
		ctx,
		"ffmpeg", "-y",
		"-i", normalized,
		"-f", "segment",
		"-segment_time", strconv.Itoa(maxGroqChunkDurationSec),
		"-reset_timestamps", "1",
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
		pInfo, statErr := os.Stat(p)
		if statErr != nil || pInfo.Size() < 512 {
			continue
		}
		partDur := ProbeDuration(ctx, p)
		if partDur > 0 && partDur < 0.5 && len(chunks) > 0 {
			continue
		}
		chunks = append(chunks, AudioChunk{
			Path:      p,
			OffsetSec: offset,
			Cleanup:   true,
		})
		if partDur <= 0 {
			partDur = float64(maxGroqChunkDurationSec)
		}
		offset += partDur
	}
	return chunks, cleanupFn, nil
}
