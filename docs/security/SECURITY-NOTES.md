# Glinko — Security design notes

**Product class:** PSB-B (Security ops / infrastructure) under Strata 1.1, the Altumptic Product Security Baseline ([self-assessment](../compliance/STRATA.md)).
**Applies to:** Glinko 3.8 and 3.9 (engine, web UI, Electron desktop app, optional agent).
**Audit status:** `AUDIT:NONE` — no independent security audit has been performed yet.

This note describes what Glinko trusts, which primitives it uses, where keys live, and what it does **not** protect.
Plain language, no marketing. If something here is wrong, please report it — see [SECURITY.md](../../SECURITY.md).

---

## 1. Trust boundaries

```
 ┌──────────────────────── Analyst's machine (TRUSTED) ────────────────────────┐
 │                                                                              │
 │  Browser / Electron renderer (sandboxed, CSP)                                │
 │        │  HTTP+WS, same origin only (Host + Origin checked)                  │
 │        ▼                                                                     │
 │  Glinko engine (Node.js, binds 127.0.0.1 by default)                      │
 │   ├─ vault layer:  secrets ⇄ AES-256-GCM, key from OS keychain / passphrase  │
 │   └─ network layer: SSH client, HTTP client ── proxy / Tor / bastion ──┐     │
 │                                                                        │     │
 └────────────────────────────────────────────────────────────────────────┼─────┘
                                     network starts here (UNTRUSTED)      │
                      ┌───────────────────────────────────────────────────┼──────────┐
                      ▼                                                   ▼          ▼
            Your servers (SSH)                               Optional third parties   Proxy/Tor
            — authenticated by pinned host key              (only if you enable them):
            — output is parsed as untrusted text            geo-IP, integrations, uptime URLs
```

* The **vault layer** (encryption/decryption of secrets) never talks to the network. The **network layer** receives
  decrypted credentials only at connect time and never logs them.
* Data coming back from servers (command output, logs, Wazuh alerts, agent pushes) is **untrusted input**: it is parsed,
  bounded and rendered as text — never executed or injected as HTML.
* In **web mode** the engine may listen on a network interface; then every API and WebSocket request requires a session
  created with `GLINKO_TOKEN`, and HTTPS is strongly recommended.

## 2. Cryptography (Strata: Cryptography)

| Purpose | Primitive | Where |
|---|---|---|
| Secrets at rest | **AES-256-GCM**, 96-bit random IV, 128-bit tag, versioned `enc:v1:` format | `server/vault.js` |
| Vault key | 256-bit random key; stored by **Electron safeStorage** (DPAPI / Keychain / libsecret) on desktop, derived with **scrypt** (N=2¹⁷, r=8, p=1, random 16-byte salt per installation) from `GLINKO_MASTER_KEY` on servers, or a 0600 key file as fallback | `server/vault.js`, `electron/main.js` |
| Encrypted backups | **scrypt** (N=2¹⁷, r=8, p=1; files made before 3.9.0 use N=2¹⁵ and still open) → **AES-256-GCM**, versioned format | `server/vault.js` |
| Integrity monitoring (FIM) | **SHA-256** of file content + mode/owner | `server/fim.js` |
| Host-key pinning | **SHA-256** fingerprint; first key checked against `known_hosts` or an expected fingerprint, trust on first use only without either. Hashed `known_hosts` entries are compared with HMAC-SHA1 because that is the OpenSSH file format | `server/ssh.js`, `server/hostkeys.js` |
| Webhook signatures | **HMAC-SHA256** (`X-LemonSees-Signature`) | `server/integrations.js` |
| SSH transport (default “modern” mode) | kex: curve25519 / ECDH / DH-group14+ (SHA-2) · ciphers: chacha20-poly1305 (when the runtime supports it), AES-GCM, AES-CTR · MAC: HMAC-SHA2 (ETM) · host keys: Ed25519, ECDSA, RSA-SHA2. The list is intersected with what the SSH library supports at runtime, so a missing optional cipher never breaks the connection and weaker algorithms are never added. | `server/netproxy.js` |
| Web TLS | TLS ≥ 1.2 (Node defaults, modern suites); certificate supplied by you or auto self-signed RSA-2048/SHA-256 | `server/index.js` |
| Tokens / sessions | 256-bit random session IDs, constant-time token comparison | `server/auth.js` |

No MD5, SHA-1, RC4, 3DES, CBC-without-MAC or RSA < 2048 on any path we control. Turning **off** “Modern SSH crypto” lets the
SSH library negotiate legacy algorithms for old servers — that is an explicit, visible operator choice.

## 3. Secrets & data at rest (Strata P2, P4)

