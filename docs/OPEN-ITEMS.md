# Open items: what a person has to do

The [roadmap](ROADMAP.md) lists what code cannot finish. This page says, for each item, what is needed and what happens next.

| Item | What a person does | What follows in the repository |
|---|---|---|
| Public Docker image | An organisation owner opens the [package settings](https://github.com/orgs/Altumptic/packages/container/lemonsees/settings): *Change visibility → Public*. This cannot be undone. | The install and web guides say the image can be pulled without signing in. |
| winget | A maintainer agrees to send `packaging/winget/` as a pull request to [microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs), with the first stable release that has it, and accepts Microsoft's contributor agreement. | The command is added to [INSTALL.md](INSTALL.md). |
| Docker Hub | Create the organisation and an access token; add the token as a repository secret. | A publishing step in `release.yml`. |
| AUR | Create an account, add an SSH key, create `lemonsees-bin`. | The generated `PKGBUILD` is pushed there. |
| macOS signing and notarization | Join the Apple Developer Program; create a *Developer ID Application* certificate and an app-specific password; add them as repository secrets. | `release.yml` signs with the hardened runtime and notarizes; the official Homebrew cask becomes possible. |
| Windows signing | Obtain a code-signing certificate or a cloud signing service (the key has to be kept in hardware). | `release.yml` signs the installers. |
| Independent security review | Commission a reviewer. Give them the [threat model](security/THREAT-MODEL.md), the [security notes](security/SECURITY-NOTES.md) and [verification guide](security/VERIFY.md). | Findings are fixed; `AUDIT:NONE` changes only after a published report. |
| Production servers | Follow [TESTING.md](TESTING.md). | Redacted results go into [VALIDATION.md](VALIDATION.md). |
| Screen reader | A person who uses one goes through the list below. | Findings are fixed and recorded in [ACCESSIBILITY.md](compliance/ACCESSIBILITY.md). |
| German and French | A native speaker reads the `DE` or `FR` block in `src/lib/i18n.ts`, or uses the program in that language. | Corrections are merged. |

## Screen-reader pass

Use the demo mode; no server is needed. Note the screen reader, browser or desktop build, and language.

1. Move through the top bar and the side menu with the keyboard. Every control has a name and says its state.
2. Open *Infrastructure → Hosts*, add a host and close the dialog. Focus goes into the dialog and returns to the button.
3. Open *Console → Overview* and *Infrastructure → Metrics*. Is the meaning of the charts available without seeing them?
4. Open *Response → Incidents*, open one incident, change its status. Is the change announced?
5. Open *Endpoints → SSH hygiene* and read the findings table. Are the column headings announced?
6. Change the language in *System → Settings*. Is the text then read with the right pronunciation?

Report through [Issues](https://github.com/Altumptic/LemonSees/issues).
