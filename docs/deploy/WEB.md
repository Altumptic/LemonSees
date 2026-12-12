# Deploying LemonSees in web mode

How to run the engine as a long-lived service (Docker or systemd) and reach it from a browser safely.
Everything below was checked against the code in this repository (`server/guard.js`, `server/auth.js`, `server/tls.js`,
`server/vault.js`, `server/config.js`); where something could not be tested here, it says so.

## Read this first

- **LemonSees holds the keys to your servers.** The engine stores SSH credentials (in the encrypted vault) and can open a
  terminal on every monitored host. Whoever gets past the token gets all of that. Treat the web UI like an SSH bastion.
- **Never expose port 5199 directly to the internet.** Not with a port mapping to `0.0.0.0`, not with a cloud firewall rule.
  Put a TLS reverse proxy in front, bind the engine to loopback, and prefer a VPN, Tor onion service or SSH tunnel for access.
- **One shared token, no user accounts.** Everyone who knows `LEMONSEES_TOKEN` is the same "analyst" in the audit log.
  This is a tool for one analyst or a small trusted team, not a multi-tenant service.
- **Local-first.** Your data stays on the machine you deploy to. Do not run it on a shared PaaS, a managed container
  platform with ephemeral disks, or any place where someone else can read the volume. There is no cloud service and no telemetry.
- Security class `PSB-B`, independent audit `AUDIT:NONE`: nobody outside the project has audited this deployment advice.

## Quick start: Docker Compose

```bash
git clone https://github.com/Altumptic/LemonSees.git && cd LemonSees
git checkout v<version>                       # a tag, not a moving branch
umask 077
cat > .env <<EOF
LEMONSEES_TOKEN=$(openssl rand -hex 24)
LEMONSEES_ALLOWED_HOSTS=lemonsees.example.com
LEMONSEES_SECURE_COOKIE=1
LEMONSEES_MASTER_KEY=$(openssl rand -base64 33)
EOF
docker compose up -d --build lemonsees
docker compose ps                            # STATUS becomes "healthy" within about 30 s
```

