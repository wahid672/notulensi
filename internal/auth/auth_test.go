package auth

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestPasswordHashAndJWT(t *testing.T) {
	hash, err := HashPassword("supersecret123")
	if err != nil {
		t.Fatalf("hash failed: %v", err)
	}
	if !CheckPassword(hash, "supersecret123") {
		t.Fatal("expected password check to pass")
	}
	if CheckPassword(hash, "wrong") {
		t.Fatal("expected wrong password to fail")
	}

	uid := uuid.New()
	tok, err := IssueToken("my-test-secret", uid, "user@example.com")
	if err != nil {
		t.Fatalf("issue token: %v", err)
	}
	gotUID, gotEmail, err := ParseToken("my-test-secret", tok)
	if err != nil {
		t.Fatalf("parse token: %v", err)
	}
	if gotUID != uid || gotEmail != "user@example.com" {
		t.Fatalf("unexpected claims: uid=%s email=%s", gotUID, gotEmail)
	}
}

func TestRateLimiterAndMathCaptcha(t *testing.T) {
	rl := NewRateLimiter(2, time.Minute)
	if ok, _ := rl.Allow("1.2.3.4"); !ok {
		t.Fatal("first request should be allowed")
	}
	if ok, _ := rl.Allow("1.2.3.4"); !ok {
		t.Fatal("second request should be allowed")
	}
	if ok, retry := rl.Allow("1.2.3.4"); ok || retry < 1 {
		t.Fatalf("third request should be blocked, got ok=%v retry=%d", ok, retry)
	}

	q, tok, err := GenerateMathCaptcha("secret-key")
	if err != nil || q == "" || tok == "" {
		t.Fatalf("generate captcha failed: %v", err)
	}
	if err := VerifyMathCaptcha("secret-key", tok, "9999"); err == nil {
		t.Fatal("expected wrong captcha answer to fail")
	}
}
