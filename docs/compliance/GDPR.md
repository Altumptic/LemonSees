# GDPR (Regulation (EU) 2016/679): using LemonSees with personal data

**Who is responsible.** LemonSees runs on your machine and sends nothing to Altumptic. When you monitor servers, **you**
(or your organisation) are the controller of the personal data it collects. Altumptic is not a processor for that data:
it never receives it. This page explains what the product does to help you meet your duties. It is not legal advice.

**Last verified: 2026-12-12.** Article numbers and titles (5(1)(c), (e), (f), 6(1)(f), 17, 25, 30, 32, Chapter V) and
Recital 49 were checked against the text on EUR-Lex ([SOURCES.md](SOURCES.md)). Pending reform: the Digital Omnibus
proposal would change GDPR breach notification (the Council's position of 21 October 2026 is a negotiating mandate, not
law); nothing on this page depends on it.

## Personal data LemonSees can hold

| Data | Whose | Why | Where | How long |
|---|---|---|---|---|
| Source IP addresses and account names from SSH logs | People who log in to your servers, and attackers | Detect attacks and suspicious logins (Article 6(1)(f) legitimate interest in security is the usual basis; Recital 49) | Incidents and audit log, encrypted on your machine | Incidents: until you close and the retention removes them (*Settings → SOC*). Audit: retention setting, default 90 days |
| Account names and public-key comments from `authorized_keys` | Users of your servers | SSH hygiene | `ssh-hygiene.json`, encrypted | Until the next scan or until you erase it |
| Host names, addresses, SSH user names | Your own staff | Connecting to servers | `hosts.json` (secrets inside encrypted) | Until you remove the host |

The complete inventory is in [PRIVACY.md](../legal/PRIVACY.md).

## What the product does for you

| Principle or article | How LemonSees helps |
|---|---|
| Data minimisation, Art. 5(1)(c) | Raw `authorized_keys` is never stored, only the parsed result; key comments are masked in exports by default; no telemetry |
| Storage limitation, Art. 5(1)(e) | Audit retention (default 90 days) and **incident retention**: closed incidents older than the number of days you choose are deleted |
| Integrity and confidentiality, Art. 5(1)(f), Art. 32 | Encryption at rest (AES-256-GCM), hash-chained audit log, loopback-only by default, CSP and Trusted Types in the UI |
| Data protection by design and by default, Art. 25 | Local-first, no account, no cloud; geo-IP and every integration are off until you turn them on |
| Right to erasure, Art. 17; storage limitation | **Erase all data** removes every file LemonSees keeps; the encrypted backup lets you export first |
| Records of processing, Art. 30 | [PRIVACY.md](../legal/PRIVACY.md) gives you the inventory to copy into your record |
| Transfers, Chapter V | None by default. Geo-IP (opt-in) sends attacker addresses to `ipwho.is`; integrations send incident details to the services you configure. Check those providers before you enable them |

## What remains yours to do

- Tell the people who use your servers that their logins are monitored, as your local law and works agreements require.
- Choose retention periods that fit your purpose, and record them.
- Decide whether to enable geo-IP and integrations, and assess those providers.
- Keep the machine that runs LemonSees protected (full-disk encryption, screen lock): the strongest at-rest protection
  needs the key in the operating system's keychain or a passphrase, not a key file next to the data.
