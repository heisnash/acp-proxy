# ── Stage 1: build ──────────────────────────────────────────────────────────
# The target architecture is chosen by the caller (`docker build --platform …`,
# which scripts/deploy.sh pins to linux/arm64 to match the cluster's nodes), so
# the FROM lines stay platform-agnostic and a local build is native.
#
# node:24, where the v1 image uses node:20. Vite 8 requires Node 20.19+/22.12+, and
# `@solidjs/vite-plugin` runs the built SERVER bundle inside this stage to prerender
# the shell — so the build EXECUTES app code rather than only bundling it, and the
# runtime it executes under is part of the build. 24 rather than 22 so the image's npm
# is the one that wrote `package-lock.json` (11.x), which keeps the resolution here
# the same as the resolution a developer gets locally.
FROM node:24-alpine AS builder
WORKDIR /app
COPY package*.json ./
# Plain `npm ci`. Until 2026-11 this was `npm ci --legacy-peer-deps`: on the Solid 2 RCs
# the peer ranges did not close (`>=2.0.0` excludes a prerelease, and an old
# testing-library beta peered on it), so a clean install failed without the flag. With
# solid-js / @solidjs/web 2.0.1 and router 2.0.0 the tree resolves, a clean `npm ci` of
# this package.json + lock was verified, and peer ranges are checked again.
RUN npm ci
COPY . .
RUN npm run build

# ── Stage 2: serve (Static Web Server) ────────────────────────────────────────
# A single static-file binary instead of nginx. All request routing is handled by
# the K8s Gateway HTTPRoute, so this stage contains NO reverse proxy. The alpine
# variant gives us a shell so `printf` can lay down the config at build time.
#
# Everything below this line is byte-identical to the v1 app's Dockerfile apart
# from the COPY and the `rm` beside it — the cache rules are a property of what
# `public/` holds and how the bundle is hashed, and neither of those changed.
FROM joseluisq/static-web-server:2-alpine AS serve

# Run as root to bind port 80.
USER root