| Data | Stored | Protection |
|---|---|---|
| SSH passwords, key passphrases, DB passwords, proxy passwords, integration tokens/API keys | config dir | **encrypted** (AES-256-GCM), file mode 0600 |
| SSH private keys | wherever you keep them | Glinko stores only the **path**, never the key |
| Incidents, audit log, FIM baselines | config dir | **encrypted** (AES-256-GCM, format `LSENC2`, file name authenticated), file mode 0600, dir 0700. The audit log is encrypted line by line and keeps its hash chain. |
| Hosts, databases, network, integrations, rules, monitors, agents, settings, attestations, metric history | config dir | **encrypted** (the same format) since 3.8; secrets inside them are encrypted a second time. Files written by older versions are sealed on first start |
| SSH hygiene: parsed key inventory (fingerprints, comments, account names), expected-keys list | config dir (`ssh-hygiene.json`) | **encrypted** like the incidents, file mode 0600. Raw `authorized_keys` text is **not** stored; exports mask key comments by default. |
| UI preferences | browser localStorage | no secrets |
| Telemetry to Altumptic | — | **none** (`NO-TELEMETRY`) |

Secrets never appear in logs, API responses (masked as `••••••`), backups or audit entries.

**Data inventory / outbound connections** — the app lists them live under *System → Security & network*:

| Destination | Why | When |
|---|---|---|
| Your servers over SSH | telemetry, scans, terminal | for hosts you add |
| `https://ipwho.is` | country/ISP of **attacker** IPs | **opt-in** (off by default) |
| `https://api.ipify.org` | show which IP servers see | only when you press the button |
| Your uptime URLs | availability checks | for monitors you add |
| Integrations (Datadog, Slack, Wazuh…) | forward / import alerts | only those you configure |

All of the above honour the proxy / Tor route and the kill switch.

**Reliability.** Files are written atomically (temporary file, `fsync`, rename) and the previous version is kept as
`*.bak`, encrypted the same way. A damaged or missing file is restored from it; a file that cannot be opened is set aside,
never replaced with an empty one; a damaged vault key stops the start. Such events are shown under *Security & network*.
The previous version also means that a secret you change stays (encrypted) in `*.bak` until the next save of that file.

**Erasing everything.** *Settings → Backup → Erase all data* removes every file Glinko created in the configuration
directory (data, generated TLS certificate, then the vault key) after a typed confirmation, and restarts or stops the
engine. Files it did not create are left alone. Blocks already written to an SSD may survive deletion; because the data
files are encrypted and the key is destroyed, what remains is unreadable without an earlier copy of the key.

## 4. Network privacy & fail-closed behaviour (Strata P4)

* **Route:** global or per-host SOCKS5 (incl. Tor) or HTTP CONNECT proxy, or a bastion (jump host) chained over SSH.
* **Remote DNS:** with SOCKS5 the hostname is sent to the proxy; the analyst's machine does not resolve server names.
* **Kill switch (default on):** when a proxy is configured and unreachable, SSH and outbound HTTP **fail**; there is no
  direct fallback. Covered by tests in `test/security.test.js`.
* **Only through a proxy (off by default):** no direct connection at all, also when no proxy is set or the kill switch is off.
  Always on with `GLINKO_SOCKS5`. It also turns itself on when the network settings file was damaged.
* **At start** nothing connects before the network settings are read (`assertDirectAllowed` in `server/netproxy.js`). Up to
  3.9.0-rc.4 the first connection of every start went direct.
* **Host keys:** pinned on first connect; a changed key blocks the connection until an operator resets it.
* **Limits:** the kill switch only applies when a proxy is configured; use *Only through a proxy* to close that gap. Glinko does not route traffic of other apps and
  is not a VPN. Tor is supported (`TOR-CAPABLE`), not enabled by default.

## 5. Web & desktop hardening (Strata: P4 Fail closed)

* Engine binds **127.0.0.1** by default; binding elsewhere without `GLINKO_TOKEN` is refused.
* **DNS-rebinding protection:** in local mode only loopback `Host` headers are accepted.
* **Origin checks** on all API calls and on **WebSocket upgrades** (browsers do not apply CORS to WebSockets).
* **CSP:** `script-src 'self'` + SHA-256 hash of the single inline bootstrap script, `style-src 'self'` + a random per-response nonce (needed for the `<style>` elements the terminal library creates) — no `unsafe-inline`, no `eval`; Trusted Types enforced (`require-trusted-types-for 'script'`, no policies);
  `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`. Also COOP/CORP, `X-Frame-Options: DENY`,
  `nosniff`, `no-referrer`, restrictive `Permissions-Policy`, HSTS when served over HTTPS.
