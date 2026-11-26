// Package idc manages IAM Identity Center users for the kiro account pool:
// create users, add them to the subscription group, reset a user's password to
// a one-time password, and toggle MFA for the instance. Standard operations go
// through the aws-sdk-go-v2 identitystore client; the password-reset and MFA
// operations use the Identity Center console's own signed JSON APIs, which have
// no public SDK equivalent.
package idc

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	v4 "github.com/aws/aws-sdk-go-v2/aws/signer/v4"
	"github.com/aws/aws-sdk-go-v2/service/identitystore"
	"github.com/aws/aws-sdk-go-v2/service/identitystore/document"
	"github.com/aws/aws-sdk-go-v2/service/identitystore/types"
	"github.com/aws/aws-sdk-go-v2/service/ssoadmin"
	ssoadmintypes "github.com/aws/aws-sdk-go-v2/service/ssoadmin/types"
)

// codewhispererProvider is the application provider of the Kiro SSO apps
// (credit pool + profile). A DIRECT user assignment to these apps is what
// grants a Kiro profile; a group assignment alone does not propagate to the
// CodeWhisperer credit pool, so a new user sees "No profiles available".
const codewhispererProvider = "arn:aws:sso::aws:applicationProvider/codewhisperer"

// Client manages one Identity Center instance.
type Client struct {
	store       *identitystore.Client
	sso         *ssoadmin.Client
	creds       aws.CredentialsProvider
	region      string
	instanceArn string
	identityID  string // identity store id, e.g. d-1234567890
	group       string // subscription group display name (e.g. "pro")
	emailDomain string
	httpc       *http.Client
}

// Options configures a Client.
type Options struct {
	Region          string
	InstanceArn     string
	IdentityStoreID string
	Group           string
	EmailDomain     string
}

// New builds a Client from AWS config.
func New(cfg aws.Config, o Options) *Client {
	return &Client{
		store:       identitystore.NewFromConfig(cfg),
		sso:         ssoadmin.NewFromConfig(cfg),
		creds:       cfg.Credentials,
		region:      o.Region,
		instanceArn: o.InstanceArn,
		identityID:  o.IdentityStoreID,
		group:       o.Group,
		emailDomain: o.EmailDomain,
		httpc:       &http.Client{Timeout: 30 * time.Second},
	}
}

// UserID looks up a user id by username; returns "" if not found.
func (c *Client) UserID(ctx context.Context, username string) (string, error) {
	out, err := c.store.GetUserId(ctx, &identitystore.GetUserIdInput{
		IdentityStoreId: &c.identityID,
		AlternateIdentifier: &types.AlternateIdentifierMemberUniqueAttribute{
			Value: types.UniqueAttribute{
				AttributePath:  aws.String("userName"),
				AttributeValue: docString(username),
			},
		},
	})
	if err != nil {
		if strings.Contains(err.Error(), "ResourceNotFound") {
			return "", nil
		}
		return "", err
	}
	return aws.ToString(out.UserId), nil
}

// CreateUser creates a user (if absent) and returns its id. The email defaults
// to the username when it already looks like an address, else username@domain.
func (c *Client) CreateUser(ctx context.Context, username string) (string, error) {
	if id, err := c.UserID(ctx, username); err != nil {
		return "", err
	} else if id != "" {
		return id, nil
	}
	email := username
	if !strings.Contains(email, "@") && c.emailDomain != "" {
		email = username + "@" + c.emailDomain
	}
	given, family := splitName(username)
	out, err := c.store.CreateUser(ctx, &identitystore.CreateUserInput{
		IdentityStoreId: &c.identityID,
		UserName:        &username,
		DisplayName:     &username,
		Name:            &types.Name{GivenName: &given, FamilyName: &family},
		Emails:          []types.Email{{Value: &email, Primary: true, Type: aws.String("work")}},
	})
	if err != nil {
		return "", fmt.Errorf("create user: %w", err)
	}
	return aws.ToString(out.UserId), nil
}

