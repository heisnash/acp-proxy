// Package store persists kiro accounts in <dataDir>/accounts.json.
//
// Passwords are sealed with AES-256-GCM. The key comes from KP_SECRET_KEY
// (any string, hashed with SHA-256) or, when unset, from a random key file
// created at <dataDir>/.secret with mode 0600.
package store

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// Account is one kiro user in the pool. Most accounts are IAM Identity Center
// users this proxy manages (password reset + headless device-flow login). A
// "custom" account (Source=="custom") instead belongs to the operator's own
// Identity Center: it has its own StartURL+Region, no managed password, and is
// signed in by a human approving the device flow in their own org portal.
type Account struct {
	ID        string   `json:"id"`
	Username  string   `json:"username"`
	IdcUserID string   `json:"idcUserId,omitempty"`
	Password  string   `json:"password,omitempty"` // sealed, "enc:<b64>"
	Models    []string `json:"models,omitempty"`
	Disabled  bool     `json:"disabled"`
	AutoLogin bool     `json:"autoLogin"`
	Source    string   `json:"source"` // config | ui | idc-sync | custom
	// StartURL and Region are the account's own Identity Center endpoint, set
	// only for custom accounts; managed accounts use the pool's defaults.
	StartURL    string    `json:"startUrl,omitempty"`
	Region      string    `json:"region,omitempty"`
	LastLoginAt time.Time `json:"lastLoginAt,omitzero"`
	CreatedAt   time.Time `json:"createdAt"`
}

// IsCustom reports whether the account is a self-managed "custom" account
// (user's own Identity Center, device-flow login, no managed password).
func (a Account) IsCustom() bool { return a.Source == "custom" }

// ErrNotFound is returned for unknown account IDs.
var ErrNotFound = errors.New("account not found")

// Store is a small JSON file database guarded by a mutex.
type Store struct {
	mu       sync.Mutex
	path     string
	aead     cipher.AEAD
	accounts map[string]*Account
}

var idUnsafe = regexp.MustCompile(`[^a-z0-9]+`)

// IDFor derives a stable filesystem-safe account ID from a username.
func IDFor(username string) string {
	id := strings.Trim(idUnsafe.ReplaceAllString(strings.ToLower(username), "-"), "-")
	if id == "" {
		id = "account"
	}
	return id
}

// Open loads (or creates) the store under dataDir.
func Open(dataDir string) (*Store, error) {
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return nil, err
	}
	aead, err := loadKey(dataDir)
	if err != nil {
		return nil, err
	}
	s := &Store{path: filepath.Join(dataDir, "accounts.json"), aead: aead, accounts: map[string]*Account{}}
	raw, err := os.ReadFile(s.path)
	switch {
	case errors.Is(err, os.ErrNotExist):
	case err != nil:
		return nil, err
	default:
		var list []*Account
		if err := json.Unmarshal(raw, &list); err != nil {
			return nil, fmt.Errorf("parse %s: %w", s.path, err)
		}
		for _, a := range list {
			s.accounts[a.ID] = a
		}
	}
	return s, nil
}

func loadKey(dataDir string) (cipher.AEAD, error) {
	secret := os.Getenv("KP_SECRET_KEY")
	if secret == "" {
		keyPath := filepath.Join(dataDir, ".secret")
		b, err := os.ReadFile(keyPath)
		if errors.Is(err, os.ErrNotExist) {
			buf := make([]byte, 32)
			if _, err := rand.Read(buf); err != nil {
				return nil, err
			}
			b = []byte(base64.StdEncoding.EncodeToString(buf))
			if err := os.WriteFile(keyPath, b, 0o600); err != nil {
				return nil, err
			}
		} else if err != nil {
			return nil, err
		}
		secret = strings.TrimSpace(string(b))
	}
	key := sha256.Sum256([]byte(secret))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// Seal encrypts a plaintext secret.
func (s *Store) Seal(plain string) string {
	if plain == "" {
		return ""
	}
	nonce := make([]byte, s.aead.NonceSize())
	_, _ = rand.Read(nonce)
	return "enc:" + base64.StdEncoding.EncodeToString(s.aead.Seal(nonce, nonce, []byte(plain), nil))
}

// Open decrypts a sealed secret; unsealed legacy values are returned as is.
func (s *Store) Unseal(sealed string) (string, error) {
	if !strings.HasPrefix(sealed, "enc:") {
		return sealed, nil
	}
	b, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(sealed, "enc:"))
	if err != nil {
		return "", err
	}
	n := s.aead.NonceSize()
	if len(b) < n {
		return "", errors.New("sealed value too short")
	}
	p, err := s.aead.Open(nil, b[:n], b[n:], nil)
	if err != nil {
		return "", fmt.Errorf("unseal: %w (KP_SECRET_KEY changed?)", err)
	}
	return string(p), nil
}

