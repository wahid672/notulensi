package groqkeys

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"sync"
	"time"
)

// Pool tracks temporarily rate-limited Groq API keys and orders available keys first.
type Pool struct {
	mu       sync.Mutex
	cooldown map[string]time.Time
}

var DefaultPool = &Pool{
	cooldown: make(map[string]time.Time),
}

func keyHash(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:8])
}

// MarkCooldown marks a key as temporarily unavailable (e.g. after 429, 413 ASPH, or 401).
func (p *Pool) MarkCooldown(key string, d time.Duration) {
	if strings.TrimSpace(key) == "" || d <= 0 {
		return
	}
	h := keyHash(key)
	p.mu.Lock()
	p.cooldown[h] = time.Now().Add(d)
	p.mu.Unlock()
}

// ClearCooldown removes a key's cooldown after a successful call.
func (p *Pool) ClearCooldown(key string) {
	if strings.TrimSpace(key) == "" {
		return
	}
	h := keyHash(key)
	p.mu.Lock()
	delete(p.cooldown, h)
	p.mu.Unlock()
}

// Order returns deduplicated keys with non-cooled-down keys placed first.
func (p *Pool) Order(candidates []string) []string {
	now := time.Now()
	p.mu.Lock()
	defer p.mu.Unlock()

	var ready []string
	var cooled []string
	seen := make(map[string]bool)

	for _, raw := range candidates {
		k := strings.TrimSpace(raw)
		if k == "" || seen[k] {
			continue
		}
		seen[k] = true
		until, has := p.cooldown[keyHash(k)]
		if has && until.After(now) {
			cooled = append(cooled, k)
		} else {
			if has {
				delete(p.cooldown, keyHash(k))
			}
			ready = append(ready, k)
		}
	}
	return append(ready, cooled...)
}

// Merge appends fallbackKey at the end if non-empty and not already present.
func Merge(userKeys []string, fallbackKey string) []string {
	out := make([]string, 0, len(userKeys)+1)
	seen := make(map[string]bool)
	for _, k := range userKeys {
		clean := strings.TrimSpace(k)
		if clean != "" && !seen[clean] {
			out = append(out, clean)
			seen[clean] = true
		}
	}
	if fb := strings.TrimSpace(fallbackKey); fb != "" && !seen[fb] {
		out = append(out, fb)
	}
	return out
}
