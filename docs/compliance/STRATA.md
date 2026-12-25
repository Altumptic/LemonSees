# Strata 1.1: where Glinko stands

**Claim: built to Strata 1.1, class B, self-assessed on 2026-12-18 for 3.8.0-rc.3. No independent audit (`AUDIT:NONE`).**

**Name change:** the product was called LemonSees until 21 December 2026. This assessment was written under the old name; the rename changes no claim, label or gap on this page.

Strata (ALT-65) is the Altumptic Product Security Baseline, version 1.1, in force since 10 December 2026. Source:
<https://altumptic.com/standards>. Strata is not a certification, and this page is a self-assessment: the author of the
product read the standard and the repository side by side. An unmet MUST means a label may not be worn; an unmet SHOULD
needs a written exception with an end date. Gaps are listed, not hidden.

Naming: the standard is **Strata** (ALT-65). Its product classes are labelled PSB-A to PSB-E (the letters come from the
earlier name, Product Security Baseline). Class **PSB-B** = security operations and infrastructure: the full baseline.
This page and the standard's own table of self-assessments name the same gaps for Glinko (checked against
<https://altumptic.com/standards> on 2026-12-12; that page lists its own Glinko self-assessment as last checked
9 December 2026).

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
| `SBOM` | CycloneDX file attached to each release, made by `@cyclonedx/cyclonedx-npm` 1.19.3 (its default format is CycloneDX 1.7; the workflow does not pin the format version) | Worn per release |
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
| Stable gates: RC public 14 / 7 / 1 day, no open Critical/High, data formats frozen and migration-tested | [RELEASE.md](../RELEASE.md) | Process written; applied to 3.7.0 (nine days public before it became stable). 3.8.0 changes data files, with a tested migration from 3.7 (`test/reliability.test.js`), and was never released as stable. **Exception for 3.9.1:** stable on 2026-12-23, one day after rc.4 instead of 7, decided by the owner, because the stable 3.7.0 leaks the operator's address and a security fix has no soak time ([SECURITY.md](../../SECURITY.md#if-a-vulnerability-is-being-exploited)). **Exception for 3.10.0:** stable on 2026-12-24, the same day as rc.1 instead of 14 days, decided by the owner; ssh2 2.0.0 entered after rc.1. 3.10.1 is a security fix and had no candidate |
| Nothing published is changed or deleted | policy in RELEASE.md | Met |

## Support windows

Strata asks for fixes for the latest stable minor, security fixes for the previous minor for 90 days, and for the previous
major for 6 months. Glinko follows this from 3.7.0: the previous stable minor gets security and data-loss fixes for 90 days
(dates in [SECURITY.md](../../SECURITY.md#supported-versions)). One maintainer does this, without a service level. Response targets
(Critical 72 h notice / 7 days fix; High 7 / 30 days; Medium 90 days) are in [SECURITY.md](../../SECURITY.md) as targets, not guarantees.

## Cryptography

| Use | In Glinko | Allowed by Strata |
|---|---|---|
| Secrets and all data files at rest | AES-256-GCM | yes |
| Key derivation | scrypt: vault N=2¹⁷, r=8, p=1 with a random salt per installation; backups the same (N=2¹⁵ before 3.9.1; old files still open) | yes (Argon2id is preferred; **gap**: no Argon2id yet) |
| Hashes | SHA-256 (FIM, host keys), HMAC-SHA256 (webhooks) | yes |
| Signatures | Sigstore (ECDSA P-256 through cosign, a stated reason: the Sigstore ecosystem) | yes with reason |
| Transport | TLS ≥ 1.2; the app does not offer SSL/TLS 1.0/1.1 | yes (1.3 where the runtime negotiates it) |
| SSH | curve25519, chacha20-poly1305, AES-GCM, HMAC-SHA2 in the default mode | yes; “Modern SSH crypto” off is an explicit operator choice |

No MD5/SHA-1/RC4/3DES/CBC-without-MAC on a path the project controls. Strata forbids four marketing phrases
("military-grade", "unhackable", "100% anonymous", and "AI-secured" without substance). [AGENTS.md](../../AGENTS.md)
bans "military-grade" and other unverifiable claims, and review checks the rest. A search of the repository on 2026-12-12
found "100% anonymous" only in negation ([THREAT-MODEL.md](../security/THREAT-MODEL.md), [TOR.md](../security/TOR.md))
and none of the other three.

## Named gaps (nothing here is hidden)

1. No independent audit; no certification of anything.
2. KDF is scrypt, not Argon2id (allowed, not preferred).
3. Validated on two real hosts and on CI machines, not on a production fleet ([VALIDATION.md](../VALIDATION.md)).
4. No conformity assessment or CE marking. Security fixes are promised until December 2031 ([SECURITY.md](../../SECURITY.md#supported-versions)).
5. No automatic updates, by design.
6. Windows and macOS builds are not code-signed (Sigstore signs the checksums, not the installers).
7. Tags and commits are not all signed.
8. An older encrypted data file can be put back by someone who can write to the data directory (threat T18).

## Exceptions (unmet SHOULD, each with an end date)

| Exception | Why | Ends |
|---|---|---|
| Argon2id for passphrases | Not in the Node version the desktop shell ships; a native module would break the one-build-for-all rule | Reviewed at the next minor release, at the latest 2027-06-30 |
| Code signing for Windows and macOS | Needs a certificate bought by the maintainer | 2027-06-30 |
| All commits and tags signed | Merge commits on `main` are signed by GitHub; the maintainer's tags are not | 2027-03-31 |

A product moves to a new Strata version at its next minor or major release. Corrections: [SECURITY.md](../../SECURITY.md).