Put the token and the master key in your password manager now. `docker-compose.yml` publishes the engine on
`127.0.0.1:5199` only, runs it read-only, as a non-root user, with every Linux capability dropped, and requires
`LEMONSEES_TOKEN` (compose refuses to start without it). See [Keys and backups](#keys-and-backups) before you set
`LEMONSEES_MASTER_KEY`.

Then add the reverse proxy below and open `https://lemonsees.example.com`. For a first look without a proxy:
`ssh -L 5199:127.0.0.1:5199 your-server` and open <http://127.0.0.1:5199>.

### Plain `docker run`

```bash
docker run -d --name lemonsees --init --restart unless-stopped \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges --pids-limit 256 \
  -p 127.0.0.1:5199:5199 \
  -e LEMONSEES_TOKEN -e LEMONSEES_ALLOWED_HOSTS=lemonsees.example.com -e LEMONSEES_SECURE_COOKIE=1 -e LEMONSEES_MASTER_KEY \
  -v lemonsees-data:/data \
  lemonsees
```

`--init` matters: the engine installs no signal handler, so as PID 1 it would ignore `SIGTERM` and `docker stop` would wait
10 s and kill it. Compose sets `init: true` for the same reason.

### Using a published image

Release tags (`vX.Y.Z`, `vX.Y.Z-rc.N`) trigger `.github/workflows/docker.yml`, which builds `linux/amd64` and
`linux/arm64` images, pushes them to `ghcr.io/altumptic/lemonsees`, signs them with cosign (keyless) and attaches
provenance and SBOM attestations. Tags published: the exact version, and `latest` for a **stable** release only
(a pre-release such as `-rc.2` is never `latest`). Pin the exact version, or better the digest:

```yaml
    image: ghcr.io/altumptic/lemonsees:3.7.0            # example; use a version that has been released
    # image: ghcr.io/altumptic/lemonsees@sha256:<digest>
```

The workflow is new: the first published image appears with the next release tag. Until then, build from source as above.
If you build yourself, the image reports `dev` in its labels unless you pass `--build-arg VERSION=… COMMIT=… BUILD_DATE=…`
(the commit and date must be a 40-hex SHA and an ISO timestamp; anything else is dropped).

### Verify the image

```bash
V=3.7.0                                       # the version you pull
IMG=ghcr.io/altumptic/lemonsees:$V
ID='^https://github\.com/Altumptic/LemonSees/\.github/workflows/docker\.yml@refs/tags/v'
OIDC=https://token.actions.githubusercontent.com

cosign verify             "$IMG" --certificate-identity-regexp "$ID" --certificate-oidc-issuer "$OIDC"
cosign verify-attestation "$IMG" --type cyclonedx --certificate-identity-regexp "$ID" --certificate-oidc-issuer "$OIDC"
docker buildx imagetools inspect "$IMG" --format '{{ json .Provenance }}'   # buildkit provenance (SLSA)
docker buildx imagetools inspect "$IMG" --format '{{ json .SBOM }}'         # buildkit SBOM (SPDX)
```

`cosign verify` succeeding means the image digest was signed by the `docker.yml` workflow of `Altumptic/LemonSees` for a
version tag. The same workflow runs these verifications after publishing, so a failed signature fails the release.
These commands have not yet been run against a published image (none exists at the time of writing); if one fails,
please [report it](../../SECURITY.md). Other release files: [../security/VERIFY.md](../security/VERIFY.md).

## What the image does

| Property | Value |
|---|---|
| Base | `node:22-alpine`, pinned by digest in the `Dockerfile` (refreshed by hand; Dependabot is not configured for Docker) |
| User | `1000:1000` (the `node` user), never root |
| Port | `5199`, binds `0.0.0.0` **inside** the container; publish it on loopback only |
| Data | `/data` (`SHOK_CONFIG_DIR`), declared as a volume, owned by `1000:1000` |
| Root filesystem | works read-only; the only writable places are `/data` and `/tmp` (tmpfs) |
| Health | `HEALTHCHECK` runs `node server/cli.js health`: `GET /api/info` on loopback, healthy on HTTP 200 with a `version`. No curl in the image. Uses HTTPS automatically when `LEMONSEES_TLS`/`LEMONSEES_TLS_CERT` is set |
| Core | the Rust → WebAssembly core is compiled into the image (`/api/info` → `core`); without it the engine falls back to slower paths |
| Secrets | none baked in; the token and master key come from the environment at run time |

Because the image binds `0.0.0.0`, the engine requires `LEMONSEES_TOKEN`; without it the engine refuses and falls back to
`127.0.0.1`, which is unreachable from outside the container (the health check would still pass: check `docker logs`).

## Authentication

- `LEMONSEES_TOKEN`: set it to at least 24 random bytes (`openssl rand -hex 24`). Every `/api` and `/ws` request needs the
  session cookie issued by `POST /api/auth/login`.
- The session cookie is `HttpOnly; SameSite=Strict`, lives 12 hours (sliding), and is `Secure` when the engine serves TLS
  itself or when `LEMONSEES_SECURE_COOKIE=1`. **Behind a TLS proxy set `LEMONSEES_SECURE_COOKIE=1`.**
- Login attempts are limited to 10 per 10 minutes per client address, and failures are written to the audit log. The engine
  does not read `X-Forwarded-For`; behind a proxy every client appears as the proxy's address, so the limit and the audit
  entries are shared by everyone. Add a proxy-level rate limit if the site is reachable by strangers (you should not make it so).
- Rotate the token by changing the variable and restarting; all sessions are in memory and end with the restart.
- `GET /api/info` is public by design (version, build, whether auth is on). It is what the health check uses.

## Host and Origin checks (why the proxy must forward `Host`)

The engine rejects requests whose `Host` is not allowed (DNS-rebinding defence, HTTP 421) and API or WebSocket requests whose
`Origin` is not the same site (cross-site WebSocket defence, HTTP 403). Rules, from `server/guard.js`:

| Engine bound to | `Host` accepted | `Origin` accepted |
|---|---|---|
| `127.0.0.1`, `::1`, `localhost` | only loopback names (`127.0.0.1`, `localhost`, `[::1]`) | same host as `Host`, **or** a host listed in `LEMONSEES_ALLOWED_HOSTS` |
| anything else (`0.0.0.0` in Docker, `127.0.0.2`, a LAN address) | loopback names, plus every name in `LEMONSEES_ALLOWED_HOSTS` (**all names if the list is empty**) | same as above |

So:

1. **Always set `LEMONSEES_ALLOWED_HOSTS`** to the public name(s) (comma separated, no port, no scheme) when the engine is
   not bound to a loopback name. An empty list on a non-loopback bind turns the Host check off.
2. **Forward the original `Host` header** (and do not touch `Origin`). Both proxy examples below do. This works with the Docker
   setup (engine on `0.0.0.0` inside the container, published on `127.0.0.1` of the host).
3. If the engine is bound to `127.0.0.1` itself (bare metal), the proxy would have to send `Host: 127.0.0.1:5199`; the browser's
   `Origin` is then the public name, which must be in `LEMONSEES_ALLOWED_HOSTS`. That works but the page's CSP `connect-src`
   is then built from the rewritten Host, so prefer the alternative used in the systemd unit below: bind to **`127.0.0.2`**
   (still the loopback interface on Linux, but not one of the three names the engine treats as "loopback only") and forward the
   real `Host`. This relies on the current behaviour of `guard.js`; it was checked with a local run on 2026-12-12 (Host from the
   allow-list answered 200, another Host answered 421, a foreign `Origin` answered 403). If `guard.js` changes, re-check.

WebSocket paths are `/ws/state` (live state) and `/ws/term` (terminal). The terminal is the most sensitive endpoint:
keep proxy timeouts long enough for an interactive session.

## Reverse proxy with TLS

Let the proxy terminate TLS (Let's Encrypt, or your internal CA) and listen on 443. Both examples assume the engine on
`127.0.0.1:5199` and the public name `lemonsees.example.com`.

### Caddy

Caddy preserves the original `Host` and proxies WebSocket upgrades by default, and obtains certificates itself.

```caddyfile
lemonsees.example.com {
	reverse_proxy 127.0.0.1:5199
	header Strict-Transport-Security "max-age=31536000"
	request_body {
		max_size 2MB
	}
}
```

### nginx

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name lemonsees.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name lemonsees.example.com;

    ssl_certificate     /etc/letsencrypt/live/lemonsees.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/lemonsees.example.com/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    add_header Strict-Transport-Security "max-age=31536000" always;

    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:5199;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;               # the original Host, port included; Origin is passed through untouched
        proxy_set_header Upgrade $http_upgrade;         # WebSocket: /ws/state and /ws/term
        proxy_set_header Connection $connection_upgrade;
        proxy_read_timeout 3600s;                       # an idle terminal must not be cut after 60 s
        proxy_send_timeout 3600s;
    }
}
```

`http2 on;` needs nginx 1.25.1 or newer; on older versions write `listen 443 ssl http2;`. Neither snippet was run against
a live engine for this document; the engine side (Host and Origin handling) was.

After the proxy is up, check from outside: the page loads, the login works, the terminal opens, and
`curl -sI -H 'Host: other.example' https://<your-ip>/ -k` does **not** return the app.

