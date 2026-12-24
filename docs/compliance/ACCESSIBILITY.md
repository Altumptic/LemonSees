# Accessibility (WCAG 2.2, EN 301 549)

**No conformance claim.** Automated testing finds only part of accessibility problems, and no manual or third-party audit
has been done. This page says what was tested, what was fixed and what is known to be missing.

**Last verified: 2026-12-12 (references only).** WCAG 2.2 is a W3C Recommendation (first published 5 October 2023; the
current republication is dated 12 December 2024). The success criteria cited here (1.3.1, 1.4.3, 1.4.10, 2.1.1, 2.5.8,
4.1.2) exist in 2.2 with those names; 4.1.1 Parsing was removed in 2.2. Sources: [SOURCES.md](SOURCES.md).

**EN 301 549 and the law.** EN 301 549 V3.2.1 (2021) is still the version cited in the Official Journal for Directive
(EU) 2016/2102 according to the Commission page checked on 2026-12-12. A new version, V4.1.1, based on WCAG 2.2 Level
AA, was published by ETSI on 2 September 2026 according to the Irish National Disability Authority; it takes legal effect
only when the Commission cites it in the Official Journal (the same source expects 16 December 2026, which this page has
not verified). Directive (EU) 2019/882 (European Accessibility Act) applies from 28 June 2025 (Article 31) to consumer
products and services listed in it; whether it applies to a self-hosted security console is not decided here, and no
conformance claim is made either way.

## What was tested (2026-12-18, version 3.8.0-rc.1)

- Tool: axe-core 4.10.3, rules tagged WCAG 2.0, 2.1 and 2.2 at levels A and AA.
- Note (3.10.0-rc.1): the automated axe-core run below was made with the two previous themes; for Glass, Calm and Editorial only the token contrast test has run.
- Scope: 35 pages of the interface in demo mode (all except the terminal), in the light and in the dark theme, at the
  default interface scale. 16 main pages were also checked for sideways overflow at a width of 390 px.
- Result: one problem, white letters on light brand colours on the Integrations page (3.0:1). Fixed: those letters are
  now dark.

## What was fixed for this release

| Problem found | Success criterion | Fix |
|---|---|---|
| The brand orange had a contrast of 4.0:1 for text and white button labels | 1.4.3 Contrast (minimum) | Text and buttons use a darker clay (`#984b2a`, at least 4.6:1 on every surface); the lighter brand clay stays for charts only |
| Secondary text drawn at 60–70 % opacity (down to 3.1:1) | 1.4.3 | Opacity removed; one muted colour that passes on every surface |
| White labels on chart tiles and MITRE heat cells | 1.4.3 | Labels sit on their own surface, or heat cells stay light enough for dark text |
| 20 drop-down lists without a name | 4.1.2 Name, role, value | Every list has a label |
| Rule and playbook switches without a name | 4.1.2 | Switches are named after their rule and announce on/off |
| Sliders without a name | 1.3.1, 4.1.2 | Each slider is named by its visible label |
| Scrollable tables and logs not reachable by keyboard | 2.1.1 Keyboard | They take focus and have a name |

## Known limits

- **Not tested with a screen reader** (NVDA, JAWS, VoiceOver) or by people who use assistive technology.
- Charts carry their numbers in nearby text and tooltips, but there is no table alternative for every chart yet.
- The world map on the Threats page is visual; the same data is in the "Top attacking IPs" list.
- Reflow at 400 % zoom (1.4.10) was not checked systematically; the interface has its own scale setting (80–150 %).
- One axe rule (target size, 2.5.8) gives a false result because the interface scale uses CSS `zoom`; the buttons are
  40 px or larger.

## Known deviations

- **Primary button colour (1.4.3).** White 13.5 px bold text on the brand terracotta #C4643A (`--cta`) is about 4.0:1, below the
  4.5:1 required for normal text. Accepted by the owner on 22 December 2026 for the one primary button per screen and the avatar;
  the hover state (#B35832) reaches 4.5:1. Using #B65830 (4.7:1) would remove it.
- **Chart fills (1.4.11).** `--chart-suspicious` (#D9884F, about 2.8:1 on white) is below 3:1 as non-text contrast; every value is
  also printed as a number or listed as text.

## Re-running the check

Start the UI (`npm run dev`), turn on demo mode, load `axe-core` into the page and run it on each route with the tags
above. Report a problem through [SECURITY.md](../../SECURITY.md#support-test-reports-and-questions) or
contact@altumptic.com.
