# Strata 1.1: where LemonSees stands

**Claim: built to Strata 1.1, class B, self-assessed on 2026-12-12. No independent audit (`AUDIT:NONE`).**

Strata (ALT-65) is the Altumptic Product Security Baseline, version 1.1, in force since 10 December 2026. Source:
<https://altumptic.com/standards>. Strata is not a certification, and this page is a self-assessment: the author of the
product read the standard and the repository side by side. An unmet MUST means a label may not be worn; an unmet SHOULD
needs a written exception with an end date. Gaps are listed, not hidden.

Class **PSB-B** = security operations and infrastructure: the full baseline.

## Principles

| | Principle | Evidence in the repository | Status |
|---|---|---|---|
| P1 | Open by default | Source in the repository under MIT; crypto uses Node/OpenSSL and standard primitives, no custom ones ([SECURITY-NOTES §2](../security/SECURITY-NOTES.md)) | Met |
| P2 | Least data | No telemetry; geo-IP is opt-in; update check is manual; outbound list shown in the app; *erase all data* ([SECURITY-NOTES §3](../security/SECURITY-NOTES.md)) | Met |
| P3 | Prove, don't claim | Sigstore signature, attestation and SBOM per release ([release.yml](../../.github/workflows/release.yml), [VERIFY.md](../security/VERIFY.md)); benchmarks reproducible ([PERFORMANCE.md](../PERFORMANCE.md)) | Met; the per-statement tags (confirmed / reported / claimed) are used in research notes, not in this repository |
| P4 | Fail closed | Proxy kill switch, Host/Origin checks, quoted and allow-listed remote commands, strict allow-list parser (`test/security.test.js`, `test/allowlist.test.js`) | Met |
| P5 | Authorised scope only | No exploitation or attack features ([ROADMAP out of scope](../ROADMAP.md)); only hosts the analyst adds | Met |
| P6 | Name the limits | [Known limits](../security/SECURITY-NOTES.md), [VALIDATION.md](../VALIDATION.md), this page | Met |

## Labels worn by this release

A label links to what proves it. If a proof stops working, the label is removed.

| Label | Proof | Status |
|---|---|---|
| `SIGNED` | `SHA256SUMS.sigstore.json` from CI; steps in [VERIFY.md](../security/VERIFY.md). Worn only after CI has verified the artefact | Worn from the release that carries the signature; not for a build you made yourself |
| `ATTESTED` | GitHub build provenance (`actions/attest-build-provenance`) | Worn per release |
| `SBOM` | CycloneDX file attached to each release | Worn per release |
| `NO-TELEMETRY` | no analytics code; list of outbound destinations in the app; `test/security.test.js` | Worn |
| `LOCAL-FIRST` | config and data stay on the analyst machine | Worn |
| `TOR-CAPABLE` | SOCKS5/Tor route for SSH and HTTP ([netproxy.js](../../server/netproxy.js), [TOR.md](../security/TOR.md)) | Worn |
| `FAIL-CLOSED` | proxy kill switch, on by default, no clearnet fallback; tests in `test/security.test.js` | Worn while the kill switch is on (the default) |
| `AUDIT:NONE` | no independent audit | Worn |
| `DISCLOSURE:OK` | [SECURITY.md](../../SECURITY.md), ISO/IEC 29147 structure | Worn |
| `AUDIT:PLANNED` | — | **Not worn**: no audit is planned yet |

## Release and versioning

| Requirement | Evidence | Status |
|---|---|---|
| SHA256SUMS, detached signature, provenance, SBOM, release notes with security changes | `release.yml` | Met |
| Semantic Versioning, `-rc.N`; one version across tag, files, `--version`, About, README | `test/version.test.js`; the build fails if they differ | Met for `--version` and package; package-lock, CHANGELOG and the tag are checked by `scripts/check-version.mjs` in CI |
| Pre-releases never marked Latest | `release.yml` (`--prerelease --latest=false`) | Met |
| Signed tag, nothing uploaded by hand | CI builds from the tag; tag signing depends on the maintainer's key | Partly: commits and tags are not yet all signed |
| Stable gates: RC public 14 / 7 / 1 day, no open Critical/High, data formats frozen and migration-tested | [RELEASE.md](../RELEASE.md) | Process written; the data-format freeze is not yet declared |
| Nothing published is changed or deleted | policy in RELEASE.md | Met |

## Support windows

Strata asks for fixes for the latest stable minor, security fixes for the previous minor for 90 days, and for the previous
major for 6 months. LemonSees is a beta (0.y-style stability): **latest version only** until 1.0. Response targets
(Critical 72 h notice / 7 days fix; High 7 / 30 days; Medium 90 days) are in [SECURITY.md](../../SECURITY.md) as targets, not guarantees.

## Cryptography

| Use | In LemonSees | Allowed by Strata |
|---|---|---|
| Secrets at rest | AES-256-GCM | yes |
| Key derivation | scrypt (N=2¹⁵, r=8, p=1) | yes (Argon2id is preferred; **gap**: no Argon2id yet) |
| Hashes | SHA-256 (FIM, host keys), HMAC-SHA256 (webhooks) | yes |
| Signatures | Sigstore (ECDSA P-256 through cosign, a stated reason: the Sigstore ecosystem) | yes with reason |
| Transport | TLS ≥ 1.2; the app does not offer SSL/TLS 1.0/1.1 | yes (1.3 where the runtime negotiates it) |
| SSH | curve25519, chacha20-poly1305, AES-GCM, HMAC-SHA2 in the default mode | yes; “Modern SSH crypto” off is an explicit operator choice |

No MD5/SHA-1/RC4/3DES/CBC-without-MAC on a path the project controls. The forbidden marketing words are banned in
[AGENTS.md](../../AGENTS.md) and checked in review.

## Named gaps (nothing here is hidden)

1. No independent audit; no certification of anything.
2. KDF is scrypt, not Argon2id (allowed, not preferred).
3. Validated on one real host so far ([VALIDATION.md](../VALIDATION.md)).
4. No CRA-length support period promised; no conformity assessment or CE marking.
5. No automatic updates, by design.
6. Windows and macOS builds are not code-signed (Sigstore signs the checksums, not the installers).
7. Tags and commits are not all signed.

A product moves to a new Strata version at its next minor or major release. Corrections: [SECURITY.md](../../SECURITY.md).
