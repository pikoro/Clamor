package snowflake

import (
	"testing"
)

func TestSnowflakeGeneratorUniquenessAndOrder(t *testing.T) {
	gen, err := NewGenerator(42)
	if err != nil {
		t.Fatalf("NewGenerator failed: %v", err)
	}

	seen := make(map[int64]struct{}, 5000)
	var prev int64
	for i := 0; i < 5000; i++ {
		id := gen.Next()
		if id <= prev {
			t.Fatalf("expected strictly increasing IDs, got %d after %d", id, prev)
		}
		if _, dup := seen[id]; dup {
			t.Fatalf("duplicate snowflake ID %d", id)
		}
		seen[id] = struct{}{}
		prev = id
	}
}

func TestSnowflakeNodeBounds(t *testing.T) {
	if _, err := NewGenerator(-1); err == nil {
		t.Fatal("expected error for negative node ID")
	}
	if _, err := NewGenerator(1024); err == nil {
		t.Fatal("expected error for node ID >= 1024")
	}
}
