package reqlog

import (
	"testing"
	"time"
)

func TestMergeAffinity(t *testing.T) {
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	recs := []Record{
		{SessionKey: "s1", AccountID: "a", SessionSource: "hdr", APIKey: "k1", Credits: 1, Time: base},
		{SessionKey: "s1", AccountID: "a", Credits: 2, Time: base.Add(time.Second)},
		{SessionKey: "s1", AccountID: "b", Credits: 3, Time: base.Add(2 * time.Second)}, // repin
		{SessionKey: "s2", AccountID: "c", Credits: 5, Time: base},
		{SessionKey: "", AccountID: "a"},  // no session key: ignored
		{SessionKey: "s3", AccountID: ""}, // no account: ignored
	}
	got := mergeAffinity(recs)
	if len(got) != 2 {
		t.Fatalf("got %d merged sessions, want 2", len(got))
	}
	s1 := got[0]
	if s1.sessionKey != "s1" {
		t.Fatalf("first session = %q, want s1 (first-seen order)", s1.sessionKey)
	}
	if s1.requests != 3 {
		t.Fatalf("s1 requests = %d, want 3", s1.requests)
	}
	if s1.credits != 6 {
		t.Fatalf("s1 credits = %v, want 6", s1.credits)
	}
	if s1.repins != 1 {
		t.Fatalf("s1 repins = %d, want 1 (a->b)", s1.repins)
	}
	if s1.accountID != "b" {
		t.Fatalf("s1 final account = %q, want b", s1.accountID)
	}
	if !s1.firstSeen.Equal(base) || !s1.lastSeen.Equal(base.Add(2*time.Second)) {
		t.Fatalf("s1 span = [%v,%v]", s1.firstSeen, s1.lastSeen)
	}
	if got[1].sessionKey != "s2" || got[1].requests != 1 || got[1].credits != 5 {
		t.Fatalf("s2 merged wrong: %+v", got[1])
	}
}

func TestMergeAffinityEmpty(t *testing.T) {
	if got := mergeAffinity(nil); len(got) != 0 {
		t.Fatalf("got %d, want 0", len(got))
	}
}