// DeleteUser removes a user.
func (c *Client) DeleteUser(ctx context.Context, userID string) error {
	_, err := c.store.DeleteUser(ctx, &identitystore.DeleteUserInput{
		IdentityStoreId: &c.identityID, UserId: &userID,
	})
	return err
}

// groupID looks up a group by display name.
func (c *Client) groupID(ctx context.Context, name string) (string, error) {
	out, err := c.store.GetGroupId(ctx, &identitystore.GetGroupIdInput{
		IdentityStoreId: &c.identityID,
		AlternateIdentifier: &types.AlternateIdentifierMemberUniqueAttribute{
			Value: types.UniqueAttribute{
				AttributePath:  aws.String("displayName"),
				AttributeValue: docString(name),
			},
		},
	})
	if err != nil {
		return "", err
	}
	return aws.ToString(out.GroupId), nil
}

// AddToGroup adds a user to the subscription group (idempotent).
func (c *Client) AddToGroup(ctx context.Context, userID string) error {
	if c.group == "" {
		return nil
	}
	gid, err := c.groupID(ctx, c.group)
	if err != nil {
		return fmt.Errorf("group %q: %w", c.group, err)
	}
	_, err = c.store.CreateGroupMembership(ctx, &identitystore.CreateGroupMembershipInput{
		IdentityStoreId: &c.identityID,
		GroupId:         &gid,
		MemberId:        &types.MemberIdMemberUserId{Value: userID},
	})
	if err != nil && strings.Contains(err.Error(), "ConflictException") {
		return nil
	}
	return err
}

// Member is one Identity Center user that belongs to the subscription group.
type Member struct {
	UserID   string
	Username string
}

// GroupMembers lists the usernames of every user in the subscription group.
// These are the accounts eligible for the pool (the group is what the Kiro apps
// are assigned to), so the proxy can populate itself from the directory instead
// of a hand-maintained config list.
func (c *Client) GroupMembers(ctx context.Context) ([]Member, error) {
	if c.group == "" {
		return nil, fmt.Errorf("no subscription group configured")
	}
	gid, err := c.groupID(ctx, c.group)
	if err != nil {
		return nil, fmt.Errorf("group %q: %w", c.group, err)
	}
	var members []Member
	var next *string
	for {
		out, err := c.store.ListGroupMemberships(ctx, &identitystore.ListGroupMembershipsInput{
			IdentityStoreId: &c.identityID,
			GroupId:         &gid,
			NextToken:       next,
		})
		if err != nil {
			return nil, err
		}
		for _, m := range out.GroupMemberships {
			uid, ok := m.MemberId.(*types.MemberIdMemberUserId)
			if !ok || uid.Value == "" {
				continue
			}
			u, err := c.store.DescribeUser(ctx, &identitystore.DescribeUserInput{
				IdentityStoreId: &c.identityID, UserId: &uid.Value,
			})
			if err != nil {
				continue
			}
			members = append(members, Member{UserID: uid.Value, Username: aws.ToString(u.UserName)})
		}
		if out.NextToken == nil {
			break
		}
		next = out.NextToken
	}
	return members, nil
}

// AssignKiroApps gives a user a DIRECT assignment to every Kiro (CodeWhisperer)
// application on the instance. This is required for the user to receive a Kiro
// profile / credit-pool seat: a group assignment alone leaves the user with
// "No profiles available". Idempotent.
func (c *Client) AssignKiroApps(ctx context.Context, userID string) error {
	var apps []string
	var next *string
	for {
		out, err := c.sso.ListApplications(ctx, &ssoadmin.ListApplicationsInput{
			InstanceArn: &c.instanceArn,
			Filter:      &ssoadmintypes.ListApplicationsFilter{ApplicationProvider: aws.String(codewhispererProvider)},
			NextToken:   next,
		})
		if err != nil {
			return fmt.Errorf("list kiro apps: %w", err)
		}
		for _, a := range out.Applications {
			if a.Status == ssoadmintypes.ApplicationStatusEnabled && a.ApplicationArn != nil {
				apps = append(apps, *a.ApplicationArn)
			}
		}
		if out.NextToken == nil {
			break
		}
		next = out.NextToken
	}
	for _, arn := range apps {
		_, err := c.sso.CreateApplicationAssignment(ctx, &ssoadmin.CreateApplicationAssignmentInput{
			ApplicationArn: aws.String(arn),
			PrincipalId:    &userID,
			PrincipalType:  ssoadmintypes.PrincipalTypeUser,
		})
		if err != nil && !strings.Contains(err.Error(), "ConflictException") {
			return fmt.Errorf("assign %s: %w", arn, err)
		}
	}
	return nil
}

