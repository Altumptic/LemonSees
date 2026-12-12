# LemonSees by Altumptic: web mode image.
#
#   docker build -t lemonsees .
#   docker run -d --init --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
#     -p 127.0.0.1:5199:5199 -e LEMONSEES_TOKEN="$(openssl rand -hex 24)" -v lemonsees-data:/data lemonsees
#
# Full guide (reverse proxy with TLS, backups, upgrade): docs/deploy/WEB.md
#
# Base images are pinned by digest (the multi-arch index digest, read from the Docker Hub registry API on 2026-12-12).
# Dependabot is not configured for these ARG-defined images (.github/dependabot.yml): refresh by hand, read the header docker-content-digest of
#   GET https://registry-1.docker.io/v2/library/node/manifests/22-alpine   (Accept: application/vnd.oci.image.index.v1+json)
ARG NODE_IMAGE=node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
ARG RUST_IMAGE=rust:1.94.1-alpine@sha256:77237dd363a0b127bb5ef532c2d64c0deb380b738e43a9c4bdac73398d6d0a08

# ---- Rust core -> WebAssembly. WASM is architecture independent, so it is built once on the build host. ----
FROM --platform=$BUILDPLATFORM ${RUST_IMAGE} AS core
WORKDIR /src/core
COPY core/ ./
RUN rustup target add wasm32-unknown-unknown \
 && cargo build --release --locked --target wasm32-unknown-unknown -p lemonsees-wasm \
 && cp target/wasm32-unknown-unknown/release/lemonsees_wasm.wasm /lemonsees_core.wasm \
 && sha256sum /lemonsees_core.wasm | cut -d' ' -f1 > /lemonsees_core.wasm.sha256

# ---- UI and production node_modules ----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev
# Commit and build time for --version and /api/info (the .git directory is not in the build context).
# Values that do not look right are dropped, never written.
ARG COMMIT=""
ARG BUILD_DATE=""
RUN if echo "$COMMIT" | grep -Eq '^[0-9a-f]{40}$' && echo "$BUILD_DATE" | grep -Eq '^[0-9TZ:+.-]{10,32}$'; then \
      printf '{"commit":"%s","builtAt":"%s"}\n' "$COMMIT" "$BUILD_DATE" > server/build-info.json; fi

# ---- runtime ----
FROM ${NODE_IMAGE}
ARG VERSION=dev
ARG COMMIT=""
ARG BUILD_DATE=""
LABEL org.opencontainers.image.title="LemonSees" \
      org.opencontainers.image.description="Agentless SSH security and infrastructure monitor (web mode)" \
      org.opencontainers.image.vendor="Altumptic" \
      org.opencontainers.image.source="https://github.com/Altumptic/LemonSees" \
      org.opencontainers.image.documentation="https://github.com/Altumptic/LemonSees/blob/main/docs/deploy/WEB.md" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${COMMIT}" \
      org.opencontainers.image.created="${BUILD_DATE}"
WORKDIR /app
# No secrets here. LEMONSEES_TOKEN (and LEMONSEES_MASTER_KEY) are passed at run time, see docs/deploy/WEB.md.
ENV NODE_ENV=production \
    LEMONSEES_HOST=0.0.0.0 \
    LEMONSEES_PORT=5199 \
    SHOK_CONFIG_DIR=/data \
    SHOK_NO_OPEN=1
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=core /lemonsees_core.wasm /lemonsees_core.wasm.sha256 ./server/core/
COPY package.json ./
RUN mkdir -p /data && chown 1000:1000 /data
# Numeric non-root user (uid 1000 is "node" in this image), so Kubernetes runAsNonRoot can verify it.
USER 1000:1000
VOLUME ["/data"]
EXPOSE 5199
# No curl or wget in the image: the engine's own CLI probes GET /api/info on loopback (http, or https when TLS is on).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "server/cli.js", "health"]
CMD ["node", "server/index.js", "--no-open"]
