package kiro

import "sync"

// ringBuffer is a fixed-size byte buffer that keeps only the most recent bytes
// written to it. It is safe for concurrent use and satisfies io.Writer.
type ringBuffer struct {
	mu   sync.Mutex
	buf  []byte
	max  int
	full bool
	pos  int
}

func newRingBuffer(max int) *ringBuffer {
	return &ringBuffer{buf: make([]byte, 0, max), max: max}
}

func (r *ringBuffer) Write(p []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := len(p)
	if n >= r.max {
		r.buf = append(r.buf[:0], p[n-r.max:]...)
		return n, nil
	}
	if len(r.buf)+n <= r.max {
		r.buf = append(r.buf, p...)
		return n, nil
	}
	// Drop from the front to make room.
	drop := len(r.buf) + n - r.max
	r.buf = append(r.buf[:0], r.buf[drop:]...)
	r.buf = append(r.buf, p...)
	return n, nil
}

func (r *ringBuffer) String() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return string(r.buf)
}
