package auth

import (
	"testing"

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
