package kiro

import (
	"container/list"
	"sync"
	"time"
)

// Affinity outcomes reported on a Lease.
const (
	AffinityNone  = ""      // request carried no session key
	AffinityHit   = "hit"   // served by the account the session was pinned to
	AffinityNew   = "new"   // first request of a session: pinned now
	AffinityRepin = "repin" // pinned account unusable (cooling/full/not ready/disabled): moved
)

// Affinity is an in-memory, TTL-bounded map of client session key -> account
// id. Entries slide: every use refreshes the TTL. It also keeps a per-account
// count of live pins, used as a tie-breaker so new sessions spread evenly.
//
// Entries are held in an LRU list ordered by last-seen time (oldest at the
// front). The request path (Get / Pin) is O(1): a cap-eviction drops the single
// oldest entry and a Pin moves its entry to the back; expired entries are
// reclaimed from the front by Sweep on a timer rather than by scanning the whole
// map on every insert.
//
// The session key is routing metadata only: it is never placed into a prompt
// or the kiro-cli environment.
type Affinity struct {
	ttl time.Duration
	max int
	now func() time.Time

	mu     sync.Mutex
	pins   map[string]*list.Element // key -> element holding *affinityEntry
	order  *list.List               // front = oldest last-seen, back = newest
	counts map[string]int
}

type affinityEntry struct {
	key     string
	account string
	seen    time.Time
}

// NewAffinity builds an affinity map. ttl <= 0 defaults to 12h; max <= 0
// defaults to 100k entries.
func NewAffinity(ttl time.Duration, max int) *Affinity {
	if ttl <= 0 {
		ttl = 12 * time.Hour
	}
	if max <= 0 {
		max = 100_000
	}
	return &Affinity{
		ttl:    ttl,
		max:    max,
		now:    time.Now,
		pins:   map[string]*list.Element{},
		order:  list.New(),
		counts: map[string]int{},
	}
}

// TTL returns the idle time after which a pin is forgotten.
func (a *Affinity) TTL() time.Duration { return a.ttl }

// Get returns the account a session key is pinned to (if the pin is live).
func (a *Affinity) Get(key string) (string, bool) {
	if key == "" {
		return "", false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	el, ok := a.pins[key]
	if !ok {
		return "", false
	}
	e := el.Value.(*affinityEntry)
	if a.now().Sub(e.seen) > a.ttl {
		a.dropLocked(el)
		return "", false
	}
	return e.account, true
}

// Pin maps key to account (or refreshes an existing pin).
func (a *Affinity) Pin(key, account string) { a.restore(key, account, a.now()) }

// Restore loads a persisted pin last used at seen (ignored if already expired).
func (a *Affinity) Restore(key, account string, seen time.Time) { a.restore(key, account, seen) }

func (a *Affinity) restore(key, account string, seen time.Time) {
	if key == "" || account == "" || a.now().Sub(seen) > a.ttl {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if el, ok := a.pins[key]; ok {
		e := el.Value.(*affinityEntry)
		if e.account == account {
			if seen.After(e.seen) {
				e.seen = seen
				a.order.MoveToBack(el)
			}
			return
		}
		a.dropLocked(el)
	}
	if len(a.pins) >= a.max {
		// At capacity: only admit this pin if it is newer than the oldest one we
		// are keeping, so the map retains the most-recently-used entries
		// regardless of the order a bulk restore arrives in.
		if front := a.order.Front(); front != nil && !seen.After(front.Value.(*affinityEntry).seen) {
			return
		}
		a.evictOldestLocked()
	}
	e := &affinityEntry{key: key, account: account, seen: seen}
	a.pins[key] = a.insertBySeenLocked(e)
	a.counts[account]++
}

// insertBySeenLocked inserts e maintaining the front=oldest ordering invariant
// for the two monotonic input streams it actually sees: fresh pins (seen == now,
// always the newest) and a startup restore (persisted pins arriving in either
// ascending or descending last-seen order). It is O(1): new entries whose seen
// is >= the current newest go to the back, everything else to the front.
func (a *Affinity) insertBySeenLocked(e *affinityEntry) *list.Element {
	if back := a.order.Back(); back == nil || !e.seen.Before(back.Value.(*affinityEntry).seen) {
		return a.order.PushBack(e)
	}
	return a.order.PushFront(e)
}

// Pinned returns the number of live sessions pinned to account.
func (a *Affinity) Pinned(account string) int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.counts[account]
}

// Len returns the number of live pins.
func (a *Affinity) Len() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.pins)
}

// Sweep drops expired pins. It walks the LRU list from the oldest end and stops
// at the first live entry, so it touches only entries that have actually
// expired.
func (a *Affinity) Sweep() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.sweepLocked()
}

// AffinityPin is a snapshot of one live pin.
type AffinityPin struct {
	Key      string
	Account  string
	LastSeen time.Time
}

// Snapshot lists live pins (unordered).
func (a *Affinity) Snapshot() []AffinityPin {
	a.mu.Lock()
	defer a.mu.Unlock()
	now := a.now()
	out := make([]AffinityPin, 0, len(a.pins))
	for _, el := range a.pins {
		e := el.Value.(*affinityEntry)
		if now.Sub(e.seen) <= a.ttl {
			out = append(out, AffinityPin{Key: e.key, Account: e.account, LastSeen: e.seen})
		}
	}
	return out
}

func (a *Affinity) sweepLocked() {
	now := a.now()
	for el := a.order.Front(); el != nil; {
		e := el.Value.(*affinityEntry)
		if now.Sub(e.seen) <= a.ttl {
			return // ordered by seen: everything after this is live too
		}
		next := el.Next()
		a.dropLocked(el)
		el = next
	}
}

func (a *Affinity) evictOldestLocked() {
	if el := a.order.Front(); el != nil {
		a.dropLocked(el)
	}
}

func (a *Affinity) dropLocked(el *list.Element) {
	e := el.Value.(*affinityEntry)
	a.order.Remove(el)
	delete(a.pins, e.key)
	if a.counts[e.account]--; a.counts[e.account] <= 0 {
		delete(a.counts, e.account)
	}
}