// ResetPassword resets the user to a one-time password and returns it. The user
// is required to set a new password on first sign-in.
func (c *Client) ResetPassword(ctx context.Context, userID string) (string, error) {
	body := fmt.Sprintf(`{"UserId":%q,"PasswordMode":"OTP"}`, userID)
	res, err := c.swbCall(ctx,
		"https://identitystore."+c.region+".amazonaws.com/", "userpool",
		"SWBUPService.UpdatePassword", body)
	if err != nil {
		return "", err
	}
	var r struct {
		Password string `json:"Password"`
	}
	if err := json.Unmarshal(res, &r); err != nil || r.Password == "" {
		return "", fmt.Errorf("reset password: unexpected response %s", truncate(string(res), 200))
	}
	return r.Password, nil
}

// SetMFA enables (CONTEXT_AWARE) or disables (DISABLED) MFA for the instance.
func (c *Client) SetMFA(ctx context.Context, enabled bool) error {
	mode := "DISABLED"
	if enabled {
		mode = "CONTEXT_AWARE"
	}
	body := fmt.Sprintf(`{"instanceArn":%q,"ssoConfiguration":{"mfaMode":%q}}`, c.instanceArn, mode)
	_, err := c.swbCall(ctx,
		"https://sso."+c.region+".amazonaws.com/control/", "sso",
		"SWBService.UpdateSsoConfiguration", body)
	return err
}

// MFAMode reads the current instance MFA mode.
func (c *Client) MFAMode(ctx context.Context) (string, error) {
	body := fmt.Sprintf(`{"instanceArn":%q}`, c.instanceArn)
	res, err := c.swbCall(ctx,
		"https://sso."+c.region+".amazonaws.com/control/", "sso",
		"SWBService.GetSsoConfiguration", body)
	if err != nil {
		return "", err
	}
	var r struct {
		SsoConfiguration struct {
			MfaMode string `json:"mfaMode"`
		} `json:"ssoConfiguration"`
	}
	_ = json.Unmarshal(res, &r)
	return r.SsoConfiguration.MfaMode, nil
}

// swbCall makes a SigV4-signed JSON-1.1 request to an Identity Center console
// API (the SWB* services the AWS console itself uses).
func (c *Client) swbCall(ctx context.Context, endpoint, service, target, body string) ([]byte, error) {
	creds, err := c.creds.Retrieve(ctx)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader([]byte(body)))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-amz-json-1.1")
	req.Header.Set("X-Amz-Target", target)
	h := sha256.Sum256([]byte(body))
	if err := v4.NewSigner().SignHTTP(ctx, creds, req, hex.EncodeToString(h[:]), service, c.region, time.Now()); err != nil {
		return nil, err
	}
	resp, err := c.httpc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s %s: %s %s", service, target, resp.Status, truncate(string(b), 300))
	}
	return b, nil
}

func splitName(username string) (given, family string) {
	name := username
	if i := strings.IndexByte(name, '@'); i > 0 {
		name = name[:i]
	}
	if i := strings.IndexAny(name, ". "); i > 0 {
		return name[:i], name[i+1:]
	}
	return name, "user"
}

func docString(v string) document.Interface { return document.NewLazyDocument(v) }

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