### Terminating TLS in the engine instead

`server/tls.js` supports it, and the engine then also sends HSTS and marks the cookie `Secure`:

| Variable | Effect |
|---|---|
| `LEMONSEES_TLS=self` | self-signed certificate (RSA-2048, SHA-256, 825 days), created once in `<data>/tls/` (key mode 0600). Its subject alternative names are `localhost` and `127.0.0.1` only, so browsers warn for any other name. Fine for an SSH tunnel; not for a public name |
| `LEMONSEES_TLS_CERT` + `LEMONSEES_TLS_KEY` | paths to your PEM certificate chain and key (must be readable by uid 1000 in the container). Minimum protocol is TLS 1.2 |

Limits: the certificate is read once at start, so **restart after renewing**. **If the certificate cannot be read the
engine logs `✖ TLS: …` and serves plain HTTP instead of stopping** (`server/tls.js` catches the error). When you configure
TLS, confirm the start-up line says `https://` (`docker logs lemonsees`). The `lemonsees-check` CLI talks plain HTTP only.
A proxy in front is the simpler path for public names.

## Keys and backups

Everything LemonSees persists lives in `/data` (`SHOK_CONFIG_DIR`): `hosts.json`, `incidents.json`, `audit.jsonl`,
`fim-baseline.json`, `ssh-hygiene.json`, `soc.json`, `monitors.json`, `rules.json`, `integrations.json`, `agents.json`,
`network.json`, `dbs.json`, `attestations.json`, `tls/` and the vault key.

**The vault key decides whether you can read your own data.** Secrets in `hosts.json` and the sealed files (incidents, audit
log, FIM baselines, SSH hygiene data; format `LSENC2`) are AES-256-GCM encrypted. The key comes from, in order:

