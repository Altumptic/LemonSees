# Rename: LemonSees → Glinko

On 21 December 2026 Altumptic renamed LemonSees to **Glinko** (from the Ukrainian *глина*, clay, with the affectionate ending
*-ko*). This page says what the rename changed in the repository, what it left alone on purpose, and what needs a decision
before it is touched. Nothing here cuts a release.

## What was found while renaming

**The manual update check stopped seeing new releases.** After the repository was renamed, the GitHub API still answers for the
old address (HTTP 301), but it now returns release links under `Altumptic/Glinko`. `server/updates.js` accepted only
`Altumptic/LemonSees` links, so it dropped every release and reported "no newer version". Run against the live API with the code
of 3.9.0-rc.3, the result had no `latest` at all. Fixed in this change: the page check accepts both repository names and nothing
else (test in `test/updates.test.js`); the feed address itself is unchanged. Checked live afterwards: it reports 3.9.0-rc.3.

*Not fixable from here:* versions that already shipped keep the old pattern. The check was added in 3.7.0-rc.1 with the same
pattern (git history); I ran the live test only against the code of 3.9.0-rc.3. Their users will not be offered updates until they update by hand. Suggested notice for
the next release notes and the site: "If you use Glinko or LemonSees 3.9.0-rc.3 or earlier, *Check for updates* does not show new
versions; download from the releases page."

## Changed in this change

Visible names, the mark, the icons, the README, the documentation and the verification notes. The complete file list is in the
pull request description. The data, settings, environment variables, command names and release file names are unchanged, so an
installed copy keeps working and keeps its data.

## Decisions (approved on 2026-12-21: all recommendations)

Status per item. "Done" means in this change; the old name keeps working in every case.

