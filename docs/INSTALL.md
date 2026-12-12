# Install LemonSees

Pick a package for your system, **verify it first**, then install. Everything runs on your machine; nothing is sent
anywhere by default.

## 1. Verify before you install

Download the file you want **and** `SHA256SUMS` and `SHA256SUMS.sigstore.json` from the
[release page](https://github.com/Altumptic/LemonSees/releases). Put them in one folder.

What is signed, exactly:

| Thing | Status |
|---|---|
| `SHA256SUMS` | Signed with Sigstore (keyless, GitHub OIDC) by the release workflow |
| Each binary and archive | Covered by a GitHub build provenance attestation, and listed in the signed `SHA256SUMS` |
| Windows `.exe` installers | **Not Authenticode-signed** (exception EX-003). SmartScreen may warn |
| macOS `.dmg` / `.zip` | **Not code-signed or notarized.** Gatekeeper may block the first start |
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

Pre-releases (`-rc.N`) are published for testing and are never marked "Latest". Package managers below track stable
releases only.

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
LemonSees to Applications. The build is not notarized: on first start use right-click, then Open, or allow it in
System Settings, Privacy & Security. Do this only after verifying the file.

### Linux

| File | How |
|---|---|
| `LemonSees-<version>-x86_64.AppImage` | `chmod +x` and run. Create a `LemonSees-data/` folder next to the file for portable mode |
| `LemonSees-<version>-amd64.deb` | `sudo apt install ./LemonSees-<version>-amd64.deb` |
| `LemonSees-<version>-linux-x64.tar.gz` | Unpack anywhere and run `./lemonsees` |

The file names follow the `artifactName` settings in `package.json`; the architecture part of the AppImage and deb
names is chosen by electron-builder, so check the release page for the exact name. More notes:
[packaging/linux/README.md](../packaging/linux/README.md).

### Web mode (Node.js 22.12 or newer)

Download `LemonSees-<version>-web.tar.gz` (verify it first), unpack, and run:

```bash
npm ci --omit=dev && node server/index.js
```

then open <http://127.0.0.1:5199>. To listen on a network you must set an access token; see the README section
"Web mode on a network".

### Docker

The `Dockerfile` in the repository root builds the image (data volume `/data`); network settings are in the README
section "Web mode on a network". Quick local start from a source checkout:

```bash
docker build -t lemonsees .
docker run -d --name lemonsees -p 127.0.0.1:5199:5199 \
  -e LEMONSEES_TOKEN="$(openssl rand -hex 24)" \
  -v lemonsees-data:/data lemonsees
```

No image is published on Docker Hub yet; build it yourself.

### Package managers

Templates and a generator live in [packaging/](../packaging/README.md). **Nothing is published yet**: no Homebrew
tap or cask, no AUR package, no Scoop bucket, no winget entry exists today. The templates are for maintainers.

| Manager | State |
|---|---|
| Homebrew cask (macOS) | Template only, stable releases only |
| AUR `lemonsees-bin` (Arch) | Template only, stable releases only |
| Scoop | Template only (Scoop does not require signing) |
| winget | **Blocked until code signing (M5)**: the Windows installer is unsigned |

A package manager downloads the same unsigned files. Its checksum comes from `SHA256SUMS` of the release, which proves
the file matches the release, not who built it. Run section 1 when it matters.

## 3. Uninstall and erase your data

Uninstalling the program does **not** remove your data (the Windows installer keeps it on purpose:
`deleteAppDataOnUninstall` is `false`, so an upgrade or reinstall does not lose your hosts).

**Erase data first (recommended).** In LemonSees open Settings, then "Стерти всі дані" (Erase all data) and type
`ERASE ALL DATA`. It deletes LemonSees' own files only: hosts, incidents, the audit log, baselines, settings, the
generated TLS certificate and, last, the vault key. LemonSees then restarts with a clean state. This cannot be undone.
Web mode and Docker stop the engine instead of restarting.

**Then remove the program.**

| System | Remove |
|---|---|
| Windows installer | Settings, Apps, LemonSees, Uninstall |
| Windows portable / zip | Delete the exe or folder, and the `LemonSees-data/` folder next to it |
| macOS | Drag LemonSees from Applications to the Trash (or `brew uninstall --cask lemonsees` once a cask exists) |
| Linux AppImage / tar.gz | Delete the file or folder, and `LemonSees-data/` if you created it |
| Linux deb | `sudo apt remove lemonsees` (package name as shown by `dpkg -l | grep -i lemonsees`) |
| Docker | `docker rm -f lemonsees` and, to drop the data, `docker volume rm lemonsees-data` |

**Where the data is** (desktop app, not portable): the `config` folder inside the Electron profile directory. From
the code (`electron/main.js`, `server/config.js`) and Electron's defaults, this is expected to be
`%APPDATA%\LemonSees\config` on Windows, `~/Library/Application Support/LemonSees/config` on macOS and
`~/.config/LemonSees/config` on Linux (Electron names the profile folder after `productName`). These paths are derived, not checked on a released build: if you are unsure,
use the in-app erase above. Web mode uses `SHOK_CONFIG_DIR` (default `./config`); the Docker image uses `/data`.
Manual deletion of files is not secure erasure on SSD or journalled disks; the secrets are encrypted with the vault
key, which is why the in-app erase removes the key last.
