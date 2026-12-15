package aligner

import (
	"math"
	"strings"

	"github.com/google/uuid"
	"github.com/notulensi/notulensi/internal/db"
	"github.com/notulensi/notulensi/internal/stt"
)

// SpeakerSpan represents a period when a specific participant was actively speaking.
type SpeakerSpan struct {
	Speaker  string  `json:"speaker"`
	StartSec float64 `json:"start_sec"`
	EndSec   float64 `json:"end_sec"`
}

// Align matches Groq Whisper timestamped segments with active-speaker spans
// and merges tightly consecutive utterances from the same speaker for readability.
func Align(meetingID uuid.UUID, raw []stt.Segment, spans []SpeakerSpan) []db.TranscriptSegment {
	if len(raw) == 0 {
		return nil
	}

	assigned := make([]db.TranscriptSegment, 0, len(raw))
	for _, seg := range raw {
		txt := strings.TrimSpace(seg.Text)
		if txt == "" {
			continue
		}
		speaker := pickSpeaker(seg.Start, seg.End, spans)
		assigned = append(assigned, db.TranscriptSegment{
			MeetingID:   meetingID,
			SpeakerName: speaker,
			StartSec:    round2(seg.Start),
			EndSec:      round2(seg.End),
			Text:        txt,
		})
	}

	if len(assigned) == 0 {
		return nil
	}

	merged := make([]db.TranscriptSegment, 0, len(assigned))
	for _, cur := range assigned {
		if len(merged) > 0 {
			prev := &merged[len(merged)-1]
			gap := cur.StartSec - prev.EndSec
			if prev.SpeakerName == cur.SpeakerName && gap <= 1.5 && len(prev.Text)+len(cur.Text) < 420 {
				prev.Text = prev.Text + " " + cur.Text
				if cur.EndSec > prev.EndSec {
					prev.EndSec = cur.EndSec
				}
				continue
			}
		}
		cur.Seq = len(merged)
		merged = append(merged, cur)
	}
	return merged
}

func pickSpeaker(start, end float64, spans []SpeakerSpan) string {
	if len(spans) == 0 {
		return "Speaker"
	}

	bestSpeaker := ""
	bestOverlap := 0.0
	for _, sp := range spans {
		overlap := math.Min(end, sp.EndSec) - math.Max(start, sp.StartSec)
		if overlap > bestOverlap {
			bestOverlap = overlap
			bestSpeaker = sp.Speaker
		}
	}
	if bestSpeaker != "" && bestOverlap > 0.05 {
		return bestSpeaker
	}

	mid := (start + end) / 2
	bestDist := 2.5
	for _, sp := range spans {
		var dist float64
		if mid < sp.StartSec {
			dist = sp.StartSec - mid
		} else if mid > sp.EndSec {
			dist = mid - sp.EndSec
		}
		if dist < bestDist {
			bestDist = dist
			bestSpeaker = sp.Speaker
		}
	}
	if bestSpeaker != "" {
		return bestSpeaker
	}
	return "Speaker"
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