| # | Decision | Status |
|---|---|---|
| 1 | `GLINKO_*` primary, `LEMONSEES_*` fallback, `GLINKO_*` wins | Done (`server/env.js`, tests, docs, Compose; Dockerfile `ENV` lines keep the old names so a user's `GLINKO_*` still overrides) |
| 2 | `glinko`, `glinko-check`, `glinko.sh`, `Glinko.bat` added | Done. The CLI help text still shows only the old command names (not changed) |
| 3 | Data folders | Unchanged, as recommended (old folders are read and written; nothing new introduced) |
| 4 | `productName`, `appId`, `executableName` | Unchanged (option A) |
| 5 | Release file names | Unchanged |
| 6 | Image `ghcr.io/altumptic/glinko` as a second name | Done in `release.yml` (approved): the same build is pushed under both names, the digests are compared, both are attested. Not run yet: it takes effect with the first release built after the rename, and the verification command for the new name must be tested then |
| 7 | Update feed to `Altumptic/Glinko`, user-agents | Done (page check still accepts both names) |
| 8 | Signing and verification | Unchanged, as recommended |
| 9 | New package ids next to the old | Done in the repository: `Casks/glinko@beta.rb`, `packaging/scoop/glinko-beta.json`, `packaging/aur/glinko-bin`, `packaging/winget/Altumptic.Glinko.Beta`, `packages.yml` checks them. For winget, the stable `Altumptic.Glinko` 3.10.1 is submitted ([microsoft/winget-pkgs#517126](https://github.com/microsoft/winget-pkgs/pull/517126)); the beta identifiers are not. The external tap repository is **not** edited (proposal below) |
| 10 | CEF product name configurable, default `LemonSees` | Done (syslog field `cefProduct`; 1-40 characters of `A-Za-z0-9 ._-`, otherwise the default) |
| 11 | `glinko_rules` accepted | Done. Exports still write `lemonsees_rules` so older installs can import them |
| 12 | `lemonsees-mon` and unit names | Nothing in this repository; unchanged |
| 13 | `LICENSE` copyright line | Still open: legal wording is yours. `Cargo.toml` and the Docker source label stay unchanged |

The text below is the original analysis, kept for the reasoning.

## Decisions needed (original analysis)

Each item has what it is, what would break, a recommendation and a compatible migration. Reply with the item numbers you approve.

### 1. Environment variables: `LEMONSEES_*`, `SHOK_CONFIG_DIR`, `SHOK_PORT`, `SHOK_NO_OPEN`
`LEMONSEES_TOKEN`, `_MASTER_KEY`, `_VAULT_KEY`, `_ALLOWED_HOSTS`, `_HOST`, `_PORT`, `_SOCKS5`, `_SECURE_COOKIE`, `_TLS`, `_TLS_CERT`,
`_TLS_KEY`, `_CORE`, `_URL`, `_ONION_CLIENTS` are read by the engine, the CLI, Docker, the Compose files and the guides. Renaming
breaks every existing service unit, `.env` file and container.
**Recommendation:** accept `GLINKO_*` as the documented name and keep `LEMONSEES_*` working as a fallback, in `server/` and
`electron/` only; when both are set, `GLINKO_*` wins. Never remove the old names inside 3.x. `SHOK_CONFIG_DIR` stays as it is
(it predates the LemonSees name). One shared helper `env("TOKEN")` keeps the two prefixes in one place; add tests for both.

### 2. Command and package names: npm `lemonsees`, bins `lemonsees` and `lemonsees-check`, `server/lemonsees.js`, `lemonsees.sh`, `LemonSees.bat`
**Recommendation:** add `glinko` and `glinko-check` as additional bins that run the same files; keep the old ones. Add
`glinko.sh` and `Glinko.bat` as one-line wrappers; keep the old launchers. Change the npm package `name` only at a major version.

### 3. Data folders
`LemonSees-data/` (portable exe and AppImage), `%APPDATA%\LemonSees\config` and `~/Library/Application Support/LemonSees/config`
(Electron user data, derived from `productName`), `~/.config/lemonsees/config` (Linux), Docker volume `lemonsees-data`, Tor volume
path `/var/lib/tor/lemonsees`, systemd example `/var/lib/lemonsees`, and `~/.lemonsees-agent` on monitored hosts (the optional agent).
**Recommendation:** keep reading and writing the existing folders forever. New installs may use a `Glinko-*` name only if the
code checks "old folder exists → use it" first and never copies, moves or deletes it. *Erase all data* must then cover both. The agent
folder on monitored hosts stays (changing it would orphan running agents).

### 4. Installer and app identity: `productName`, `appId`, Linux `executableName`, package name
`package.json` → `build.productName: "LemonSees"`, `appId: com.altumptic.lemonsees` (also set in `electron/main.js`),
`linux.executableName: lemonsees`. `productName` decides: the app name in menus and the task bar, the install folder
(`%LOCALAPPDATA%\Programs\lemonsees`, `/Applications/LemonSees.app`, `/opt/LemonSees`), the Electron user-data folder (item 3) and
the artifact names (item 5). The installer workflow (`installers.yml`) and the package templates look for these exact names.
`appId` is the Windows app identity and the macOS bundle id: a new one is a different application, not an upgrade (a second copy,
a second shortcut, lost keychain entry for the vault key).
**Recommendation:** keep `appId` and `executableName` for good. For `productName` choose one:
- *A (safest):* keep it through 3.x; the window title, dialogs and the web UI already say Glinko.
- *B:* set `productName: "Glinko"`, pin `artifactName` to the old `LemonSees-${version}-…` pattern, and in `electron/main.js` set the
  user-data path explicitly to the old folder. Needs a real build and install/upgrade/uninstall on all three systems (the
  `installers.yml` smoke tests, updated for the new app and folder names) before any release.
I recommend A now and B only with a real installer test run.

### 5. Release file names: `LemonSees-<version>-*` (and `-core.wasm`, `-sbom.cdx.json`, `-web.tar.gz`)
Used by `release.yml`, `installers.yml`, `packages.yml`, the Homebrew, Scoop, AUR and winget files, `scripts/gen-packages.mjs`,
`docs/INSTALL.md`, `docs/security/VERIFY.md` and the checksum lines users already hold.
**Recommendation:** keep them until the next major version. The rename is visible in the release title, the notes and the app.
If you want new names earlier, publish *both* names for one release (the checksum file lists both) so scripts keep working.

### 6. Docker: image `ghcr.io/altumptic/lemonsees`, service/container `lemonsees`, volume `lemonsees-data`, test tags `lemonsees:test`
Used by `docker.yml`, `ci.yml`, `docker-compose*.yml`, `scripts/smoke-*.sh` and the guides (`docker compose exec lemonsees …`). The
image attestation was made under the old repository name.
**Recommendation:** publish the same digest under `ghcr.io/altumptic/glinko` as well and keep the old name; document the new
one as primary only after one release has been built and verified under it. Keep the service name `lemonsees` in the Compose
files (renaming it changes volume and network names, which strands data).

### 7. Update check: `server/updates.js`
`RELEASES_API` still points at `Altumptic/LemonSees` and works through GitHub's redirect (checked today, HTTP 301 → 200).
**Recommendation:** point it at `Altumptic/Glinko` in the next release (no redirect needed). Keep the page check accepting both
names for as long as old releases are listed. The `User-Agent` strings (`LemonSees-update-check`, `LemonSees-Uptime/1.0`) may change
to `Glinko-…` at the same time; nothing depends on them.

### 8. Signing and verification
`.github/workflows/release.yml` path, the cosign identity pattern and `gh attestation verify --repo`. **Keep as they are.** Releases
built up to 21 December 2026 verify with `Altumptic/LemonSees` (the maintainers' test on 3.9.0-rc.3: `--repo Altumptic/LemonSees`
passes, `--repo Altumptic/Glinko` fails). The guides say so. For the first release built after the rename, run the verification
under both names, then write down which one passes; update `docs/security/VERIFY.md`, `docs/INSTALL.md` and the release-notes
footer only then.
**Done on 22 December 2026** for v3.9.0-rc.4: its certificate and provenance name `Altumptic/Glinko`; the guides use that name now.

### 9. Package manager identifiers
Homebrew `lemonsees@beta`, Scoop `lemonsees-beta`, AUR `lemonsees-bin`, winget `Altumptic.LemonSees.Beta`.
**Recommendation:** add `glinko@beta`, `glinko-beta`, `glinko-bin` and `Altumptic.Glinko.Beta` next to the old ones, never replace.
For Homebrew the exact files are in [homebrew-tap/](homebrew-tap/) (see below). Scoop, AUR and winget need the same work in
`scripts/gen-packages.mjs`, which currently emits the old identifiers only. The recommendation was to keep winget waiting until the Windows build is signed; the maintainer chose to submit the stable 3.10.1 unsigned on 25 December 2026.
Note: this repository still contains `Casks/lemonsees@beta.rb` and the README tells users to tap this repository
(`brew tap altumptic/lemonsees …`), while the real tap is `Altumptic/homebrew-tap` (`brew tap altumptic/tap`). One of the two
should be retired; I would keep the separate tap and drop the in-repository cask once the tap has `glinko@beta`.

### 10. Syslog / CEF product field
Syslog events carry `CEF:0|Altumptic|LemonSees|3|…`. Customers' SIEM parsers and filters may match on `DeviceProduct`.
**Recommendation:** keep `LemonSees` for now. Add a setting "Product name in syslog" (default: the old value); change the default to
`Glinko` at a major version and say so in the release notes.

### 11. Rule-file and backup markers
Rule files use the top-level key `lemonsees_rules` and the CLI text mentions `lemonsees rules import`. **Keep**, and accept
`glinko_rules` as an alias later. Backups now carry `app: "Glinko"`; the importer does not check that field, so old and new backups
both import (tested by reading the code, not by importing a file across versions).

### 12. `lemonsees-mon` user and systemd unit names
No `lemonsees-mon` account or systemd unit is defined in this repository (only the documented example
`/etc/systemd/system/lemonsees.service` in `docs/deploy/WEB.md`). If the account exists on your hosts or in other repositories,
keep it; it is a login on machines, and renaming it changes file ownership and SSH access.

### 13. Legal text: `LICENSE` and `docs/legal/TRADEMARKS.md`
`LICENSE` still reads "Copyright (c) 2026 Altumptic and LemonSees contributors". The MIT terms stay; the copyright line is a legal
statement and was left for you or counsel to word (for example "Altumptic and Glinko (formerly LemonSees) contributors"). In
`docs/legal/TRADEMARKS.md` and `docs/legal/PRIVACY.md` I only replaced the product name; please read both once, since they are
legal documents and I am not a lawyer. `Cargo.toml` `repository` and the Docker `org.opencontainers.image.source` label still name
the old repository (the label is what GHCR uses to link the image to its repository; change both together with item 6).

## Homebrew tap: ready-to-apply proposal

The tap is `Altumptic/homebrew-tap` (it holds `Casks/lemonsees@beta.rb` and a README). I did not edit it.

**Recommended: add a new cask `glinko@beta` and keep the old one.** Both point at the same release file, so the checksums are
the ones already in `SHA256SUMS` of v3.9.0-rc.3 (arm64 `399ec5b4…0db4`, x64 `92e44973…5c3c`; I compared them with the release's
`SHA256SUMS` today). The files to add or replace:

- `Casks/glinko@beta.rb`: [homebrew-tap/Casks/glinko@beta.rb](homebrew-tap/Casks/glinko@beta.rb). It names the app Glinko, installs
  `LemonSees.app` (the bundle name does not change while `productName` does not), conflicts with `lemonsees@beta` because both
  install the same app, and keeps the release file name `LemonSees-<version>-<arch>.dmg`.
- `Casks/lemonsees@beta.rb`: leave it as it is. Its URL keeps working through GitHub's redirect. Optionally add one line to its
  `caveats`: "Renamed Glinko. New installs: `brew install --cask glinko@beta`."
- `README.md`: [homebrew-tap/README.md](homebrew-tap/README.md).

*Checksum handling:* for each new release, take both values from the release's own `SHA256SUMS` (never from a download made
elsewhere), write them into both casks, and compare with `shasum -a 256 <file>.dmg` once. `scripts/gen-packages.mjs` generates the
old cask; it needs a second output for `glinko@beta` (item 9).
*Not verified:* `brew audit --cask --online` and `brew install` were not run (no macOS here). `conflicts_with cask:` and the
`@beta` token follow the existing cask's conventions.

**Alternative:** keep only `lemonsees@beta` and add the "now Glinko" note to its caveats and to the tap README. No new token, no
conflict handling, but `brew search glinko` finds nothing.

## Pictures that still show the old name

`.github/assets/screens/*.png` and `.github/assets/producthunt/*.png` are screenshots of the application taken under the old
name (sidebar, title). `npm run shots` and `npm run gallery` regenerate them from the demo mode with Electron; see the pull
request for whether that was done here. The social preview and the README banner were redrawn with the new mark.
