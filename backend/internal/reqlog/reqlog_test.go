package reqlog

import (
	"context"
	"io"
	"log/slog"
	"os"
	"testing"
	"time"
)

func quiet() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

func sample(now time.Time) []Record {
	return []Record{
		{Time: now.Add(-3 * time.Hour), APIKey: "k", SessionKey: "s1", SessionSource: "header", AccountID: "a", AccountUsername: "alice", ACPSessionID: "acp-1", Affinity: "new", Model: "claude-opus-5.5", InputTokens: 10, OutputTokens: 5, Credits: 0.5, LatencyMs: 100, Attempts: 1},
		{Time: now.Add(-2 * time.Hour), APIKey: "k", SessionKey: "s1", SessionSource: "header", AccountID: "a", AccountUsername: "alice", ACPSessionID: "acp-2", Affinity: "hit", Model: "claude-opus-5.5", InputTokens: 20, OutputTokens: 5, Credits: 0.25, LatencyMs: 300, Attempts: 1},
		{Time: now.Add(-1 * time.Hour), APIKey: "k", SessionKey: "s1", SessionSource: "header", AccountID: "b", AccountUsername: "bob", ACPSessionID: "acp-3", Affinity: "repin", Model: "claude-sonnet-5.5", Credits: 1, LatencyMs: 50, Attempts: 2, Failovers: 1},
		{Time: now.Add(-30 * time.Minute), APIKey: "k", SessionKey: "s2", SessionSource: "fingerprint", AccountID: "a", AccountUsername: "alice", Model: "claude-opus-5.5", Error: "boom", Attempts: 1},
		{Time: now.Add(-10 * time.Minute), APIKey: "k", Model: "claude-opus-5.5", Error: "no accounts"},
	}
}

func checkBehaviour(t *testing.T, l *Logger, now time.Time) {
	ctx := context.Background()
	p, err := l.List(ctx, Filter{Limit: 2})
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Records) != 2 || p.NextBefore == 0 || p.Records[0].Error != "no accounts" {
		t.Fatalf("page 1 = %+v", p)
	}
	p2, err := l.List(ctx, Filter{Limit: 10, Before: p.NextBefore})
	if err != nil {
		t.Fatal(err)
	}
	if len(p2.Records) != 3 || p2.NextBefore != 0 {
		t.Fatalf("page 2 len=%d next=%d", len(p2.Records), p2.NextBefore)
	}
	if p, _ := l.List(ctx, Filter{SessionKey: "s1"}); len(p.Records) != 3 {
		t.Fatalf("session filter = %d", len(p.Records))
	}
	if p, _ := l.List(ctx, Filter{AccountID: "a", Status: "ok"}); len(p.Records) != 2 {
		t.Fatalf("account+ok filter = %d", len(p.Records))
	}
	if p, _ := l.List(ctx, Filter{Status: "error"}); len(p.Records) != 2 {
		t.Fatalf("error filter = %d", len(p.Records))
	}
	if p, _ := l.List(ctx, Filter{From: now.Add(-90 * time.Minute)}); len(p.Records) != 3 {
		t.Fatalf("from filter = %d", len(p.Records))
	}

	ss, err := l.Sessions(ctx, SessionFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(ss) != 2 || ss[0].SessionKey != "s2" {
		t.Fatalf("sessions = %+v", ss)
	}
	s1 := ss[1]
	if s1.AccountID != "b" || s1.Requests != 3 || s1.Repins != 1 || s1.Credits != 1.75 {
		t.Fatalf("s1 = %+v", s1)
	}
	if ss, _ := l.Sessions(ctx, SessionFilter{AccountID: "a"}); len(ss) != 1 || ss[0].SessionKey != "s2" {
		t.Fatalf("sessions by account = %+v", ss)
	}
	if ss, _ := l.Sessions(ctx, SessionFilter{Query: "S1"}); len(ss) != 1 {
		t.Fatalf("sessions by prefix = %+v", ss)
	}

	d, err := l.Credits(ctx, "a", "24h", now)
	if err != nil {
		t.Fatal(err)
	}
	if d.Totals.Requests != 3 || d.Totals.Errors != 1 || d.Totals.Credits != 0.75 || d.Totals.Sessions != 2 || d.Totals.InputTokens != 30 {
		t.Fatalf("totals = %+v", d.Totals)
	}
	if len(d.Series) != 24 || d.Bucket != "hour" {
		t.Fatalf("series len = %d bucket %s", len(d.Series), d.Bucket)
	}
	var sum float64
	for _, p := range d.Series {
		sum += p.Credits
	}
	if sum != 0.75 {
		t.Fatalf("series credits = %v", sum)
	}
	if len(d.Recent) != 3 || len(d.Models) != 1 || len(d.Sessions) != 2 || d.Sessions[0].SessionKey != "s1" {
		t.Fatalf("detail = recent %d models %+v sessions %+v", len(d.Recent), d.Models, d.Sessions)
	}
	if d7, _ := l.Credits(ctx, "a", "7d", now); len(d7.Series) != 7 || d7.Bucket != "day" {
		t.Fatalf("7d series = %d", len(d7.Series))
	}
}

