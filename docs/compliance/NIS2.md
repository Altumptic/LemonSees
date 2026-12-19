# NIS2 (Directive (EU) 2022/2555): what LemonSees can support

NIS2 places duties on essential and important entities, not on tools. LemonSees cannot make an entity compliant. It can
supply evidence and controls for some of the measures in **Article 21(2)**, and its own release evidence helps with the
supply-chain checks an entity must do on its suppliers (Article 21(2)(d) and (3)). Not legal advice.

**Last verified: 2026-12-12.** The lettering and wording of Article 21(2)(a) to (j), the Article 23(4) clocks and the
Article 41(1) dates were checked against the Directive on EUR-Lex ([SOURCES.md](SOURCES.md)).

**Transposition.** Member States had to adopt national measures by 17 October 2024 and apply them from 18 October 2024
(Article 41(1)). Which country has done so is not tracked here: the Commission's transposition page (last updated
2026-11-23) records the reasoned opinions sent on 7 May 2025 to 19 Member States, and does not give a current count. An
entity must follow the law of its own Member State, which may add to the Directive.

| Article 21(2) measure | What LemonSees provides | What it does not |
|---|---|---|
| (a) Risk analysis and security policies | Posture, vulnerability and SSH hygiene findings per host, exportable | Policies, risk register |
| (b) Incident handling | Incidents from brute-force, suspicious logins, SSH changes, file integrity and custom rules; notifications to your channels; MITRE ATT&CK mapping | An incident response plan or a reporting workflow to the CSIRT |
| (c) Business continuity, backup | Alerts on full disks and lost hosts; full encrypted backup of LemonSees' own data | Backup of your servers |
| (d) Supply chain security | For LemonSees itself: SBOM, Sigstore-signed checksums, build provenance, disclosure policy, threat model | An assessment of your other suppliers |
| (e) Security in development and maintenance, vulnerability handling and disclosure | Vulnerability view per host; for LemonSees itself: [SECURITY.md](../../SECURITY.md) and Strata 1.1 ([STRATA.md](STRATA.md)) | Patch management on your hosts (LemonSees changes nothing on them) |
| (f) Assessing the effectiveness of measures | Trends, compliance views, audit log with chain verification | Audits |
| (g) Cyber hygiene and training | SSH hygiene: weak and unknown keys, root and password login, stale keys | Training |
| (h) Cryptography | Finds weak SSH keys; uses AES-256-GCM, SHA-256 and TLS itself | A cryptography policy |
| (i) Access control, asset management | Inventory of hosts and of SSH keys per account, with an expected-keys list | Identity management, HR security |
| (j) Multi-factor authentication | Flags password authentication and empty passwords on SSH | MFA itself |

## Reporting (Article 23)

An entity must give an early warning within 24 hours of becoming aware of a significant incident, an incident
notification within 72 hours and a final report no later than one month after the incident notification (Article 23(4)).
LemonSees timestamps incidents and keeps a verifiable audit trail, which helps to establish "becoming aware"; sending
the reports is outside the product. The Digital Omnibus proposal would change how reports are submitted (the Council's
mandate of 21 October 2026 proposes national entry points); it is not law, and the clocks above are those of the
Directive today.

## Is Altumptic itself in scope?

On Altumptic's reading, no: by size the lab is below the thresholds for essential and important entities
([ALT-101](https://altumptic.com/research/altumptic-standards-iso-gdpr-nis2-cra-status-2026)).
