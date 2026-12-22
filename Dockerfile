# Glinko by Altumptic: web mode image.
#
#   docker build -t lemonsees .
#   docker run -d --init --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
#     -p 127.0.0.1:5199:5199 -e GLINKO_TOKEN="$(openssl rand -hex 24)" -v lemonsees-data:/data lemonsees
#
# Full guide (reverse proxy with TLS, backups, upgrade): docs/deploy/WEB.md
# Base images are pinned by digest; Dependabot proposes new ones.
#
# CORE=build (default) compiles the Rust core here. A release passes CORE=prebuilt and gets the very file that is listed
# in its SHA256SUMS, taken from server/core/.
ARG CORE=build

FROM rust:1.94.1-alpine@sha256:77237dd363a0b127bb5ef532c2d64c0deb380b738e43a9c4bdac73398d6d0a08 AS core-build
WORKDIR /src/core
COPY core/ ./
RUN rustup target add wasm32-unknown-unknown \
 && cargo build --release --locked --target wasm32-unknown-unknown -p lemonsees-wasm \
 && cp target/wasm32-unknown-unknown/release/lemonsees_wasm.wasm /lemonsees_core.wasm \
 && sha256sum /lemonsees_core.wasm | cut -d' ' -f1 > /lemonsees_core.wasm.sha256

FROM scratch AS core-prebuilt
COPY server/core/lemonsees_core.wasm* /

FROM core-${CORE} AS core

FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
LABEL org.opencontainers.image.title="Glinko" \
      org.opencontainers.image.description="Agentless SSH security and infrastructure monitor (web mode)" \
      org.opencontainers.image.vendor="Altumptic" \
      org.opencontainers.image.source="https://github.com/Altumptic/LemonSees" \
      org.opencontainers.image.documentation="https://github.com/Altumptic/LemonSees/blob/main/docs/deploy/WEB.md" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
# No secrets here: GLINKO_TOKEN and GLINKO_MASTER_KEY (old LEMONSEES_* names still work) are passed at run time.
# These two stay under the old prefix on purpose: GLINKO_HOST / GLINKO_PORT given by the user win over them,
# while a user's old LEMONSEES_PORT still overrides the default here.
ENV NODE_ENV=production \
    LEMONSEES_HOST=0.0.0.0 \
    LEMONSEES_PORT=5199 \
    SHOK_CONFIG_DIR=/data \
    SHOK_NO_OPEN=1
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=core /lemonsees_core.wasm* ./server/core/
COPY package.json ./
RUN mkdir -p /data && chown 1000:1000 /data
# Numeric non-root user ("node" in this image), so Kubernetes runAsNonRoot can verify it.
USER 1000:1000
VOLUME ["/data"]
EXPOSE 5199
# No curl in the image: the command line asks GET /api/info on loopback (http, or https when TLS is on).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "server/cli.js", "health"]
CMD ["node", "server/index.js", "--no-open"]
