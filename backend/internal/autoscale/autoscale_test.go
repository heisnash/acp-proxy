package autoscale

import (
	"context"
	"io"
	"log/slog"
	"sync"
	"testing"
	"time"
)

func TestDesired(t *testing.T) {
	// perPod 20, min 2, max 20.
	cases := []struct {
		accounts, want int
	}{
		{0, 2},  // nothing yet -> floor
		{1, 2},  // floor
		{40, 2}, // exactly 2*20 -> still 2
		{41, 3}, // one over -> 3
		{60, 3}, // 3*20
		{61, 4}, // over -> 4
		{200, 10},
		{400, 20}, // at the cap
		{401, 20}, // clamped to max
		{10000, 20},
	}
	for _, c := range cases {
		if got := Desired(c.accounts, 20, 2, 20); got != c.want {
			t.Errorf("Desired(%d,20,2,20) = %d, want %d", c.accounts, got, c.want)
		}
	}
}

func TestDesiredEdgeBounds(t *testing.T) {
	if got := Desired(100, 0, 2, 20); got != 20 {
		t.Errorf("perPod<=0 should clamp to 1 per pod then max: got %d", got)
	}
	if got := Desired(5, 20, 7, 3); got != 7 {
		t.Errorf("min>max should still honour min: got %d, want 7", got)
	}
}

// fakeClient is an in-memory StatefulSetScaler recording every write.
type fakeClient struct {
	mu       sync.Mutex
	replicas int
	setErr   error
	writes   []int
}

func (f *fakeClient) Replicas(context.Context) (int, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.replicas, nil
}
func (f *fakeClient) SetReplicas(_ context.Context, n int) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.setErr != nil {
		return f.setErr
	}
	f.replicas = n
	f.writes = append(f.writes, n)
	return nil
}

func quietLog() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// newTestScaler builds a Scaler over a fake clock; accounts and leadership are
// mutated by the test through the returned pointers.
func newTestScaler(opt Options, client StatefulSetScaler) (*Scaler, *int, *bool, *time.Time) {
	accounts := 0
	leader := true
	now := time.Unix(1_000_000, 0)
	opt.Count = func() int { return accounts }
	opt.Leader = func() bool { return leader }
	s := New(opt, client, quietLog())
	s.now = func() time.Time { return now }
	return s, &accounts, &leader, &now
}

func TestScaleUpAfterStabilization(t *testing.T) {
	c := &fakeClient{replicas: 2}
	s, accounts, _, now := newTestScaler(Options{
		AccountsPerPod: 20, MinReplicas: 2, MaxReplicas: 20,
		ScaleUpStable: 60 * time.Second,
	}, c)

	*accounts = 41 // wants 3
	s.Tick(context.Background())
	if c.replicas != 2 {
		t.Fatalf("scaled before stabilization window: replicas=%d", c.replicas)
	}
	*now = now.Add(30 * time.Second)
	s.Tick(context.Background())
	if c.replicas != 2 {
		t.Fatalf("scaled at 30s < 60s window: replicas=%d", c.replicas)
	}
	*now = now.Add(31 * time.Second) // total 61s > 60s
	s.Tick(context.Background())
	if c.replicas != 3 {
		t.Fatalf("did not scale up after window: replicas=%d", c.replicas)
	}
	if len(c.writes) != 1 || c.writes[0] != 3 {
		t.Fatalf("expected one write to 3, got %v", c.writes)
	}
}

func TestScaleUpWindowResetsWhenTargetMoves(t *testing.T) {
	c := &fakeClient{replicas: 2}
	s, accounts, _, now := newTestScaler(Options{ScaleUpStable: 60 * time.Second}, c)

	*accounts = 41 // wants 3
	s.Tick(context.Background())
	*now = now.Add(50 * time.Second)
	*accounts = 61 // now wants 4: window must restart
	s.Tick(context.Background())
	*now = now.Add(20 * time.Second) // 20s into the NEW window
	s.Tick(context.Background())
	if c.replicas != 2 {
		t.Fatalf("scaled before the restarted window elapsed: replicas=%d", c.replicas)
	}
	*now = now.Add(45 * time.Second) // 65s into the new window
	s.Tick(context.Background())
	if c.replicas != 4 {
		t.Fatalf("did not scale to the moved target: replicas=%d", c.replicas)
	}
}

