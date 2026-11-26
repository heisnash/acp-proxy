package cluster

import (
	"fmt"
	"testing"
)

func TestSingleNodeOwnsEverything(t *testing.T) {
	c := NewSingle("pod-a")
	if !c.OwnsAccount("acct-1") || !c.OwnsSession("sess-1") {
		t.Fatal("single node must own everything")
	}
	if c.Multi() {
		t.Fatal("single node reports Multi()")
	}
	if c.OwnerOfAccount("x") != "pod-a" {
		t.Fatal("owner should be self")
	}
}

// withMembers builds a cluster with a fixed member set (no Redis).
func withMembers(self string, members ...string) *Cluster {
	c := &Cluster{self: self}
	c.members.store(members)
	return c
}

func TestOwnershipIsStableAndExclusive(t *testing.T) {
	members := []string{"10.0.0.1:8080", "10.0.0.2:8080", "10.0.0.3:8080"}
	c := withMembers(members[0], members...)
	// Every account is owned by exactly one member, and the choice is stable.
	for i := 0; i < 200; i++ {
		id := fmt.Sprintf("acct-%d", i)
		owner := c.OwnerOfAccount(id)
		owned := 0
		for _, m := range members {
			cm := withMembers(m, members...)
			if cm.OwnsAccount(id) {
				owned++
			}
		}
		if owned != 1 {
			t.Fatalf("account %s owned by %d members, want 1", id, owned)
		}
		if c.OwnerOfAccount(id) != owner {
			t.Fatalf("ownership not stable for %s", id)
		}
	}
}

func TestOwnershipDistributes(t *testing.T) {
	members := []string{"a", "b", "c"}
	c := withMembers("a", members...)
	counts := map[string]int{}
	for i := 0; i < 3000; i++ {
		counts[c.OwnerOfAccount(fmt.Sprintf("acct-%d", i))]++
	}
	for _, m := range members {
		// Expect roughly even (1000 each); allow generous slack.
		if counts[m] < 700 || counts[m] > 1300 {
			t.Fatalf("uneven distribution: %v", counts)
		}
	}
}

func TestRendezvousMinimalChurnOnJoin(t *testing.T) {
	before := []string{"a", "b", "c"}
	after := []string{"a", "b", "c", "d"}
	cb := withMembers("a", before...)
	ca := withMembers("a", after...)
	moved := 0
	const n = 4000
	for i := 0; i < n; i++ {
		id := fmt.Sprintf("acct-%d", i)
		if cb.OwnerOfAccount(id) != ca.OwnerOfAccount(id) {
			moved++
		}
	}
	// Adding a 4th member should move ~1/4 of keys; assert well under 1/2.
	if moved > n/2 {
		t.Fatalf("rendezvous churn too high: %d/%d moved", moved, n)
	}
}

func TestAccountAndSessionRingsIndependent(t *testing.T) {
	members := []string{"a", "b", "c"}
	c := withMembers("a", members...)
	// acct and sess hashes for the same string should not be forced equal.
	diff := 0
	for i := 0; i < 300; i++ {
		k := fmt.Sprintf("k-%d", i)
		if c.OwnerOfAccount(k) != c.OwnerOfSession(k) {
			diff++
		}
	}
	if diff == 0 {
		t.Fatal("account and session rings appear identical")
	}
}

func TestPodID(t *testing.T) {
	cases := map[string]string{
		"acp-proxy-0.acp-proxy-headless.acp-proxy.svc.cluster.local:8080": "acp-proxy-0",
		"10.0.0.5:8080": "10",
		"local":         "local",
	}
	for in, want := range cases {
		if got := PodID(in); got != want {
			t.Fatalf("PodID(%q)=%q, want %q", in, got, want)
		}
	}
}
