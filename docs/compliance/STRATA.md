# Strata 1.1: where LemonSees stands

**Claim: built to Strata 1.1, class B, self-assessed on 2026-12-12. No independent audit (`AUDIT:NONE`).**

Strata (ALT-65) is the Altumptic Product Security Baseline, version 1.1, in force since 10 December 2026. Source:
<https://altumptic.com/standards>. Strata is not a certification, and this page is a self-assessment: the author of the
product read the standard and the repository side by side. An unmet MUST means a label may not be worn; an unmet SHOULD
needs a written exception with an end date. Gaps are listed, not hidden.

Naming: the standard is **Strata** (ALT-65). Its product classes are labelled PSB-A to PSB-E (the letters come from the
earlier name, Product Security Baseline). Class **PSB-B** = security operations and infrastructure: the full baseline.
This page and the standard's own table of self-assessments name the same gaps for LemonSees (checked against
<https://altumptic.com/standards> on 2026-12-12; that page lists its own LemonSees self-assessment as last checked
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
| Stable gates: RC public 14 / 7 / 1 day, no open Critical/High, data formats frozen and migration-tested | [RELEASE.md](../RELEASE.md) | Process written; the data-format freeze is not yet declared |
| Nothing published is changed or deleted | policy in RELEASE.md | Met |

## Support windows

Strata asks for all fixes for the latest stable minor, security and data-loss fixes for the previous minor for 90 days after
the next minor ships, security fixes for the previous major for 6 months (12 months for class A), no backports for
betas and release candidates, and "latest version only" for early 0.y.z versions. LemonSees is labelled beta but is
numbered 3.x, so the 0.y.z row does not literally apply: [SECURITY.md](../../SECURITY.md) applies the 90-day rule to the
previous stable minor (3.4.x) and gives pre-releases no backports. That table still says "90 days after 3.7.0 is released"
instead of a calendar date; Strata asks for real dates, so it must be filled in when 3.7.0 ships (gap 8 below). Response
targets (Critical 72 h notice / 7 days fix; High 7 / 30 days; Medium 90 days) are in [SECURITY.md](../../SECURITY.md) as
targets, not guarantees; Strata asks that a missed target be stated in the release notes.

## Cryptography

| Use | In LemonSees | Allowed by Strata |
|---|---|---|
| Secrets at rest | AES-256-GCM | yes |
| Key derivation | scrypt (N=2¹⁵, r=8, p=1) | yes (Argon2id is preferred; **gap**: no Argon2id yet) |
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
3. Validated on one real host so far ([VALIDATION.md](../VALIDATION.md)).
4. No CRA-length support period promised; no conformity assessment or CE marking.
5. No automatic updates, by design.
6. Windows and macOS builds are not code-signed (Sigstore signs the checksums, not the installers).
7. Tags and commits are not all signed.
8. The support table in SECURITY.md gives a rule ("90 days after 3.7.0 is released"), not a calendar date.

## Exceptions (proposed: the maintainer decides)

Strata asks that an unmet SHOULD has a written exception with a reason, a compensating control and an end date. The rows
below are **proposals written by the assessor for the maintainer to confirm, change or reject**; none of them is in
force until the maintainer accepts it, and the end dates are proposals, not commitments. If an item is a MUST and not a
SHOULD, an exception does not make the label true: the label is removed instead (see "Labels worn by this release").

| ID | Gap | Reason | Compensating control | Proposed end date |
|---|---|---|---|---|
| EXS-1 | No Argon2id for key derivation (Strata lists scrypt as allowed and Argon2id as preferred, so this may not even be an unmet SHOULD; it is recorded so that it has an end date) | Needs a new dependency; not evaluated yet | Encrypted backups use scrypt with N=2¹⁵, r=8, p=1 and a random salt. With `LEMONSEES_MASTER_KEY` the vault key is derived by Node's `scryptSync` defaults (N=2¹⁴, r=8, p=1) and a fixed, public salt (`server/vault.js`), so the passphrase must be long and random; otherwise the vault key is 256 random bits (OS keychain in the desktop app, or a key file with mode 0600) ([SECURITY-NOTES §2](../security/SECURITY-NOTES.md)) | 2027-06-30 |
| EXS-2 | Tags and commits are not all signed (gap 7) | Tag signing depends on a maintainer key that is not set up everywhere | Releases are built by CI from the tag, never uploaded by hand; checksums signed with Sigstore; build provenance; branch protection | 2027-03-31 |
| EXS-3 | No CRA-length support period (gap 4) | One maintainer; the project is a beta | The window in SECURITY.md is stated and honest; the decision is due before the CRA's main obligations apply ([CRA.md](CRA.md#support-period-article-138)) | 2027-09-30, which is before 2027-12-11 |
| EXS-4 | Windows and macOS installers are not code-signed (gap 6; this is existing exception EX-003 in [SECURITY-NOTES §7](../security/SECURITY-NOTES.md), which so far has no date) | No code-signing certificate | SHA256SUMS signed with Sigstore, build provenance, steps in [VERIFY.md](../security/VERIFY.md) | 2027-06-30, or when a certificate exists, whichever is first |

A product moves to a new Strata version at its next minor or major release. Corrections: [SECURITY.md](../../SECURITY.md).
