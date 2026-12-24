# Validation on real servers

This page records how Glinko behaves on real systems. It is the evidence behind the claims in the README.

**Status:** two real hosts run by hand (Kali Linux, Windows 11) and, in CI, throw-away machines with Windows Server 2022
and 2025, macOS, Ubuntu, FreeBSD and OpenBSD, plus nine more Linux distributions and busybox in containers. **No production fleet yet.**

## Automatic validation in CI

[`scripts/validate-host.mjs`](../scripts/validate-host.mjs) runs the real collectors on each system and compares the
answers with an independent source (Node's `os` module or the container's own tools, its own hash of a file, a file it changes on purpose): memory, processors, uptime,
disks, the checks, processes, autostart, connections, file integrity, login log, log tail, custom rule, hygiene scan and
database search. It runs on every pull request.

| System | Where | What it found the first time (all fixed) |
|---|---|---|
| Windows Server 2022, 2025 | GitHub runner | File hashing failed when PowerShell 7 modules were on the path; the database search ran out of time |
| Windows 11 Home | a real computer | Built-in PowerShell aliases hid two helper functions |
| macOS (Apple silicon) | GitHub runner | Wrong uptime |
| FreeBSD | virtual machine | Wrong uptime; kernel idle threads listed as busy processes |
| OpenBSD | virtual machine | Memory shown as 0 |
| Ubuntu | GitHub runner | nothing |
| Debian 12 and 13, Ubuntu 24.04, Rocky 9, Fedora, Alpine, Arch, openSUSE Leap 15.6, Amazon Linux 2023, busybox | containers | No system name on busybox |

## Over real SSH in CI

[`scripts/validate-ssh.mjs`](../scripts/validate-ssh.mjs) runs the whole engine against a real `sshd` on Ubuntu, Windows
Server 2025 and macOS, on every pull request. It connects with a key, runs every scan, changes a file, makes six failed
logins and then a successful one, connects with ordinary accounts (on Ubuntu also with zsh, fish and csh as the login shell), types a command in the terminal, and replaces a
server key. It expects exactly six failures, exactly one incident, and no password sent to the server with the wrong key.

| System | What it found the first time (all fixed) |
|---|---|
| Ubuntu | nothing |
| macOS | **No login was ever counted**: `sshd` logs at Info level, which `log show` omits without `--info`; the autostart scan failed for an account with zsh |
| Windows Server 2025 | No metrics at all for an ordinary account, because WMI is closed to it over SSH; parallel commands sometimes stalled until the time limit |

Limits: the client and the server are the same machine, so the address is `127.0.0.1`; RDP and SMB logins are not made.
macOS keeps Info messages only for a limited time, so older logins there can be missing.

## Real attacks on eight Linux distributions

[`scripts/validate-distros.mjs`](../scripts/validate-distros.mjs) starts each distribution as a container with its own init system, its
own `sshd` and its own log, connects to it over the network and makes 12 wrong logins for two accounts, then a right one. On every
pull request it checks that:

- Glinko counts exactly 12 failures, with the right number per account, and the system's own log has the same 12;
- the login after the failures is marked as suspicious;
- the SSH hygiene scan gives the effective settings, finds a `Match` block that allows a password for one account, reads a key from a
  custom `AuthorizedKeysFile` (same fingerprint as `ssh-keygen`), lists the certificate authority and knows when the key was used;
- all scans answer and a changed file is reported.

| System | What it found the first time |
|---|---|
| Alpine | **Login attacks were not seen**: its syslog writes to `/var/log/messages`, which was not read; keys always looked unused, because its `zcat` refuses a log that is not compressed. Both fixed |
| Debian 12 and 13, Ubuntu 24.04, Rocky 9, Fedora, Arch, openSUSE Leap 15.6 | nothing |

On Debian 13, Rocky 9, Fedora, Alpine and Arch the newer OpenSSH refuses an address after a few failures, before the next attempt is
logged. Such attempts are in no log, so they cannot be counted. The test turns this off to be able to count; Glinko and the system's log
also agreed while it was on.

**Time to the first useful screen.** The first metrics arrived 0.8 to 0.9 seconds after a host was added (over a local network). The desktop program
has its engine ready 1 to 3.5 seconds after the first start, the portable Windows version after about 7 seconds (CI machines).

Limits: a container shares the kernel of the CI machine, the attack is small and lasts seconds, and the servers are new. Months of
logs, log rotation and unusual setups are still covered only by tests.

## The lab on one computer

[`scripts/lab.mjs`](../scripts/lab.mjs) starts three Ubuntu servers and an attacker in Docker; the [guide](GUIDE.md) uses it. It was
run through the web interface on 22 December 2026 with everything at its default. It made 17 wrong logins and one right one, changed one
file and added one key. Glinko showed 17 attempts and exactly three incidents, one for each. The run also found faults that the
automatic tests had missed, all fixed:

- the whole page went white after the first attack while geo-IP was off, which is the default;
- one changed file was reported as eight, because files that never existed on that server were listed too;
- a file that the account may not see was called missing instead of unknown;
- incidents were written in Ukrainian for someone using the program in English.

## Installing the desktop builds

[`installers.yml`](../.github/workflows/installers.yml) installs every package on a clean Windows Server 2025, Ubuntu
24.04 and macOS (Intel and Apple silicon), checks the window, the engine and the Rust core, restarts it, checks that the data is
still there and encrypted, and removes it. A release is published only if this passes.

## What CI does not prove

