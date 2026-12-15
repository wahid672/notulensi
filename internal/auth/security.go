package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// RateLimiter enforces per-IP sliding window limits on sensitive auth endpoints.
type RateLimiter struct {
	mu      sync.Mutex
	max     int
	window  time.Duration
	entries map[string][]time.Time
}

func NewRateLimiter(max int, window time.Duration) *RateLimiter {
	rl := &RateLimiter{
		max:     max,
		window:  window,
		entries: make(map[string][]time.Time),
	}
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			rl.cleanup()
		}
	}()
	return rl
}

func (rl *RateLimiter) Allow(ip string) (bool, int) {
	now := time.Now()
	cutoff := now.Add(-rl.window)

	rl.mu.Lock()
	defer rl.mu.Unlock()

	hist := rl.entries[ip]
	kept := hist[:0]
	for _, ts := range hist {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}

	if len(kept) >= rl.max {
		rl.entries[ip] = kept
		retryAfter := int(kept[0].Add(rl.window).Sub(now).Seconds()) + 1
		if retryAfter < 1 {
			retryAfter = 1
		}
		return false, retryAfter
	}

	kept = append(kept, now)
	rl.entries[ip] = kept
	return true, 0
}

func (rl *RateLimiter) cleanup() {
	cutoff := time.Now().Add(-rl.window)
	rl.mu.Lock()
	defer rl.mu.Unlock()
	for ip, hist := range rl.entries {
		kept := hist[:0]
		for _, ts := range hist {
			if ts.After(cutoff) {
				kept = append(kept, ts)
			}
		}
		if len(kept) == 0 {
			delete(rl.entries, ip)
		} else {
			rl.entries[ip] = kept
		}
	}
}

// ClientIP extracts the caller IP safely (Cloudflare -> X-Forwarded-For -> RemoteAddr).
func ClientIP(r *http.Request) string {
	if cf := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cf != "" {
		return cf
	}
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		if len(parts) > 0 && strings.TrimSpace(parts[0]) != "" {
			return strings.TrimSpace(parts[0])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

// GenerateMathCaptcha creates a lightweight math question and an HMAC-signed token valid for 5 minutes.
func GenerateMathCaptcha(secret string) (question string, token string, err error) {
	a := randInt(2, 15)
	b := randInt(1, 9)
	op := "+"
	ans := a + b
	if randInt(0, 1) == 1 {
		op = "-"
		if a < b {
			a, b = b, a
		}
		ans = a - b
	}
	question = fmt.Sprintf("%d %s %d = ?", a, op, b)

	nonceBytes := make([]byte, 8)
	if _, err := rand.Read(nonceBytes); err != nil {
		return "", "", err
	}
	nonce := hex.EncodeToString(nonceBytes)
	exp := time.Now().Add(5 * time.Minute).Unix()
	payload := fmt.Sprintf("%d.%d.%s", ans, exp, nonce)

	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	token = base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + sig
	return question, token, nil
}

// VerifyMathCaptcha validates the HMAC-signed captcha token, expiry, and user answer.
func VerifyMathCaptcha(secret, token, answer string) error {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 2 {
		return errors.New("captcha tidak valid, silakan muat ulang soal")
	}
	rawPayload, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return errors.New("captcha tidak valid")
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(rawPayload)
	expectedSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expectedSig)) {
		return errors.New("captcha tidak valid")
	}

	fields := strings.Split(string(rawPayload), ".")
	if len(fields) != 3 {
		return errors.New("captcha rusak")
	}
	expectedAns, err1 := strconv.Atoi(fields[0])
	expUnix, err2 := strconv.ParseInt(fields[1], 10, 64)
	if err1 != nil || err2 != nil {
		return errors.New("captcha rusak")
	}
	if time.Now().Unix() > expUnix {
		return errors.New("captcha kedaluwarsa, silakan refresh soal")
	}

	gotAns, err := strconv.Atoi(strings.TrimSpace(answer))
	if err != nil || gotAns != expectedAns {
		return errors.New("jawaban matematika salah")
	}
	return nil
}

func randInt(min, max int) int {
	if max <= min {
		return min
	}
	nBig, err := rand.Int(rand.Reader, big.NewInt(int64(max-min+1)))
	if err != nil {
		return min
	}
	return min + int(nBig.Int64())
}
