# Example rule sets

These files are **examples of the `lemonsees.rules/v1` format**, not a detection catalogue and not a coverage claim. They are small, they match plain `sshd` / `sudo` lines as written by journald on a typical Debian/Ubuntu host, and they will miss anything logged differently (other distributions, custom PAM stacks, log forwarding, a different `sshd` log level). Read every pattern and test it on your own hosts before you rely on it.

| File | What it counts | Limits |
|---|---|---|
| `ssh-root-login.yaml` | A successful `sshd` login as `root` (any method) within 60 minutes. | Counts logins, not where they came from. Legitimate root logins fire it too. |
| `ssh-invalid-users.yaml` | 10 or more `Invalid user` lines from one IP address within 10 minutes (`groupBy: ip`). | Only sees what `sshd` logs. A slow scan under the threshold is not seen. |
| `sudo-root-session.yaml` | A `pam_unix(sudo:session)` session opened for `root` within 30 minutes. | It cannot tell a new source address from a known one: a regular-expression rule has no memory of "known" addresses. It fires on every `sudo`. |

## Importing

Open **Rules**, choose **Import rule set**, pick a file. You get a preview (new, changed, duplicate, invalid, with the reason) and nothing is saved until you confirm. Imported rules arrive **disabled** and with ids prefixed by the set name (for example `example-ssh-root.ssh-root-accepted`), so they never overwrite your own rules. Enable them one by one after review.

## Format

See [docs/features/rule-sets.md](../../docs/features/rule-sets.md). The format is LemonSees' own. It is not Sigma, and it makes no claim of compatibility with Sigma, Wazuh or any other rule language.
