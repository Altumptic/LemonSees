# Changelog

## v3.10.1 — 2026-12-25 (stable)

**Update if you use Tor, a proxy or a bastion host.** In 3.10.0 and earlier, restoring a full backup that was made without a proxy
replaced your proxy settings, and Glinko then connected to your servers directly. If you restored such a backup, assume that the
servers' logs contain your address. This version had no release candidate, because a security fix has no waiting time.

Three things can need a change from you: SIEM rules that match your computer's name, PostgreSQL connections that relied on
`PGPASSWORD`, `pgpass` or `PGDATABASE`, and push agents installed earlier. Each is explained below.

- **New contact addresses:** contact@altumptic.com for support and test results, security@altumptic.com for vulnerability reports.

### Privacy of the person running Glinko
- **A restored backup no longer replaces your proxy.** A full backup made where there was no proxy switched the route back to
  direct and reconnected every server. Now, where this computer has a proxy, it is kept and the screen says so. A proxy or
  bastion of a single server is kept too, with its kill switch; where your proxy carries SSH, per-server proxies from the
  backup are not taken.
- **A partial `PUT /api/network` keeps what it does not name.** Before, a missing field turned "Only through a proxy" off.
- **A proxy saved on one server no longer replaces the route set by `GLINKO_SOCKS5`**, and is no longer shown as that
  server's route.
- **`.onion` addresses are never tried directly**, a redirect to one included, so they do not reach your DNS resolver.
- **Changing the route drops SSH connections that were still being made** on the old one. Before, they finished and stayed
  open.
- **Your computer's name is no longer sent** in syslog, Splunk and Datadog messages. Where it stood (the syslog host name,
  and the Splunk and Datadog host of an event that names no server) the word is now `glinko`. If a rule in your SIEM
  matched on your computer's name, change it.
- **PostgreSQL takes the sign-in from Glinko only.** With an empty user it signed in with the user name of your computer, and
  it read `PGPASSWORD`, `pgpass`, `PGDATABASE`, `PGAPPNAME` and `PGOPTIONS`. If you relied on the first three, enter the
  values in the connection.
- **MongoDB no longer learns the operating system** of your computer from the driver's greeting.
- **Import from `~/.ssh/config`** no longer ticks hosts that would sign in with your local user name or your default key.
- **Push agent:** where the route to a server is hidden (proxy or bastion), a direct address of the engine is written to it
  only if you tick the new box. Agents installed earlier keep the address they have: reinstall or remove them.
- **A link printed by a server in the terminal no longer opens on click** (it opened outside the proxy); the address is
  shown under the terminal.
- Choosing a Tor preset for the first time also turns **Only through a proxy** on, when SSH and outbound requests go through
  the proxy. If Tor was set up before this version, turn the switch on yourself.
- "Which IP do servers see?" now says when SSH goes direct while web requests use the proxy, or would fall back to direct
  because the kill switch is off.
- After a route change, a server no longer shows "offline" because of the connection that was just dropped.
- "Erase all data" also clears what the page keeps in the browser, such as the profile name. In the desktop app, servers
  from a folder of the app's old name no longer come back after it; that old folder itself stays on disk.
- Privacy mode for screenshots also hides your profile name and the user folder in file paths.
- The server form says that a proxy of one server carries SSH only, and warns about your default SSH key.
- The page sends `X-DNS-Prefetch-Control: off`.
- Jump hosts that point back to each other now give an error; before, the engine followed them until it ran out of stack.

## v3.10.0 — 2026-12-24 (stable)

The three themes of 3.10.0-rc.1 (below) are now stable. This version did not wait the usual 14 days after a release candidate: the
owner decided to release it the same day.

New since the release candidate, and therefore not part of any candidate:

- Dependencies: ssh2 2.0.0 (the SSH library), js-yaml 5.6.1, TypeScript 7.1.2. ssh2 2.0 no longer supports Pageant or offers `zlib`
  compression by default; Glinko used neither.

## v3.10.0-rc.1 — 2026-12-24 (release candidate)

**Three themes.** A pre-release: the stable version stays 3.9.1.

- **Glass** (dark, the default): clear frosted cards over a landscape. **Calm** (dark, muted): the background is strongly blurred, for long
  sessions. **Editorial** (light): warm paper, dark text, serif headings (Cambria, or Times New Roman where Cambria is missing).
- Switch from the palette button in the top bar, in Settings, or in the command palette. The old light theme becomes Editorial and the old
  dark theme becomes Glass.
- **Economy mode** for slow computers: no blur or shadows, denser cards, opaque menus. It replaces the *Background glow* switch.
- Larger, lighter page headings; round buttons and switches; one gap between cards.
- Contrast is checked for all three themes and economy mode, with the transparency and the background taken into account. So that text passes,
  the landscape is a dusk picture, and in Glass and Calm the accent colour of text is lighter than the button fill.
- Source Serif 4 is no longer bundled. Exported reports use it only if your system has it.

## v3.9.1 — 2026-12-23 (stable)

**LemonSees is now Glinko.** This is the first stable version with the new name. It installs over 3.7.0 and keeps your servers,
settings and history. **If you use 3.7.0 with Tor or a proxy, update now**: see *Security* below.

This version did not wait the usual 7 days after a release candidate (3.9.0-rc.4 was public for one day). The reason is the address
leak below: 3.7.0 has it, and a security fix has no waiting time.

There is a `v3.9.0` tag with the code of 3.9.0-rc.4. Its build did not finish and it was never published as a release. **Do not build
it: it has the address leak.**

### New since 3.7.0
- **Windows, macOS, FreeBSD and OpenBSD servers**, not only Linux.
- **A new interface** on every page, in English, Ukrainian, Polish, German and French.
- **Alerts about server health** and 90 days of metric history.
- **All data files are encrypted** and written so that a crash cannot damage them; full backup and restore.
- **Rules as files** (YAML, a subset of Sigma) with three ready sets, and the `glinko` command line.
- **SSH hygiene**: changes between scans, certificate authorities, `Match` rules, expected keys from a file.
- **ntfy and Matrix** notifications, a complete Wazuh reader, a separate Tor circuit for each server.

The sections below list what changed since 3.9.0-rc.4; the entries of the earlier candidates follow.

### Security
- **Your IP address leaked at every start, even with Tor or a proxy and the kill switch on.** The first connection to each server
  was opened before the proxy settings were read, so it went direct. Every later connection used the proxy. Confirmed in 3.7.0
  and in 3.9.0-rc.4; the strict Docker setup (`docker-compose.tor-strict.yml`) has no direct route, so nothing could leak there. **If you
  rely on hiding your address, update, and assume that your servers' logs contain it** once for every start. Tests now start the
  real engine and count direct connections: there are none. A second check runs it through the
  real Tor network with a firewall that counts packets going past Tor: 0, also after a restart and with Tor stopped.
- **One server could stop the whole program.** If a server (or anything between) reset the connection just before the SSH
  handshake, Glinko crashed and stopped watching all servers. It is now an error of that one server. 3.7.0 has the same code.
- If the network settings file was damaged, Glinko could fall back to an older copy without the proxy and connect directly. It now
  blocks direct connections until you decide.
- **Host keys are checked against your own `known_hosts` on the first connection.** Until now the first key a server showed
  was trusted and pinned (trust on first use). Glinko now reads the analyst's `~/.ssh/known_hosts`, `known_hosts2` and
  `/etc/ssh/ssh_known_hosts` (plain and hashed entries, `[host]:port`, wildcards and `!` exceptions, as OpenSSH reads them;
  the files are never written). A matching entry pins the key with the source `known_hosts`; a different key of the same type
  blocks the connection in strict mode and names the file and line; a key marked `@revoked` is refused in every mode. With no
  entry, behaviour is as before and the audit log records the pin as `tofu`. Code: `server/hostkeys.js`; tests:
  `test/hostkeys.test.js` (vectors from `ssh-keygen` 9.6 and a real SSH handshake).
