package metrics

import (
	"bufio"
	"context"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

type Sample struct {
	Timestamp     int64   `json:"timestamp"`
	CPUPercent    float64 `json:"cpu_percent"`
	CPUCores      int     `json:"cpu_cores"`
	LoadAvg1      float64 `json:"load_avg_1"`
	MemTotalBytes uint64  `json:"mem_total_bytes"`
	MemUsedBytes  uint64  `json:"mem_used_bytes"`
	MemPercent    float64 `json:"mem_percent"`
	DiskTotal     uint64  `json:"disk_total_bytes"`
	DiskUsed      uint64  `json:"disk_used_bytes"`
	DiskPercent   float64 `json:"disk_percent"`
	NetRxBytesSec float64 `json:"net_rx_bytes_sec"`
	NetTxBytesSec float64 `json:"net_tx_bytes_sec"`
	NetRxTotal    uint64  `json:"net_rx_total_bytes"`
	NetTxTotal    uint64  `json:"net_tx_total_bytes"`
	GoHeapBytes   uint64  `json:"go_heap_bytes"`
	GoGoroutines  int     `json:"go_goroutines"`
	UptimeSeconds int64   `json:"uptime_seconds"`
}

type Collector struct {
	startedAt time.Time
	mu        sync.RWMutex
	history   []Sample
	maxHist   int

	prevCPUTotal uint64
	prevCPUIdle  uint64
	prevNetRx    uint64
	prevNetTx    uint64
	prevSampleAt time.Time
}

func NewCollector() *Collector {
	c := &Collector{
		startedAt: time.Now(),
		maxHist:   60,
		history:   make([]Sample, 0, 60),
	}
	c.prevCPUTotal, c.prevCPUIdle = readCPUStat()
	c.prevNetRx, c.prevNetTx = readNetDev()
	c.prevSampleAt = time.Now()
	c.recordOnce()
	return c
}

func (c *Collector) Run(ctx context.Context) {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			c.recordOnce()
		}
	}
}

func (c *Collector) Latest() Sample {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if len(c.history) == 0 {
		return Sample{}
	}
	return c.history[len(c.history)-1]
}

func (c *Collector) History() []Sample {
	c.mu.RLock()
	defer c.mu.RUnlock()
	out := make([]Sample, len(c.history))
	copy(out, c.history)
	return out
}

func (c *Collector) recordOnce() {
	now := time.Now()
	dt := now.Sub(c.prevSampleAt).Seconds()
	if dt <= 0 {
		dt = 1
	}

	cpuTotal, cpuIdle := readCPUStat()
	var cpuPct float64
	if cpuTotal > c.prevCPUTotal {
		dTotal := float64(cpuTotal - c.prevCPUTotal)
		dIdle := float64(cpuIdle - c.prevCPUIdle)
		cpuPct = (1.0 - dIdle/dTotal) * 100.0
		if cpuPct < 0 {
			cpuPct = 0
		}
		if cpuPct > 100 {
			cpuPct = 100
		}
	}
	c.prevCPUTotal = cpuTotal
	c.prevCPUIdle = cpuIdle

	rx, tx := readNetDev()
	var rxRate, txRate float64
	if rx >= c.prevNetRx {
		rxRate = float64(rx-c.prevNetRx) / dt
	}
	if tx >= c.prevNetTx {
		txRate = float64(tx-c.prevNetTx) / dt
	}
	c.prevNetRx = rx
	c.prevNetTx = tx
	c.prevSampleAt = now

	memTotal, memUsed := readMemInfo()
	var memPct float64
	if memTotal > 0 {
		memPct = float64(memUsed) / float64(memTotal) * 100.0
	}

	diskTotal, diskUsed := readDiskUsage("/")
	var diskPct float64
	if diskTotal > 0 {
		diskPct = float64(diskUsed) / float64(diskTotal) * 100.0
	}

	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)

	s := Sample{
		Timestamp:     now.UnixMilli(),
		CPUPercent:    round1(cpuPct),
		CPUCores:      runtime.NumCPU(),
		LoadAvg1:      readLoadAvg(),
		MemTotalBytes: memTotal,
		MemUsedBytes:  memUsed,
		MemPercent:    round1(memPct),
		DiskTotal:     diskTotal,
		DiskUsed:      diskUsed,
		DiskPercent:   round1(diskPct),
		NetRxBytesSec: round1(rxRate),
		NetTxBytesSec: round1(txRate),
		NetRxTotal:    rx,
		NetTxTotal:    tx,
		GoHeapBytes:   ms.HeapAlloc,
		GoGoroutines:  runtime.NumGoroutine(),
		UptimeSeconds: int64(now.Sub(c.startedAt).Seconds()),
	}

	c.mu.Lock()
	if len(c.history) >= c.maxHist {
		c.history = append(c.history[1:], s)
	} else {
		c.history = append(c.history, s)
	}
	c.mu.Unlock()
}

func round1(v float64) float64 {
	return float64(int(v*10+0.5)) / 10.0
}

func readCPUStat() (total uint64, idle uint64) {
	f, err := os.Open("/proc/stat")
	if err != nil {
		return 0, 0
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	if !sc.Scan() {
		return 0, 0
	}
	fields := strings.Fields(sc.Text())
	if len(fields) < 5 || fields[0] != "cpu" {
		return 0, 0
	}
	for i := 1; i < len(fields); i++ {
		v, _ := strconv.ParseUint(fields[i], 10, 64)
		total += v
		if i == 4 || i == 5 { // idle + iowait
			idle += v
		}
	}
	return total, idle
}

func readMemInfo() (total uint64, used uint64) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0, 0
	}
	defer f.Close()
	var memTotalKB, memAvailKB uint64
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 2 {
			continue
		}
		switch fields[0] {
		case "MemTotal:":
			memTotalKB, _ = strconv.ParseUint(fields[1], 10, 64)
		case "MemAvailable:":
			memAvailKB, _ = strconv.ParseUint(fields[1], 10, 64)
		}
	}
	total = memTotalKB * 1024
	if memTotalKB >= memAvailKB {
		used = (memTotalKB - memAvailKB) * 1024
	}
	return total, used
}

func readNetDev() (rxTotal uint64, txTotal uint64) {
	f, err := os.Open("/proc/net/dev")
	if err != nil {
		return 0, 0
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	lineNo := 0
	for sc.Scan() {
		lineNo++
		if lineNo <= 2 {
			continue
		}
		line := strings.TrimSpace(sc.Text())
		parts := strings.SplitN(line, ":", 2)
		if len(parts) != 2 {
			continue
		}
		iface := strings.TrimSpace(parts[0])
		if iface == "lo" {
			continue
		}
		fields := strings.Fields(parts[1])
		if len(fields) < 10 {
			continue
		}
		rx, _ := strconv.ParseUint(fields[0], 10, 64)
		tx, _ := strconv.ParseUint(fields[8], 10, 64)
		rxTotal += rx
		txTotal += tx
	}
	return rxTotal, txTotal
}

func readLoadAvg() float64 {
	b, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return 0
	}
	fields := strings.Fields(string(b))
	if len(fields) == 0 {
		return 0
	}
	v, _ := strconv.ParseFloat(fields[0], 64)
	return v
}

func readDiskUsage(path string) (total uint64, used uint64) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(path, &st); err != nil {
		return 0, 0
	}
	total = st.Blocks * uint64(st.Bsize)
	free := st.Bavail * uint64(st.Bsize)
	if total >= free {
		used = total - free
	}
	return total, used
}
