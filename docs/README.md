# Glinko documentation

Start here. Pick the path that matches what you want to do.

## I want to use Glinko

| Document | What it covers |
|---|---|
| [../README.md](../README.md) | What Glinko is, who it is for, install options, quick start |
| [GUIDE.md](GUIDE.md) | The first hour, step by step, on three test servers that you attack yourself |
| [INSTALL.md](INSTALL.md) | Every package: how to verify, install and remove it, and how to erase your data |
| [FIRST-SERVER.md](FIRST-SERVER.md) | Monitor your first Linux server: a least-privilege account, the host key fingerprint, checking that the numbers are real |
| [deploy/WEB.md](deploy/WEB.md) | Run the web mode as a service: Docker, reverse proxy with TLS, keys and backups, upgrade, systemd |
| [../SUPPORT.md](../SUPPORT.md) | Where to ask, report, and the support period |
| [TESTING.md](TESTING.md) | Help us test on real servers and how to report results safely |
| [VALIDATION.md](VALIDATION.md) | Results from testing on real servers (status and open differences) |
| [security/VERIFY.md](security/VERIFY.md) | How to verify a release: checksums, Sigstore, provenance, SBOM |
| [security/THREAT-MODEL.md](security/THREAT-MODEL.md) | What Glinko protects against, and what it does not |
| [security/SECURITY-NOTES.md](security/SECURITY-NOTES.md) | Security design, data inventory, known limits and exceptions |
| [legal/PRIVACY.md](legal/PRIVACY.md) | What data Glinko handles and where it can go |

## I want to contribute

| Document | What it covers |
|---|---|
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | How to propose, write and submit a change |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Local setup, build, tests, Rust core, troubleshooting |
| [../CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | Community standards |
| [../AGENTS.md](../AGENTS.md) | Map of the codebase and its invariants (also for AI coding tools) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the parts fit together: engine, core, UI, Electron |

## I want to know where the project is going

| Document | What it covers |
|---|---|
| [ROADMAP.md](ROADMAP.md) | Shipped, next, planned, considered, and out of scope |
| [features/ssh-hygiene.md](features/ssh-hygiene.md) | SSH hygiene across the fleet: how it works, limits, HTTP API |
| [features/rules.md](features/rules.md) | Detection rules: rule sets, YAML files, Sigma import and its limits |
| [compliance/README.md](compliance/README.md) | CRA, GDPR, NIS2, ISO/IEC 27001 and WCAG: what is met, what is not, with evidence |
| [PERFORMANCE.md](PERFORMANCE.md) | Benchmarks, method, and honest limits |
| [COMPARISON.md](COMPARISON.md) | A repeatable lab run against Lynis, AIDE and fail2ban, and a feature comparison with Wazuh and OpenSCAP |
| [../CHANGELOG.md](../CHANGELOG.md) | What changed in each release |

## Legal, privacy and licences

| Document | What it covers |
|---|---|
| [../LICENSE](../LICENSE) | The MIT License for Glinko itself |
| [../NOTICE](../NOTICE) | Copyright notice and pointers to bundled third-party software |
| [../THIRD-PARTY-LICENSES.md](../THIRD-PARTY-LICENSES.md) | Every bundled npm package and Rust crate with its licence (generated, checked in CI) |
| [legal/PRIVACY.md](legal/PRIVACY.md) | What data Glinko handles, where it goes, and what you control |
| [legal/TRADEMARKS.md](legal/TRADEMARKS.md) | Use of the names and logos |

## I maintain or release Glinko

| Document | What it covers |
|---|---|
| [RELEASE.md](RELEASE.md) | Versioning, release steps, what CI produces and signs |
| [ai/REPO_MAP.md](ai/REPO_MAP.md) | Generated file map (checked in CI) |
| [../SECURITY.md](../SECURITY.md) | How vulnerabilities are reported and handled |
| [OPEN-ITEMS.md](OPEN-ITEMS.md) | What only a person can finish (accounts, certificates, reviews), and how |
| [../SUPPORT.md](../SUPPORT.md) | Where to get help, and the support period |

## Conventions

- Documents describe the **current** behaviour. Plans live in the roadmap, designs in `features/`.
- Every claim about performance, security or coverage links to the method or the evidence.
- If a document and the code disagree, the code is right and the document is a bug: please open an issue.
