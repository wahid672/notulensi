package aligner

import (
	"testing"

	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/bot"
	"github.com/notulensi/notulensi/internal/stt"
)

func TestAlignSpeakerSpansAndMerge(t *testing.T) {
	mid := uuid.New()
	raw := []stt.Segment{
		{Start: 0.0, End: 2.0, Text: "Halo semua,"},
		{Start: 2.3, End: 4.5, Text: "selamat pagi."},
		{Start: 5.0, End: 8.0, Text: "Pagi juga, kita mulai ya."},
	}
	spans := []bot.SpeakerSpan{
		{Speaker: "Budi", StartSec: 0.0, EndSec: 4.6},
		{Speaker: "Siti", StartSec: 4.8, EndSec: 8.5},
	}

	got := Align(mid, raw, spans)
	if len(got) != 2 {
		t.Fatalf("expected 2 merged segments, got %d: %+v", len(got), got)
	}
	if got[0].SpeakerName != "Budi" || got[0].Text != "Halo semua, selamat pagi." {
		t.Fatalf("unexpected first segment: %+v", got[0])
	}
	if got[1].SpeakerName != "Siti" || got[1].Text != "Pagi juga, kita mulai ya." {
		t.Fatalf("unexpected second segment: %+v", got[1])
	}
}

func TestAlignFallbackWithoutSpans(t *testing.T) {
	mid := uuid.New()
	raw := []stt.Segment{
		{Start: 0.0, End: 1.5, Text: "Testing upload"},
	}
	got := Align(mid, raw, nil)
	if len(got) != 1 || got[0].SpeakerName != "Speaker" {
		t.Fatalf("expected fallback Speaker label, got %+v", got)
	}
}