What the first table does **not** prove: containers have no init system, no login log and no `sshd`, so on those distributions only
metrics, files, processes and the checks that need no service were exercised. The runs in the first
table execute the scripts locally. The distributions were later covered over SSH, as described above. Attack detection on BSD is tested with recorded log lines, not with a real attack.

## Method

For each host:

1. Record the environment: distribution, kernel, OpenSSH version (`ssh -V`), where SSH logs live
   (journald, `auth.log`, `secure`), and timezone.
2. Count events in the raw logs for a fixed window (for example, the last 48 hours): failed logins, invalid users,
   successful logins, and PAM failures.
3. Count the same events in Glinko for the same window.
4. Compare. Differences are issues. A difference is either a parsing bug, a window or timezone bug, or an intentional
   rule. Write down which.
5. Check file-integrity results for the critical paths listed in the README: is each change real?

Counts are compared exactly where the log is complete. Where the log rotated during the window, say so.

## Protocol for the alerts (about 30 minutes, one server you own)

Use a test server or a VM you control, a second machine to log in from, and a read-only SSH account for Glinko.
Every step below is something **you** do on your own server; Glinko itself only reads.

**A. Suspicious login** (success after many failures from one address)

1. In *Settings → SOC* set *Suspicious login threshold* to 5 and leave *Automatic incidents* on.
2. From the second machine, fail the password 6 times for an account (`ssh wrong@server`, wrong password), then log in
   successfully with the right password.
3. Within one sweep (default 5 minutes) one incident titled *Підозрілий вхід на <host>* (suspicious login) appears, severity **critical** for a
   public address with a password, **medium** for an internal one. Exactly one, not two (on Debian/Ubuntu journald and
   `auth.log` both hold the event; it must be counted once).
4. Put the second machine's address on the allow-list (*Settings → SOC*), repeat step 2 with another account: no new incident.
5. Repeat step 2 with `GLINKO_CORE=off` set for the engine: the same incident appears (JavaScript path).

**B. SSH hygiene change**

1. *Endpoints → SSH hygiene → Scan fleet* once: this is the baseline, nothing is raised.
2. On the server, append a new public key to an account's `~/.ssh/authorized_keys`.
3. Scan again: one incident *Новий SSH-ключ на <host>* (new SSH key), severity **medium** (or **high** for `root`, a weak key, or a key
   missing from your expected list). Scan a third time: no duplicate.
4. Set `PasswordAuthentication yes` in `sshd_config`, reload sshd, scan: one incident *Погіршення налаштувань SSH на <host>* (settings got worse), **high**.
   Undo the change afterwards.
5. Repeat step 3 with `GLINKO_CORE=off`: same results.

**C. Data at rest**

1. Open the config directory (see SECURITY-NOTES). `incidents.json`, `audit.jsonl`, `fim-baseline.json` and
   `ssh-hygiene.json` start with `LSENC2:`; no host name, IP or key fingerprint is readable in them.
2. `curl http://127.0.0.1:5199/api/audit/verify` (add the session cookie in web mode) returns `"ok": true`.

Record each result in the table below, including "passed". A failed step is an issue: open it with the step letter and
number, distribution, OpenSSH version and what you saw (no raw logs, no real addresses).

## Results

| Date | Distribution and version | OpenSSH | Log source | Window | Events in logs | Events in Glinko | Difference and cause |
|---|---|---|---|---|---|---|---|
| 2026-12-02 | Kali Rolling 2026.2 (WSL2, systemd 260) | 10.3p1 | journald only (no `auth.log`) | 3 h | 12 failed passwords from one address (6 + 6, each also logged by PAM), 2 accepted passwords, key logins | **before the fix: 0 events**; after: 6 then 12 failed, 2 suspicious logins | Bug: OpenSSH 9.8+ logs from `sshd-session`, Glinko queried `_COMM=sshd` only. Fixed in 3.6.0-rc.1 |

### Protocol run, 2026-12-02 (Kali, OpenSSH 10.3, scanning account without sudo)

| Step | Result |
|---|---|
| Fingerprint of the scanning key | identical to `ssh-keygen -lf` |
| sshd settings (read from files, no root) | correct; defaults marked |
| B1 baseline scan | no incident |
| B2–B3 new key, scan twice | one *new SSH key* incident, medium; no duplicate |
| B4 `PasswordAuthentication yes` | one *settings got worse* incident, high |
| A1–A3 6 failed passwords, then success | **failed before the fix** (nothing seen). After the fix: one incident, medium (internal address), counted once although PAM logs each failure too |
| Own logins of the engine | **false alarm found**: the engine's own key login from the same address was reported. Fixed: the monitoring account's key logins are not suspicious; its password logins still are |
| A4 allow-list `127.0.0.0/8` | login shown on the Threats page, no incident |
| A5, B5 with `GLINKO_CORE=off` | same incidents (JavaScript path); a weak 1024-bit RSA key was rated high |
| Key usage (last use, count) | **0 before the fix** (same `sshd-session` cause); 6 after |
| C data files | `LSENC2:` only, no host name, address or fingerprint readable; audit chain 8/8 |

Wording fixed: an `authorized_keys` behind a home directory the scanner cannot enter was described as "exists but could
not be read"; it now says it could not be checked.

## Known differences

- Thresholds count per address. In the run above both test accounts logged in from the same address, so the second
  account's count included the first one's failures (12 instead of 6). This is the documented behaviour.

## What we measure next

- Time from install to the first useful screen.
- Accuracy of timestamp parsing for each distribution's default log format.
- Behaviour when the log is very large (a rotated, multi-gigabyte `auth.log`).
