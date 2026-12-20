# Standards and regulations: where LemonSees stands

**LemonSees holds no certificate and has not been audited (`AUDIT:NONE`).** These pages say, line by line, what the product
does that lines up with a standard or a law, what it does only in part, and what is missing, with the evidence for each
line. They follow the approach of Altumptic's own statement
([ALT-101](https://altumptic.com/research/altumptic-standards-iso-gdpr-nis2-cra-status-2026)): a standard you are not
certified to is a direction, not a badge. This is a technical reading, not legal advice.

| Framework | What it is for LemonSees | Status in one line | Page |
|---|---|---|---|
| EU Cyber Resilience Act, Regulation (EU) 2024/2847 | Rules for products with digital elements: essential requirements (Annex I) and vulnerability handling | Most Annex I lines met in practice; support period stated (until December 2031); CRA reporting procedure in draft; no conformity assessment | [CRA.md](CRA.md) |
| GDPR, Regulation (EU) 2016/679 | LemonSees processes personal data of the people who log in to your servers (addresses, account names) | The operator is the controller; LemonSees sends nothing to Altumptic. Built-in support for minimisation, retention, security and erasure | [GDPR.md](GDPR.md) |
| NIS2, Directive (EU) 2022/2555 | Obligations of essential and important entities that might use LemonSees | LemonSees can support several Article 21 measures for its users; it does not make anyone compliant | [NIS2.md](NIS2.md) |
| ISO/IEC 27001:2022 | Information security management; Annex A controls | Not certified. Table of Annex A controls the product helps an operator with, and of the practice used to build it | [ISO27001.md](ISO27001.md) |
| ISO/IEC 29147:2018, 30111:2019 | Vulnerability disclosure and handling (guidance, not certifiable) | The policy follows their structure: [SECURITY.md](../../SECURITY.md). Both are reported to be under revision (secondary and iso.org search results, not fully verified) | [CRA.md](CRA.md#part-ii--vulnerability-handling) |
| WCAG 2.2, EN 301 549, Directive (EU) 2019/882 | Accessibility of the interface | Automated checks clean on every page; no manual audit; no conformance claim | [ACCESSIBILITY.md](ACCESSIBILITY.md) |
| Strata 1.1 (ALT-65), the Altumptic Product Security Baseline | The lab's own release standard, in force since 2026-12-10. Not a certification | Built to Strata 1.1, class B (label `PSB-B`), self-assessed 2026-12-12; named gaps and proposed exceptions listed | [STRATA.md](STRATA.md) |

Every date, article and version on these pages was re-checked on **2026-12-12**; the source and check date for each is
in [SOURCES.md](SOURCES.md). Where a source could not be read (for example the ISO catalogue refuses automated access),
the page says so instead of asserting the fact.

## What would change these answers

- An independent security audit or penetration test (none yet).
- Runs on more real servers than the one recorded in [VALIDATION.md](../VALIDATION.md).
- Platform signing (Authenticode, Apple notarisation), which needs certificates the project does not have.
- A legal opinion on whether the CRA applies to a free, open-source tool from a lab that also sells security work.

Corrections are welcome: [SECURITY.md](../../SECURITY.md) lists the channels, including altumptic@gmail.com.
