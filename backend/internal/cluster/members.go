package cluster

import "sync/atomic"

// atomicMembers holds the current member slice behind an atomic pointer so the
// routing hot path reads it without a lock.
type atomicMembers struct{ p atomic.Pointer[[]string] }

func (a *atomicMembers) store(m []string) { a.p.Store(&m) }

func (a *atomicMembers) load() []string {
	if p := a.p.Load(); p != nil {
		return *p
	}
	return nil
}