- **Expected fingerprint when adding a host.** *Route and privacy* has an optional field for the `SHA256:` fingerprint from
  `ssh-keygen -lf` on the server; it is pinned before the first connection. A malformed value is refused.
- **A changed host key is never accepted silently.** With *Strict host keys* turned off, a changed key used to be let through
  without a trace. It is still let through (that is what the setting means), but it is now written to the audit log and opens a
  critical incident; a blocked change opens a high one. Repeated reconnects record one event per new key.
- Manual pinning and resetting of a host key are written to the audit log.
- **The desktop app no longer contacts Google on start.** A Chromium net log of the installed 3.9.0-rc.4 `.deb` showed one
  request to `redirector.gvt1.com` for a spell-check dictionary, made by Electron although every window has spell checking
  off. It went around the proxy and the kill switch and told Google the computer's address. The shell now clears the
  spell-checker languages before the first window opens; the same net log then shows no request outside `127.0.0.1`.
  Affects the desktop builds only (Windows, Linux; the macOS checker is the system's own); the web mode never did this.
- **Backups are harder to guess:** the key of a backup now costs four times more memory to compute (scrypt N=2¹⁷, the same as the vault).
  Old backups still open here; a backup made by 3.9.1 does not open in 3.7.0. A changed file cannot raise the cost or shorten the check.
- **Build tools:** `npm audit` reported 8 advisories in packages used only to build the installers (`plist` in
  `electron-builder`, `semver` 7). Overrides move them to `plist` 5.2.2 and `semver` 7.8.6; `npm audit` now reports none. The
  installed program was not affected (`npm audit --omit=dev` was already clean).

### Added
- **Only through a proxy** (*Security & network*): nothing goes direct, even before a proxy is set. Turn it on before you add the
  first server. With `GLINKO_SOCKS5` it is always on.
- [A guide to the first hour](docs/GUIDE.md), with pictures from a real run.
- `npm run lab up | attack | down`: three test servers in Docker that you can attack safely.
- **Comparison lab** (`bench/compare/lab.mjs`, results in [docs/COMPARISON.md](docs/COMPARISON.md)): one Ubuntu 24.04 server
  in Docker with known failed logins, file changes and hardening mistakes, scored for Glinko, Lynis, AIDE and fail2ban, with
  the cost to the server (packages, CPU time, files left behind). Raw results are in `bench/compare/results/`.
- [A guide to your first real server](docs/FIRST-SERVER.md): a least-privilege monitoring account, what each level of access can and
  cannot see, and how to pin the server key.
- **Twelve more Linux posture checks**, most of them from the CIS benchmarks (36 checks for Linux, was 24). All
  read-only: more settings from `sshd -T`, and the owner and mode of fixed files, never their contents:
  - **Weak SSH algorithms**: CBC ciphers, 64-bit and MD5/RIPEMD MACs, SHA-1 key exchange (the CIS list). On a stock Ubuntu
    24.04 (OpenSSH 9.6p1) this flags `umac-64` and `umac-64-etm` and nothing else. Unknown when only the config file could be
    read, because the defaults depend on the OpenSSH version.
  - **SSH `LogLevel`** INFO or VERBOSE; **host-based login** (`HostbasedAuthentication`, `IgnoreRhosts`); **`LoginGraceTime`**
    at most 60 seconds; **`PermitUserEnvironment no`**.
  - **File permissions** of `/etc/passwd`, `/etc/shadow`, `/etc/group`, `/etc/gshadow`, `sshd_config` and the SSH host
    private keys: owner root, no group or world write, shadow files 640 or stricter, host keys 600 (640 with group `ssh_keys`, as
    RHEL ships them).
  - **Unencrypted services** on all interfaces: telnet, FTP, TFTP, rsh, rlogin, rexec.
  - **Docker API** on port 2375 open to the network (critical: whoever reaches it is root; also on Windows, macOS and BSD).
  - **Who can change cron jobs and `sudoers`**; **`nosuid`, `nodev`** on `/tmp`, `/var/tmp` and `/dev/shm`; a **password quality**
    module in PAM; kernel settings that hide internals (`dmesg_restrict`, `kptr_restrict`, `ptrace_scope`, `suid_dumpable`).
  Tests use the real `sshd -T` and `stat` output of Ubuntu 24.04 (`test/hardening-checks.test.js`).

### Changed
- Connections through a proxy may take up to a minute, because a new Tor circuit can be slow.
- The switch "DNS via proxy" is gone. It did nothing: names always go to the proxy when one is set, and they still do.
- Backups and audit exports are named `glinko-…`; old backup files still open.
- A manual Datadog workflow that Glinko never needed is gone from the repository.
- The last places that still said LemonSees under the new name: three German interface texts, the file name of exported
  host reports (`Glinko-report-…html`), the command-line help (`glinko`, `glinko-check`; the old command names still work)
  and the demo update link.

### Fixed

Most of these were found by using Glinko on three real servers and attacking them ([docs/VALIDATION.md](docs/VALIDATION.md)).

- **A server could stay "connecting" until a restart** when the proxy closed the connection halfway. It now fails and tries again.
- **The whole window went white after the first real attack** when geo-IP was off, which is the default. In 3.9.0-rc.4 this affects
  the Overview page. A page that fails now shows a message, and the rest of the program keeps working.
- **File integrity incidents named files that had not changed.** Files that never existed on the server were listed too, and that also
  raised the severity. An incident now lists only what differs from the baseline.
- A file in a folder that the account may not open (such as `/root/.ssh/authorized_keys`) was shown as missing. It is now unknown.
- The interface starts in the language of the browser or system, or in English. Before, everyone started in Ukrainian, and the
  engine wrote incidents in Ukrainian even when the interface was in another language.
- **Error messages of the engine came out in Ukrainian in every language**, for example why a server is offline or why the proxy
  refused. They are now translated (English, Polish, German, French), and a test fails when a new message has no translation.
- MITRE ATT&CK: a suspicious sign-in is now T1110 (Brute Force), a new SSH key T1098 (Account Manipulation).
- Mean time to acknowledge no longer counts entries that the engine writes itself; without a human reaction it is "—".
- Numbers use one format, that of the interface language. Labels of the hardening chart are no longer cut off.
- **The commands to verify a release** name the right repository for 3.9.0-rc.4 and later. With the old name they fail.

## v3.9.0 — 2026-12-23

**Tagged, never published as a release.** It still has the address leak and the crash fixed in 3.9.1.

Stable release: the same code as 3.9.0-rc.4, version number only. **The owner shortened the usual 7-day period in public for release candidates** (rc.4 had been public for about 11 hours); the Strata rule "stable not before 7 days after the last candidate" was waived by decision of the owner on 2026-12-23. In that time no problem was reported; the candidate was also read-only tested against one real server (no changes made). Not signed by Apple or Microsoft (the system will warn), AUDIT:NONE.

## v3.9.0-rc.4 — 2026-12-22 (release candidate)

Pre-release (now superseded by 3.9.0).

On 21 December 2026 Altumptic renamed LemonSees to **Glinko** (from the Ukrainian *глина*, clay). The repository is now
`Altumptic/Glinko`; old addresses redirect. Older entries below keep the name the product shipped under. This is the first
release under the new name and with the new interface.

### Also in this release
- **Dependencies:** Electron 45.8, MongoDB driver 7.10, ioredis 6.2, Vite 8.4, and js-yaml 5 for rule files (values such as `True`
  or `~` keep their old meaning; a test covers it). The Tor image uses Alpine 3.25.
- **Support period:** security fixes for at least five years, until December 2031 ([SECURITY.md](SECURITY.md#supported-versions),
  [SUPPORT.md](SUPPORT.md)).
- A **winget manifest** (`packaging/winget`) is validated in CI; it is not in Microsoft's repository yet.
- `docs/OPEN-ITEMS.md`: what only a person can finish (accounts, certificates, reviews), with a screen-reader checklist.
- Two tests that failed now and then no longer do: the rules API test (fixed port, short wait) and the real-SSH check (a key that
  `ssh2` wrote but could not read back).

### Changed
- New name and new mark (a clay vessel built from nine rounded bars) in the web interface, the login page, the favicon and
  web-app manifest (16, 32, 64, 180, 192 and 512 px), the desktop window title and error dialog, the command-line banner and
  help, exported files (backups, hygiene reports, rule files), the Docker image label, the README, the social preview and
  the documentation. The README mentions the old name once.
- The Glinko mark replaces the old mark in `public/`, `buildResources/` (the installer icon), `.github/assets/` and
  `brand/glinko.svg`. The embedded provenance metadata of the supplied SVG was removed; the drawing is unchanged.
- Links to the repository, issues, discussions and advisories use `Altumptic/Glinko`. Links to the site:
  <https://altumptic.com/products/glinko> and <https://altumptic.com/docs/glinko-quickstart>.
- The release workflow titles new GitHub releases "Glinko <tag>".
- Interface redesign (clay theme, plain-language menu, Overview, Incidents, Attacks & threats, Servers & agents). "Open
  incidents" now means the same everywhere (everything except closed, mitigated included). A server is labelled "Під атакою" only
  for security incidents, never for "no connection" or "disk full". "Response time" counts only human reactions (status change,
  "picked up"), not entries the engine writes itself. Unknown data stays "—" (no incidents loaded, no login log, no host answered).
  The primary button terracotta is #B65830 (white text 4.7:1) instead of the brand #C4643A (4.0:1).

### Fixed
- **The manual update check no longer ignores every release.** After the repository was renamed, GitHub returns release links
  under `Altumptic/Glinko`, and the check accepted only `Altumptic/LemonSees` links, so it always reported "no newer version".
  It now accepts both names (and no other repository). Releases that already shipped still have the old pattern: with 3.9.0-rc.3
  or earlier, *Check for updates* shows nothing new; download from the releases page. [Details](docs/rename/GLINKO.md).

### Redesign of the interface (same day, separate branch)
- New look from the Altumptic clay palette and typefaces (Source Serif 4 for page titles, Inter, JetBrains Mono; all bundled, no
  network). New left menu in plain language with groups Моніторинг, Захист, Відповідність; abbreviations (EDR, NDR, SOAR, GRC)
  only as small grey text. New top bar: search with `ip:`/`host:`/`user:`, period selector, "Наживо" switch, alerts, avatar.
- Rebuilt screens: Security overview, Incidents, Attacks and threats (map, MITRE matrix, attack profile), Servers and agents.
  Every number comes from the data layer; unknown stays "—", never zero or "ok". Reaction time counts only human actions.
- Every other page now uses the same cards (title, one line of what it is, link), page headers with a one-line conclusion, and
  number tiles with context. The decorative icons in card headings are gone. Charts use one severity palette: critical,
  high, medium, low and info look the same on every screen. Routes are unchanged and stay reachable through "Ще в цьому розділі". Settings version 5 resets the saved
  interface scale once (new base size 13.5 px).
- Known deviation (owner's decision): the white label on the primary button, brand terracotta #C4643A, is about 4.0:1, below AA for normal text; hover reaches 4.5:1. Chart colours such as the suspicious-events bar are
  below 3:1 on white; values are always printed as numbers next to them. Recorded in DESIGN.md.
- `npm test` now runs with `--test-concurrency=4`: with unlimited parallelism the engine-start tests time out on a busy machine.

### Added (new names next to the old ones; the old names keep working)
- Environment variables `GLINKO_*` (token, port, host, TLS, SOCKS5, master/vault key, and the rest). `LEMONSEES_*` still works;
  when both are set, `GLINKO_*` wins.
- Commands `glinko` and `glinko-check`, launchers `glinko.sh` and `Glinko.bat`.
- Package files for `glinko@beta` (Homebrew), `glinko-beta` (Scoop), `glinko-bin` (AUR) and `Altumptic.Glinko.Beta` (winget,
  not submitted). They install the same release files; nothing is published to a package manager by this change.
- Rule files may use `glinko_rules`; exports still write `lemonsees_rules`.
- Syslog (CEF): optional product name; the default stays `LemonSees`, so existing SIEM filters keep matching.
- The update check reads releases from `Altumptic/Glinko`.
- The release workflow will also publish the Docker image as `ghcr.io/altumptic/glinko` (same digest, own attestation) from the
  first release built after the rename. Not built or verified yet; `ghcr.io/altumptic/lemonsees` keeps being published.

### Not changed on purpose (nothing breaks for existing users)
- The data folders (`LemonSees-data/`, `~/.config/lemonsees`), the app id, the installer and app name (`productName`, which
  also decides where desktop data is stored), release file names (`LemonSees-<v>-*`), and the Docker image
  `ghcr.io/altumptic/lemonsees`.
  [Details and proposed migrations](docs/rename/GLINKO.md).
- **Verification keeps the old repository name for releases built up to 21 December 2026.** Provenance records the repository
  name at build time; see [docs/security/VERIFY.md](docs/security/VERIFY.md).
- The screenshots of the application in `.github/assets/screens/` and `.github/assets/producthunt/` were taken under the old
  name. They are regenerated in the same change when the tooling allows; otherwise they are listed in docs/rename/GLINKO.md.

## v3.9.0-rc.3 — 2026-12-20 (release candidate)

Pre-release: it becomes 3.9.0 after at least 7 days in public if no problem is found. The stable version is 3.7.0.

### Added
- **German and French are complete.** More than 1,000 texts that were shown in English are translated. No native speaker has reviewed
  them yet; corrections are welcome. Russian and Chinese are still partial.

### Fixed
- Fifteen texts were missing in Polish.
- The page now tells screen readers which language it is in. It always said Ukrainian before, so other languages were read with the
  wrong pronunciation.

## v3.9.0-rc.2 — 2026-12-19 (release candidate)

Pre-release: it becomes 3.9.0 after at least 7 days in public if no problem is found. The stable version is 3.7.0. It adds work that
was finished earlier in separate branches and had not been part of any release.

### Added
- **Notifications to ntfy and Matrix**, also on your own server.
- **Wazuh**: all agents are read page by page (up to 20,000) and a cut-off list says so ([details](docs/features/integrations.md)).
- **Privacy mode for screenshots**: the eye button hides addresses, host names and user names on the screen.
- **Tor and proxies:** each server gets its own Tor circuit. `LEMONSEES_SOCKS5` sets the proxy at start and locks it together with
  the kill switch. The Compose files offer an onion service, optional client keys, and a strict setup in which the engine has no
  other way to the network ([details](docs/security/TOR.md)).
- **Guides** for running LemonSees [as a web service](docs/deploy/WEB.md) and for [installing, verifying and removing](docs/INSTALL.md)
  every package. A **Scoop** manifest for Windows.
- `lemonsees health` for monitoring; the Docker image has a health check.

### Changed
- `docker compose --profile tor` is replaced by `docker compose -f docker-compose.yml -f docker-compose.tor.yml`.
- A Docker image built from source always contains the Rust core. Base images are pinned by checksum.
- Before sign-in the web version no longer shows its version, commit or platform. **If a monitor of yours reads the version from
  `/api/info`, it now has to sign in.**

### Fixed
- **Syslog ignored the proxy.** TCP and TLS now go through it; UDP cannot, so it is refused while a proxy is active.
- A host name from the settings was written unchecked into the request to an HTTP proxy.
- IPv6 addresses were sent to a SOCKS5 proxy as names.

### Security
- Error messages of integrations never contain their keys or tokens.
- Invisible characters in the names of imported rules are removed.

## v3.9.0-rc.1 — 2026-12-19 (release candidate)

Pre-release with the open items of the roadmap. It becomes 3.9.0 after at least 7 days in public if no problem is found. The
stable version is 3.7.0; 3.8.0 is in its own trial period until 26 December.

### Added
- **SSH hygiene goes deeper.** `Match` blocks are evaluated for every account, so a password allowed for just one user is found.
  Keys are read from the files that `AuthorizedKeysFile` names. Certificate authorities are listed, and a new one opens an
  incident, as does a setting that gets weaker for one account. A configured `AuthorizedKeysCommand` is reported, because the key
  list is then incomplete.
- **Changes between scans** on the SSH hygiene page: keys, authorities and settings that appeared, disappeared or changed.
- **Import expected keys from a file**: public keys, CSV or JSON.
- **Import from `~/.ssh/config`** follows `Include`, evaluates `Match` (commands in `Match exec` are never run) and turns
  `ProxyJump` into a bastion host. It is also offered on the first start.
- **Rule sets and rule files.** Ready-made sets for web server logs, `sudo` and the Linux audit log; export and import as YAML;
  import of a documented subset of Sigma. A Sigma rule whose meaning cannot be kept is refused with the reason.
- Rules can ignore upper and lower case. The time in auditd and nginx error logs is understood, so the window works for them.
- **Command line:** `lemonsees status`, `hosts`, `incidents`, `check`, `rules` and `audit`. `lemonsees-check` works as before.
- **Docker image** on GitHub Container Registry, a **Homebrew cask** and an **AUR build file**.
- **German and French** for the main parts of the interface; the rest is shown in English.

### Fixed
- **Servers without journald that log to `/var/log/messages` (Alpine): login attacks were not seen** and the page looked quiet.
  A server with no login log at all is now reported as unreadable instead of quiet.
- Without the Rust core, rules with `(?:…)` or `\d` never matched on the host.

### Security
- The Rust core is compiled once per release, in two different folders with an identical result, and its file and checksum are
  published, so anyone can repeat the build.
- The desktop program can no longer be started as a plain Node.js interpreter or with a debugger for its main process (Electron fuses).
- The build uses GitHub Actions pinned to exact commits and does not run install scripts of dependencies.
- CI attacks a real SSH server on eight Linux distributions and compares the numbers with the system's own log.

## v3.8.0-rc.3 — 2026-12-19 (release candidate)

Pre-release: it becomes 3.8.0 after at least 7 days in public if no problem is found. The stable version is 3.7.0.
Please replace rc.2 with this version: the problems below were found by installing it on clean machines and by making
real failed logins over SSH.

### Fixed
- **macOS hosts: login attacks were not seen at all** and the page looked quiet. `sshd` writes logins at a level that the
  system log leaves out unless asked. The same fix applies to custom rules, the log viewer and key usage.
- **Windows hosts with an ordinary account** delivered no metrics. Memory, disks, network and uptime now arrive; the
  processor load is shown as unknown. Processes and services need an administrator and now say so.
- **Accounts whose login shell is zsh (the default on macOS), fish or csh**: some scans stopped half way. Every script now
  runs in `/bin/sh`.
- **Windows hosts**: a security scan sometimes took two minutes and then left the number of failed logins unknown.
- **Linux desktop**: the AppImage did not start on a clean Ubuntu 24.04 (it needed FUSE 2).
- **macOS desktop**: the code seal of the application was broken, so macOS could call it damaged. It now has an intact
  ad-hoc signature. It is still not signed with an Apple certificate.
- **Windows desktop**: the page policy blocked the application's own theme script.
- The top bar no longer overlaps in a narrow window.
- The portable Windows version starts faster, and all packages are smaller.
- Security: the engine address of the optional push agent was written to the host without strict checking, so a crafted address could run a command there. Only a signed-in analyst could set it. It is now checked and quoted, also in the command for manual installation. Present since 3.1.
- An empty list of open ports is reported as unknown, not as "no open ports"; on macOS an account without rights sees all ports.
- An unknown processor load is shown as unknown, not as zero or as the previous value.

### Added
- **Every desktop build is installed, started, restarted and removed on a clean machine before a release is published.**
- **Validation over real SSH in CI** on Ubuntu, Windows Server 2025 and macOS: metrics, scans, a changed file, real failed
  logins followed by a successful one, an account without rights, the terminal and a replaced server key.

Everything new in 3.8 is listed under rc.2 below.

## v3.8.0-rc.2 — 2026-12-18 (release candidate)

Pre-release: it becomes 3.8.0 after at least 7 days in public if no problem is found. The stable version is 3.7.0.
The tag v3.8.0-rc.1 exists but was never published: an outdated test stopped the release build. The product code is the same.

### Before you upgrade
- All data files are encrypted on first start and 3.7 cannot read them. **Export a backup first** if you may go back.

### Added
- **Windows, macOS, FreeBSD and OpenBSD hosts**, over SSH and with nothing installed: metrics, every disk, posture,
  vulnerabilities, compliance, processes, autostart, connections, login attacks (on Windows also RDP and SMB), file
  integrity, logs and custom rules. Windows needs OpenSSH Server and PowerShell 5.1 or later.
- **Host health alerts**: processor, memory, every disk, inodes, swap and lost connection, with a hold time against short
  peaks; the incident closes when the host recovers. Global thresholds and separate ones per host.
- **Metric history up to 90 days** with averages and peaks, seven ranges on the Metrics page.
- **Your own files in the integrity check** (up to 50 paths).
- **Full encrypted backup and restore**: hosts with their secrets, baselines, rules, incidents and settings.
- **Language of alerts**: incidents and notifications follow the interface language (Ukrainian or English).
- **Validation on real systems in CI**: Windows Server 2022 and 2025, macOS, Ubuntu, FreeBSD, OpenBSD and ten Linux images
  ([docs/VALIDATION.md](docs/VALIDATION.md)).
- **Strata 1.1 self-assessment** ([docs/compliance/STRATA.md](docs/compliance/STRATA.md)): the standard of altumptic.com/standards (ALT-65, in force since 2026-12-10) read against the repository: principles, labels with their proof, release rules, cryptography, and seven named gaps. Self-assessed, class B, no independent audit.
- **Headless check** (`lemonsees-check <host|all> [--json] [--fail-on high]`): runs the read-only SSH hygiene scan through a running engine, for cron and CI. Exit 0 clean, 1 findings at or above the threshold, 2 error. The token comes from `LEMONSEES_TOKEN`, never from arguments.
- **Version consistency check** (`npm run version:check`, in CI): package, lockfile, changelog and tag must agree (Strata release rule).
- **Docker Compose** with an optional **Tor sidecar** (`--profile tor`): the web UI as an onion service and LemonSees traffic through Tor; read-only container, no capabilities. See [docs/security/TOR.md](docs/security/TOR.md) for limits.

### Changed
- **Unknown is shown as unknown.** Posture, vulnerabilities and compliance share one list of checks with three answers. What
  the account may not read no longer counts as passed, failed or zero.
- **Reports** use the Altumptic design and the interface language, and list what could not be checked.
- **Dependencies**: `ws` 8.23.4, `mysql2` 3.27.0, `lucide-react` 1.94.0, JetBrains Mono 5.3.1, `@types/node` 26.6.12.

### Security
- **Every data file is encrypted at rest**, including hosts, rules, monitors and settings (before: only the secrets in them).
- **Master password**: a random salt per installation and a stronger scrypt setting (N=2¹⁷). Before, the salt was the same
  everywhere. Existing data is sealed again automatically.

### Fixed
- **Data loss**: files are written atomically, a spare copy is kept from the first save, a damaged file is restored from it, and an
  unreadable one is never replaced with an empty one.
- A login log without read access was shown as 0 failed logins.
- The Events page scrolled by itself and dates covered host names; empty space on the Threats page; narrow screens.

### Known issues
- Not validated on a production fleet; details and limits in [docs/VALIDATION.md](docs/VALIDATION.md).
- On Windows an account without administrator rights cannot read the Security log, so login attacks stay unknown.
- Windows and macOS builds are not signed by a certificate authority; build-only `glob` advisory; `AUDIT:NONE`.

## v3.7.0 — 2026-12-18 (stable)

The same code as 3.7.0-rc.2; only the version number changed. The candidate was public for nine days (the Strata rule for
a minor release is seven) and no problem was reported. Coming from 3.4.0, this release adds encryption of the stored
data, SSH hygiene and login alerts, the standards pages, the Altumptic design and everything else listed under
3.7.0-rc.1, 3.6.0-rc.1 and 3.5.0 below.

### Before you upgrade
- Data files are encrypted on first start. Older versions cannot read them, so export a backup first if you may go back.

### Known issues
Found while building 3.8 and fixed there, not here:
- Monitors **Linux hosts only**. Windows, macOS and BSD hosts arrive in 3.8.
- If the account may not read the login log, some pages show 0 failed logins instead of "unknown".
- Settings and host files are not written atomically: a power failure during a save can damage the file being written.
  Keep an exported backup.
- With `LEMONSEES_MASTER_KEY`, the key is derived with a salt that is the same for every installation. Use a long, random
  passphrase.

Still open: validated on one real host, Windows and macOS builds are not signed by a certificate authority, the build
tool chain contains a `glob` advisory (not shipped in the product), CodeQL alert 33 (missing rate limit) was reviewed and
is a false positive because the per-address API limit runs before that route, `AUDIT:NONE`.

## v3.7.0-rc.2 — 2026-12-09 (release candidate)

Pre-release: dependency updates on top of 3.7.0-rc.1, no new features and no change in behaviour. The 7-day public soak
(PSB versioning §4.2) restarts with this candidate.

### Changed
- **Dependencies** (Dependabot #41 #43 #46 #49–#54, applied together): `ioredis` 6.1.1, `mongodb` 7.10.0, `mysql2`
  3.26.4, `sql.js` 1.17.0, `undici` 6.29.2, `ws` 8.23.1, `lucide-react` 1.89.0; build tools `electron` 45.7.0, `vite`
  8.4.2, `@vitejs/plugin-react` 6.3.1, type packages; release workflow `sigstore/cosign-installer` 4.1.4.
  `npm audit --omit=dev`: 0 vulnerabilities. THIRD-PARTY-LICENSES.md regenerated.

### Known issues
- Same as 3.7.0-rc.1 below (build-tool `glob` advisory, validation on one real host, unsigned Windows/macOS builds,
  `AUDIT:NONE`).

## v3.7.0-rc.1 — 2026-12-09 (release candidate)

Pre-release: it becomes 3.7.0 after a public soak of at least 7 days (PSB versioning §4.2) if no problem is found. It
supersedes 3.6.0-rc.1, which never became stable because this release adds features (an RC takes fixes only); everything
from 3.6.0-rc.1 is included.

### Added
- **Standards and regulations pages** (`docs/compliance/`): the EU Cyber Resilience Act (Annex I, line by line), GDPR,
  NIS2, ISO/IEC 27001:2022 Annex A and WCAG 2.2, each with evidence and gaps. Alignment only: no certificate, no audit.
- **Erase all data** (*Settings → Backup*): deletes every file LemonSees keeps on this machine, the vault key last, after a
  typed confirmation; the desktop app restarts from a clean state. Files you put in the folder yourself are kept.
  (CRA Annex I 2(m), GDPR Art. 17.)
- **Check for updates** (*Settings → About*): only when you press it, through your proxy and kill switch, never offers a
  pre-release to a stable user, downloads nothing. Listed in the outbound inventory. (CRA Annex I 2(c).)
- **Keep closed incidents for N days** (*Settings → SOC*): closed incidents older than that are deleted; open ones never
  are. Off by default, so an upgrade deletes nothing by itself. (GDPR storage limitation.)
- **Support contact:** altumptic@gmail.com for support, test results and vulnerability reports, in SECURITY.md,
  `/.well-known/security.txt`, the README, the issue chooser and the About screen.
- **Polish translation completed** (all 1015 interface strings). Russian and Chinese stay partial and say so in the
  language list.

### Changed
- **Altumptic brand design:** the paper and ink palette, the clay accent and the brand typefaces (Outfit for text,
  Newsreader for headings, Syne for the wordmark), in the light and dark themes.
- **Accessibility:** no WCAG 2.2 A/AA violation found by axe-core on any of the 36 pages in either theme (one logo
  exempt). Contrast, names for lists, switches and sliders, keyboard access to scrolling tables. Details in
  [docs/compliance/ACCESSIBILITY.md](docs/compliance/ACCESSIBILITY.md).

### Security
- **Rust core: `serde_json` 1.0.154 → 1.0.157, `serde` 1.0.229 → 1.0.230.** Fixes RUSTSEC-2026-0650 (parsing a deeply
  nested JSON value could overflow the stack), RUSTSEC-2026-0649 and RUSTSEC-2026-0659; the old `serde` releases were
  yanked. Affects the WebAssembly core of all earlier 3.x releases. The core parses only input built by the engine itself
  (log text is passed as plain text, not JSON), so no exploitation path is known; it is fixed anyway.
- Failed and successful sign-ins to the web UI are now written to the audit log (CRA Annex I 2(d)); at most 10 failures
  per address per 10 minutes, as before.
- SECURITY.md describes the steps and clocks the maintainer follows if a vulnerability is exploited (CRA Article 14).

### Known issues
- A new advisory for `glob` (GHSA-c6wh-w8c3-cv3g, moderate) affects build tools only (`electron-builder`); the shipped
  engine has no known vulnerability (`npm audit --omit=dev`: 0). It is not forced to a new major version because that
  could break installer packaging.
- Not validated beyond the one real host in [docs/VALIDATION.md](docs/VALIDATION.md). Windows and macOS builds are not
  code-signed (EX-003). `AUDIT:NONE`.

## v3.6.0-rc.1 — 2026-12-02 (release candidate)

Pre-release: it becomes 3.6.0 after a public soak of at least 7 days (PSB versioning §4.2) if no problem is found.
Version 3.5.0 below was never published as a release; its contents ship here.

### Fixed (found on a real server)
- **Nothing was detected on journald-only hosts with OpenSSH 9.8 or newer** (Debian 13, Ubuntu 24.10+, Fedora 41+, Arch,
  Kali): OpenSSH now logs logins from `sshd-session`, and LemonSees asked journald for `sshd` only. Brute-force counts,
  the Threats page, suspicious-login alerts, key usage and the optional agent all saw zero events there. All queries now
  include `sshd-session` and `sshd-auth`. Hosts with an `auth.log` file were not affected. Found by running the
  validation protocol on a real host (Kali, OpenSSH 10.3); a test now fails if a query misses them.
- **LemonSees reported its own connection as a suspicious login** when the analyst's address had failed passwords before.
  Key logins of the monitoring account are no longer reported; its password logins still are.
- The export text for an unreadable `authorized_keys` no longer claims the file exists when only the home directory was closed.

### Security
- **Data at rest is encrypted** (closes exception EX-001): incidents, audit log, file-integrity baselines and SSH hygiene
  data use AES-256-GCM (format `LSENC2`, a fresh nonce per write, the file name is authenticated so files cannot be swapped).
  The audit log is encrypted per line and its hash chain still verifies. Old plaintext files are migrated on start. A file
  that cannot be opened (another key, damage) is moved aside as `*.locked-*`, never overwritten. **Affects:** all platforms.
  **Limits:** with the key in a file next to the data the protection is weak; use the OS keychain or `LEMONSEES_MASTER_KEY`.
  **Downgrade:** older versions cannot read these files; restore from a backup to go back.
- **Stricter CSP** (closes EX-002): `style-src` has no `unsafe-inline`; a random per-response nonce covers the terminal's styles.
  **Trusted Types** are enforced with no policy, so `innerHTML`-style sinks are blocked by the browser. Checked on all 36 pages in demo mode with no violation.
- **`--version`** prints the version, the commit and the channel; the About section shows the commit too (PSB versioning §1.4).
- **Dependencies:** `npm audit` reports 0 vulnerabilities (build-time packages `tar`, `cross-spawn`, `minimatch` updated;
  none of them is in the shipped engine).

### Added
- **SSH hygiene works without the Rust core** (scan, judgement, change alerts, scheduled scan). The JavaScript mirror is
  checked against the Rust code on generated data and with deliberately broken variants.
- **Allow-list for suspicious-login alerts** (Settings → SOC): addresses or networks (IPv4/IPv6, CIDR) that never raise an
  incident. Invalid entries are dropped, `0.0.0.0/0` is refused; the log and the Threats page still show those logins.

### Changed
- Release workflow: a tag must equal the version in `package.json`; tags with `-rc.N`/`-beta.N` are published as pre-releases and never as "Latest".

### Known issues
- Validated on one real host (Kali, OpenSSH 10.3, journald) with the protocol in VALIDATION.md; other distributions not yet.
- Windows and macOS builds are not code-signed (EX-003). `AUDIT:NONE`.
- The suspicious-login threshold is per address, not per person.

## v3.5.0 — Alerts for suspicious logins and SSH hygiene changes

### Added
- **Alerts for SSH hygiene changes.** Each scan is compared with the previous one of the same host. A **new key** in an
  `authorized_keys` file, or a setting that got **worse** (`PermitRootLogin`, `PasswordAuthentication`, `PermitEmptyPasswords`
  turning to `yes`), raises an incident and goes through your notifications. Severity of a new key: weak (1024-bit RSA, DSA) →
  high; a key for `root` → high; a key you declared expected for that host → low; an unlisted key once you keep an expected
  list → high; otherwise medium. `PermitEmptyPasswords` → critical, the other two settings → high. LemonSees changes nothing on
  the server; the incident text says what to check.
  The first scan of a host is only a baseline and raises nothing. To avoid false alarms nothing is compared when it cannot be
  trusted: a failed or truncated scan, accounts whose key file was unreadable in either scan, or settings taken from different
  sources (`sshd -T` versus the config file). Each guard has a negative control in the tests. A removed key is not an alert.
  Names from the host are cleaned; at most 20 incidents per host per scan; an open incident, or one created in the last 24 hours,
  is not raised again.
- **Scheduled hygiene scan** (*Settings → SOC*, default every **24 hours**, 0 = off, up to 168). Without a schedule there would be
  nothing to compare, so the scan now also runs on its own for connected hosts. It is read-only, like the manual scan.
  The Hygiene page says how often it runs.
- **Suspicious-login alerts work without the Rust core.** A JavaScript implementation (`server/authfallback.js`) is used when the
  core is missing or off (`LEMONSEES_CORE=off`); the result says which engine produced it (`rust-wasm` or `js`). It is kept
  equivalent to the Rust code by a differential test on 600 generated logs, and the test was checked with deliberately
  introduced bugs (all detected).
- **Automatic incidents for suspicious logins.** A successful SSH login from an address that had failed many times just before
  now raises an incident and goes through your notifications (Slack, Telegram, webhooks and the rest), like any other incident.
  Until now this was only visible when the Threats page was open. Severity depends on the address and the method:
  public address with a password → critical; public with a key → high; internal with a password → medium; internal with a key →
  low. A light check of the last 3 hours runs on every sweep (default every 5 minutes). One incident per host, address and user;
  the same login is not raised again for 24 hours, even after the incident is closed. Names from the log are cleaned and clipped.
- Strings for the new settings and messages in English, Ukrainian, Polish and Chinese.
- **Automatic incidents for suspicious logins.** A successful SSH login from an address that had failed many times just before
  now raises an incident and goes through your notifications (Slack, Telegram, webhooks and the rest), like any other incident.
  Until now this was only visible when the Threats page was open. Severity depends on the address and the method:
  public address with a password → critical; public with a key → high; internal with a password → medium; internal with a key →
  low. A light check of the last 3 hours runs on every sweep (default every 5 minutes). One incident per host, address and user;
  the same login is not raised again for 24 hours, even after the incident is closed. Names from the log are cleaned and clipped.
- **Setting: suspicious login threshold** (*Settings → SOC*, default **10**, range 3–100): how many failed attempts from one
  address before a success counts. The Threats page uses the same value.
- The suspicious-login record now says whether the address is internal.

### Fixed
- **Attempts were counted twice on hosts that have both journald and an rsyslog `auth.log`** (the default on Debian and Ubuntu):
  the log collection read both sources, and each event is in both. Attack counts on the Threats page were doubled there, and
  the new alert would have fired on half as many real failures. Collection now uses one source: journald, or the log files when
  journald has nothing. Verified with a negative control (the old behaviour gives 12 for 6 real attempts). The fallback
  without the Rust core is fixed the same way. (The brute-force *incident* counter was not affected: it already took the larger
  of the two counts.)

### Known limits
- The threshold counts failures **per address, not per person**. A shared office (NAT) address with several mistyped passwords,
  or automation with wrong credentials, can raise a false alarm; that is why the default is 10 and why internal addresses and
  key logins rank lower. There is no allow-list yet.
- The SSH **hygiene scan itself still needs the Rust core** (it parses keys with it), so hygiene alerts and the scheduled scan
  do nothing without it. Suspicious-login incidents do not need it. The Threats page list still comes from the core only.
- Scheduled scans read the `authorized_keys` files of all connected hosts every N hours (the parsed result is stored locally,
  as before). Set the interval to 0 to turn this off.
- Hygiene alerts are only as good as the baseline: a key added before the first scan is not "new".
- Neither alert type has been validated on a real fleet yet; they are covered by unit, differential and end-to-end tests
  against a simulated host.

## v3.4.0 — Import hosts from ~/.ssh/config

### Added
- **Import from `~/.ssh/config`.** A button on the Hosts page lists the hosts of that file, with address, user, port and key,
  and adds the ones you pick through the normal add-host path. It follows OpenSSH rules (the first value wins, `Host *`
  defaults, `!` negation, wildcards not listed as hosts) and **reports instead of importing silently** what it does not support:
  `Include`, `Match`, `ProxyCommand`, `%`-substitutions, missing keys. Hosts already added are not added twice.
  New route `GET /api/ssh-config` (authenticated). It reads a fixed path on the machine that runs the engine, only checks that
  key files exist and never opens them, and is size- and line-limited. 16 tests.
- **Polish and Chinese** translations of the SSH hygiene page and of the import dialog; two older strings that lacked
  RU/PL/ZH translations were added.

### Docs
- Roadmap, privacy, security notes, threat model (T13), architecture and README describe the import and its limits.

## v3.3.1 — Terminal stability fix and dependency updates

### Security
- **The engine could be stopped by one oversized or malformed frame on the terminal WebSocket (`/ws/term`).** The socket had no
  `error` handler, so Node treated the error as unhandled and exited, which stopped monitoring of every host. Reaching it
  needs an authenticated session (or local access in local mode), so the impact is a denial of service, not data access.
  It affects every earlier version. The terminal now lives in `server/terminal.js`, registers the handler before anything
  else, and closes the shell on any socket error. Found while checking the `ws` update; covered by `test/terminal.test.js`
  on real sockets (the test fails without the fix). Please upgrade.
  Advisory: [GHSA-9wg3-6q3h-7m9c](https://github.com/Altumptic/LemonSees/security/advisories/GHSA-9wg3-6q3h-7m9c) (medium, CVSS 6.5).
- A terminal shell that finished opening after the client had already gone is now closed instead of staying open on the host.

### Dependencies
- Runtime: `ws` 8.23, `mongodb` 7.9, `sql.js` 1.16, `lucide-react` 1.73.
- Build: `electron` 45.3, `vite` 8.3.8, `@tailwindcss/vite` 4.3, `@vitejs/plugin-react` 6.3, `d3-geo` 3.1.2.
- CI: `actions/download-artifact` 8, `actions/cache` 6, `sigstore/cosign-installer` 4.1.3, `github/codeql-action` 4.

### Changed
- `THIRD-PARTY-LICENSES.md` no longer lists versions, so a routine dependency bump (for example a Dependabot pull request)
  does not make the licence check fail. The file changes when a package is added or removed or a licence changes; the full
  texts shipped in releases still carry exact versions. A new package without a permissive licence still fails CI.

## v3.3.0 — SSH hygiene, project documentation, security triage

### Added
- **SSH hygiene across the fleet (beta).** One page (*Endpoints → SSH hygiene*) shows the effective `sshd` settings of every
  host, every key that can log in with its SHA-256 fingerprint, when each key was last used, and findings with the change
  to make: root login, password login, empty passwords, weak RSA and DSA keys, keys not on your expected list, one key
  under several accounts, stale keys. The change is shown, never applied. The scan is read-only; the raw `authorized_keys`
  text is not stored; exports mask key comments by default. Needs the Rust core. **Not yet validated on a real fleet.**
  Design, limits and API: `docs/features/ssh-hygiene.md`.
- Rust core: `ssh` module (parsers for `sshd -T`, config files and `authorized_keys`; fingerprints checked against
  `ssh-keygen`), two new WebAssembly operations, a randomized robustness test and two more fuzz targets (`ssh_keys`,
  `ssh_judge`) run in CI.
- New page translated to English and Russian; Polish and Chinese fall back to English until translated.
- **Legal and licences.** `NOTICE`; `THIRD-PARTY-LICENSES.md`, generated from `package-lock.json` and `cargo metadata`
  (`npm run legal`); release builds now ship the **full licence texts** (`THIRD-PARTY-LICENSES.txt`) inside the installers
  and the web bundle, together with `LICENSE` and `NOTICE`. CI fails on an out-of-date list and on any unknown or copyleft
  licence in the production dependencies. New: `docs/legal/PRIVACY.md` (what data is handled and where it can go) and
  `docs/legal/TRADEMARKS.md` (use of the names and logos).

### Changed
- Security contact: reports now go through **GitHub private vulnerability reporting**. The personal mailbox and messenger
  handle have been removed from `SECURITY.md` and `security.txt`.
- Documentation rewritten around a narrow promise (small Linux fleets, agentless, local-first) with an explicit beta
  status. New: documentation index (`docs/README.md`), development guide, release process, validation page (no results
  yet), testing guide for real-server runs, and the design of the next feature (`docs/features/ssh-hygiene.md`).
- Roadmap restructured into milestones with explicit statuses; "out of scope" is listed in full.
- `docs/ARCHITECTURE.md` rewritten: components, process model, request path, data stores, trust boundaries, failure
  modes, design decisions and extension points. The threat model gains three SSH-hygiene threats (forged output markers,
  report injection, a scan that changes a server). `CONTRIBUTING.md` states the contribution licence and dependency policy.

### Added
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, issue forms (bug report, feature request), pull request template, and
  issue chooser with links to Discussions and private security reporting.

### Security
- Tool names are checked against the allowlist with `Object.hasOwn`; prototype keys such as `constructor` are rejected.
- CEF syslog export escapes `|` in the signature name.
- The request-line parser of the HTTP database console is linear-time (no overlapping whitespace and wildcard matching).
- Mongo console filters and sort specifications refuse server-side JavaScript operators (`$where`, `$function`,
  `$accumulator`) at any depth.
- Regression tests for each fix in `test/hardening.test.js`.
- The first CI fuzz run found a panic in the **fuzz harness** for `ssh_keys` (splitting a string inside a multi-byte
  character), not in the core. The harness is fixed and the input is kept as a regression test.

## v3.2.1 — Windows installer fix

- The Windows NSIS installer (`LemonSees-<v>-setup.exe`) was missing from v3.2.0 because the build script listed only portable/zip targets; it is now built and published. No other changes in the product; v3.2.0 artifacts remain valid.
- Global per-IP API rate limit; GitHub secret scanning/push protection and Dependabot alerts enabled for the repository.

## v3.2.0 — Rust core, hardening, AI-first docs

### Added
- **Installers:** Windows NSIS installer (`-setup.exe`) next to the portable `.exe` and zip; Linux `.deb` next to AppImage and tar.gz. Release artifacts are checksummed, signed with Sigstore (keyless, Altumptic GitHub identity) and carry build-provenance attestations. They are **not** Authenticode/GPG-signed (no code-signing certificate yet), so Windows SmartScreen may warn — verify with `docs/security/VERIFY.md`.
- **macOS:** `.dmg` and `.zip` for Apple Silicon and Intel (unsigned and not notarized — open via right-click → Open, or verify checksums/Sigstore first).
- UI: suspicious logins and 48 h activity chart on Threats; `group_by` in rules.
- Fuzz targets (`core/fuzz`, cargo-fuzz) run in CI.
- **Rust → WebAssembly core** (`core/`) for the hot paths: SSH auth-log analysis (IPv4/IPv6, ISO/BSD/CLF timestamps, "success after brute force" suspects, hourly histogram), custom rules in a linear-time regex engine (no ReDoS; `group_by` ip/user; trailing windows by the server clock) and FIM diff with critical paths. Optional: without the `.wasm` the engine falls back to the previous paths. `LEMONSEES_CORE=off` disables it; `GET /api/info` reports backend, version and wasm sha256.
- Tamper-evident audit log (hash chain) and `GET /api/audit/verify`.
- `AGENTS.md`, `docs/ARCHITECTURE.md`, generated `docs/ai/REPO_MAP.md`, `docs/ROADMAP.md`, `docs/PERFORMANCE.md`; `npm run build:core | bench | docs:map`.
- CI: Rust job (fmt, clippy, tests, wasm, `cargo audit`), CodeQL.

### Security
- Argument injection: docker container names can no longer start with `-` (and `--` is used), tool targets cannot start with `-`, rule patterns use `grep -e`.
- `docker logs` container names and remote SQLite file paths can no longer be parsed as command options; oversized remote SQLite files are refused instead of being silently truncated. `GET /api/audit/verify` requires authentication.
- WebSocket `maxPayload` limits, concurrent terminal limit, explicit HTTP timeouts, SSH output size cap, `Cache-Control: no-store` for the API.
- FIM: an unreadable hash (`?`) is no longer reported as a modification.
- Independent audit status is unchanged: `AUDIT:NONE`.

### Honest note
Measured speed-up of auth parsing over a naive JS parser is modest (see `docs/PERFORMANCE.md`); the main gains are linear-time rules, caps and consistent semantics.

## v3.1.1 — Dependency refresh

### Security-relevant
- Self-signed HTTPS certificate generation moved to `server/tls.js` for `selfsigned` 5 (async API). The signature
  algorithm is now pinned to **SHA-256** explicitly (the library defaults to SHA-1) and covered by new tests.
- `undici` stays on the patched 6.x line: 8.x requires Node ≥ 22.19; Dependabot now ignores undici majors until the
  minimum Node version is raised. `engines.node` is declared as `>=22.12`.

- **Desktop SSH fix:** with Electron 45 the optional native crypto module of `ssh2` is no longer rebuilt; the hardened
  algorithm list is now intersected with what `ssh2` supports at runtime (AES-GCM is used when ChaCha20-Poly1305 is not
  available) instead of failing every connection. New test guards this.
- Desktop builds no longer compile optional native modules (`npmRebuild: false`, `cpu-features` / `sshcrypto` excluded).

### Dependencies
- Electron 45. Updated: React / React DOM, `@xterm/xterm` 6, `@xterm/addon-fit`, `lucide-react` 1.x, `ioredis` 6, `mongodb`, `pg`,
  `mysql2`, `ws`, `sql.js`, `selfsigned` 5, dev tooling; GitHub Actions (`checkout`, `download-artifact`,
  `attest-build-provenance`, `cosign-installer`). `npm audit`: 0 vulnerabilities.
- Datadog Synthetics workflow (manual) moved to action v4.1.1 with the renamed inputs and a clear error when secrets are missing.


## v3.1.0 — Privacy, integrations, agents · Altumptic PSB-B

### Security fixes (please upgrade)
- **Cross-site WebSocket / DNS rebinding (high):** a malicious web page open in the analyst's browser could connect to the
  local engine's WebSocket endpoints (incl. the SSH terminal). The engine now validates `Host` (loopback-only in local
  mode) and `Origin` on every API call and WebSocket upgrade. Affects ≤ 3.0.0.
- Dependency updates: `undici` 6.29.1, transitive `proxy-addr`, `body-parser`, `qs` — `npm audit` reports 0 vulnerabilities.

### Altumptic Product Security Baseline (PSB-B)
- Strict CSP (scripts by hash, no `unsafe-inline`/`eval`), COOP/CORP, Permissions-Policy; fonts served as files.
- Electron: sandboxed renderer, OS permissions limited to notifications + clipboard write, navigation lock.
- Geo-IP is now **opt-in** and HTTPS-only (`ipwho.is`), previously on by default over HTTP.
- Encrypted backups (scrypt + AES-256-GCM); data files 0600 / directory 0700; scheduled FIM; FIM no longer writes temp files.
- Outbound-connections inventory in the UI (no telemetry).
- Release artifacts: `SHA256SUMS`, Sigstore keyless signature, GitHub build provenance, CycloneDX SBOM.
- Security tests (`npm test`), CI audit gate, Dependabot. Docs: security notes, threat model, verify guide.

### Privacy & encryption
- Route SSH and all outbound requests through **Tor / SOCKS5 / HTTP CONNECT** proxies (global or per host), **bastion / jump hosts**.
- **Kill switch** (no direct fallback), **remote DNS** through the proxy, **egress IP check**.
- **Host-key pinning** (trust on first use, blocks changed keys), modern-only SSH algorithms.
- **Secrets encrypted at rest** (AES-256-GCM): SSH/DB/proxy passwords, passphrases, integration tokens; automatic migration of
  plaintext config. Key from OS keychain (Electron safeStorage), `LEMONSEES_MASTER_KEY`, or a 0600 key file.
- **HTTPS** for web mode (`LEMONSEES_TLS=self` or own certificate), HSTS.

### Integrations (optional)
- Outbound: Datadog (Events + Logs), Slack, Microsoft Teams, Telegram, HMAC-signed webhooks, Splunk HEC, Elastic/OpenSearch,
  Syslog CEF (UDP/TCP/TLS), PagerDuty — per-integration severity and event filters, test button, delivery status.
- Inbound: **Wazuh** manager API agents and indexer alerts; level 12+ alerts become incidents. New **Console → Wazuh** page.

### Detection & agents
- **Custom detection rules** (regex, threshold, window, MITRE technique, host scope) with templates and live test.
- **Optional LemonSees agent**: read-only POSIX sh, no root, pull or push mode with per-agent token; deploy/sync/remove UI.

### Analytics & UX
- Sankey incident flow, response SLA gauge, handling funnel, activity calendar, treemaps (threat countries, Wazuh rules).
- Customisable overview widgets; host tags; demo data for every new module; English translations.

## v3.0.0 — LemonSees by Altumptic

### Brand & design
- New identity: **LemonSees by Altumptic**, new lemon-eye logo, icons regenerated for all platforms.
- Anthropic-inspired design system: warm **Ivory** (default) and **Graphite** themes, Source Serif 4 display type,
  DM Sans UI, JetBrains Mono for data — all self-hosted (no network fonts).
- Comfortable UI scale by default (110 %) with presets up to 140 %.

### Product
- **Functional top bar**: clickable breadcrumbs with menus, global host switcher, alerts inbox, quick create, live status,
  theme toggle, app menu (language, demo, shortcuts, about).
- **Command palette** (Ctrl K) and `g`-shortcuts; shortcuts reference (`?`).
- **SOC analytics** page: alert volume by severity, MTTA/MTTR, activity heatmap, affected hosts, analyst workload.
- **MITRE ATT&CK** matrix with automatic technique mapping and drill-down.
- **File integrity monitoring (FIM)** over SSH with baselines; drift auto-creates incidents.
- Charts everywhere: overview, incidents, compliance by framework, vulnerabilities radar, hardening radar,
  connections, persistence, containers, endpoint trends, audit activity; dotted world attack map.
- **Demo mode** with realistic data (localised).

### Settings that actually work
- Auto-refresh for scan pages, desktop notifications for new critical incidents, 24-hour clock, sidebar default.
- SOC engine: threat-sweep interval, audit retention, downtime notifications, auto-incidents.
- Backup export / settings import; About section with security contacts.

### Platforms & security
- **Web mode** with token authentication (`LEMONSEES_TOKEN`), refuses to bind publicly without a token; security headers.
- **Portable Windows `.exe`** (+ zip) and **Linux AppImage / tar.gz**; portable data folder next to the executable.
- Dockerfile, CI and tagged release workflow.
- `/.well-known/security.txt` and `SECURITY.md` with Altumptic PGP key.

### Performance
- Lazy-loaded pages and demo engine, idle prefetch, vendor chunk splitting, de-duplicated live state updates.