// Password returns the decrypted password of an account.
func (s *Store) Password(id string) (string, error) {
	s.mu.Lock()
	a, ok := s.accounts[id]
	s.mu.Unlock()
	if !ok {
		return "", ErrNotFound
	}
	return s.Unseal(a.Password)
}

// List returns copies of all accounts sorted by username.
func (s *Store) List() []Account {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Account, 0, len(s.accounts))
	for _, a := range s.accounts {
		out = append(out, *a)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Username < out[j].Username })
	return out
}

// Get returns a copy of one account.
func (s *Store) Get(id string) (Account, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	a, ok := s.accounts[id]
	if !ok {
		return Account{}, ErrNotFound
	}
	return *a, nil
}

// Upsert inserts or replaces an account and persists the store.
func (s *Store) Upsert(a Account) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if a.ID == "" {
		a.ID = IDFor(a.Username)
	}
	if a.CreatedAt.IsZero() {
		a.CreatedAt = time.Now().UTC()
	}
	cp := a
	s.accounts[a.ID] = &cp
	return s.saveLocked()
}

// Update applies fn to an account under the lock and persists the store.
func (s *Store) Update(id string, fn func(*Account)) (Account, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	a, ok := s.accounts[id]
	if !ok {
		return Account{}, ErrNotFound
	}
	fn(a)
	return *a, s.saveLocked()
}

// Delete removes an account record.
func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.accounts[id]; !ok {
		return ErrNotFound
	}
	delete(s.accounts, id)
	return s.saveLocked()
}

func (s *Store) saveLocked() error {
	list := make([]*Account, 0, len(s.accounts))
	for _, a := range s.accounts {
		list = append(list, a)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].ID < list[j].ID })
	b, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// --- pool adapter helpers ---

// EnabledIDs returns ids of enabled accounts, sorted by username.
func (s *Store) EnabledIDs() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	type kv struct{ id, u string }
	var list []kv
	for id, a := range s.accounts {
		if !a.Disabled {
			list = append(list, kv{id, a.Username})
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].u < list[j].u })
	out := make([]string, len(list))
	for i := range list {
		out[i] = list[i].id
	}
	return out
}

// Enabled reports whether an account exists and is not disabled.
func (s *Store) Enabled(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	a := s.accounts[id]
	return a != nil && !a.Disabled
}

// Username returns an account's username (empty if unknown).
func (s *Store) Username(id string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if a := s.accounts[id]; a != nil {
		return a.Username
	}
	return ""
}

// Custom reports whether an account is a self-managed custom account (user's own
// Identity Center; device-flow login approved by a human; no managed password).
func (s *Store) Custom(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	a := s.accounts[id]
	return a != nil && a.IsCustom()
}

// Endpoint returns an account's own Identity Center start URL and region. Both
// are empty for managed accounts, which use the pool's configured defaults.
func (s *Store) Endpoint(id string) (startURL, region string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if a := s.accounts[id]; a != nil {
		return a.StartURL, a.Region
	}
	return "", ""
}

// AutoLogin reports whether an account should be auto-logged-in on demand.
func (s *Store) AutoLogin(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if a := s.accounts[id]; a != nil {
		return a.AutoLogin
	}
	return false
}

// SetPassword seals and stores a new password for an account.
func (s *Store) SetPassword(id, plain string) error {
	_, err := s.Update(id, func(a *Account) { a.Password = s.Seal(plain) })
	return err
}

// MarkLogin records a successful login time.
func (s *Store) MarkLogin(id string) {
	_, _ = s.Update(id, func(a *Account) { a.LastLoginAt = time.Now().UTC() })
}

// Disable marks an account disabled (ejected from the pool) without deleting it.
func (s *Store) Disable(id string) {
	_, _ = s.Update(id, func(a *Account) { a.Disabled = true })
}
