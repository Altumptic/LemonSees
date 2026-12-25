# Site kit: Glinko (state of 2026-12-25)

Facts for altumptic.com, taken from this repository. Each line can be checked against the file it names. Before you publish,
check that 3.10.1 is on the releases page.

## Status line

- **New in 3.10.1:** a restored backup keeps your proxy, `.onion` names are never looked up directly, and your computer's name is no longer
  sent to SIEMs. Source: `CHANGELOG.md`, section *v3.10.1*.
- **New in 3.10.0:** three themes (Glass, Calm, Editorial) and an economy mode. Source: `CHANGELOG.md`, sections *v3.10.0* and *v3.10.0-rc.1*.
- **Stable once released:** 3.10.1 (check [the latest release](https://github.com/Altumptic/Glinko/releases/latest) first; before it: 3.7.0, Linux hosts only): Windows, macOS,
  FreeBSD and OpenBSD hosts, new interface, new name. Beta, `AUDIT:NONE`. Source: [CHANGELOG.md](../../CHANGELOG.md).
- **New in 3.9.1 since the last candidate:** no direct connection before the proxy settings are read, *Only through a proxy*,
  host key check against `known_hosts`, an incident for every host key change, twelve more Linux checks (36 in total),
  comparison lab, two guides. Source: `CHANGELOG.md`, section *v3.9.1*.
- Validation: two real hosts by hand (Kali Linux, Windows 11) and CI on Windows Server, macOS, FreeBSD, OpenBSD, Ubuntu and
  eight more distributions in containers with real failed logins. Not yet a production fleet. Source:
  [VALIDATION.md](../VALIDATION.md). The product page says "one real host"; the repository says two.

## One sentence

Glinko watches 3 to 30 servers over the SSH login you already use: failed logins, file changes, hardening mistakes and SSH
keys, with nothing installed on the servers and nothing sent to Altumptic.

## Feature list (product page)

1. **Nothing on the servers.** Read-only commands over SSH; optional read-only shell agent. Measured: 0 packages, 0 files left
   on the server in the lab ([COMPARISON.md](../COMPARISON.md) §1.4).
2. **Logins.** Failed logins per address and account, counted as attempts, not log lines; a login after a run of failures
   opens an incident. Exact counts in the lab: 12, 5 and 6 of 12, 5 and 6.
3. **File integrity.** SHA-256, size, mode and owner of the critical files of each system plus up to 50 of your own paths;
   new files in `sudoers.d`, cron and systemd directories; every 5 minutes by default. Time-stamp-only changes are not noise.
4. **Posture.** 36 Linux checks mapped to CIS sections (SSH algorithms, logging, permissions of account files and host
   keys, plaintext services, firewall, updates, UID 0, MAC, kernel settings…), plus Windows, macOS and BSD checks. Unknown is
   never shown as passed.
5. **SSH hygiene.** Effective sshd settings and every key that can log in, with fingerprint and last use, across the fleet.
6. **Host key protection.** First key checked against your `known_hosts` or a fingerprint you paste; a changed key is blocked
   and always opens an incident.
7. **Incidents, MITRE ATT&CK, rules.** Incident register with timeline, YAML rules and a Sigma subset, playbooks.
8. **Your address stays hidden.** Tor, SOCKS5, HTTP proxy or bastion, with a kill switch. Measured in the lab: through a
   SOCKS5 proxy the server saw 0 connections from the operator's address, and with the proxy stopped Glinko refused to
   connect instead of going direct ([COMPARISON.md](../COMPARISON.md) §1.5).
9. **Encrypted and local.** AES-256-GCM at rest, key in the OS keychain, hash-chained audit log, no telemetry.
10. **Integrations.** Slack, Teams, Telegram, ntfy, Matrix, webhooks, Splunk, Elastic, Syslog CEF, PagerDuty, Datadog; reads
    Wazuh agents and alerts.

Do not claim: real-time file monitoring, blocking attackers, Wazuh parity, certification, scale beyond 30 servers.

## Comparison box (from the lab, 2026-12-23)

| | Glinko | Lynis | AIDE | fail2ban |
|---|---|---|---|---|
| Installed on the server | nothing | 1 package | 2 packages | 19 packages, 52.8 MiB |
| Planted hardening mistakes found (of 8) | 8 | 5 | — | — |
| Real file changes found (of 3) | 3 | — | 3 | — |
| Failed logins counted exactly | yes | — | — | counts log lines (10 for 5 attempts) |
| Login after failures reported | yes | — | — | no |
| Operator address hidden from the server (proxy, kill switch) | yes, 0 direct connections | — | — | — |

Required caption: "One Ubuntu 24.04 server in Docker, designed by the Glinko team; Lynis runs 237 tests, Glinko 36. Method and
raw data: github.com/Altumptic/Glinko/blob/main/docs/COMPARISON.md".

## Guides and research

- **Quick start / SSH setup page:** align with [FIRST-SERVER.md](../FIRST-SERVER.md): three access levels and what each cannot see; the
  account commands; paste the fingerprint into *Route & privacy → Expected server key fingerprint*. Replace `LEMONSEES_TOKEN`
  with `GLINKO_TOKEN` (the old name still works).
- **Research page:** [COMPARISON.md](../COMPARISON.md) is the research note (method, results, limits, sourced feature table).
  The older "agentless architecture" note can link to it.
- **Verify page:** unchanged ([security/VERIFY.md](../security/VERIFY.md)).

## Screenshots

Rendered from the demo on 2026-12-23 with `npx electron scripts/render.cjs shots`, 2880×1800 PNG, in
[`.github/assets/screens/`](../../.github/assets/screens/). Demo data only (documentation IP ranges).

| File | Caption |
|---|---|
| `overview.png` | Security overview: events, break-in attempts, incidents, servers online |
| `overview-calm.png`, `overview-editorial.png` | The same in the Calm and Editorial themes |
| `threats.png` | Attacks and threats: sources, targeted accounts, suspicious logins |
| `incidents.png` | Incident register |
| `fim.png` | File integrity |
| `hygiene.png` | SSH hygiene across the fleet |
| `posture-windows.png` | Posture checks on a Windows host |
| `compliance.png` | Compliance evidence |
| `privacy.png` | Routes, kill switch and pinned host keys |
| `metrics.png` | Metric history |
| `overview-de.png`, `rules-fr.png` | German and French interface |
