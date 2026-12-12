# Verify a LemonSees release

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
git clone https://github.com/Altumptic/LemonSees.git && cd LemonSees
git checkout v3.1.0
npm ci && npm test && npm run build
```

The installers and archives are **not** bit-for-bit reproducible (Electron packaging); the source build plus tests is the reference.

## 6. Rust core (WebAssembly) checksum

The release notes list the SHA-256 of `server/core/lemonsees_core.wasm`, built on the Linux runner of the release workflow
(the same value is in the file `LemonSees-<v>-core.wasm.sha256`, which is also covered by `SHA256SUMS`).

To rebuild it yourself (Rust toolchain from `core/rust-toolchain.toml`, installed with `rustup`):

```bash
git clone https://github.com/Altumptic/LemonSees.git && cd LemonSees
git checkout v<version>
npm ci --ignore-scripts
npm run build:core        # cargo build --release --locked --target wasm32-unknown-unknown
npm run wasm:hash         # prints "<sha256>  server/core/lemonsees_core.wasm"
```

Compare the printed hash with the release notes. Also compare it with the copy inside the web archive:
`tar -xzOf LemonSees-<v>-web.tar.gz LemonSees-<v>-web/server/core/lemonsees_core.wasm | sha256sum`.

**Status: reproducibility is not claimed.** A different host, path, or toolchain build can give a different hash. The CI job
"WASM reproducibility" (`.github/workflows/ci.yml`, non-blocking) builds the core twice on clean Linux runners and compares the
hashes; the result is in the job summary. Until that comparison has been green on clean runners, a hash mismatch on your
machine is not evidence of tampering, and a match is not a proof of anything beyond "same bytes as the release". Only the
Linux runner build is compared; the Windows and macOS desktop jobs build the core on their own runners and may differ.

## 7. Supply-chain controls in the build (what you can check in the repository)

- Every third-party GitHub Action is pinned by a full commit SHA (the version is in a trailing comment). Dependabot keeps the
  `github-actions` ecosystem enabled, so pins are updated by reviewed pull requests. `npm run check:release` fails if a
  workflow uses a tag or branch instead of a SHA.
- CI and the release workflow install with `npm ci --ignore-scripts`: no dependency install script runs on the runners.
  Nothing in the build needs one: `electron-builder` downloads Electron itself, and `ssh2` falls back to pure JavaScript
  without its optional native module (the packaged app excludes that module anyway).
- `npm run check:release` also checks that package.json, the lockfile, the CHANGELOG and the tag agree on one version.
- Not covered: `cargo install cargo-audit` / `cargo-fuzz` in CI are not version-pinned yet, and the SBOM generator is pinned by
  version only (`npx @cyclonedx/cyclonedx-npm@1.19.3`), not by hash.

## 8. Hardened Electron build (fuses)

The desktop build flips these Electron fuses in the `afterPack` hook (`scripts/fuses.cjs`, configuration pinned by
`test/supplychain.test.js`): `RunAsNode` off, `EnableNodeOptionsEnvironmentVariable` off, `EnableNodeCliInspectArguments` off,
`GrantFileProtocolExtraPrivileges` off. You can read them back from a downloaded build:

```bash
npx @electron/fuses read --app <path to the LemonSees executable>
```

`EnableEmbeddedAsarIntegrityValidation` and `OnlyLoadAppFromAsar` are **not** enabled: LemonSees is packaged with
`"asar": false`, and those two fuses only work with an asar archive.

**Caveat:** the hook has been unit-tested for its configuration and path logic but was written without running a packaged
Electron build in the authoring environment. The first release produced with it is the first real test; a failure stops the
build (the hook fails closed) rather than shipping an unhardened binary.
