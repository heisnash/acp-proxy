package autoscale

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// saDir is where a pod's projected ServiceAccount credentials are mounted.
const saDir = "/var/run/secrets/kubernetes.io/serviceaccount"

// K8sClient reads and writes one StatefulSet's replica count through the
// in-cluster Kubernetes API, authenticating as the pod's ServiceAccount. It
// adds no module dependency (no client-go): a bearer token + the cluster CA +
// two REST calls, the same minimal approach the deploy Lambda uses. The token
// is re-read on every call because projected SA tokens rotate.
type K8sClient struct {
	host      string // https://<apiserver>
	namespace string
	name      string // StatefulSet name
	http      *http.Client
}

// InCluster builds a K8sClient for the StatefulSet `name` in the pod's own
// namespace. It returns an error when not running in a cluster (the in-cluster
// env/files are absent), so the caller can disable autoscaling cleanly.
func InCluster(name string) (*K8sClient, error) {
	host := os.Getenv("KUBERNETES_SERVICE_HOST")
	port := os.Getenv("KUBERNETES_SERVICE_PORT")
	if host == "" || port == "" {
		return nil, fmt.Errorf("not in a cluster: KUBERNETES_SERVICE_HOST/PORT unset")
	}
	ns := os.Getenv("POD_NAMESPACE")
	if ns == "" {
		b, err := os.ReadFile(saDir + "/namespace")
		if err != nil {
			return nil, fmt.Errorf("read namespace: %w", err)
		}
		ns = strings.TrimSpace(string(b))
	}
	caPEM, err := os.ReadFile(saDir + "/ca.crt")
	if err != nil {
		return nil, fmt.Errorf("read cluster CA: %w", err)
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(caPEM) {
		return nil, fmt.Errorf("parse cluster CA")
	}
	if name == "" {
		name = "acp-proxy"
	}
	return &K8sClient{
		host:      fmt.Sprintf("https://%s:%s", host, port),
		namespace: ns,
		name:      name,
		http: &http.Client{
			Timeout:   15 * time.Second,
			Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}},
		},
	}, nil
}

func (c *K8sClient) token() (string, error) {
	b, err := os.ReadFile(saDir + "/token")
	if err != nil {
		return "", fmt.Errorf("read SA token: %w", err)
	}
	return strings.TrimSpace(string(b)), nil
}

func (c *K8sClient) path() string {
	return fmt.Sprintf("/apis/apps/v1/namespaces/%s/statefulsets/%s", c.namespace, c.name)
}

func (c *K8sClient) do(ctx context.Context, method, contentType string, body []byte) ([]byte, error) {
	tok, err := c.token()
	if err != nil {
		return nil, err
	}
	var r io.Reader
	if body != nil {
		r = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.host+c.path(), r)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Accept", "application/json")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("k8s %s %s: %s: %s", method, c.name, resp.Status, strings.TrimSpace(string(data)))
	}
	return data, nil
}

type stsReplicas struct {
	Spec struct {
		Replicas *int `json:"replicas"`
	} `json:"spec"`
}

// Replicas returns the StatefulSet's current spec.replicas.
func (c *K8sClient) Replicas(ctx context.Context) (int, error) {
	data, err := c.do(ctx, http.MethodGet, "", nil)
	if err != nil {
		return 0, err
	}
	var s stsReplicas
	if err := json.Unmarshal(data, &s); err != nil {
		return 0, fmt.Errorf("decode statefulset: %w", err)
	}
	if s.Spec.Replicas == nil {
		return 0, fmt.Errorf("statefulset %s has no spec.replicas", c.name)
	}
	return *s.Spec.Replicas, nil
}

// SetReplicas patches spec.replicas with a merge patch (it touches only that
// field, so a concurrent change to the rest of the spec is preserved).
func (c *K8sClient) SetReplicas(ctx context.Context, n int) error {
	body := []byte(fmt.Sprintf(`{"spec":{"replicas":%d}}`, n))
	_, err := c.do(ctx, http.MethodPatch, "application/merge-patch+json", body)
	return err
}