1. `LEMONSEES_MASTER_KEY`: a passphrase, stretched with scrypt. **Recommended on servers.** The key is then not in the volume.
2. `LEMONSEES_VAULT_KEY`: 64 hex characters (used by the desktop app with the OS keychain).
3. `/data/.vault.key`: 32 random bytes created on first start (mode 0600). A copy of the volume contains the key *and* the
   data, so the encryption protects against nothing if the backup leaks.

If you lose the key, or start with a different one, the sealed files are not overwritten: they are moved aside as
`<file>.locked-<timestamp>` and the engine starts empty. Recovery is to start again with the right key and rename the file back.
So:

- Choose the key **before** first start and keep it in a password manager, **separate from the backups**.
- Do not change `LEMONSEES_MASTER_KEY` on a running installation; there is no re-key command.
- Switching later from the key file to `LEMONSEES_MASTER_KEY` is also "a different key": data sealed with the old key cannot
  be read with the new one. There is no migration tool, so decide on the passphrase up front.

### Backup

Stop the engine for a consistent copy, then archive the volume:

```bash
docker compose stop lemonsees
docker run --rm -v lemonsees_lemonsees-data:/data:ro -v "$PWD":/backup alpine \
  tar czf /backup/lemonsees-data-$(date +%F).tgz -C /data .
docker compose start lemonsees
```

(`lemonsees_lemonsees-data` is the compose project name plus the volume name; `docker volume ls` shows yours.) The archive holds
SSH credentials in encrypted form and, with the key-file option, the key as well: encrypt the archive and keep it off the
host. For a bind mount (`./data:/data`) the directory must be owned by `1000:1000`.

*Settings → Backup* in the UI exports incidents, monitors, SOC settings, rules, and integration and network settings (without their secrets) as a
passphrase-encrypted file. It is a convenient export, not a full backup: hosts and their credentials, FIM baselines, SSH
hygiene data and the audit log are not in it.

Restore: stop the engine, extract the archive into an empty volume, start the **same version or newer** with the **same key**.

## Upgrade and rollback

1. Read the [CHANGELOG](../../CHANGELOG.md) for the target version.
2. **Back up** (above). Do this every time; a rollback depends on it.
3. Upgrade: `git fetch --tags && git checkout v<new> && docker compose up -d --build lemonsees`, or change the pinned
   image tag/digest and `docker compose pull && docker compose up -d`.
4. Check `docker compose ps` (healthy) and *Settings → About* (version).

**Downgrade warning.** Since v3.6.0-rc.1 incidents, the audit log, FIM baselines and SSH hygiene data are stored encrypted
(`LSENC2`), and plaintext files from older versions are migrated on first start. Older versions cannot read the new files:
**to go back, restore the backup taken before the upgrade and run the older version on it.** Starting an old version on the
new data does not work and a file it cannot read is set aside as `*.locked-*`. Later releases may change formats again; the
changelog states it when they do.

Pre-release images (`-rc.N`) are for testing. Do not run them on the installation you rely on without a backup.

Unattended upgrades (Watchtower and similar) are not recommended: an update is a change to the tool that holds your SSH
credentials. LemonSees itself never updates itself and only checks for a newer version when you press the button.

## Bare metal with systemd

Install Node.js 22.12 or newer (`node -v`), unpack the web bundle from the release (`LemonSees-<v>-web.tar.gz`, verify it
first, see [VERIFY.md](../security/VERIFY.md)) to `/opt/lemonsees`, and run `npm ci --omit=dev` there as root (or use the
bundle as is). The engine binds `127.0.0.2` (explained above) behind the same Caddy or nginx.

`/etc/lemonsees/env` (owner root, mode `0600`; systemd reads it before dropping privileges):

```ini
LEMONSEES_TOKEN=<openssl rand -hex 24>
LEMONSEES_MASTER_KEY=<passphrase>
LEMONSEES_ALLOWED_HOSTS=lemonsees.example.com,127.0.0.2
LEMONSEES_SECURE_COOKIE=1
```

(`127.0.0.2` in the allow-list lets the local health probe through; the proxy sends `Host: lemonsees.example.com`.)

`/etc/systemd/system/lemonsees.service`:

