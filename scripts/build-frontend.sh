#!/usr/bin/env bash
# Build the admin SPA and copy it into the Go embed dir so `go build` bundles it.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here/frontend"
# Plain `npm ci`: --legacy-peer-deps was needed on the Solid 2 RCs and is not on 2.0.1.
# --include=dev: Vite & co. are devDependencies, which NODE_ENV=production would skip.
npm ci --include=dev
# Placeholder base: the Go server rewrites it to the configured server.rootPath when it
# serves the files (internal/web), so the same binary works at `/` or under a prefix
# such as `/acp-proxy/`. Must match web.BasePlaceholder.
VITE_BASE=/__acp_base__/ npx vite build
dest="$here/backend/internal/web/dist"
rm -rf "$dest"/*
cp -a dist/client/. "$dest/"
# The placeholder must be the only base the build emits; a domain-absolute /assets
# reference would 404 under a prefix.
if grep -rlE '(href|src)="/(assets|manifest)' "$dest" --include=*.html >/dev/null; then
  echo "error: root-absolute asset URL in the built HTML (not based on VITE_BASE)" >&2
  exit 1
fi
echo "copied frontend → $dest"
