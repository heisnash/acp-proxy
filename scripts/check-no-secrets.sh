#!/usr/bin/env bash
# Fail if the tracked tree (and so the image and the chart) carries credentials:
# DSNs with an inline password, cloud keys, private keys, tokens. Placeholders
# such as user:pass@, client:secret@, <...>, ${...} and {{ ... }} are allowed.
# Run by CI before every build/publish; run it locally before pushing.
set -euo pipefail
cd "$(dirname "$0")/.."
dsn='(postgres|postgresql|mysql|mongodb(\+srv)?|rediss?|amqps?|oidc)://[^/[:space:]"'"'"'@]+:[^@[:space:]"'"'"']+@'
keys='AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|-----BEGIN ([A-Z]+ )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}'
allow='(user|admin|client|clientID|<[^>]*>|default|\$\{?[A-Za-z_]+\}?):(pass|passwd|password|secret|<[^>]*>|\$\{?[A-Za-z_]+\}?|\{\{[^}]*\}\}|\.\.\.|…)@'
hits=$(git ls-files -z | grep -zv -E '(^|/)(go\.sum|package-lock\.json)$' |
  xargs -0 grep -n -I -E "$dsn|$keys" -- 2>/dev/null | grep -v -E "$allow" || true)
if [[ -n "$hits" ]]; then
  echo "error: possible credentials in tracked files:" >&2
  echo "$hits" | cut -c1-200 >&2
  exit 1
fi
echo "no credentials found in $(git ls-files | wc -l) tracked files"
