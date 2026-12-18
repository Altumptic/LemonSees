# Cyber Resilience Act (Regulation (EU) 2024/2847): readiness of LemonSees

**Status: no conformity assessment, no EU declaration of conformity, no CE marking.** This page compares the product with
the essential requirements of Annex I, as a self-check. It is a technical reading, not legal advice.

## Does the CRA apply?

Probably not today, but not certainly. LemonSees is free, open-source software under the MIT licence. The CRA applies to
products made available "in the course of a commercial activity", and open-source software developed or supplied outside
such an activity is excluded (Recitals 18 and 19). Altumptic also sells security work, which makes the line less clear
([ALT-101](https://altumptic.com/research/altumptic-standards-iso-gdpr-nis2-cra-status-2026)). The project therefore plans
as if the requirements applied. Key dates: reporting duties apply from **11 September 2026**, everything else from
**11 December 2027** (Article 71).

A product that monitors and reacts to security events may fall into the "important products" lists of Annex III; that
question is open and would change the conformity procedure, not the requirements below.

## Part I — product requirements (Annex I, point 2)

| Requirement | LemonSees | Evidence | Status |
|---|---|---|---|
| (a) No known exploitable vulnerabilities at release | `npm audit` and CodeQL block or flag releases; critical CVEs stop the release job | [release.yml](../../.github/workflows/release.yml), [ci.yml](../../.github/workflows/ci.yml) | Met in practice |
| (b) Secure by default; reset to the original state | Engine listens on 127.0.0.1 only; public binding refused without a token; strict CSP; geo-IP and integrations off. **Erase all data** returns the installation to its first-run state | SECURITY-NOTES §4–5; *Settings → Data* | Met |
| (c) Vulnerabilities fixed by security updates; users informed | Signed releases; a **manual update check** (Settings) compares with the published releases, never offers a pre-release to a stable user, and respects the proxy and kill switch. No automatic update: an update of a security tool must not happen without the operator | [VERIFY.md](../security/VERIFY.md); *Settings → About* | Partly: no automatic updates, by design |
| (d) Protection from unauthorised access; report possible access | Session token in web mode, Host/Origin checks, rate limits; failed logins recorded in the audit log | SECURITY-NOTES §4; `test/security.test.js` | Met |
| (e) Confidentiality: encryption at rest and in transit | AES-256-GCM for secrets and for every data file; SSH and TLS in transit | SECURITY-NOTES §2–3; `test/atrest.test.js` | Met, with the key-file limit stated there |
| (f) Integrity of data, commands and configuration; report corruption | Hash-chained audit log with a verify endpoint; authenticated encryption (tampering is detected and the file kept aside); atomic writes with the previous version kept; signed releases | `GET /api/audit/verify`; `test/atrest.test.js`, `test/reliability.test.js` | Met |
| (g) Data minimisation | Only parsed results are kept (no raw `authorized_keys`); key comments masked in exports; no telemetry | [PRIVACY.md](../legal/PRIVACY.md) | Met |
| (h) Availability of essential functions, resilience to denial of service | Output caps, timeouts, bounded parsing, per-IP API limits; Rust core with fuzzing | SECURITY-NOTES; CI fuzz job | Met in practice |
| (i) Minimise negative impact on other devices and networks | Read-only commands on hosts (a test fails on any write, delete, kill or network command); bounded polling | `test/hygiene.test.js` | Met |
| (j) Limit attack surfaces | No agent required; no listening port on monitored hosts; loopback by default | ARCHITECTURE | Met |
| (k) Reduce the impact of an incident | Least-privilege SSH account recommended; secrets in the vault; Trusted Types and CSP in the UI | SECURITY-NOTES | Met in practice |
| (l) Record security-relevant activity, with opt-out | Hash-chained audit log of every administrative action; retention configurable | *GRC → Audit* | Met |
| (m) Remove all data and settings securely; transfer data | **Erase all data** (typed confirmation, audit entry, vault key destroyed last); full encrypted backup and restore | *Settings → Data*; `test/erase.test.js` | Met, with the disk-level limit stated below |

The limit on (m): deleting a file does not guarantee that its blocks are gone from an SSD or a backup. Because data
files are encrypted and the vault key is destroyed last, what remains on the disk cannot be read without that key, but
a copy of the key taken earlier would still open old copies. Use full-disk encryption.

## Part II — vulnerability handling

| Requirement (Annex I, Part II) | LemonSees | Status |
|---|---|---|
| (1) Identify components; SBOM | CycloneDX SBOM attached to every release | Met |
| (2) Remediate without delay; security fixes separate where feasible | PSB versioning: a security fix is a PATCH and never waits for a feature release | Met in policy; one maintainer |
| (3) Regular tests and reviews | CI, CodeQL, fuzzing, differential tests; [VALIDATION.md](../VALIDATION.md) for real hosts | Met in practice |
| (4) Disclose fixed vulnerabilities | GitHub Security Advisories, CHANGELOG "Security" section with identifiers | Met (one advisory published so far) |
| (5) Coordinated disclosure policy | [SECURITY.md](../../SECURITY.md), following the structure of ISO/IEC 29147 | Met |
| (6) Contact address for reports | Private advisories; altumptic@gmail.com; `/.well-known/security.txt` | Met |
| (7) Secure distribution of updates | Releases built by CI only, SHA256SUMS signed with Sigstore, build provenance attestations | Met (no platform code signing yet) |
| (8) Updates without delay and free of charge, with advisories | All releases are free; advisories name affected versions | Met |

## Reporting (Article 14)

If LemonSees were in scope, an actively exploited vulnerability or a severe incident would need an early warning within
24 hours, a notification within 72 hours and a final report within 14 days after a fix (one month for a severe incident)
through the single reporting platform. The steps the maintainer follows are in
[SECURITY.md](../../SECURITY.md#if-a-vulnerability-is-being-exploited). Which Member State's authority receives the report
for a manufacturer outside the Union is an open question.

## Support period (Article 13(8))

The CRA expects security updates for the expected time of use, at least five years unless the product is expected to be
used for less. LemonSees is a beta. Its current support window is in [SECURITY.md](../../SECURITY.md#supported-versions);
a support period of the length the CRA asks for is **not** promised yet and must be decided before 11 December 2027.
