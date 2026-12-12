# SSH hygiene across the fleet

**Status:** implemented in v3.3.0 (beta). Not yet validated on a real fleet: see [VALIDATION.md](../VALIDATION.md).
**Owner:** maintainers. Changes to this design are made here, with the reason in the commit message.

## Problem

Small fleets accumulate SSH debt: root logins left enabled, password authentication on a host that should only accept
keys, keys copied between servers and never removed, and keys of people who left the team. Each server looks fine when
checked alone. The risk is visible only across the fleet.

Agent-based suites can report this, but they need an agent everywhere. LemonSees already connects to every host over SSH,
so it answers the question with read-only commands.

## What you get

Open **Endpoints · EDR → SSH hygiene** and press **Scan fleet**. You see:

- **Findings**, most severe first, each with a plain explanation and the change to make. The change is shown, never applied.
- **sshd settings** per host: `PermitRootLogin`, `PasswordAuthentication`, `PermitEmptyPasswords`, `MaxAuthTries`,
  `X11Forwarding`, and where the value came from.
- **Keys** per host and account: type, size, SHA-256 fingerprint, comment, when it was last used, and whether it is on your
  expected list.
- **Expected keys:** you mark the keys that should exist, or import them from a file. From then on, any other key is a finding.
- **Change history:** the last scans of each host are kept, and the page shows what changed between the latest two.
- **Export** of the report as Markdown, CSV or JSON. Key comments are masked unless you ask for them.

## Goals and non-goals

Goals: show the **effective** sshd configuration; inventory every key that can log in, with fingerprints; find
duplicated, unknown, weak and stale keys; explain each finding and show the fix; produce a dated, shareable report.

Non-goals: applying any change to a server; installing anything on servers; scanning hosts the analyst has not added;
scoring against a compliance framework; storing private keys (only public keys and fingerprints are read).

## How it works

Two steps, so that the expensive part runs once and the judgement can be repeated for free:

```
host (SSH, read-only)         Node engine                    Rust core (WebAssembly)
  keys script  ───────────►  parse markers  ───────────►  ssh_parse  (op 6)
  usage script ───────────►  usage lines    ───────────►    sshd settings, keys, fingerprints, last use
                                  │                              │ ParsedHost (no raw text)
                                  ▼                              ▼
                       config/ssh-hygiene.json  ◄──────  stored parsed hosts + expected keys
                                  │
                                  ▼
                              ssh_judge (op 7)  ───────►  Report: findings, shared keys, counts
```

1. **Scan** (`POST /api/hygiene/scan`): for each connected host, two scripts run over the existing SSH connection (with
   limited concurrency). The Rust core parses the raw output into a `ParsedHost`. Only the parsed result is stored; the raw
   `authorized_keys` text is not.
2. **Judge** (`GET /api/hygiene`): the stored hosts and your expected-keys list are evaluated by the core. Changing the
   expected list or the stale threshold re-evaluates instantly, with no new scan.

3. **Compare** (since v3.5.0): the new scan of a host is compared with the previous one (`server/hygienealerts.js`). A new key, or
   `PermitRootLogin`, `PasswordAuthentication` or `PermitEmptyPasswords` turning to `yes`, raises an incident and goes through
   notifications. The first scan is only a baseline. Nothing is compared after a failed or truncated scan, for accounts whose
   key file was unreadable, or when the settings came from different sources. A scan also runs on a schedule (*Settings → SOC*,
   default every 24 hours, 0 = off). A failed scan keeps the last good data for the next comparison.

The fingerprint is computed in the core (SHA-256 of the key blob, base64 without padding), as `ssh-keygen -l` does. Tests
compare it with `ssh-keygen` output for Ed25519, ECDSA and RSA keys.

## Data collected (read-only)

| Data | Source | Notes |
|---|---|---|
| Effective sshd settings | `sshd -T`; fallback: the `sshd_config.d/*.conf` files then `sshd_config` | With `sshd -T` all values are real. From files, OpenSSH defaults fill missing keys and are marked as defaults. |
| Login accounts | `getent passwd`, uid 0 or ≥ 1000, with a real shell and an absolute home | Only names and home paths are used. |
| Authorized keys | `~/.ssh/authorized_keys` and `authorized_keys2` of each account | Read up to 256 KiB per file; unreadable files are reported, not skipped silently. |
| Last use of keys | `Accepted publickey` lines from journald and `auth.log`/`secure` (up to 400 days) | The lines name the account and the key fingerprint. |
| Log history depth | Oldest sshd log line available | Needed to decide whether "stale" can be judged at all. |

