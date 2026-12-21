# Verify a Glinko release (formerly LemonSees)

> **Name of the product and of the repository.** On 21 December 2026 LemonSees was renamed **Glinko** and the repository
> `Altumptic/LemonSees` became `Altumptic/Glinko` (old URLs redirect). Build provenance and the Sigstore certificate record
> the repository name **at build time**. For every release built up to 21 December 2026, keep the old name in the commands
> below: `--repo Altumptic/LemonSees` and the identity pattern `^https://github\.com/Altumptic/LemonSees/\.github/workflows/release\.yml@refs/tags/v`.
> The maintainers checked this on 3.9.0-rc.3: `gh attestation verify … --repo Altumptic/LemonSees` passes and
> `--repo Altumptic/Glinko` fails. For a release built after the rename, the name to use is documented here only after
> such a release has been built and verified; until then do not assume it. Release file names keep the `LemonSees-` prefix.

Every release from **v3.1.0** ships with:

| File | What it proves |
|---|---|
| `SHA256SUMS` | checksums of every binary and archive |
| `SHA256SUMS.sigstore.json` | Sigstore signature of `SHA256SUMS`, made by the GitHub Actions release workflow of `Altumptic/LemonSees` (keyless, OIDC) |
| GitHub attestation | build provenance: which workflow, commit and runner produced each binary |
| `LemonSees-<v>-sbom.cdx.json` | CycloneDX SBOM of production dependencies |

Windows builds are **not Authenticode-signed** (see exception EX-003) — SmartScreen may warn. Verify with the steps below.

## 1. Checksums

```bash
sha256sum -c SHA256SUMS --ignore-missing
```

PowerShell:

```powershell
(Get-FileHash .\LemonSees-3.1.0-portable.exe -Algorithm SHA256).Hash.ToLower()
Select-String "portable.exe" .\SHA256SUMS
```

## 2. Signature of the checksums (Sigstore / cosign)

Requires **cosign 2.4 or newer** (from v3.1.1 the signature is a standard Sigstore bundle, `application/vnd.dev.sigstore.bundle.v0.3+json`).

```bash
cosign verify-blob SHA256SUMS \
  --bundle SHA256SUMS.sigstore.json \
  --certificate-identity-regexp '^https://github\.com/Altumptic/LemonSees/\.github/workflows/release\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

`Verified OK` means the checksums were signed by the release workflow of this repository for a version tag.

## 3. Build provenance (GitHub attestation)

```bash
gh attestation verify LemonSees-3.1.0-portable.exe --repo Altumptic/LemonSees
gh attestation verify LemonSees-3.1.0-x86_64.AppImage --repo Altumptic/LemonSees
```

## 4. Dependencies (SBOM)

```bash
jq '.components | length' LemonSees-3.1.0-sbom.cdx.json
```

Feed the SBOM to your scanner (e.g. `grype sbom:LemonSees-3.1.0-sbom.cdx.json`).

## 5. From source

```bash
git clone https://github.com/Altumptic/Glinko.git && cd Glinko
git checkout v3.1.0
npm ci && npm test && npm run build
```

The packages are not bit-for-bit reproducible yet (Electron packaging); the source build plus tests is the reference.

**The analysis core is reproducible** (since 3.9.0). Each release contains `LemonSees-<v>-core.wasm`, and every package contains the same
file. On Linux x86-64 with the toolchain from `core/rust-toolchain.toml`:

```bash
npm run build:core                              # prints the SHA-256
sha256sum server/core/lemonsees_core.wasm       # must equal the line for LemonSees-<v>-core.wasm in SHA256SUMS
```

CI builds it twice in different folders and stops if the results differ. A build on Windows or macOS can give a different file.

## 6. Docker image

```bash
gh attestation verify oci://ghcr.io/altumptic/lemonsees:<v> --repo Altumptic/LemonSees
```
