# Your first hour with Glinko

This guide takes you from an empty screen to three real incidents. You need no server of your own: a script starts three small
Ubuntu servers on your computer, and later attacks them. Every picture below is from such a run (22 December 2026), not from the
demo data.

If you only want to look around, click **Try the demo** instead. If you already have servers, read this guide with your own
addresses and skip step 4.

You need: Node.js 22.12 or newer, git, and Docker for the lab.

## 1. Start Glinko and the lab

```bash
git clone https://github.com/Altumptic/Glinko.git && cd Glinko
npm ci && npm run build
npm run lab up          # three servers and one attacking machine
npm start               # http://127.0.0.1:5199
```

The lab listens on `127.0.0.1` only. Its containers are privileged, because they run systemd: use your own computer, not a shared
server. The desktop program works too; the lab still needs the repository.

| Server | Port | What it is |
|---|---|---|
| `web-01` | 2201 | Ubuntu 24.04 with nginx |
| `db-01` | 2202 | Ubuntu 22.04 with Redis |
| `files-01` | 2203 | Ubuntu 24.04 with an FTP server, and root login over SSH left on |

## 2. Add the servers

Open **Servers and agents → Add server** and fill in the form three times. The user is `glinko` and the key is `lab-data/key`
in the repository folder. **Test connection** must answer *Connection OK* before you press **Add**.

<img src="../.github/assets/guide/add-server.png" alt="The Add server form with web-01, port 2201, user glinko and a key path; the test says Connection OK" width="100%" />

For your own servers:

- Make a separate account without administrator rights. On Linux, add it to the groups that may read the logs:
  `sudo useradd -m -G adm,systemd-journal glinko` (Debian and Ubuntu; elsewhere `systemd-journal` is usually enough).
- Use a key, not a password. **Import from ~/.ssh/config** adds many servers at once.
- Glinko remembers the server's key at the first connection and refuses to connect if it changes.

Metrics appear within seconds.

<img src="../.github/assets/guide/servers.png" alt="The list of three servers with their load, memory and disks" width="100%" />

## 3. Tell Glinko what is normal

Glinko reports *changes*, so it first needs to know the starting state. Two things to do once:

1. **Servers and agents → More in this section → File integrity.** Open it and choose **each server** in turn. The first look
   at a server becomes its baseline. A server without a baseline gives no file alerts.
2. **Servers and agents → More in this section → SSH hygiene → Scan fleet.** This records the `sshd` settings and every key
   that can log in.

The hygiene page is already useful: it found that all three servers accept passwords and that `files-01` lets root log in. It shows
the setting to change and never changes it for you.

<img src="../.github/assets/guide/hygiene.png" alt="SSH hygiene: 3 of 3 hosts checked, 4 high findings, among them root login on files-01" width="100%" />

## 4. Attack

In a second terminal:

```bash
npm run lab attack
```

It does three real things. It tries 17 wrong passwords, 12 on `web-01` and 5 on `files-01`, and then the right one on `web-01`. It
adds a line to `/etc/hosts` on `web-01`. It adds a new SSH key on `db-01`.

Glinko checks logins and files every 5 minutes, and keys every 24 hours. To see the key now, press **Scan fleet** again.

## 5. Read what happened

**Attacks and threats** shows exactly 17 attempts from one address, and a warning: a login succeeded after a run of failures.
That is the line to act on.

<img src="../.github/assets/guide/threats.png" alt="17 login attempts from one address and a warning about a successful sign-in after failures" width="100%" />

- *Countries unknown*: looking up countries sends the addresses of attackers to an outside service, so it is off until you turn
  it on in Settings.
- *Successful logins* includes Glinko's own connections.

**File integrity** shows the one file that changed.

<img src="../.github/assets/guide/fim.png" alt="File integrity: 24 files monitored, 1 modified, /etc/hosts; 2 could not be read" width="100%" />

- *Could not read* means the account has no right to see the file. Glinko says so and does not call it unchanged.
- *Missing* means the file does not exist on this system. That is normal, for example, for files of another distribution.

**Incidents** has three entries, one for each thing the script did, and nothing else.

<img src="../.github/assets/guide/incidents.png" alt="Three open incidents: suspicious sign-in, files changed, new SSH key" width="100%" />

Open one. You see what was recorded, the MITRE ATT&CK technique and a short plan. Change its status when you start working on it,
and close it when you know the cause.

<img src="../.github/assets/guide/incident-key.png" alt="The incident about a new SSH key on db-01, with its fingerprint and a four-step plan" width="100%" />

When a file change was yours, press **New baseline** on the File integrity page. Do it only after you have checked the change: the
new state becomes the normal one.

The **Overview** now sums it up.

<img src="../.github/assets/guide/overview.png" alt="Security overview after the attack" width="100%" />

## 6. See what else is weak

**Vulnerabilities** checks one server at a time: open ports, updates, SSH, firewall. An ordinary account cannot see the firewall
rules, so the page says *unknown* and leaves them out of the score.

<img src="../.github/assets/guide/posture.png" alt="Posture of web-01: 4 security updates waiting, firewall state unknown" width="100%" />

## 7. Clean up

```bash
npm run lab down
```

This removes the containers, their network, their images and the keys. Remove the three servers in Glinko by hand.

## Next

- Get told outside the program: **Settings → Integrations** (Slack, Teams, Telegram, webhooks and more).
- Run it all day on a small server: [deploy/WEB.md](deploy/WEB.md).
- Write your own rules: [features/rules.md](features/rules.md).
- Hide your address from the servers: [security/TOR.md](security/TOR.md).
- Tell us how it went on real servers: [TESTING.md](TESTING.md).

What this guide does not show: the lab is small, new and attacked for less than a minute. It proves that the parts work together, not
that Glinko finds every attack. See [VALIDATION.md](VALIDATION.md) and the [threat model](security/THREAT-MODEL.md).