`sudo -n` is used only when it works without a password (as in the file-integrity scan). Otherwise the scan reads what the
connecting account may read, and reports what it could not.

## Findings

| Code | Severity | Meaning | Suggested change (shown, not applied) |
|---|---|---|---|
| `EMPTY_PASSWORDS` | critical | `PermitEmptyPasswords yes` | `PermitEmptyPasswords no` |
| `ROOT_LOGIN` | high | `PermitRootLogin yes` | `PermitRootLogin no`, or `prohibit-password` |
| `PASSWORD_AUTH` | high | `PasswordAuthentication yes` | `PasswordAuthentication no`, after confirming keys work |
| `KEY_WEAK_RSA` | high | RSA key shorter than 2048 bits | Replace with Ed25519 |
| `KEY_DSA` | high | DSA key (deprecated) | Replace with Ed25519 |
| `KEY_UNKNOWN` | high | Key is not on the expected list (only when a list exists) | Find the owner; add it to the list or remove it |
| `KEY_WRONG_HOST` | high | Key is on the list but not allowed on this host | Remove it here, or widen its allowed hosts |
| `KEY_SHARED_USERS` | medium | One key authorised for several accounts | One key per account |
| `MAX_AUTH_TRIES` | low | `MaxAuthTries` above 6 | Lower to 4 or less |
| `KEY_STALE` | low | Not used for the threshold (default 180 days) | Confirm; remove if not needed |
| `X11_FORWARDING` | info | `X11Forwarding yes` | `X11Forwarding no` unless needed |
| `KEY_ON_MANY_HOSTS` | info | Same key on several hosts | Normal for one person's admin key; review if it is a shared service key |
| `KEY_NO_COMMENT` | info | Key without a comment | Add owner and purpose |
| `AUTHKEYS_UNREADABLE` | info | A file or home directory could not be read | Grant read access, or accept the gap |
| `SSHD_UNAVAILABLE` | info | No sshd configuration could be read | Scan with an account that may read it |
| `LOG_COVERAGE_SHORT` | info | Logs cover fewer days than the stale threshold | Keep logs longer |
| `HOST_UNSCANNED` | info | Host not connected or scan failed | Check the connection |

Severities are advice, not a score. The same key on several hosts is **info**, not a problem: one admin key everywhere is
normal. The same key under several accounts is **medium**, because logins can no longer be attributed to a person.

### How "stale" is decided

A key is reported stale only when the available logs reach back at least as far as the threshold. If the logs are shorter,
LemonSees says so (`LOG_COVERAGE_SHORT`) instead of guessing. "Not seen in the logs" is not proof that a key is unused, and
the finding says that.

## Expected keys

You keep a list of keys that should exist: fingerprint, owner, purpose, and optionally the hosts where each is allowed. It
lives in local configuration with the rest of the LemonSees data. With no list, the "unknown key" check is off and the page
says so. The UI offers **Mark as expected** next to every key.

### Import from a file

**Import from file** in the expected-keys panel reads a file you choose in the browser and sends its text to the local
engine (the engine never reads a path from the client). Two line formats are accepted, mixed freely:

- an `authorized_keys` / `.pub` line: optional options (quoted values may contain spaces), the key type, the base64 key and
  an optional comment, which becomes the owner;
- a bare fingerprint `SHA256:<43 base64 characters>`, optionally followed by an owner.

Rules, all enforced on the server (`server/keyimport.js`):

- **Fingerprints are computed with SHA-256** over the decoded key, the same value `ssh-keygen -lf` prints. The key must be
  strict base64, its first length-prefixed field must equal the declared key type, and the decoded key is at most 4 KiB.
  Supported types: `ssh-ed25519`, `ssh-rsa`, `ssh-dss`, `ecdsa-sha2-nistp256/384/521`, `sk-ssh-ed25519@openssh.com`,
  `sk-ecdsa-sha2-nistp256@openssh.com`.
- **Private keys are refused.** If any line contains a PEM/OpenSSH/PuTTY private-key header, the whole file is rejected: nothing
  is parsed or stored, even the public keys in the same file.
- **Caps:** 256 KiB per file, 5000 lines, 8192 characters per line, 2000 keys in total (as for the list itself).
- **Nothing is dropped silently.** An invalid line is reported with its line number and a reason code (bad base64, type
  mismatch, MD5 fingerprint, certificate, duplicate, and so on). The text of a bad line is never echoed back, so a secret that
  ended up in the file cannot leak into a response or the audit log. Comments and blank lines are counted as skipped.
