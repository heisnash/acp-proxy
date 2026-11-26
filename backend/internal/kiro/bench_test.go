package kiro

import (
	"context"
	"io"
	"log/slog"
	"strconv"
	"testing"
	"time"
)

func discardLogger() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// BenchmarkAcquireStickyHit measures the hot path: a request whose session is
// already pinned to a ready account. It should not scale with pool size.
func BenchmarkAcquireStickyHit(b *testing.B) {
	ids := make([]string, 32)
	for i := range ids {
		ids[i] = "acct-" + strconv.Itoa(i)
	}
	p := benchPool(b, 64, ids...)
	// Prime one pin.
	l, err := p.AcquireFor(context.Background(), "sess")
	if err != nil {
		b.Fatal(err)
	}
	l.Release()
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		l, err := p.AcquireFor(context.Background(), "sess")
		if err != nil {
			b.Fatal(err)
		}
		l.Release()
	}
}

// BenchmarkAcquireNewAtCap measures a brand-new session arriving while the
// affinity map is at its entry cap, exercising O(1) eviction + ranking.
func BenchmarkAcquireNewAtCap(b *testing.B) {
	ids := make([]string, 16)
	for i := range ids {
		ids[i] = "acct-" + strconv.Itoa(i)
	}
	p := benchPool(b, 1<<20, ids...)
	p.SetAffinity(NewAffinity(time.Hour, 10_000))
	for i := 0; i < 10_000; i++ {
		p.affinity.Pin("seed-"+strconv.Itoa(i), ids[i%len(ids)])
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		l, err := p.AcquireFor(context.Background(), "new-"+strconv.Itoa(i))
		if err != nil {
			b.Fatal(err)
		}
		l.Release()
	}
}

// BenchmarkAffinityPinNewAtCap measures pin churn at the entry cap.
func BenchmarkAffinityPinNewAtCap(b *testing.B) {
	a := NewAffinity(time.Hour, 100_000)
	for i := 0; i < 100_000; i++ {
		a.Pin("seed-"+strconv.Itoa(i), "acct")
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		a.Pin("k-"+strconv.Itoa(i), "acct")
	}
}

func benchPool(b *testing.B, slots int, ids ...string) *Pool {
	b.Helper()
	p := NewPool(PoolConfig{MaxWorkersPerAccount: slots, Logger: discardLogger()}, &fakeAccts{ids: ids}, nil, nil)
	p.SetAffinity(NewAffinity(time.Hour, 0))
	p.connectFn = func(context.Context, *Worker) (*ACPConn, error) { return nil, nil }
	return p
}
