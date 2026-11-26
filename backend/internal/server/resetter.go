package server

import (
	"context"
	"errors"

	"github.com/heisnash/acp-proxy/internal/idc"
)

// Resetter adapts the idc client to kiro.Resetter: it ensures the IdC user
// exists, is in the subscription group, and resets its password to a one-time
// password used for the next login.
type Resetter struct{ idc *idc.Client }

// NewResetter builds a Resetter; returns nil when idc is nil.
func NewResetter(c *idc.Client) *Resetter {
	if c == nil {
		return nil
	}
	return &Resetter{idc: c}
}

// EnsureUser implements kiro.Resetter.
func (r *Resetter) EnsureUser(ctx context.Context, username string) (string, error) {
	if r == nil || r.idc == nil {
		return "", errors.New("identity center not configured")
	}
	uid, err := r.idc.CreateUser(ctx, username)
	if err != nil {
		return "", err
	}
	if err := r.idc.AddToGroup(ctx, uid); err != nil {
		return "", err
	}
	// A group assignment alone does not grant a Kiro profile; the user also
	// needs a direct assignment to the Kiro (CodeWhisperer) applications.
	if err := r.idc.AssignKiroApps(ctx, uid); err != nil {
		return "", err
	}
	return r.idc.ResetPassword(ctx, uid)
}
