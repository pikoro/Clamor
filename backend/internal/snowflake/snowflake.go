package snowflake

import (
	"fmt"
	"strconv"
	"sync"
	"time"
)

// ClamorEpoch is 2024-01-01T00:00:00Z in milliseconds.
const ClamorEpoch int64 = 1704067200000

const (
	nodeBits     uint8 = 10
	sequenceBits uint8 = 12

	maxNodeID   int64 = -1 ^ (-1 << nodeBits)
	maxSequence int64 = -1 ^ (-1 << sequenceBits)

	nodeShift      uint8 = sequenceBits
	timestampShift uint8 = sequenceBits + nodeBits
)

// Generator produces unique, time-ordered 64-bit Snowflake IDs.
type Generator struct {
	mu            sync.Mutex
	nodeID        int64
	lastTimestamp int64
	sequence      int64
}

// NewGenerator creates a Snowflake generator for the given node ID (0..1023).
func NewGenerator(nodeID int64) (*Generator, error) {
	if nodeID < 0 || nodeID > maxNodeID {
		return nil, fmt.Errorf("node ID must be between 0 and %d", maxNodeID)
	}
	return &Generator{nodeID: nodeID}, nil
}

// Next generates the next unique Snowflake ID.
func (g *Generator) Next() int64 {
	g.mu.Lock()
	defer g.mu.Unlock()

	now := time.Now().UnixMilli()
	if now < g.lastTimestamp {
		now = g.lastTimestamp
	}

	if now == g.lastTimestamp {
		g.sequence = (g.sequence + 1) & maxSequence
		if g.sequence == 0 {
			for now <= g.lastTimestamp {
				now = time.Now().UnixMilli()
			}
		}
	} else {
		g.sequence = 0
	}

	g.lastTimestamp = now

	return ((now - ClamorEpoch) << timestampShift) | (g.nodeID << nodeShift) | g.sequence
}

// Timestamp extracts the creation time of a Snowflake ID.
func Timestamp(id int64) time.Time {
	ms := (id >> timestampShift) + ClamorEpoch
	return time.UnixMilli(ms)
}

// Parse converts a string Snowflake ID into an int64.
func Parse(s string) (int64, error) {
	return strconv.ParseInt(s, 10, 64)
}

// Format converts an int64 Snowflake ID into its string representation.
func Format(id int64) string {
	return strconv.FormatInt(id, 10)
}
