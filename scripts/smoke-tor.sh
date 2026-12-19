#!/bin/bash
# Starts the strict Tor setup from the compose files and checks that the engine has no way out except the Tor container.
# Does not need the Tor network itself: an onion address exists before Tor connects.
set -euo pipefail
export LEMONSEES_TOKEN; LEMONSEES_TOKEN="$(openssl rand -hex 24)"
C=(docker compose -p ls-tor -f docker-compose.yml -f docker-compose.tor.yml -f docker-compose.tor-strict.yml)
trap '"${C[@]}" logs --tail 20; "${C[@]}" down -v >/dev/null 2>&1' EXIT
"${C[@]}" up -d --build
for _ in $(seq 1 60); do "${C[@]}" exec -T lemonsees node server/cli.js health >/dev/null 2>&1 && break; sleep 1; done
"${C[@]}" exec -T lemonsees node server/cli.js health
echo "ok   the engine runs"
for _ in $(seq 1 30); do H="$("${C[@]}" exec -T tor cat /var/lib/tor/lemonsees/hostname 2>/dev/null || true)"; [ -n "$H" ] && break; sleep 1; done
echo "$H" | grep -Eq '^[a-z2-7]{56}\.onion' && echo "ok   the onion address exists"
connect='const s=require("net").connect(+process.argv[2],process.argv[1]);s.setTimeout(5000,()=>process.exit(1));s.on("error",()=>process.exit(1));s.on("connect",()=>process.exit(0))'
"${C[@]}" exec -T lemonsees node -e "$connect" tor 9050 && echo "ok   the Tor port is reachable"
if "${C[@]}" exec -T lemonsees node -e "$connect" 1.1.1.1 443; then echo "FAIL the engine reaches the internet directly"; exit 1; fi
echo "ok   no direct way to the internet"
"${C[@]}" exec -T tor wget -qO- http://lemonsees:5199/api/info | grep -q '"auth":true' && echo "ok   the onion service can reach the interface"
[ -z "$(docker port "$("${C[@]}" ps -q lemonsees)")" ] && echo "ok   no port is published"
