package auth

import (
	"testing"
	"time"
)

func TestPasswordHashAndVerify(t *testing.T) {
	hash, err := HashPassword("s3cur3-passw0rd!")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	ok, err := VerifyPassword("s3cur3-passw0rd!", hash)
	if err != nil || !ok {
		t.Fatalf("expected password verification to succeed, err=%v ok=%v", err, ok)
	}
	ok, err = VerifyPassword("wrong-password", hash)
	if err != nil || ok {
		t.Fatalf("expected wrong password to fail verification")
	}
}

func TestJWTRoundTrip(t *testing.T) {
	tm := NewTokenManager("test-secret-key", time.Minute, time.Hour)
	tok, err := tm.GenerateAccessToken(1234567890, "alice")
	if err != nil {
		t.Fatalf("GenerateAccessToken failed: %v", err)
	}
	claims, err := tm.ParseAccessToken(tok)
	if err != nil {
		t.Fatalf("ParseAccessToken failed: %v", err)
	}
	if claims.UserID != 1234567890 || claims.Username != "alice" {
		t.Fatalf("unexpected claims: %+v", claims)
	}
}
