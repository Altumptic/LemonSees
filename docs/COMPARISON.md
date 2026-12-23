# Glinko compared with Lynis, AIDE, fail2ban, Wazuh and OpenSCAP

This page has two parts. The first is a **lab run** anyone can repeat: one Linux server with known problems, and each tool
scored against them. The second is a **feature comparison** built from the other projects' own documentation. Where a
number comes from our lab it says so; where a statement comes from another project's documentation it links to it.

Glinko is not a replacement for any of these tools. It answers one question for small fleets (3 to 30 servers): *what is
wrong on my servers, without installing anything on them?*

## 1. Lab run (2026-12-23)

**Reproduce:** `GLINKO_LAB=1 node bench/compare/lab.mjs` (needs Docker). Raw results:
[`bench/compare/results/2026-12-23.json`](../bench/compare/results/2026-12-23.json), and the full Lynis report
[`2026-12-23-lynis-report.dat`](../bench/compare/results/2026-12-23-lynis-report.dat).

| | |
|---|---|
| Target | Docker container, Ubuntu 24.04.5 LTS, OpenSSH 9.6p1, rsyslog |
| Glinko | 3.9.0-rc.4 plus pull requests #92 and #93 (commit `cdbbddf`), engine on the same machine, connecting over SSH |
| Lynis | 3.0.9 (Ubuntu package), `lynis audit system --quick` |
| AIDE | 0.18.6 (Ubuntu package), configuration limited to the same files Glinko watches |
| fail2ban | 1.0.2 (Ubuntu package), `fail2ban-regex` with the stock `sshd` filter |

**Read this before the numbers.** The lab is small and was designed by the Glinko team. Two of the eight hardening
problems (weak MAC, `/etc/shadow` permissions) are covered by checks added in pull request #93, written in the same week.
Lynis ran 237 tests; Glinko has 31 Linux checks, so Lynis looks at far more of the system (kernel, packages, malware
scanners, PAM, accounting and so on). One run on one container is not a statistical result. Times are from a shared cloud
machine and are only useful as orders of magnitude.

### 1.1 Failed SSH logins

Three attackers on a private Docker network, each with a known number of failed password logins. The third logs in with the
right password after six failures.

| Attacker | Truth | Glinko | fail2ban-regex (matched lines) |
|---|---|---|---|
| password guessing on one account | 12 | **12** | 12 |
| five accounts that do not exist | 5 | **5** | 10 |
| six failures, then the right password | 6, then success | **6**, and the success is reported as a suspicious login | 6; the success is not reported |

fail2ban counts log *lines* that match its filter, and sshd writes two lines for a login attempt on an account that does not
exist (`Invalid user …` and `Failed password for invalid user …`), so it saw 10. That is fine for its job (ban after N
matches); it is not an attempt count. fail2ban's job is to **block** the address, which Glinko does not do: Glinko only
detects and reports. The lab lowers Glinko's "success after failures" threshold from its default of 10 to 5 for this test.

### 1.2 File integrity

Glinko and AIDE both took a baseline, then three files were changed and one file only had its time stamp changed.

| Change | Glinko | AIDE |
|---|---|---|
| `/etc/ssh/sshd_config` content changed | modified | reported |
| key appended to `/root/.ssh/authorized_keys` | modified | reported |
| new file `/etc/sudoers.d/90-lab` | added | reported |
| `/etc/hosts`: time stamp only, same content | not reported (content hash unchanged) | reported (the `R` rule includes the modification time) |

Both found every real change. They differ on the time-stamp-only change by design: AIDE's default rules compare metadata,
Glinko compares the SHA-256 of the content plus size, mode and owner. Neither is wrong; AIDE's way catches more, and makes
more noise after package updates or backups that touch time stamps.

### 1.3 Hardening mistakes

Eight mistakes were put into the target before the run.

| # | Mistake | Glinko | Lynis |
|---|---|---|---|
| H1 | `X11Forwarding yes` | found | found (SSH-7408) |
| H2 | `MaxAuthTries 10` | found | found (SSH-7408) |
| H3 | `PermitUserEnvironment yes` | found | found (SSH-7408) |
| H4 | weak MAC `hmac-md5` offered by sshd | found | not reported |
| H5 | second account with UID 0 | found | found (AUTH-9204, warning) |
| H6 | `/etc/shadow` mode 644 | found | not reported |
| H7 | world-writable file in `/etc` | found | found (FILE-7524) |
| H8 | `PasswordAuthentication yes` | found | not reported |

Totals on this host: Glinko 15 findings from 31 checks, score 46 of 100. Lynis 4 warnings and 51 suggestions from 237 tests,
hardening index 60.

### 1.4 What each tool costs the monitored server

| | Glinko | Lynis | AIDE | fail2ban |
|---|---|---|---|---|
| Must be installed on the server | nothing (uses sshd) | 1 package, 1.9 MiB | 2 packages, 0.6 MiB | 19 packages, 52.8 MiB (Python) |
| CPU time on the server for one run | posture 167 ms, FIM 187 ms, logins 58 ms | 29.9 s | 88 ms (check) | 222 ms (`fail2ban-regex`) |
| Wall time of one run | 123 ms (posture) | 36.0 s | 108 ms | 249 ms |
| Files left on the server | none | report and log in `/var/log`, apt lock touched | its database in `/var/lib/aide` | none for `fail2ban-regex`; the service keeps a state database |
| Background cost | metric poll every 5 s: 461 ms CPU per minute on the server | none (run on demand or from cron) | none (cron) | resident daemon |