- **Not supported:** MD5 fingerprints and OpenSSH certificates (reported as errors).
- **Preview first.** A request without `apply: true` only parses and returns counts and a preview. **Add to the list** (merge)
  keeps existing records untouched and appends new fingerprints; **Replace the list** makes the file authoritative but keeps
  the owner, purpose and hosts of keys that stay. Replace is refused while the file has errors; merge applies the valid lines.
- Imported keys are not tied to any host (an empty host list means "allowed on every host"). Narrow them afterwards if needed.
- The audit log records the mode and counts only, never fingerprints.

## Change history

After every successful scan (manual or scheduled) a compact snapshot of the host is stored: sshd source and settings, and for
each key the account, path, type, size and fingerprint. **Key comments are not stored.** The data lives in the same sealed
file as the rest of the hygiene state (`ssh-hygiene.json`, `LSENC2` when the vault is on).

- **Bounded:** the last 10 scans per host, at most 500 keys per snapshot (a larger one is marked truncated and its keys are
  never compared), and about 100 000 keys across the whole history; beyond that the oldest snapshots are dropped first, but
  every host keeps its latest scan, so with more than 200 hosts of 500 keys each the total can exceed that figure. History of a host that no longer exists is removed on the next scan.
- **A failed scan adds nothing**, so an unreachable host never shows up as "all keys removed".
- **The comparison reuses the alert logic** (`compareScans` in `server/hygienealerts.js`) with the same guards against
  false changes: settings are compared only when both scans came from the same known source (`sshd -T` or file); keys are not
  compared when either scan was truncated; accounts whose `authorized_keys` could not be read in one of the scans are skipped.
  Whatever could not be compared is listed under `skipped` and shown on the page instead of being presented as "no change".
- The page lists, for each host, new keys, removed keys, and settings that got **worse**, **better** or just **changed**
  (`PermitRootLogin`, `PasswordAuthentication`, `PermitEmptyPasswords`, `X11Forwarding`, `MaxAuthTries` above 6,
  `PubkeyAuthentication` off). Only the latest two scans are compared in the view.
- This view is informational. Incidents for a new key or a worse setting are still raised by the scan itself, as before.

## Privacy

- Usernames, hostnames and fingerprints stay on the analyst's machine. Nothing is sent to third parties; there is no telemetry.
- Key comments often contain names or email addresses. They are shown in the UI, and **masked in exports** by default.
- Only parsed results are stored. Raw `authorized_keys` text is processed in memory and discarded.

## Safety of the commands

- Both scripts are fixed templates. The only variable part is a one-time marker (nonce), generated per scan.
- The output markers contain that nonce, so the content of a file cannot forge them. A test covers this.
- No script writes to a server. A test fails if a script gains any write, delete, kill, network or key-generation command.
- Output is capped per file (256 KiB), per host (24 MiB for keys, 48 MiB for logs) and in the core (hosts, keys, findings).
- User names and paths come from the host itself and are only treated as data. They are never put into a shell command.

## HTTP API

All routes require an authenticated session.

| Method and path | Purpose |
|---|---|
| `GET /api/hygiene` | Current view: hosts, keys, expected list, and the judged report |
| `POST /api/hygiene/scan` | Scan all hosts, or `{ "hostIds": [...] }`. One scan at a time (409 otherwise). |
| `PUT /api/hygiene/expected` | Replace the expected list and optionally `staleDays` |
| `POST /api/hygiene/expected/import` | `{ text, mode: "merge" \| "replace", apply }`: parse a file's text; stores only with `apply: true` |
| `GET /api/hygiene/history[?hostId=]` | Last scans per host and the diff between the latest two |
| `GET /api/hygiene/export?format=md\|csv\|json&comments=0\|1` | Download the report |

Audit-log entries: `hygiene.scan`, `hygiene.expected`, `hygiene.expected.import`, `hygiene.export`.

## Known limits

- **Only the global scope of sshd is evaluated.** `Match` blocks can override a value for some users or addresses; they are
  not evaluated. With `sshd -T` the settings are exact for the default context.
- **Default key files only.** Custom `AuthorizedKeysFile`, `AuthorizedKeysCommand`, certificate authorities and
  `AuthorizedPrincipalsFile` are not analysed yet.
- **`sshd -T` usually needs root.** Without root or passwordless sudo the settings come from the config files, which is
  less exact (defaults are marked), and other users' keys may be unreadable (reported).
- **Last use comes from logs.** It needs `Accepted publickey` lines in journald or `auth.log`/`secure`, and the
  `LogLevel` must be at least `INFO` (the default) for the key fingerprint to be logged.