# SWS TOML config.
#   * port 80, IPv6 dual-stack, web root /public
#   * page-fallback → SPA client-side routing (serves index.html with 200 for
#     unknown paths, the equivalent of nginx `try_files $uri $uri/ /index.html`)
#   * Cache-Control via [advanced.headers]: SWS applies matching entries IN ORDER
#     and later ones overwrite earlier. So the broad `**` 1-hour rule lands first,
#     then `/assets/**` overrides it with a 1-month immutable cache, then the
#     un-hashed asset dirs step back to revalidate, and finally /healthz opts out
#     entirely.
RUN printf '%s\n' \
  '[general]' \
  'host = "::"' \
  'port = 80' \
  'root = "/public"' \
  'log-level = "info"' \
  '# /health endpoint: 200 + NO log entry (SWS built-in). The Envoy' \
  '# BackendTrafficPolicy health check probes /healthz instead, so the SPA also' \
  '# ships a static public/healthz file — otherwise every 10s probe would log a' \
  '# 404 WARN and flood the error panel.' \
  'health = true' \
  '# SPA fallback: serve index.html (HTTP 200) for unknown client routes.' \
  'page-fallback = "/public/index.html"' \
  '# Custom Cache-Control is defined below; disable the built-in heuristics.' \
  'cache-control-headers = false' \
  '# Compression belongs to THIS LAYER — and NOT at brotli 11, which was measured.' \
  '#' \
  '# `compression = true` is already the default; it is written out because the paragraph below' \
  '# needs somewhere to live. What is deliberately ABSENT is the level: `best`.' \
  '#' \
  '# The tempting version of this file set it. SWS compresses per REQUEST, so its default level is' \
  '# a low fixed effort — measured in this repo at about `brotli --quality 4`: 4833 bytes for a' \
  '# document that quality 11 takes to 3977, and LOSING to its own gzip (4879) on two of three' \
  '# files. `best` closes that ~15% gap on the wire, and it was deployed to find out what it cost.' \
  '#' \
  '# It costs MEMORY, not CPU, and the container is where that lands. Eight concurrent brotli-11' \
  '# compressions of one 290 kB chunk took the server to 201 MB peak RSS against 37 MB at the' \
  '# default level; the pod limit is 256Mi (charts/values), so the design pod was OOMKilled with' \
  '# exit 137 by the FIRST real page load — several chunks fetched at once — and restarted four' \
  '# times. The CDN in front amortises the CPU but not the peak, because the peak is concurrent' \
  '# rather than repeated. Lakehouse ships chunks several times that size.' \
  '#' \
  '# So the wire keeps the default level and the ~15% is what that costs. Three ways to buy it' \
  '# back, none free: raise the pod memory limit (RAM on every pod, for bytes on a few requests),' \
  '# precompress at build time again (`.br`/`.gz` siblings plus `compression-static = true` —' \
  '# deliberately removed, dist is the bundle and nothing else), or put a compressing cache in' \
  '# front. Do not simply set the level back to best.' \
  'compression = true' \
  '' \
  '[advanced]' \
  '' \
  '# App shell / HTML / client routes: browser-cache for 1 hour.' \
  '# must-revalidate makes the browser re-check the moment the hour is up, so a' \
  '# deploy is picked up within 1h at worst instead of being pinned by a long TTL.' \
  '[[advanced.headers]]' \
  'source = "**"' \
  '[advanced.headers.headers]' \
  'Cache-Control = "public, max-age=3600, must-revalidate"' \
  '' \
  '# Build assets: browser-cache for 1 month. Everything the build emits under' \
  '# /assets/ is content-hashed (see vite.config.ts rollupOptions.output), so a' \
  '# new deploy produces new filenames and a stale cache can never be served.' \
  '# `immutable` skips even the revalidation request.' \
  '[[advanced.headers]]' \
  'source = "/assets/**"' \
  '[advanced.headers.headers]' \
  'Cache-Control = "public, max-age=2592000, immutable"' \
  '' \
  '# Un-hashed files that also live under /assets (the public/ copies: the icons' \
  '# in /assets/icons, the self-hosted Material Symbols font, the locale JSON).' \
  '# Their names never change, so `immutable` would pin a stale copy for a month —' \
  '# same TTL, but revalidate so a changed file can land. Applied after /assets/**.' \
  '[[advanced.headers]]' \
  'source = "/assets/icons/**"' \
  '[advanced.headers.headers]' \
  'Cache-Control = "public, max-age=2592000, must-revalidate"' \
  '' \
  '[[advanced.headers]]' \
  'source = "/assets/fonts/**"' \
  '[advanced.headers.headers]' \
  'Cache-Control = "public, max-age=2592000, must-revalidate"' \
  '' \
  '# Locale catalogues. Un-hashed like the two above, but on a SHORT TTL: a' \
  '# translation is content, edited far more often than a font is, and the fetch' \
  '# already carries ?v=<content hash of public/assets/locales> (see' \
  '# vite.config.ts) so a real change is picked up immediately either way. This' \
  '# entry exists to carve them back out of the /assets/** immutable rule — moving' \
  '# the folder under /assets/ must not silently grant them a one-month pin.' \
  '# Present in all three apps to keep the Dockerfiles byte-identical; idaas has no' \
  '# i18n layer, so there the rule matches nothing.' \
  '[[advanced.headers]]' \
  'source = "/assets/locales/**"' \
  '[advanced.headers.headers]' \
  'Cache-Control = "public, max-age=3600, must-revalidate"' \
  '' \
  '# The MSW service-worker script. Never cached at the EDGE.' \
  '#' \
  '# The browser already refuses to serve a service-worker script from its own HTTP' \
  '# cache on an update check, so a long TTL here looks harmless — but that rule does' \
  '# not apply to the CDN in front of it. A deploy that bumps the msw package would' \
  '# leave CloudFront handing out the previous worker for an hour, and a worker whose' \
  '# version disagrees with the library WARNS rather than failing, so the symptom is a' \
  '# console message nobody reads and interception that half works.' \
  '#' \
  '# Present in all three apps to keep the Dockerfiles byte-identical; only design has' \
  '# a mock server today, so elsewhere the rule matches nothing.' \
  '#' \
  '# The SOURCE file is public/mock/mockServiceWorker.js and a build plugin moves it' \
  '# here, to the root. That is not tidiness: a service worker only controls pages' \
  '# INSIDE its scope, and scope is the directory the script was served from — served' \
  '# from /mock/ it would never control /records/data, so that page would issue' \
  '# unintercepted requests. Widening scope needs a Service-Worker-Allowed header, which' \
  '# GitHub Pages cannot send, and this dist has to run there too.' \
  '[[advanced.headers]]' \
  'source = "/mockServiceWorker.js"' \
  '[advanced.headers.headers]' \
  'Cache-Control = "no-cache, no-store, must-revalidate"' \
  '' \
  '# The health probe must never be cached: a cached 200 would mask a dead pod.' \
  '[[advanced.headers]]' \
  'source = "/healthz"' \
  '[advanced.headers.headers]' \
  'Cache-Control = "no-cache, no-store, must-revalidate"' \
  > /etc/sws.toml

# `dist/client`, not `dist`.
#
# This build emits TWO bundles: `dist/client` is the browser one and is what ships,
# `dist/server` is a handler the build itself runs once to prerender `index.html` and
# then deletes. Copying `dist` would serve the browser bundle one directory too deep,
# so every asset URL would 404 into the SPA fallback and answer `200 text/html` — a
# blank page with a green build and a green rollout behind it.
COPY --from=builder /app/dist/client /public

# `.vite/manifest.json` is an INPUT to the prerender pass, not an asset. It lists every
# chunk's name and imports, and nothing requests it at runtime. Removed so what is served
# is the same set of files v1 served, which is what the bundle-hash check after a deploy
# and `check-css`'s asset scan both assume.
RUN rm -rf /public/.vite

EXPOSE 80
CMD ["static-web-server", "--config-file", "/etc/sws.toml"]
