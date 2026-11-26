# acp-proxy runtime image.
#
# The image bundles the Go server (with the embedded admin SPA), headless
# Chromium (for Identity Center device-flow approval), and the kiro-cli binary.
# kiro-cli is a large (~200MB) dynamically linked glibc binary, so the runtime
# is debian-slim rather than alpine. It is downloaded from the official Kiro
# release channel at build time, pinned to KIRO_VERSION and verified against
# KIRO_SHA256 (the sha256 of kirocli-aarch64-linux.tar.gz in
# https://prod.download.cli.kiro.dev/stable/index.json). Bump both together.
#
#   docker build -t acp-proxy backend/
#
# The image contains no credentials: /app/configs/config.yaml is a template
# whose secrets come from the environment (see charts/). linux/arm64 only.

ARG KIRO_VERSION=3.2.1
ARG KIRO_SHA256=cd1a11049594d8b6364d2be03c01e79db7526d00284a964f9882469efc193a0d

FROM golang:1.27-bookworm AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags '-s -w' -o /out/acp-proxy ./cmd/server

FROM debian:bookworm-slim AS kiro
ARG KIRO_VERSION
ARG KIRO_SHA256
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /tmp/kiro.tgz \
      "https://prod.download.cli.kiro.dev/stable/${KIRO_VERSION}/kirocli-aarch64-linux.tar.gz" \
    && echo "${KIRO_SHA256}  /tmp/kiro.tgz" | sha256sum -c - \
    && tar -xzf /tmp/kiro.tgz -C /tmp \
    && install -m 0755 /tmp/kirocli/bin/kiro-cli /out-kiro-cli

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium ca-certificates fonts-liberation libnss3 libgbm1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /out/acp-proxy /usr/local/bin/acp-proxy
COPY --from=kiro /out-kiro-cli /usr/local/bin/kiro-cli
COPY configs/ /app/configs/
ENV ACP_CONFIG=/app/configs/config.yaml \
    HOME=/data/.proxyhome
EXPOSE 8080
VOLUME ["/data"]
CMD ["acp-proxy", "-config", "/app/configs/config.yaml"]