- **POSIX shell and Linux only**, like the rest of LemonSees.
- **Without the Rust core a JavaScript mirror (`server/sshfallback.js`) does the analysis.** It is checked against the Rust code on generated data (`test/sshfallback.test.js`); the Rust core stays the reference and is faster.
- **Change alerts depend on the baseline.** A key added before the first scan is not "new". Removed keys and other setting changes are not alerted; they appear only in the history view.
- **History is short and local.** Ten scans per host, no comments, no raw text. Only the latest two are diffed in the UI.
- **The expected-keys import trusts the file's owner field** (a comment becomes the owner) and does not verify that a fingerprint belongs to a person.
- **Not validated on a real fleet yet.** The scripts were run under a strict POSIX shell with stub commands, and the
  parsers are tested with real keys and fuzzed, but a run on real servers from several distributions is the next
  milestone ([ROADMAP.md](../ROADMAP.md)).

## Decisions taken while building

- **Key on several hosts is `info`, not `medium`.** The first design said "medium", which would flag every admin's
  personal key. The risky case is the same key under several accounts, which stays `medium`.
- **The expected list can be edited in the UI or imported from a file.** The import is a parse-and-preview step first; a private key in the file rejects the whole file.
- **Stale threshold defaults to 180 days**, configurable from 7 to 3650.
- **Parsed results are stored, raw text is not**, so the judgement can be repeated without a scan and without keeping
  `authorized_keys` content on disk.

## Tests

- Core (Rust): parsers for `sshd -T`, config files with `Match` and defaults, `authorized_keys` lines with options and
  quoting, fingerprints against `ssh-keygen`, key sizes, usage matching, every finding, caps, and garbage input.
- Core: randomized robustness test and two `cargo-fuzz` targets (`ssh_keys`, `ssh_judge`), run in CI.
- Node (`test/keyimport.test.js`): fingerprints against `ssh-keygen`, options and quoting, every error code, private-key refusal, caps, a fuzz loop, merge and replace, and the HTTP route (preview, apply, audit without fingerprints).
- Node (`test/hygiene-history.test.js`): the diff and its guards, bounds of the history, a failed host, sealed storage, and the API.
- Node: read-only guarantee for the scripts, nonce protection against forged markers, incomplete output, end to end
  through the core, unreachable hosts, expected-list validation, export masking and CSV formula neutralisation.

## Importing hosts from ~/.ssh/config

This is part of getting hosts into LemonSees, so it is described here. It reads one fixed file on the machine that runs
LemonSees (`~/.ssh/config`), only on request, and never reads key contents (only `stat` on an `IdentityFile`).

- **First run.** If there are no hosts yet and the file exists, the Hosts page offers the import. The offer is based on a
  `stat` only (`GET /api/ssh-config/probe`); the file is parsed only after you press the button. "Not now" is remembered in
  the browser.
- **Include.** Supported, with limits: files are inlined where the `Include` stood (as OpenSSH does, so an `Include` inside a
  `Host` block continues that block). Relative paths are resolved against `~/.ssh`; `~/` and absolute paths are accepted.
  Every included file is resolved with `realpath` and must lie inside the real `~/.ssh` directory, so a symbolic link that
  points outside is refused, and so is any path outside `~/.ssh`. Wildcards (`*`, `?`) work only in the file name, not in
  directory components, and a missing match is silent, as in OpenSSH. `$VAR` and `%` tokens are not expanded and give a
  warning. Limits: depth 4, 32 files, 1 MiB per file, 4 MiB in total, 512 `Include` lines; cycles are skipped. Every skip is
  shown as a warning with a fixed text (no file names). `~/.ssh/config` itself may be a symbolic link (dotfile setups),
  included files may not leave `~/.ssh`.
- **ProxyJump to bastion.** LemonSees has one bastion field per host (`jumpHostId`). A single-hop `ProxyJump` is matched
  by address, user and port (the hop's own `Host` blocks apply, including `User` from wildcard blocks):
  - **known:** an existing LemonSees host matches, and its id is used;
  - **batch:** another importable entry of the same file matches; it is imported first and then used as the bastion
    (if you untick it, the host is imported without a bastion and the dialog says so);
  - **unresolved:** no match, or a dependency cycle: no bastion is set and nothing is invented; set it by hand;
  - **unsupported:** several hops (`a,b`) or a malformed value: also set by hand.
  The match is by address, user and port only, not by name.
- **Still not imported:** `Match` blocks (not evaluated), `ProxyCommand`, `%` tokens in `HostName`, multi-hop chains.
- Tests: `test/sshconfig.test.js`, `test/sshconfig-include.test.js` (real temporary `~/.ssh`, including symbolic links
  that escape; these tests are skipped on a system where links cannot be created).