```ini
[Unit]
Description=LemonSees (web mode)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/lemonsees
ExecStart=/usr/bin/node server/index.js --no-open
EnvironmentFile=/etc/lemonsees/env
Environment=NODE_ENV=production LEMONSEES_HOST=127.0.0.2 LEMONSEES_PORT=5199
Environment=SHOK_CONFIG_DIR=/var/lib/lemonsees SHOK_NO_OPEN=1
Restart=on-failure
RestartSec=5

# Identity and state: a throw-away user, data in /var/lib/lemonsees (StateDirectory is created for the dynamic user)
DynamicUser=yes
StateDirectory=lemonsees
StateDirectoryMode=0700
UMask=0077

# Sandbox
NoNewPrivileges=yes
CapabilityBoundingSet=
AmbientCapabilities=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
ProtectProc=invisible
ProcSubset=pid
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RemoveIPC=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
SystemCallArchitectures=native
SystemCallFilter=@system-service
# Deliberately NOT set: MemoryDenyWriteExecute=yes. V8 (JIT) and the WebAssembly core need writable-and-executable memory.

[Install]
WantedBy=multi-user.target
```

```bash
sudo install -d -m 0700 /etc/lemonsees
sudo systemctl daemon-reload && sudo systemctl enable --now lemonsees
journalctl -u lemonsees -n 20                  # expect: LemonSees <version> by Altumptic → http://127.0.0.2:5199
systemd-analyze security lemonsees             # review the exposure score
node /opt/lemonsees/server/cli.js health --url http://127.0.0.2:5199   # needs 127.0.0.2 in LEMONSEES_ALLOWED_HOSTS
```

This unit has not been run on a live system for this document, so run `systemd-analyze security` and a full test (login,
terminal, a host scan) after installing it; loosen only the specific option that breaks something. Notes: the dynamic user
has no home directory, so *import from `~/.ssh/config`* will find nothing and keys are entered in the UI (they are stored in
the vault). The backup is `tar` of `/var/lib/private/lemonsees` (the real location behind `/var/lib/lemonsees` for a dynamic
user) while the service is stopped.

## Running a check from cron or CI

The image contains the headless CLI. With the token already in the container's environment:

```bash
docker compose exec -T lemonsees node server/cli.js all --fail-on high      # exit 0 clean, 1 findings, 2 error
```

Exit codes and options: `node server/cli.js --help`. It reads the token only from the environment, never from arguments.

## Using Tor

`docker compose --profile tor up -d` adds an onion-service sidecar and routes LemonSees's own traffic through Tor; see
[../security/TOR.md](../security/TOR.md). An onion service is a good way to reach the UI without opening any port.

## What not to do

- Do not publish `5199` on `0.0.0.0` (`-p 5199:5199`, or `ports: ["5199:5199"]`). The compose file binds `127.0.0.1` on purpose.
- Do not run without `LEMONSEES_TOKEN`, and do not put the token in a URL, a chat message, a ticket or a Dockerfile.
- Do not leave `LEMONSEES_ALLOWED_HOSTS` empty when the engine is bound to a non-loopback address.
- Do not run as root, `--privileged`, with the Docker socket mounted, or with `--network host`.
- Do not store the volume on a share, a bucket or a service you do not control, and do not host the instance on someone
  else's managed platform: it concentrates SSH access to your fleet.
- Do not expose the Docker daemon or the proxy admin interface that fronts LemonSees.
- Do not use `latest` in production; pin the exact version or digest and verify the signature.
- Do not skip the backup before an upgrade; the data format cannot be downgraded in place.
- Do not treat this as audited: `AUDIT:NONE`.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `LEMONSEES_TOKEN` | none | access token; required for any bind other than loopback |
| `LEMONSEES_HOST` | `127.0.0.1` (image: `0.0.0.0`) | bind address |
| `LEMONSEES_PORT` | `5199` | port |
| `LEMONSEES_ALLOWED_HOSTS` | empty | accepted `Host` names and extra `Origin` names, comma separated |
| `LEMONSEES_SECURE_COOKIE` | off | `1`: mark the session cookie `Secure` (use behind a TLS proxy) |
| `LEMONSEES_TLS` | off | `self`: HTTPS with a generated self-signed certificate |
| `LEMONSEES_TLS_CERT`, `LEMONSEES_TLS_KEY` | none | your own PEM certificate and key |
| `LEMONSEES_MASTER_KEY` | none | vault passphrase (see Keys and backups) |
| `LEMONSEES_VAULT_KEY` | none | 64-hex vault key (desktop keychain integration) |
| `LEMONSEES_CORE` | on | `off` disables the WebAssembly core and uses the fallback paths |
| `SHOK_CONFIG_DIR` | `./config` (image: `/data`) | data directory |
| `LEMONSEES_URL` | `http://127.0.0.1:5199` | engine URL for the `lemonsees-check` CLI |
