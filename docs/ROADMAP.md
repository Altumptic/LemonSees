# Roadmap

Glinko is in **beta**. This roadmap says what is shipped, what is next, and what we deliberately will not build.
Dates are intentions, not promises. Each item has a status:

- **Shipped** — in a released version.
- **Next** — accepted, scheduled, design agreed.
- **Planned** — accepted, not yet scheduled.
- **Considering** — needs more evidence or user demand.
- **Out of scope** — conflicts with the product principles.

Principles: agentless first, local-first, no telemetry, calm UI, privacy by default, claims only when measured.

## Milestones

| Milestone | Goal | Status |
|---|---|---|
| **M1 · Trustworthy core** | Analysis engine tested on synthetic data, fuzzed, fallback paths | Shipped |
| **M2 · Real-world validation** | Run on real Linux servers from ≥5 distributions; publish redacted results | **In progress**: CI validates Windows, macOS, BSD and ten Linux images, eight of them with real attacks over SSH; production servers still missing |
| **M3 · Fleet hygiene** | SSH hygiene across the fleet: [design and status](features/ssh-hygiene.md) | **Shipped** in v3.3.0 (beta), follow-ups in v3.9.0 |
| **M4 · Easy to adopt** | Host import from `~/.ssh/config`, command line, rule files, package managers | **Shipped** in v3.9.0; registries that need an account are open |
| **M5 · Independent trust** | External security review; signed Windows and macOS builds | Considering |

## Shipped (v3.2 to v3.8)

- **Windows, macOS and BSD hosts** (v3.8, first stable in v3.9), host health alerts, 90 days of metric history, all data files encrypted and written atomically, full backup.
- **Strata 1.1** self-assessment, headless check, Docker Compose with a Tor onion-service sidecar (v3.8).
- **Standards and regulations** (v3.7): CRA, GDPR, NIS2, ISO/IEC 27001 and WCAG pages with evidence and gaps ([compliance/](compliance/README.md)); erase all data; manual update check; retention for closed incidents; support e-mail.
- **Altumptic brand design and accessibility** (v3.7): brand palette and typefaces; no WCAG 2.2 A/AA violation found by axe-core on 36 pages in both themes; Polish translation complete.
- **Encryption at rest, strict CSP, SSH hygiene without the core** (v3.6): see the changelog. First real-host validation (Kali, OpenSSH 10.3).

- **Rust → WebAssembly core** for the hot paths: SSH auth-log analysis (IPv4 and IPv6, three timestamp formats,
  suspicious logins, hourly histogram), linear-time rules with `group_by`, FIM diff with critical paths.
- **Fallback** to the previous code paths when the core is unavailable (`GLINKO_CORE=off`).
- **Suspicious logins** and **48-hour activity chart** on the Threats page.
- **Hardening:** argument-injection fixes, WebSocket payload limits, terminal limit, HTTP timeouts, SSH output cap,
  `no-store` API responses, global per-IP API limit, hash-chained audit log with a verification endpoint.
- **Suspicious-login incidents** (v3.5): a success after a run of failures from the same address raises an incident and a notification. Threshold in Settings (default 10); severity by address and method; no repeat for 24 hours.
- **Import from `~/.ssh/config`** (v3.4): a button on the Hosts page lists the hosts of the file on the machine that runs Glinko, with user, port, address and key, and adds the ones you choose. Read-only; key contents are never opened.
- **Polish and Chinese** translations of the SSH hygiene page and the import dialog.
- **SSH hygiene** for the whole fleet (beta): effective sshd settings, key inventory with fingerprints, last use, expected keys, export. See [features/ssh-hygiene.md](features/ssh-hygiene.md).
- **Fuzz targets** for the parsers (`core/fuzz`) and randomized robustness tests, both run in CI.
- **Installers:** Windows installer, portable build and zip; Linux AppImage, `.deb` and tarball; macOS `.dmg`
  for Apple Silicon and Intel; web tarball. Every release has checksums, a Sigstore signature, build provenance and an SBOM.
- **CI:** Rust formatting, clippy, tests, wasm build and `cargo audit`; Node tests; CodeQL; a drift check for the
  generated repository map.

## Shipped in v3.10

