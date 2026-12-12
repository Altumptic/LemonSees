# Sources used by the compliance pages

Every external source behind a date, article, number or version on the pages in this folder, the security notes and the
README. **Checked** is the date the source was read for this refresh. "Read" means the page text was fetched and the
fact found in it; "Not read" means the source refused access or the fact was only found in secondary reports, and the
page that relies on it says so. This is a technical reading, not legal advice.

## Law and regulation (EU)

| Source | URL | What it supports | Status of the check | Checked |
|---|---|---|---|---|
| Regulation (EU) 2024/2847 (Cyber Resilience Act), EUR-Lex | <https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32024R2847> | Recitals 18 and 19 (free and open-source software, stewards); Article 13(8) support period (at least five years unless shorter expected use; end date stated, 13(19)); Article 14(2) and 14(4) clocks (24 h, 72 h, 14 days after a corrective or mitigating measure, one month after the incident notification); Article 71: entry into force 10 December 2024 (twentieth day after publication; signed 23 October 2024), application 11 December 2027, Article 14 from 11 September 2026, Chapter IV (Articles 35 to 51) from 11 June 2026; Annex I Part I point 2 (a) to (m) and Part II (1) to (8) headings; Annex III classes (Class I includes network management systems and SIEM) | Read | 2026-12-12 |
| Commission: CRA reporting obligations | <https://digital-strategy.ec.europa.eu/en/policies/cra-reporting> | Reporting clocks; SRP operational from 11 September 2026; report goes to the CSIRT of the main establishment; delegated act of 11 December 2025 on delaying dissemination; steward duties from 11 December 2027 | Read | 2026-12-12 |
| Commission: Cyber Resilience Act | <https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act> | Entry into force 10 December 2024; reporting from 11 September 2026; main obligations 11 December 2027; practical guidance published 27 July 2026 | Read (open-source card truncated) | 2026-12-12 |
| ENISA: CRA Single Reporting Platform launched | <https://www.enisa.europa.eu/news/the-cra-single-reporting-platform-is-launched> | Initial operating capability deployed 11 September 2026; report once; stewards under Article 24(3) from 11 December 2027 | Read | 2026-12-12 |
| CEN-CENELEC: CRA standardisation request accepted | <https://www.cencenelec.eu/news-events/news/2025/newsletter/ots-62-cra/> | A standardisation request for the CRA is with CEN, CENELEC and ETSI | Found in search results, page not read | 2026-12-12 |
| Harmonised standards status (EN 40000-1 series) | no primary source found | Only secondary reports; **no verified Official Journal citation**. Not asserted | Not verified | 2026-12-12 |
| Regulation (EU) 2016/679 (GDPR), EUR-Lex | <https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679> | Recital 49; Articles 5(1)(c), (e), (f), 6(1)(f), 17, 25, 30, 32 and the title of Chapter V | Read | 2026-12-12 |
| Directive (EU) 2022/2555 (NIS2), EUR-Lex | <https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32022L2555> | Article 21(2)(a) to (j) and 21(3); Article 23(4) clocks (24 h, 72 h, final report no later than one month after the incident notification); Article 41(1): transposition 17 October 2024, application from 18 October 2024; Directive 2016/1148 repealed by Article 44 | Read | 2026-12-12 |
| Commission: NIS transposition | <https://digital-strategy.ec.europa.eu/en/policies/nis-transposition> | Reasoned opinions of 7 May 2025 to 19 Member States; page last updated 2026-11-23; no current count | Read | 2026-12-12 |
| Council press release, 21 October 2026: digital rulebook, position to simplify data protection, privacy and cyber reporting rules | <https://www.consilium.europa.eu/en/press/press-releases/2026/10/21/digital-rulebook-council-agrees-position-to-simplify-data-protection-privacy-and-cyber-reporting-rules/> | Council negotiating position on the Digital Omnibus: national entry points instead of a single EU entry point, EU information point; ready to negotiate when Parliament has a position (procedures 2025/0359 and 2025/0360 (COD)) | Seen in search result summary, page not fetched in full | 2026-12-12 |
| Parliament position on the Digital Omnibus | no primary source found | Only secondary reports. Not asserted | Not verified | 2026-12-12 |
| Directive (EU) 2019/882 (European Accessibility Act), EUR-Lex | <https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32019L0882> | Transposition 28 June 2022 and application 28 June 2025 (Article 31, not 32); Article 32 transitional measures to 28 June 2030 | Read | 2026-12-12 |
| Commission: changes to the accessibility standard | <https://digital-strategy.ec.europa.eu/en/policies/changes-accessibility-standard> | EN 301 549 V3.2.1 (August 2021) is the last version it records as referenced; a new version has legal effect only once referenced in the Official Journal | Read (page last updated 2026-11-23) | 2026-12-12 |
| NDA Ireland: EN 301 549 published | <https://nda.ie/news/en301549-published> | EN 301 549 V4.1.1 published 2 September 2026, based on WCAG 2.2 Level AA; expected citation in the Official Journal on 16 December 2026 (the expected date is the NDA's statement, not verified at the Official Journal) | Read, secondary (national body) | 2026-12-12 |