* **Sessions:** HttpOnly, `SameSite=Strict`, `Secure` over HTTPS, 12 h sliding expiry; login rate-limited (10 / 10 min / IP).
* **Electron:** `contextIsolation`, `sandbox`, no Node in the renderer, only *notifications* and *clipboard-write*
  permissions, navigation locked to the local engine, external links open in the system browser only if `https:`.
* **No auto-update** channel exists; updates are manual downloads you can verify ([VERIFY.md](VERIFY.md)).

## 6. Agentless by default, optional agent (Strata: P2 Least data)

* Default collection runs read-only commands over SSH; FIM writes nothing on the host (no temp files).
* Use a **dedicated non-root SSH user**. Some checks (e.g. hashing `/etc/shadow`) use `sudo -n` only if passwordless sudo
  is already allowed; otherwise they are skipped and shown as such.
* The optional agent is a single POSIX `sh` script in `~/.lemonsees-agent`, scheduled via the user crontab, no root, no
  listening ports. Push mode authenticates with a per-agent 192-bit token; use HTTPS for push.

## 7. Known limits (Strata P6)

* `AUDIT:NONE` — not independently audited.
* **EX-001 (closed in v3.6.0-rc.1):** incidents, audit log, FIM baselines and SSH hygiene data are now encrypted at rest.
  Limits that remain: the protection is only as strong as the key. With the key in a file next to the data (web mode,
  portable build) an attacker who can read the config directory gets both; use the OS keychain (installed desktop app) or
  `GLINKO_MASTER_KEY`. Plaintext copies written by older versions are overwritten in place, which does not guarantee they
  are gone from the disk (use full-disk encryption). Since 3.8 every data file is encrypted.
  Old versions cannot read the new files: downgrading needs a restore from backup.
* **EX-002 (closed in v3.6.0-rc.1):** `style-src` no longer allows `unsafe-inline`. Trusted Types are enforced with no policy at all (`trusted-types 'none'`): the UI uses no HTML or script sinks, and the browser blocks any attempt.
* **EX-003:** Windows builds are **not Authenticode-signed**; verify via SHA256SUMS + Sigstore signature + build
  attestation. Expires: when an Altumptic code-signing certificate is available.
* **SSH hygiene is a beta feature, not yet validated on a real fleet.** It runs read-only commands (some through `sudo -n` when that works without a password), evaluates `Match` blocks per account for one client address, and never runs `AuthorizedKeysCommand`. Change alerts and the suspicious-login alert were run on one real host (Kali, OpenSSH 10.3, see VALIDATION.md); other distributions are not yet validated. Suspicious-login counts are per address, not per person (NAT can cause false alarms; the address allow-list in Settings removes known ones). See [features/ssh-hygiene.md](../features/ssh-hygiene.md#known-limits).
* **Suspicious-login alerts count failures per address, not per person.** A shared (NAT) address or automation with wrong credentials can cause a false alarm. The threshold is configurable (default 10), internal addresses and key logins rank lower, and addresses or networks can be put on an allow-list in Settings (it hides only the incident, not the log). Without the Rust core a JavaScript twin does the same work.
* **Host import reads `~/.ssh/config` of the machine that runs the engine**, not of the analyst's own computer when the web UI is used remotely. The path is fixed, key files are only checked for existence, and the file is size- and line-limited. `Include`, `Match`, `ProxyCommand` and `%`-token substitutions are not supported and are reported instead of being imported silently.
* **EX-004 (closed in 3.8):** with `GLINKO_MASTER_KEY` the vault key used one salt for every installation. It is now random
  per installation; data sealed with the old salt still opens and is sealed again.
* **An older encrypted file can be put back.** The file name is authenticated, the age is not: someone who can write to the
  data directory could restore a genuine earlier version (for example from `*.bak`). The audit chain shows gaps inside the
  log, not the replacement of the whole file.
* Targets are Linux, Windows, macOS, FreeBSD and OpenBSD with an SSH server. On Windows, an account that is not an
  administrator cannot read the Security event log, BitLocker and some other settings; those answers are *unknown*.
  NetBSD is recognised but was never tested.
* FIM is **periodic** (every sweep, default 5 min), not real-time (no inotify/auditd agent).
* MITRE ATT&CK mapping of Glinko' own incidents is **heuristic** (category keywords). Wazuh-imported alerts keep
  Wazuh's own MITRE IDs.
* Compliance checks cover a **subset** of CIS/NIST/ISO controls; they are evidence helpers, not a certification.
* Integrations with “allow self-signed certificate” disable TLS verification for that integration only (opt-in, shown in UI).
* Web mode has a **single shared access token** — no per-user accounts or RBAC yet.