"Files left" was measured with `find / -newer` inside the container around each run, ignoring the login logs that any SSH
login updates. Package numbers come from installing each tool into a clean `ubuntu:24.04` container with
`--no-install-recommends`. CPU time is the container's own cgroup counter, so it includes everything that ran inside it.

### 1.5 Operator anonymity

A second engine was started with `GLINKO_SOCKS5` pointing at a SOCKS5 server (Dante) on the lab network, which is the
documented Tor setting: SSH and outbound HTTP go through the proxy and the kill switch is locked on. The server was added
after the engine started. A restart with servers already saved did leak in 3.9.0-rc.4 and earlier: the first connection to each
server went direct. That is fixed in 3.9.0-rc.5, and `test/tor-privacy.test.js` starts the real engine to check it.

| | Result |
|---|---|
| Logins the server saw while Glinko scanned it | 1 from the proxy's address, **0 from the engine's own address** |
| Posture scan through the proxy | worked (16 findings; it ran after the file changes of §1.2) |
| Proxy stopped, scan requested | refused: "proxy does not answer — kill switch blocks the direct connection" |
| Connections from the engine's own address after the proxy stopped (including reconnects for 8 seconds) | **0** |

With Tor in place of the lab proxy the server sees a Tor exit or your onion route instead; see
[security/TOR.md](security/TOR.md). The same guarantees are covered by unit tests in `test/tor-privacy.test.js` and
`test/security.test.js` (no direct fallback for SSH, HTTP or syslog; host names resolved by the proxy).

### 1.6 What the lab says, in one paragraph

On this server Glinko counted failed logins exactly, flagged the login after a run of failures, found every real file change
without the time-stamp noise, and found all eight planted hardening mistakes, while installing nothing and writing nothing on
the server. Lynis looks at many more areas than Glinko and found five of the eight; AIDE matched Glinko on file changes;
fail2ban counts matching lines and blocks attackers, which Glinko does not do.

## 2. Feature comparison

Status of the other projects as their documentation describes it on 2026-12-23. "Glinko" columns describe 3.9.0-rc.4 with
#92 and #93.

| | Glinko | Wazuh | Lynis | OpenSCAP (`oscap-ssh`) | AIDE | fail2ban / CrowdSec |
|---|---|---|---|---|---|---|
| Runs without anything installed on the server | **yes** | no: agent on each endpoint. Agentless mode existed in 4.x and is removed in 5.0 ([docs](https://documentation.wazuh.com/current/user-manual/capabilities/agentless-monitoring/how-it-works.html)) | runs on the server (package or copied directory) | no: `oscap` must be installed on the server; content is copied there and results back ([man page](https://man.archlinux.org/man/oscap-ssh.8.en)) | runs on the server | daemon on the server |
| Failed-login analysis and "success after failures" | yes | yes (rules) | no | no | no | counts failures to ban; no success alert |
| Blocks attackers | no (detect and report) | yes (active response) | no | no | no | **yes** |
| File integrity | SHA-256 sweep over SSH, default every 5 minutes | real time (inotify, who-data) | no | no | **yes**, rich metadata rules | no |
| Hardening checks | 31 on Linux, mapped to CIS sections; Windows, macOS, BSD checks too | SCA policies (CIS) | **hundreds of tests** | **full SCAP content** (CIS, STIG, PCI-DSS profiles) | no | no |
| Fleet view, incidents, MITRE mapping | yes, one local program | yes, manager, indexer and dashboard | no (Enterprise version adds a central view) | no (reports per host) | no | CrowdSec console (online service) |
| Hides the operator's address from the servers | **yes**: Tor, SOCKS5, HTTP proxy or bastion per host, kill switch, names resolved by the proxy (lab §1.5) | the agent connects out to your manager | runs on the server | through your ssh client's own proxy settings | runs on the server | runs on the server |
| SSH host key verification | pinned, checked against `known_hosts` on first contact (#92) | not applicable (agent) | not applicable | uses your ssh client | — | — |
| Data leaves the analyst machine | never by default; Tor / SOCKS5 / bastion routes | to the Wazuh manager you run | no | no | no | CrowdSec can send signals to its central service (a setting) |
| Typical deployment | one process: web, desktop app, Docker | several services | one script | one command | one binary + cron | one daemon |

## 3. Where Glinko is behind, and what we do about it

- **Depth of hardening checks.** Lynis and OpenSCAP check far more. Glinko adds checks only when the result can be read
  without writing on the server and without a false "ok"; #93 added seven. Next candidates, in order: PAM password quality,
  `/etc/cron*` permissions, core dumps for SUID programs, `/tmp` mount options.
- **Real-time file integrity.** Glinko sweeps on a schedule; an attacker who changes a file and restores it between sweeps is
  not seen. Wazuh's agent sees it as it happens. This is the cost of having nothing on the server.
- **Blocking.** Glinko will not block or change servers on its own ([product principles](ROADMAP.md#out-of-scope)). Use
  fail2ban or CrowdSec for that, next to Glinko.
- **Scale and production validation.** Glinko is designed and tested for 3 to 30 servers and has not run on a production
  fleet yet ([VALIDATION.md](VALIDATION.md)).
- **Independent audit.** None yet (`AUDIT:NONE`).
