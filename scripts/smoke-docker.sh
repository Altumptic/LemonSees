#!/bin/bash
# Starts the Docker image the way docker-compose.yml does (read-only, no capabilities) and checks that it works.
#   bash scripts/smoke-docker.sh <image>
set -euo pipefail
NAME="ls-smoke-$$"; TOKEN="$(openssl rand -hex 24)"
trap 'docker logs "$NAME" 2>&1 | tail -20; docker rm -f -v "$NAME" >/dev/null' EXIT
docker run -d --name "$NAME" -p 127.0.0.1:5399:5199 --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true -e LEMONSEES_TOKEN="$TOKEN" "$1" >/dev/null
U=http://127.0.0.1:5399
for _ in $(seq 1 60); do curl -fs "$U/api/info" >/dev/null && break; sleep 0.5; done
! curl -fs "$U/api/info" | grep -q version && echo "ok   no version is shown before sign-in"
docker exec "$NAME" node server/cli.js health >/dev/null && echo "ok   health check passes"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$U/api/state")" = 401 ] && echo "ok   no access without the token"
curl -fs "$U/" | grep -q '<div id="root"' && echo "ok   the interface is served"
C="$(curl -fs -i -H 'content-type: application/json' -d "{\"token\":\"$TOKEN\"}" "$U/api/auth/login" | sed -n 's/^[Ss]et-[Cc]ookie: \([^;]*\).*/\1/p')"
curl -fs -H "cookie: $C" "$U/api/info" | grep -q '"backend":"wasm"' && echo "ok   engine runs with the Rust core"
curl -fs -H "cookie: $C" "$U/api/audit/verify" | grep -q '"ok":true' && echo "ok   sign-in works and data is written"
[ "$(docker exec "$NAME" id -u)" != 0 ] && echo "ok   does not run as root"