func TestMemoryLogger(t *testing.T) {
	l := New(Options{Logger: quiet()})
	l.Start(context.Background())
	defer l.Close()
	now := time.Now().UTC()
	for _, r := range sample(now) {
		l.Write(r)
	}
	if l.Persistent() {
		t.Fatal("memory logger reports persistent")
	}
	checkBehaviour(t, l, now)
}

func TestMemoryRingBounded(t *testing.T) {
	l := New(Options{Logger: quiet(), MemSize: 3})
	for i := 0; i < 10; i++ {
		l.Write(Record{Model: "m"})
	}
	p := l.memList(Filter{Limit: 50})
	if len(p.Records) != 3 || p.Records[0].ID != 10 || p.Records[2].ID != 8 {
		t.Fatalf("ring = %+v", p.Records)
	}
}

// TestPostgres runs against a real database when ACP_TEST_PG_DSN is set, e.g.
// postgres://user:pass@localhost:5432/acp-proxy-test?sslmode=disable
// The database is created if missing; the tables are truncated first.
func TestPostgres(t *testing.T) {
	dsn := os.Getenv("ACP_TEST_PG_DSN")
	if dsn == "" {
		t.Skip("ACP_TEST_PG_DSN not set")
	}
	ctx := context.Background()
	db, err := pgOpen(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ { // idempotent
		if err := pgMigrate(ctx, db); err != nil {
			t.Fatalf("migrate #%d: %v", i+1, err)
		}
	}
	if _, err := db.Exec(`TRUNCATE request_logs, session_affinity RESTART IDENTITY`); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()

	l := New(Options{DSN: dsn, Logger: quiet()})
	connected := make(chan struct{})
	l.OnConnect(func(context.Context) { close(connected) })
	l.Start(ctx)
	select {
	case <-connected:
	case <-time.After(20 * time.Second):
		t.Fatal("did not connect")
	}
	now := time.Now().UTC()
	for _, r := range sample(now) {
		l.Write(r)
	}
	// Wait for the writer to flush.
	deadline := time.Now().Add(10 * time.Second)
	for {
		p, err := l.List(ctx, Filter{Limit: 10})
		if err != nil {
			t.Fatal(err)
		}
		if len(p.Records) == 5 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("only %d rows flushed", len(p.Records))
		}
		time.Sleep(100 * time.Millisecond)
	}
	checkBehaviour(t, l, now)

	pins, err := l.LivePins(ctx, now.Add(-45*time.Minute))
	if err != nil || len(pins) != 1 || pins[0].SessionKey != "s2" {
		t.Fatalf("live pins = %+v err=%v", pins, err)
	}

	db2 := l.db.Load()
	n, err := pgPrune(ctx, db2, now.Add(-90*time.Minute))
	if err != nil || n != 2 { // two old log rows; both sessions were seen recently
		t.Fatalf("prune = %d err=%v", n, err)
	}
	l.Close()
}

func TestDisabledLoggerStoresNothing(t *testing.T) {
	l := New(Options{Disabled: true, Logger: quiet()})
	ctx := context.Background()
	l.Start(ctx) // must not start loops or panic
	defer l.Close()
	for _, r := range sample(time.Now()) {
		l.Write(r)
	}
	if l.Persistent() {
		t.Fatal("disabled logger must not be persistent")
	}
	if p, err := l.List(ctx, Filter{Limit: 100}); err != nil || len(p.Records) != 0 {
		t.Fatalf("disabled logger should return no records, got %d err=%v", len(p.Records), err)
	}
	if ss, err := l.Sessions(ctx, SessionFilter{Limit: 100}); err != nil || len(ss) != 0 {
		t.Fatalf("disabled logger should return no sessions, got %d err=%v", len(ss), err)
	}
}
