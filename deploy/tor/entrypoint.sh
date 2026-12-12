#!/bin/sh
# Copies optional v3 onion client-authorization files into the hidden-service directory, then starts Tor.
# Tor insists that its directories are private (0700) and owned by the tor user, so a plain bind mount into
# the hidden-service directory would be refused. The mounted source is read-only and only *.auth files are used.
set -eu
HS=/var/lib/tor/lemonsees
SRC=/etc/tor/authorized_clients
DST="$HS/authorized_clients"
mkdir -p "$DST"
chmod 700 "$HS" "$DST"
# Start from the mounted set so a deleted file revokes that client after the next restart.
rm -f "$DST"/*.auth
n=0
if [ -d "$SRC" ]; then
  for f in "$SRC"/*.auth; do
    [ -f "$f" ] || continue
    # One line, exactly: descriptor:x25519:<52 base32 characters>. Anything else is skipped (Tor would ignore it anyway).
    if [ "$(wc -l < "$f")" -le 1 ] && grep -Eq '^descriptor:x25519:[A-Z2-7]{52}$' "$f"; then
      cp "$f" "$DST/$(basename "$f")"
      chmod 600 "$DST/$(basename "$f")"
      n=$((n + 1))
    else
      echo "entrypoint: skipping $(basename "$f"): not a 'descriptor:x25519:<base32>' line" >&2
    fi
  done
fi
echo "entrypoint: $n onion client authorization file(s) loaded" >&2
exec tor -f /etc/tor/torrc
