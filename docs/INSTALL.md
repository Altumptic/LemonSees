# Install Glinko

> **Name of the product and of the repository.** On 21 December 2026 LemonSees was renamed **Glinko** and the repository
> `Altumptic/LemonSees` became `Altumptic/Glinko` (old URLs redirect). Build provenance and the Sigstore certificate record
> the repository name **at build time**. For every release built up to 21 December 2026, keep the old name in the commands
> below: `--repo Altumptic/LemonSees` and the identity pattern `^https://github\.com/Altumptic/LemonSees/\.github/workflows/release\.yml@refs/tags/v`.
> The maintainers checked this on 3.9.0-rc.3: `gh attestation verify … --repo Altumptic/LemonSees` passes and
> `--repo Altumptic/Glinko` fails. For a release built after the rename, the name to use is documented here only after
> such a release has been built and verified; until then do not assume it. Release file names keep the `LemonSees-` prefix.

Pick a package for your system, **verify it first**, then install. Everything runs on your machine; nothing is sent
anywhere by default.

## 1. Verify before you install

Download the file you want **and** `SHA256SUMS` and `SHA256SUMS.sigstore.json` from the
[release page](https://github.com/Altumptic/Glinko/releases). Put them in one folder.

What is signed, exactly:

| Thing | Status |
|---|---|
| `SHA256SUMS` | Signed with Sigstore (keyless, GitHub OIDC) by the release workflow |
| Each binary and archive | Covered by a GitHub build provenance attestation, and listed in the signed `SHA256SUMS` |
| Windows `.exe` installers | **Not Authenticode-signed** (exception EX-003). SmartScreen may warn |
| macOS `.dmg` / `.zip` | Sealed, but **not signed with an Apple certificate or notarized.** macOS blocks the first start |
| Linux packages | Not signed with GPG; verification is the checksum, Sigstore and attestation steps below |

So the installers themselves carry no operating-system signature. Your trust comes from the three checks below. Full
background: [security/VERIFY.md](security/VERIFY.md).

**Step 1. Checksum**

```bash
sha256sum -c SHA256SUMS --ignore-missing      # Linux
shasum -a 256 -c SHA256SUMS --ignore-missing  # macOS
```

PowerShell (compare with the line for your file in `SHA256SUMS`):

```powershell
(Get-FileHash .\LemonSees-<version>-setup.exe -Algorithm SHA256).Hash.ToLower()
Select-String "setup.exe" .\SHA256SUMS
```

**Step 2. Signature of the checksums** (needs cosign 2.4 or newer)

```bash
cosign verify-blob SHA256SUMS \
  --bundle SHA256SUMS.sigstore.json \
  --certificate-identity-regexp '^https://github\.com/Altumptic/LemonSees/\.github/workflows/release\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

`Verified OK` means `SHA256SUMS` was signed by the release workflow of `Altumptic/LemonSees` for a `v*` tag. Together
with step 1 this ties your file to that workflow run.

**Step 3. Build provenance** (needs the GitHub CLI)

```bash
gh attestation verify LemonSees-<version>-<your-file> --repo Altumptic/LemonSees
```

Replace the file name with the one you downloaded. Stop if any step fails; do not install the file.

Pre-releases (`-rc.N`) are published for testing and are never marked "Latest".

## 2. Install

### Windows

| File | Use it when |
|---|---|
| `LemonSees-<version>-setup.exe` | You want a normal installer (it asks whether to install for the current user or all users, and lets you pick the folder) |
| `LemonSees-<version>-portable.exe` | No install, no admin rights. Data is kept in `LemonSees-data/` next to the exe |
| `LemonSees-<version>-win-x64.zip` | Same app, unpacked |

Run the installer after verifying it. If SmartScreen warns, that is the missing Authenticode signature (EX-003); the
checks in section 1 are your protection.

Scoop and winget: see [Package managers](#package-managers).

### macOS

Pick `LemonSees-<version>-arm64.dmg` (Apple silicon) or `LemonSees-<version>-x64.dmg` (Intel). Open the dmg, drag
Glinko to Applications. macOS blocks the first start: open it once, then choose *System Settings, Privacy & Security, Open
Anyway*. Do this only after verifying the file.

### Linux

| File | How |
|---|---|
| `LemonSees-<version>-amd64.deb` | `sudo apt install ./LemonSees-<version>-amd64.deb`. The best choice on Ubuntu 24.04 and later: it sets up the browser sandbox |
| `LemonSees-<version>-x86_64.AppImage` | `chmod +x` and run. Create a `LemonSees-data/` folder next to the file for portable mode. Without FUSE 2 add `--appimage-extract-and-run` |
| `LemonSees-<version>-linux-x64.tar.gz` | Unpack, run `sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox` in the folder, then `./lemonsees` |

### Web mode (Node.js 22.12 or newer)

Download `LemonSees-<version>-web.tar.gz` (verify it first), unpack, and run:

```bash
npm ci --omit=dev && node server/index.js
```

then open <http://127.0.0.1:5199>. To listen on a network you must set an access token; see the README section
"Web mode on a network".

### Docker

See [deploy/WEB.md](deploy/WEB.md).

### Package managers

The files live in this repository and take their checksums from the release. CI installs and starts each of them.

| Manager | Command |
|---|---|
| Homebrew (macOS) | `brew tap altumptic/lemonsees https://github.com/Altumptic/Glinko`, then `brew install --cask glinko@beta` (the old `lemonsees@beta` still works) |
| Arch Linux | `makepkg -si` in [`packaging/aur/glinko-bin`](../packaging/aur/glinko-bin) (the old `lemonsees-bin` in [`packaging/aur`](../packaging/aur) still works) |
| Scoop (Windows) | `scoop install https://raw.githubusercontent.com/Altumptic/Glinko/main/packaging/scoop/glinko-beta.json` (the old `lemonsees-beta.json` still works) |
| winget (Windows) | Not yet in Microsoft's repository. Manifests (`Altumptic.Glinko.Beta`, and the old `Altumptic.LemonSees.Beta`) are in [`packaging/winget`](../packaging/winget); CI validates it and checks the download, not the installation |

They install the same files as above, without an operating-system signature. The checksum shows that the file belongs to the release;
section 1 shows who built it.

## 3. Uninstall and erase your data

Uninstalling the program does **not** remove your data (the Windows installer keeps it on purpose:
`deleteAppDataOnUninstall` is `false`, so an upgrade or reinstall does not lose your hosts).

**Erase data first (recommended).** In Glinko open Settings, then "Стерти всі дані" (Erase all data) and type
`ERASE ALL DATA`. It deletes Glinko' own files only: hosts, incidents, the audit log, baselines, settings, the
generated TLS certificate and, last, the vault key. Glinko then restarts with a clean state. This cannot be undone.
Web mode and Docker stop the engine instead of restarting.

**Then remove the program.**

| System | Remove |
|---|---|
| Windows installer | Settings, Apps, Glinko, Uninstall |
| Windows portable / zip | Delete the exe or folder, and the `LemonSees-data/` folder next to it |
| macOS | Drag Glinko from Applications to the Trash (or `brew uninstall --cask glinko@beta`, or `lemonsees@beta` if you installed that) |
| Linux AppImage / tar.gz | Delete the file or folder, and `LemonSees-data/` if you created it |
| Linux deb | `sudo apt remove lemonsees` |
| Docker | `docker rm -f lemonsees` and, to drop the data, `docker volume rm lemonsees-data` |

**Where the data is** (desktop app, not portable): `%APPDATA%\LemonSees\config` on Windows, `~/Library/Application Support/LemonSees/config`
on macOS and `~/.config/lemonsees/config` on Linux. Web mode uses `SHOK_CONFIG_DIR` (default `./config`); the Docker image uses `/data`.
Manual deletion of files is not secure erasure on SSD or journalled disks; the secrets are encrypted with the vault
key, which is why the in-app erase removes the key last.
