# Security Policy

Glinko is built and maintained by **[Altumptic](https://altumptic.com)**.
We take the security of a security product seriously — thank you for helping keep it safe.

## Reporting a vulnerability

Please **do not open public GitHub issues** for security problems. Report privately through
**[GitHub private vulnerability reporting](https://github.com/Altumptic/Glinko/security/advisories/new)**.
The report stays visible only to maintainers until a fix and advisory are published.

You can also write to **[security@altumptic.com](mailto:security@altumptic.com)** (subject: `Glinko security`). For anything sensitive, encrypt the
message with the key below or send only a short note and we will move to a private advisory. Our public key:

| | |
|---|---|
| Key | [`public/.well-known/pgp-key.txt`](public/.well-known/pgp-key.txt) |
| Fingerprint | `117B A978 F332 80B5 12EE 84B5 D278 3C4F DE43 0CA6` |

Please include the affected version, steps to reproduce and the impact. We aim to acknowledge a report within
**72 hours** and to agree a disclosure timeline with you (default: 90 days, shorter if the issue is being exploited).
Preferred languages: English, Ukrainian.

Every Glinko instance also serves this contact information at `/.well-known/security.txt` (RFC 9116; its `Expires` field is 2027-10-15 and must be renewed before then).

## Support, test reports and questions

| What | Where |
|---|---|
| Vulnerability | Private advisory (above) or security@altumptic.com, encrypted if sensitive |
| Results of testing on your servers | [docs/TESTING.md](docs/TESTING.md), then an issue or contact@altumptic.com |
| Bug or problem | [Issues](https://github.com/Altumptic/Glinko/issues) or contact@altumptic.com |
| Questions and ideas | [Discussions](https://github.com/Altumptic/Glinko/discussions) or contact@altumptic.com |

Altumptic will never ask you for passwords, SSH keys, tokens or payments by e-mail or chat. Do not send raw logs or real
IP addresses: redact them first.

## Evidence

- [Security design notes](docs/security/SECURITY-NOTES.md) — trust boundaries, cryptography, data inventory, known limits & exceptions
- [Threat model and non-goals](docs/security/THREAT-MODEL.md)
- [Verify a release](docs/security/VERIFY.md) — SHA256SUMS, Sigstore signature, GitHub attestation, SBOM

Built to Strata 1.1 (the Altumptic Product Security Baseline), class **PSB-B**, self-assessed on 2026-12-18 ([details](docs/compliance/STRATA.md)). Independent audit: **none yet** (`AUDIT:NONE`).

## Supported versions

| Version | Supported |
|---|---|
| 3.10.x — stable from 2026-12-24 | ✅ 3.10.1 is the latest stable: all fixes (security fixes until December 2031). 3.10.0 can lose your proxy settings when a backup is restored: update |
| 3.9.x — stable from 2026-12-23 | ⚠️ security and data-loss fixes until 2027-03-24 (90 days after 3.10) |
| 3.8.0 and 3.9.0 release candidates, and the unpublished 3.9.0 tag | ❌ superseded: pre-releases get no backports |
| 3.7.x | ⚠️ security and data-loss fixes until 2027-03-23 (90 days after 3.9). It has the address leak fixed in 3.9.1: update if you use Tor or a proxy |
| 3.4.x | ⚠️ security and data-loss fixes until 2027-03-18 (90 days after 3.7.0) |
| < 3.4 | ❌ please upgrade |

**Support period: at least five years, until December 2031.** Until then Glinko gets security fixes free of charge. They come in
the newest stable version; older versions get them only for the time shown in the table, so please update. The promise covers security
fixes, not new features or response times. Decided on 2026-12-20; background:
[docs/compliance/CRA.md](docs/compliance/CRA.md#support-period-article-138).

## If a vulnerability is being exploited

What the maintainer does, in order. The clocks are those of Article 14 of the Cyber Resilience Act (applicable to manufacturers
from 11 September 2026), followed even though the Act may not apply to Glinko ([CRA.md](docs/compliance/CRA.md)).

1. **Within 24 hours** of becoming aware: confirm, open a private GitHub Security Advisory, and send an early warning
   (where the CRA applies, through the EU single reporting platform).
2. **Within 72 hours:** a notification with what is affected, the severity, and any mitigation users can apply now.
3. **As soon as a fix exists:** a PATCH release (no soak time; the notes say why), the advisory published with an
   identifier, and a line in the CHANGELOG "Security" section.
4. **Within 14 days of the fix:** a final report: cause, impact, fix, and what changes so it does not happen again.

Users are told through the advisory, the release notes and the Discussions page. There is no automatic update channel:
the *Check for updates* button in Settings shows whether a fix is available.

## Hardening notes for operators

- The engine binds to `127.0.0.1` by default. To expose the web UI on a network, set **both**
  `GLINKO_HOST` and a long random `GLINKO_TOKEN`; without a token Glinko refuses to bind publicly.
- Put the web UI behind TLS (reverse proxy) and set `GLINKO_SECURE_COOKIE=1`.
- Prefer SSH keys over passwords; credentials are stored only on the machine running Glinko and are encrypted at rest
  (AES-256-GCM). On servers set `GLINKO_MASTER_KEY`; the desktop app keeps the key in the OS keychain.
- Serve HTTPS with `GLINKO_TLS=self` or `GLINKO_TLS_CERT` / `GLINKO_TLS_KEY`.
- To hide the analyst's IP, route through Tor/SOCKS5/HTTP proxy with the kill switch enabled (*System → Security & network*).
- Host keys are pinned on first connection; a changed key blocks the connection until an operator resets it.