func TestScaleDownSuppressedByDefault(t *testing.T) {
	c := &fakeClient{replicas: 4}
	s, accounts, _, now := newTestScaler(Options{
		ScaleDownEnabled: false, ScaleDownStable: time.Minute,
	}, c)
	*accounts = 10 // wants 2
	for i := 0; i < 5; i++ {
		*now = now.Add(10 * time.Minute)
		s.Tick(context.Background())
	}
	if c.replicas != 4 {
		t.Fatalf("scaled down while disabled: replicas=%d", c.replicas)
	}
	if len(c.writes) != 0 {
		t.Fatalf("wrote while scale-down disabled: %v", c.writes)
	}
}

func TestScaleDownWhenEnabledAfterLongWindow(t *testing.T) {
	c := &fakeClient{replicas: 4}
	s, accounts, _, now := newTestScaler(Options{
		ScaleDownEnabled: true, ScaleDownStable: 30 * time.Minute,
	}, c)
	*accounts = 10 // wants 2
	s.Tick(context.Background())
	*now = now.Add(29 * time.Minute)
	s.Tick(context.Background())
	if c.replicas != 4 {
		t.Fatalf("scaled down before the 30m window: replicas=%d", c.replicas)
	}
	*now = now.Add(2 * time.Minute) // 31m
	s.Tick(context.Background())
	if c.replicas != 2 {
		t.Fatalf("did not scale down after the window: replicas=%d", c.replicas)
	}
}

func TestNonLeaderNeverWrites(t *testing.T) {
	c := &fakeClient{replicas: 2}
	s, accounts, leader, now := newTestScaler(Options{ScaleUpStable: time.Second}, c)
	*leader = false
	*accounts = 200
	for i := 0; i < 3; i++ {
		*now = now.Add(time.Hour)
		s.Tick(context.Background())
	}
	if len(c.writes) != 0 {
		t.Fatalf("a non-leader wrote replicas: %v", c.writes)
	}
}

func TestLosingLeadershipResetsPending(t *testing.T) {
	c := &fakeClient{replicas: 2}
	s, accounts, leader, now := newTestScaler(Options{ScaleUpStable: 60 * time.Second}, c)
	*accounts = 61               // wants 4
	s.Tick(context.Background()) // starts the window
	*leader = false              // lose leadership mid-window
	*now = now.Add(90 * time.Second)
	s.Tick(context.Background()) // must clear pending, not scale
	*leader = true               // regain
	s.Tick(context.Background()) // window restarts from here
	*now = now.Add(30 * time.Second)
	s.Tick(context.Background())
	if c.replicas != 2 {
		t.Fatalf("scaled using a stale pre-handover window: replicas=%d", c.replicas)
	}
	*now = now.Add(40 * time.Second) // 70s into the restarted window
	s.Tick(context.Background())
	if c.replicas != 4 {
		t.Fatalf("did not scale after regaining leadership: replicas=%d", c.replicas)
	}
}

func TestSetReplicasErrorKeepsPendingAndRetries(t *testing.T) {
	c := &fakeClient{replicas: 2, setErr: context.DeadlineExceeded}
	s, accounts, _, now := newTestScaler(Options{ScaleUpStable: time.Second}, c)
	*accounts = 61 // wants 4
	s.Tick(context.Background())
	*now = now.Add(2 * time.Second)
	s.Tick(context.Background()) // window elapsed, but SetReplicas fails
	if c.replicas != 2 {
		t.Fatalf("replicas changed despite write error: %d", c.replicas)
	}
	c.mu.Lock()
	c.setErr = nil // recover
	c.mu.Unlock()
	s.Tick(context.Background()) // retries immediately (pending kept, window already satisfied)
	if c.replicas != 4 {
		t.Fatalf("did not retry after recovery: replicas=%d", c.replicas)
	}
}