## Standards and specifications

| Source | URL | What it supports | Status of the check | Checked |
|---|---|---|---|---|
| WCAG 2.2, W3C Recommendation | <https://www.w3.org/TR/WCAG22/> | Success criteria 1.3.1, 1.4.3, 1.4.10, 2.1.1, 2.5.8, 4.1.2 and their names; 4.1.1 Parsing removed; republication dated 12 December 2024 (first published 5 October 2023, from W3C's dated Recommendation history) | Read | 2026-12-12 |
| ISO/IEC 27001:2022, ISO catalogue | <https://www.iso.org/standard/27001> | Edition 2022; Annex A with 93 controls in 4 themes (37 organizational, 8 people, 14 physical, 34 technological) | **Not read: iso.org returned HTTP 403.** Counts from several secondary sources (ANSI blog, vendor guides) that agree; control names as commonly published, not re-read in the paid standard | 2026-12-12 |
| ISO/IEC 27001:2022/Amd 1:2024 (climate action changes) | <https://www.iso.org/standard/88435.html> | The amendment exists (February 2024) | Seen in search results only | 2026-12-12 |
| ISO/IEC 29147:2018 | <https://www.iso.org/standard/72311.html> | Vulnerability disclosure; reported confirmed in 2024 and under revision (stage 90.92) | **Not read: HTTP 403.** Search-result summary only | 2026-12-12 |
| ISO/IEC 30111:2019 | <https://www.iso.org/standard/69725.html> | Vulnerability handling processes; a working draft of a replacement is listed on iso.org | **Not read: HTTP 403.** Search-result summary only | 2026-12-12 |
| RFC 9116, security.txt | <https://www.rfc-editor.org/rfc/rfc9116> | Published April 2022, Informational; `Contact` and `Expires` required; `Expires` should be less than a year ahead; file under `/.well-known/`; HTTPS | Read | 2026-12-12 |
| CycloneDX specification overview | <https://cyclonedx.org/specification/overview/> | Current version 1.7 (released 2025-10-21); ECMA-424 published 2025-12-10 | Read | 2026-12-12 |
| `@cyclonedx/cyclonedx-npm` 1.19.3 readme (npm registry) | <https://www.npmjs.com/package/@cyclonedx/cyclonedx-npm/v/1.19.3> | The tool that makes the release SBOM: default spec version 1.7 (choices 1.2 to 1.7); read through `npm view` | Read | 2026-12-12 |
| SLSA specification | <https://slsa.dev/spec/v1.2/> | v1.0 is marked retired and v1.2 (Build Track and Source Track) is shown as approved/current. **Strata 1.1 still names SLSA v1.0** | Read | 2026-12-12 |
| NIST SP 800-218 (SSDF 1.1), final | <https://csrc.nist.gov/pubs/sp/800/218/final> | Final, February 2022; no withdrawal notice | Read | 2026-12-12 |
| NIST SP 800-218 Rev. 1 (SSDF 1.2), initial public draft | <https://csrc.nist.gov/pubs/sp/800/218/r1/ipd> | Initial public draft published 2025-12-17; comments closed 2026-01-30; no final version found | Read | 2026-12-12 |

## Altumptic's own statements

| Source | URL | What it supports | Status of the check | Checked |
|---|---|---|---|---|
| Strata, the Altumptic Product Security Baseline (ALT-65), version 1.1 | <https://altumptic.com/standards> | Principles P1 to P6; classes PSB-A to PSB-E; labels; release artefacts; versioning and support windows; response targets; MUST/SHOULD and exceptions rule; cryptography table; forbidden wording; standards alignment; self-assessment table (LemonSees class B, last checked 9 December 2026); effective 10 December 2026 | Read | 2026-12-12 |
| ALT-101, status of ISO/IEC 27001, GDPR, NIS2 and CRA | <https://altumptic.com/research/altumptic-standards-iso-gdpr-nis2-cra-status-2026> | Altumptic's reading: CRA probably does not cover its free open-source tools but this is uncertain; below the NIS2 thresholds by size; reporting duty since 11 September 2026; general obligations 11 December 2027; support period to be settled before that date. Page published 2026-12-05, updated 2026-12-09 and 2026-12-10; the page itself says its legal reading needs a lawyer's review | Read | 2026-12-12 |

## Known issues found while checking

- `public/.well-known/security.txt` has `Canonical:` pointing to `SECURITY.md` on GitHub. RFC 9116 defines `Canonical` as
  the URI of the `security.txt` file itself. This is a file under `public/`, outside the scope of this documentation
  refresh; it is reported to the maintainer.
- The Strata page names SLSA v1.0 as the build-track reference, while the SLSA site marks v1.0 as retired. This is a
  question for the standard's author, not a fault in LemonSees.
