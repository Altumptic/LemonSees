<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg" />
  <img src=".github/assets/banner.svg" alt="Glinko by Altumptic" width="100%" />
</picture>

# Glinko

*Formerly LemonSees (and, before 2.0.0, SHOK). Renamed on 21 December 2026. Data folders, command names and release file names keep their `lemonsees` names for now, so existing installs keep working. Environment variables are now `GLINKO_*`; the old `LEMONSEES_*` names still work.*

**A calm, agentless SOC console for Linux, Windows, macOS and BSD servers — by [Altumptic](https://altumptic.com)**

See attacks, file changes and suspicious logins on your servers — over plain SSH, with nothing installed on them.<br/>
Self-hosted web app, Windows installer/portable `.exe`, Linux AppImage/`.deb`, or macOS `.dmg`.

`BETA` · `Strata 1.1 · PSB-B (self-assessed)` · `SIGNED (Sigstore)` · `ATTESTED` · `SBOM` · `NO-TELEMETRY` · `LOCAL-FIRST` · `FAIL-CLOSED` · `TOR-CAPABLE` · `AUDIT:NONE` · `DISCLOSURE:OK`

[Product page](https://altumptic.com/products/glinko) · [Quickstart](https://altumptic.com/docs/glinko-quickstart) · [Download](https://github.com/Altumptic/Glinko/releases) · [Try the demo](#-try-it-in-30-seconds) · [First hour, step by step](docs/GUIDE.md) · [Install](#-install) · [Verify a release](docs/security/VERIFY.md) · [Security notes](docs/security/SECURITY-NOTES.md)

<br/>

<img src=".github/assets/screens/overview.png" alt="Glinko overview dashboard" width="100%" />

</div>

---

## What it is

Glinko is a self-hosted monitor for a small fleet, roughly **3–30 servers**: Linux, Windows, macOS, FreeBSD and
OpenBSD. It reads what it needs over SSH —
failed and successful logins, hashes of critical files, running services, basic metrics — and shows it on one calm
dashboard with incidents and alerts. Nothing is installed on the servers. Everything runs on your machine or your own
server; no data is sent to Altumptic.

> **Status: beta.** The collectors are checked in CI on real Windows Server, macOS, FreeBSD, OpenBSD and Ubuntu
> machines and nine more Linux distributions in containers, but not yet on a real production fleet: we are looking for
> testers ([what was validated](docs/VALIDATION.md), [help us test](docs/TESTING.md)). There is **no independent security audit yet**
> (`AUDIT:NONE`), and the Windows and macOS builds are not code-signed by a certificate authority.

> **Which version to download.** The latest [stable release](https://github.com/Altumptic/Glinko/releases/latest). If you have 3.7.0
> (it still has the old name LemonSees) or a 3.9.0 candidate, please update: they [show your IP address to your servers](CHANGELOG.md)
> at every start, even with Tor or a proxy.

## Who it is for

- Self-hosters and homelab owners with a handful of servers.
- Small teams and freelance sysadmins who want to see attacks and file changes without running a SIEM.
- Anyone who finds Wazuh too heavy for a few servers and does not want agents on them.

## Who it is not for

- Large SOCs with thousands of endpoints, real-time file monitoring, or active response.
- Compliance certification: Glinko helps collect evidence; it does not certify anything.

## What you can monitor

| System on the host | Metrics, disks | Posture checks | Login log | File integrity | SSH hygiene |
|---|---|---|---|---|---|
| **Linux** (systemd or not) | yes | yes | journald, `auth.log`, `secure` | yes | yes |
| **Windows** 10/11, Server 2016+ (OpenSSH Server) | yes | yes: Defender, BitLocker, firewall profiles, SMBv1, RDP, LSA… | Security event log: RDP, SMB, SSH | yes | global `sshd` settings and keys where readable |
| **macOS** | yes | yes: FileVault, SIP, Gatekeeper… | unified log | yes | yes |
| **FreeBSD, OpenBSD** | yes | yes | `auth.log`, `authlog` | yes | yes |

Nothing is installed on the host. A value the account is not allowed to read is shown as **unknown**, never as zero or
"passed".

## Features (beta)

- **Host health alerts** — processor, memory, every disk, inodes, swap and lost connection. A threshold must be exceeded
  for a set time before an incident opens, and the incident closes when the host recovers. Thresholds are global or per host.
- **Metric history** — up to 90 days, with averages and peaks, kept encrypted on your machine.

- **SOC analytics** — alert volume by severity, MTTA / MTTR, response-SLA gauge, handling funnel, Sankey incident flow,
  day×hour heatmap, half-year activity calendar, most affected hosts, analyst workload.
- **MITRE ATT&CK** — incidents are mapped to tactics and techniques (keyword heuristic; Wazuh alerts keep Wazuh's IDs).
- **SSH hygiene (beta)** — one page for the whole fleet: effective `sshd` settings, every key that can log in with its
  SHA-256 fingerprint, when it was last used, duplicates, weak and unknown keys, weaker settings for single accounts, certificate
  authorities, what changed between scans, and the change to make (shown, never applied). Read-only. [Details and limits](docs/features/ssh-hygiene.md).
- **Import from `~/.ssh/config`** — add your servers in one step: pick the hosts, and Glinko takes the address, user, port and
  key from the file you already have, including `Include`, `Match` and a `ProxyJump` bastion. Read-only; key contents are never opened.
- **File integrity (FIM)** — SHA-256 + mode/owner of the critical files of each system, plus up to 50 paths of your own; checked on every sweep (default 5 min); drift opens an incident.
- **Detection rules** — your own regex + threshold + time window over the system log, a Windows event log or any log file, with MITRE technique,
  severity and host scope; templates and a live *test on host*. Ready-made sets, YAML files and a subset of Sigma: [details](docs/features/rules.md).
- **Command line** — `glinko status | hosts | incidents | check | rules | audit` (the old `lemonsees` command still works) for scripts, cron and CI, with JSON output and exit codes.
- **Threat intel** — brute-force sources on a world map (geo-IP is opt-in), targeted usernames, IP investigation. A successful login after a run of failures from the same address raises an incident and a notification.
- **EDR / NDR** — processes, persistence, posture with a hardening radar, configuration vulnerabilities with
  remediation, live traffic and sockets.
- **SOAR & GRC** — incident register with timeline, auto-incidents, playbooks; CIS / NIST / ISO 27001 / GDPR control
  subset with human attestations, reports and an audit log.
- **Privacy routing** — SSH and every outbound call via **Tor / SOCKS5 / HTTP proxy** or a **bastion**, globally or per
  host, with a **kill switch**, DNS through the proxy and a *“Which IP do servers see?”* check.
- **Encryption and reliability** — every data file encrypted at rest (AES-256-GCM), key in the OS keychain or derived from a
  passphrase; atomic writes with the previous version kept; full encrypted backup and restore; HTTPS for web mode.
- **Integrations (optional)** — out: Datadog, Slack, Microsoft Teams, Telegram, HMAC-signed webhooks, Splunk HEC,
  Elastic/OpenSearch, Syslog CEF, PagerDuty. In: **Wazuh** agents and alerts.
- **Optional agent** — one read-only `sh` script, no root, pull (over SSH) or push (HTTPS + per-agent token).
- **Comfortable** — clickable breadcrumbs, global host switcher, alerts inbox, <kbd>Ctrl</kbd>+<kbd>K</kbd> palette,
  `g`-shortcuts, customisable overview, Paper & Ink themes (Altumptic brand, WCAG 2.2 AA contrast), 80–150 % UI scale, interface in UK · EN · PL · DE · FR (complete; German and French not yet read by native speakers) and RU · ZH (partly translated; missing text falls back to English).

<table>
<tr>
<td width="50%"><img src=".github/assets/screens/posture-windows.png" alt="Posture of a Windows Server host" /><br/><sub><b>Posture</b> of a Windows Server host</sub></td>
<td width="50%"><img src=".github/assets/screens/metrics.png" alt="Host metrics" /><br/><sub><b>Metrics</b> — every disk, 15 minutes to 90 days</sub></td>
</tr>
<tr>
<td width="50%"><img src=".github/assets/screens/analytics-flow.png" alt="Incident flow" /><br/><sub><b>SOC analytics</b> — Sankey flow, SLA gauge, funnel</sub></td>
<td width="50%"><img src=".github/assets/screens/mitre.png" alt="MITRE ATT&CK" /><br/><sub><b>MITRE ATT&CK</b> matrix</sub></td>
</tr>
<tr>
<td><img src=".github/assets/screens/privacy.png" alt="Security and network" /><br/><sub><b>Security &amp; network</b> — Tor/proxy, kill switch, pinned keys</sub></td>
<td><img src=".github/assets/screens/threats.png" alt="Threat map" /><br/><sub><b>Threat intel</b> — attack sources</sub></td>
</tr>
<tr>
<td><img src=".github/assets/screens/integrations.png" alt="Integrations" /><br/><sub><b>Integrations</b> — Datadog, Slack, Wazuh, SIEMs</sub></td>
<td><img src=".github/assets/screens/wazuh.png" alt="Wazuh" /><br/><sub><b>Wazuh</b> agents and alerts</sub></td>
</tr>
<tr>
<td><img src=".github/assets/screens/hygiene.png" alt="SSH hygiene" /><br/><sub><b>SSH hygiene</b> — sshd settings and keys across the fleet, read-only</sub></td>
<td><img src=".github/assets/screens/overview-de.png" alt="German interface" /><br/><sub><b>Deutsch</b> — also Français, Polski, Українська (German and French not yet read by native speakers)</sub></td>
</tr>
<tr>
<td><img src=".github/assets/screens/compliance.png" alt="Compliance" /><br/><sub><b>Compliance</b> evidence</sub></td>
<td><img src=".github/assets/screens/overview-calm.png" alt="Calm theme" /><br/><sub><b>Calm</b> theme (the pictures above use <b>Glass</b>)</sub></td>
</tr>
<tr>
<td><img src=".github/assets/screens/overview-editorial.png" alt="Editorial theme" /><br/><sub><b>Editorial</b> (light) theme</sub></td>
<td><img src=".github/assets/screens/themes.png" alt="Theme settings" /><br/><sub>Three <b>themes</b> and an economy mode (3.10.0)</sub></td>
</tr>
</table>

## Glinko and Wazuh — an honest comparison

Glinko is not a drop-in replacement for Wazuh. It optimises for **nothing installed on targets, privacy and a calm
UI** for small fleets, and it can sit **next to** an existing Wazuh.

A repeatable lab run against Lynis, AIDE and fail2ban, and a wider feature table, are in [docs/COMPARISON.md](docs/COMPARISON.md).

| | Glinko | Wazuh |
|---|---|---|
| On the monitored servers | nothing by default (SSH); optional sh agent | Wazuh agent on every endpoint |
| Endpoints | Linux, Windows, macOS, FreeBSD, OpenBSD over SSH | Linux, Windows, macOS, more |
| FIM | periodic SHA-256 sweep (default every 5 min) | real-time (inotify / whodata) |
| Detection content | built-in checks + your regex rules | large decoder/rule set maintained by Wazuh |
| Active response | no (detect & report) | yes |
| Scale | designed for small fleets (3–30 servers); not load-tested at larger scale | thousands of agents with indexer cluster |
| Analyst privacy | Tor / proxy / bastion, kill switch, DNS via proxy | not a focus |
| Deployment | single process: web, portable `.exe`, AppImage, Docker | manager + indexer + dashboard |
| Use together | imports Wazuh agents and alerts (level 12+ → incidents) | — |

## ⚡ Try it in 30 seconds

Open Glinko and click **Try the demo** (or *Settings → Demo mode*): eight realistic hosts (Linux, Windows Server and macOS), a month of incidents, attacks,
FIM drift, Wazuh data and agents — all generated locally; demo IPs come from documentation ranges (RFC 5737).

**Something real, without risking a server:** `npm run lab up` starts three small Ubuntu servers in Docker and `npm run lab attack`
attacks them. The [first-hour guide](docs/GUIDE.md) walks through what Glinko shows, with pictures from such a run.

<a href="docs/GUIDE.md"><img src=".github/assets/guide/incidents.png" alt="Three incidents from the lab: a suspicious sign-in, a changed file and a new SSH key" width="100%" /></a>

## 📦 Install

| Platform | Get it | Notes |
|---|---|---|
| **Windows** | `LemonSees-<v>-setup.exe` (installer), `-portable.exe` or `.zip` | The portable build needs no installer and no admin rights. Data in `LemonSees-data/` next to the exe. Not Authenticode-signed — [verify](docs/security/VERIFY.md). |
| **macOS** | `LemonSees-<v>-arm64.dmg` / `-x64.dmg` (or `.zip`) | No Apple certificate, so macOS blocks the first start. [Verify](docs/security/VERIFY.md) the file, open it once, then *System Settings → Privacy & Security → Open Anyway*. |
| **Linux** | `LemonSees-<v>-x86_64.AppImage`, `.deb` or `.tar.gz` | On Ubuntu 24.04 and later prefer the `.deb`: it sets up the browser sandbox, while the AppImage has to start without it there. AppImage: `chmod +x` and run; create `LemonSees-data/` next to it for fully portable mode. Archive: first `sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox`. |
| **Web** | `LemonSees-<v>-web.tar.gz` or `git clone` | Node.js 22.12+: `npm ci && npm run build && npm start` → <http://127.0.0.1:5199> |
| **Docker** | `docker build -t lemonsees .` | See below. Releases also publish `ghcr.io/altumptic/lemonsees:<v>`, which is not open to everyone yet. |
| **Homebrew** (macOS) | `brew tap altumptic/lemonsees https://github.com/Altumptic/Glinko` and `brew install --cask glinko@beta` | The cask lives in this repository. The old name `lemonsees@beta` still works. Pre-releases only, until 3.9.0 is stable. |
| **Scoop** (Windows) | `scoop install https://raw.githubusercontent.com/Altumptic/Glinko/main/packaging/scoop/glinko-beta.json` | The old `lemonsees-beta.json` still works. Pre-releases only, until 3.9.0 is stable. |
| **Arch Linux** | `makepkg -si` in [`packaging/aur/glinko-bin`](packaging/aur/glinko-bin) | Not in the AUR yet. The old `lemonsees-bin` in [`packaging/aur`](packaging/aur) still works; `glinko-bin` replaces it. |

Every release ships `SHA256SUMS`, a Sigstore signature, GitHub build provenance and an SBOM — see
[docs/security/VERIFY.md](docs/security/VERIFY.md).

### Web mode on a network

Glinko refuses to listen on a public interface without an access token:

```bash
GLINKO_HOST=0.0.0.0 \
GLINKO_TOKEN="$(openssl rand -hex 24)" \
GLINKO_MASTER_KEY="a long passphrase for the secret vault" \
GLINKO_TLS=self \
npm start
```

### Docker

With Compose (see the comments at the top of `docker-compose.yml`; the port is published on `127.0.0.1` only):

```bash
echo "GLINKO_TOKEN=$(openssl rand -hex 24)" > .env
docker compose up -d                 # http://127.0.0.1:5199
docker compose -f docker-compose.yml -f docker-compose.tor.yml up -d --build   # through Tor, with an onion service (docs/security/TOR.md)
```

Or with plain Docker:

```bash
docker build -t lemonsees .
docker run -d --name lemonsees --init -p 127.0.0.1:5199:5199 \
  -e GLINKO_TOKEN="$(openssl rand -hex 24)" \
  -e GLINKO_MASTER_KEY="a long passphrase" \
  -e GLINKO_TLS=self \
  -v lemonsees-data:/data lemonsees
```

| Variable | Default | Purpose |
|---|---|---|
| `GLINKO_HOST` | `127.0.0.1` | Bind address. Non-loopback requires a token. |
| `GLINKO_PORT` | `5199` | HTTP(S) / WebSocket port |
| `GLINKO_TOKEN` | — | Access token for the web UI and API |
| `GLINKO_ALLOWED_HOSTS` | — | Comma-separated host names accepted in web mode (DNS-rebinding defence) |
| `GLINKO_TLS` | — | `self` → HTTPS with an auto-generated self-signed certificate |
| `GLINKO_TLS_CERT` / `GLINKO_TLS_KEY` | — | Your own certificate and key |
| `GLINKO_MASTER_KEY` | — | Passphrase for the secret vault (recommended on servers) |
| `SHOK_CONFIG_DIR` | `./config` | Data directory |
| `GLINKO_SECURE_COOKIE` | — | `1` behind a TLS-terminating reverse proxy |

The old `LEMONSEES_*` names still work as aliases (for example `LEMONSEES_TOKEN`); when both are set, `GLINKO_*` wins. An empty value counts as unset.

Production setup (reverse proxy with TLS, backups, upgrade and rollback, systemd): [docs/deploy/WEB.md](docs/deploy/WEB.md). Never publish port 5199 to the internet directly.

## 🕶️ Keep your IP private

1. Start Tor (or your VPN, or `ssh -D 1080 bastion`).
2. *System → Security & network* → **Tor** preset (SOCKS5 `127.0.0.1:9050`) → **Apply route**.
3. Keep **Kill switch** on and turn on **Only through a proxy**, so that nothing goes direct even by mistake. Press **Which IP do servers see?** — it should show the exit IP.

Per-host routes (own proxy or **bastion**) are in the host form under *Route & privacy*. This hides your IP from servers
and services; it is not a guarantee of anonymity — see the [threat model](docs/security/THREAT-MODEL.md).

## 🔌 Works with what you already run — optional

Glinko needs no external API. When you want it: *System → Integrations*.

- **Wazuh** — manager API (`https://manager:55000`) and optionally the indexer (`https://indexer:9200`); agents and alerts
  appear under *Console → Wazuh*, level 12+ alerts become incidents.
- **Datadog** — API key + site (e.g. `datadoghq.eu`); incidents, downtime and FIM drift arrive as Events and Logs.
- Slack, Teams, Telegram, webhooks, Splunk, Elastic, Syslog CEF, PagerDuty — each with a severity / event filter and a **Test** button.

## 🚀 Quick start

1. *Servers and agents → Add server*: address, a dedicated non-root user and an SSH key.
2. Watch *Overview* fill with live metrics, risk and alerts.
3. *Servers and agents → More in this section → File integrity*: open it once for **each** server; the first scan becomes its baseline.
4. *Detection rules*: add a template, test it on a host.

Keyboard: <kbd>Ctrl</kbd>+<kbd>K</kbd> search · <kbd>Ctrl</kbd>+<kbd>B</kbd> sidebar · <kbd>?</kbd> shortcuts · <kbd>g</kbd> <kbd>o</kbd> overview · <kbd>g</kbd> <kbd>i</kbd> incidents · <kbd>g</kbd> <kbd>m</kbd> MITRE.

## 🔐 Security

Built to Strata 1.1 (ALT-65, the Altumptic Product Security Baseline), class B (label `PSB-B`), self-assessed, not audited ([self-assessment, named gaps and proposed exceptions](docs/compliance/STRATA.md)). Read before deploying:

- [Security design notes](docs/security/SECURITY-NOTES.md) — trust boundaries, cryptography, data inventory, known limits
- [Threat model & non-goals](docs/security/THREAT-MODEL.md)
- [Verify a release](docs/security/VERIFY.md)
- [Vulnerability disclosure](SECURITY.md) — `/.well-known/security.txt`, PGP `117B A978 F332 80B5 12EE 84B5 D278 3C4F DE43 0CA6`

Labels mean exactly this: **SIGNED** — release checksums signed with Sigstore by this repo's release workflow (binaries
are not Authenticode-signed). **ATTESTED** — GitHub build provenance. **SBOM** — CycloneDX attached. **NO-TELEMETRY** —
no analytics, nothing sent to Altumptic. **LOCAL-FIRST** — core features never upload your data. **FAIL-CLOSED** — the
proxy kill switch: no clearnet fallback while it is on (the default); host-key pinning and tamper-evident encryption also stop the operation rather than continue. **TOR-CAPABLE** — supported, not on by default. **AUDIT:NONE** — no
independent audit yet. **DISCLOSURE:OK** — [SECURITY.md](SECURITY.md) accepts reports. Strata is not a certification, and every label links to its proof in [STRATA.md](docs/compliance/STRATA.md).

## 🛠️ Development

```bash
npm ci
npm run server      # engine on :5199
npm run dev         # UI on :5198 (proxies /api and /ws)
npm test            # security tests: fail-closed, crypto, authZ, input parsing
npm run typecheck
npm run check -- all --fail-on high   # headless SSH-hygiene check of a running engine for cron/CI (GLINKO_TOKEN from the environment)
npm run dist:win    # installer + portable .exe + zip
npm run dist:linux  # AppImage + deb + tar.gz
npm run dist:mac    # dmg + zip (x64 + arm64; run on macOS)
npm run promo       # record the promo video from the live demo (needs npm start + ffmpeg; FFMPEG=path to override)
```

Design system: [DESIGN.md](DESIGN.md) · Changes: [CHANGELOG.md](CHANGELOG.md) · Contributors: [CONTRIBUTORS.md](CONTRIBUTORS.md)

## 📚 Documentation and community

| I want to… | Read |
|---|---|
| Understand the project and its status | [docs/README.md](docs/README.md) (the documentation index) |
| Learn it step by step | [docs/GUIDE.md](docs/GUIDE.md) |
| Test it on my servers | [docs/TESTING.md](docs/TESTING.md) and [docs/VALIDATION.md](docs/VALIDATION.md) |
| See where it is going | [docs/ROADMAP.md](docs/ROADMAP.md) |
| Check it against Strata, ISO 27001, GDPR, NIS2, the CRA or WCAG | [docs/compliance/README.md](docs/compliance/README.md) (alignment, not certification; every fact dated, sources in [SOURCES.md](docs/compliance/SOURCES.md)) |
| Contribute code or docs | [CONTRIBUTING.md](CONTRIBUTING.md) · [development guide](docs/DEVELOPMENT.md) |
| Ask a question or share a setup | [GitHub Discussions](https://github.com/Altumptic/Glinko/discussions) |
| Report a security issue | [SECURITY.md](SECURITY.md): private advisory or security@altumptic.com (never a public issue) |
| Get support or send test results | contact@altumptic.com · [issues](https://github.com/Altumptic/Glinko/issues) |

Community standards: [Code of Conduct](CODE_OF_CONDUCT.md).

## License and legal

[MIT](LICENSE) © 2026 [Altumptic](https://altumptic.com) and Glinko contributors.

- Bundled third-party software and its licences: [NOTICE](NOTICE) and [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
  No dependency is under a copyleft licence, and CI enforces that.
- What data the software handles and where it can go: [docs/legal/PRIVACY.md](docs/legal/PRIVACY.md).
- Use of the names and logos: [docs/legal/TRADEMARKS.md](docs/legal/TRADEMARKS.md).