- **Three themes** (Glass, Calm, Editorial) and an economy mode for slow computers.
- **Operator privacy** (v3.10.1): a restored backup keeps the route of this computer, `.onion` names are never looked up directly, and the
  computer's name, local user and operating system are not sent to SIEMs and databases ([security/TOR.md](security/TOR.md)).

## Shipped in v3.9

- **Operator anonymity:** no connection before the proxy settings are read, *Only through a proxy*, and a check through the real Tor
  network in CI that counts every packet around it ([security/TOR.md](security/TOR.md)).
- **Host keys** checked against the analyst's `known_hosts`; an incident for every change.
- **36 Linux posture checks** (24 before) and a [comparison lab](COMPARISON.md) with Lynis, AIDE and fail2ban.

- **SSH hygiene follow-ups:** expected keys from a file; `Match` per account; custom `AuthorizedKeysFile`, `AuthorizedKeysCommand`
  and certificate authorities; changes between scans ([details](features/ssh-hygiene.md)).
- **Host import follow-ups:** offered on the first start; `Include`, `Match`, and `ProxyJump` as a bastion host.
- **Command line** `lemonsees` with status, hosts, incidents, check, rules and audit.
- **Rules as files** (YAML), three built-in sets (web servers, `sudo`, auditd) and a documented subset of Sigma
  ([details](features/rules.md)).
- **Packages:** Docker image on GitHub Container Registry; Homebrew cask, AUR build file, Scoop and winget manifests in this repository.
- **Trust in the build:** reproducible analysis core with its hash in each release, GitHub Actions pinned by commit, no dependency
  install scripts, Electron fuses.
- **Validation on eight distributions** over SSH with real failed logins ([VALIDATION.md](VALIDATION.md)).
- **Integrations** with ntfy and Matrix, and a complete Wazuh reader; **privacy mode** for screenshots; separate Tor circuits and a
  strict Tor setup; guides for [web deployment](deploy/WEB.md) and [installation](INSTALL.md).
- **A stated support period:** security fixes for at least five years, until December 2031 ([SECURITY.md](../SECURITY.md#supported-versions)).
- **German and French** for the whole interface, Polish completed; Discussions and starter labels on GitHub.

## Next (M2): validation on production servers

CI now covers new servers of eight distributions. What only real use can show is still open:

- Run Glinko against production servers with months of logs, log rotation and unusual setups, and compare the numbers.
- Publish redacted results in [VALIDATION.md](VALIDATION.md). See [TESTING.md](TESTING.md) for how to take part.

## Open: needs a person, an account or money

These cannot be finished with code. Each names what is missing; [OPEN-ITEMS.md](OPEN-ITEMS.md) says what to do.

- **Independent security review** of the engine and the SSH path: an outside reviewer. Until then the status stays `AUDIT:NONE`.
- **Code signing** for Windows and notarization for macOS: certificates.
- **winget:** version 3.10.1 is submitted to Microsoft's repository ([microsoft/winget-pkgs#517126](https://github.com/microsoft/winget-pkgs/pull/517126)) and waits for Microsoft's validation and review; it cannot be installed with `winget` until then. SmartScreen asks about the unsigned installer when it is installed from a local manifest; whether Microsoft's review accepts it is not known.
- **Accessibility review with a screen reader**: a person who uses one.
- **Opening the Docker image to everyone:** each release publishes it, but an owner has to make the package public on GitHub.
- **Docker Hub, the AUR and the official Homebrew repository:** accounts; Homebrew also requires a notarized application.
- **Review of the German and French texts** by native speakers: the translation is complete, but no native speaker has checked it.

## Considering

- **Streaming analysis** (no transfer of the filtered log text). Only lines about logins are transferred today, with a size limit;
  we will look at this again when a real host shows that it is too slow.

## Considered and declined

- **Incremental file-integrity baselines** that skip files whose modification time did not change. An attacker can set that time back,
  so the check would miss exactly what it is for. Every scan computes the full hash.

## Out of scope

These conflict with the product principles. We will decline them, however popular:

- Cloud accounts, SaaS backends, or any service that stores analyst data for us.
- Telemetry or analytics of any kind, opt-in or not.
- Mandatory agents on monitored servers.
- Active exploitation, attack features, or offensive tooling.
- Automatic remediation that changes servers without the analyst's explicit action.
- Claims of Wazuh parity, certification, or performance we have not measured.
