# Cyber Resilience Act (Regulation (EU) 2024/2847): readiness of LemonSees

**Status: no conformity assessment, no EU declaration of conformity, no CE marking.** This page compares the product with
the essential requirements of Annex I, as a self-check. It is a technical reading, not legal advice.

**Last verified against primary sources: 2026-12-12.** Every date, article and annex line below was checked against the
text on EUR-Lex; sources and check dates are in [SOURCES.md](SOURCES.md). Section "Developments to 2026-12-12" lists what
changed after the Act was published.

## Does the CRA apply?

Probably not today, but not certainly. LemonSees is free, open-source software under the MIT licence. The CRA applies to
products made available "in the course of a commercial activity", and open-source software developed or supplied outside
such an activity is excluded: Recital 18 says that providing unmonetised free and open-source software is not a
commercial activity, and that regular releases or financial support from manufacturers do not by themselves make it one;
Recital 19 gives "open-source software stewards" a lighter regime. Altumptic also sells security work, which makes the
line less clear ([ALT-101](https://altumptic.com/research/altumptic-standards-iso-gdpr-nis2-cra-status-2026)). The project
therefore plans as if the requirements applied.

Key dates (Article 71): the Regulation entered into force on **10 December 2024**; Article 14 (reporting by
manufacturers) applies from **11 September 2026**; the rest applies from **11 December 2027**, except Chapter IV
(notified bodies, Articles 35 to 51), which applies from 11 June 2026. Steward reporting under Article 24(3) starts
11 December 2027 (see the ENISA and Commission pages in [SOURCES.md](SOURCES.md)).

A product that monitors and reacts to security events may fall into the "important products" lists of Annex III. Class I
of Annex III names network management systems and security information and event management (SIEM) systems, which is
close to what LemonSees does; whether it applies is an open question. It would change the conformity procedure, not the
requirements below.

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
| (2) Remediate without delay; security fixes separate where feasible | Strata 1.1 versioning: a security fix is a PATCH and never waits for a feature release | Met in policy; one maintainer |
| (3) Regular tests and reviews | CI, CodeQL, fuzzing, differential tests; [VALIDATION.md](../VALIDATION.md) for real hosts | Met in practice |
| (4) Disclose fixed vulnerabilities | GitHub Security Advisories, CHANGELOG "Security" section with identifiers | Met (one advisory published so far) |
| (5) Coordinated disclosure policy | [SECURITY.md](../../SECURITY.md), following the structure of ISO/IEC 29147 | Met |
| (6) Contact address for reports | Private advisories; altumptic@gmail.com; `/.well-known/security.txt` | Met |
| (7) Secure distribution of updates | Releases built by CI only, SHA256SUMS signed with Sigstore, build provenance attestations | Met (no platform code signing yet) |
| (8) Updates without delay and free of charge, with advisories | All releases are free; advisories name affected versions | Met |

## Reporting (Article 14)

If LemonSees were in scope, an actively exploited vulnerability (Article 14(2)) would need an early warning within 24
hours of becoming aware, a notification within 72 hours, and a final report within 14 days after a corrective or
mitigating measure is available. A severe incident (Article 14(4)) has the same 24 and 72 hours and a final report within
one month after the incident notification. Reports go through the single reporting platform. The steps the maintainer
follows are in [SECURITY.md](../../SECURITY.md#if-a-vulnerability-is-being-exploited). Which Member State's authority
receives the report for a manufacturer outside the Union is an open question: the Commission page says the report goes to
the CSIRT of the manufacturer's main establishment, and this page has not checked how that is decided for a manufacturer
without an establishment in the Union.

## Support period (Article 13(8))

The CRA expects the support period to match the expected time of use, at least five years unless the product is expected
to be used for less (and the end date must be stated). The maintainer decided on 2026-12-20: security fixes for **at least five years,
until December 2031**, delivered in the newest stable version ([SECURITY.md](../../SECURITY.md#supported-versions)).

Open: the CRA counts from the day a product is placed on the market. If it applies to LemonSees, versions published later need a later
end date, so the date must be reviewed before 11 December 2027.

## Developments to 2026-12-12

Only items with a primary source (EUR-Lex, the Commission, ENISA, the Council) are stated as fact. Check dates and URLs
are in [SOURCES.md](SOURCES.md).

| Development | What the source says | Effect on this page |
|---|---|---|
| ENISA Single Reporting Platform | ENISA deployed the *initial operating capability* of the platform on 11 September 2026; manufacturers report actively exploited vulnerabilities and severe incidents through it, once; ENISA announces further functions "over the coming months" | The reporting steps in [SECURITY.md](../../SECURITY.md#if-a-vulnerability-is-being-exploited) use this platform where the CRA applies. Nothing has been reported through it by LemonSees |
| Commission delegated act | The Commission page says a delegated act adopted on 11 December 2025 sets the conditions for delaying dissemination of a report between CSIRTs on justified cybersecurity grounds | None for LemonSees |
| Commission guidance | The Commission page says practical guidance for manufacturers was published on 27 July 2026, and refers to Commission FAQs on reporting | Not yet read line by line against LemonSees; whether a free tool from a lab that also sells security work is "commercial" should be checked against it |
| Open-source stewards | Reporting duties for stewards under Article 24(3) apply from 11 December 2027 (ENISA, Commission) | Relevant only if Altumptic were a steward; not decided |
| Harmonised standards | A standardisation request is with CEN, CENELEC and ETSI. This page found only secondary reports (trade and consultancy sites) that the EN 40000-1 series is being finalised or published, and **no verified citation in the Official Journal**, which is what would give a presumption of conformity | **Not claimed**: LemonSees cites no harmonised standard and does not claim presumption of conformity |
| Digital Omnibus (Commission proposal, procedures 2025/0359 and 2025/0360 (COD)) | On 21 October 2026 the Council agreed its negotiating position. It replaces the proposed single EU entry point for incident reports with national entry points plus an EU information point, and is ready to negotiate once the Parliament has a position (Council press release). The Parliament position was not found in a primary source | Proposals only, not law. They concern the NIS2 and GDPR reporting channels; this page has not verified any change to Article 14 of the CRA. Re-check before relying on the reporting steps |

Not found in a primary source and therefore not asserted: any implementing act that changes Annex I, a final list of
harmonised standards, and the date the Digital Omnibus could apply.
