# Guide: monitor your first Linux server

This guide takes you from a fresh install to a server you can trust the numbers for. It takes about fifteen minutes. For
installing and verifying the program itself, see [INSTALL.md](INSTALL.md); for running the web mode as a service, see
[deploy/WEB.md](deploy/WEB.md).

## 1. Decide how much the monitoring account may see

Glinko runs only read-only commands, but what it can read depends on the account you give it. Pick one of three levels.

| Level | What you set up | What Glinko cannot see |
|---|---|---|
| **A. Recommended** | a dedicated account in the log groups, no sudo | the effective sshd settings (it reads `sshd_config` instead, so weak SSH algorithms show as *unknown*), accounts with empty passwords, `ufw status` details, process names of listening ports, hashes of root-only files such as `/etc/shadow` |
| B. Everything | the same account with passwordless sudo | nothing; every check runs |
| C. Root | `root` over SSH | nothing; **not recommended**: a stolen key is a full compromise |

Glinko never shows a missing value as "ok": a check it cannot run is *unknown* and does not count for or against the score.
Level B is all or nothing today: Glinko uses sudo only if `sudo -n true` works, so a sudo rule that allows only some
commands is treated as no sudo.

## 2. Create the account on the server (level A)

Run this on the server as an administrator. Replace the key with the public key Glinko will use (make a new one with
`ssh-keygen -t ed25519 -f ~/.ssh/glinko -C glinko-monitor` on your own machine).

```sh
sudo useradd --create-home --shell /bin/sh glinko
sudo passwd --lock glinko                                   # key login only
sudo usermod -aG adm glinko                                 # Debian, Ubuntu: /var/log/auth.log
getent group systemd-journal >/dev/null && sudo usermod -aG systemd-journal glinko
sudo install -d -m 700 -o glinko -g glinko /home/glinko/.ssh
echo 'restrict,from="203.0.113.5" ssh-ed25519 AAAA...your-key... glinko-monitor' | sudo tee /home/glinko/.ssh/authorized_keys >/dev/null
sudo chown glinko:glinko /home/glinko/.ssh/authorized_keys && sudo chmod 600 /home/glinko/.ssh/authorized_keys
```

- `from=` limits the key to the address of the machine that runs Glinko. Leave it out if that address changes.
- `restrict` turns off forwarding, the agent and terminals for this key. It also turns off the in-app terminal and the use of
  this server as a bastion for others; add `,pty` or `,permitopen="host:22"` only if you need those.
- On RHEL, Rocky and Fedora the login log is in the journal; the `systemd-journal` line is the one that matters.

## 3. Get the server's key fingerprint

The first connection decides which server key Glinko trusts, so check it through a channel you already trust (the
provider's console, or a session you opened before):

```sh
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

Copy the `SHA256:…` value. If you have connected to the server with `ssh` from the same machine before, Glinko also checks
the first key against your `~/.ssh/known_hosts` and refuses the connection if it differs.

## 4. Add the host in Glinko

1. Turn off demo mode in *Compliance → Settings* (the *Demo mode* panel).
2. *Protection → Servers and agents → Hosts → Add server*: address, port, user `glinko`, the private key path.
3. Open *Route & privacy* and paste the fingerprint into **Expected server key fingerprint**. Choose a bastion, SOCKS5 or Tor
   route here if you use one.
4. Save. Metrics should appear within one poll interval (5 seconds by default).

You can also import hosts from `~/.ssh/config` with the button on the Hosts page; the fingerprint field is then empty and the
`known_hosts` check does the work.

## 5. Check that the numbers are real

- **Logins**: *Monitoring → Attacks and threats* should show a log source of `ok`. If it says the log is not readable, the account is not in the right
  group (step 2), and Glinko shows *unknown*, never 0.
- **Posture**: *Compliance → Vulnerabilities → Posture*. Each finding lists the evidence and a command to fix it; Glinko does not run it.
- **File integrity**: run the first scan in *Servers and agents → File integrity*; it becomes the baseline. Later scans report added, changed and
  removed files. A change of time stamp alone is not reported.
- **SSH hygiene**: *Servers and agents → SSH hygiene* lists the keys that can log in and when each was last used. Mark the keys you
  expect, so a new one raises an alert.

## 6. Keep it honest

- Leave **Strict host keys** on (*Compliance → Settings → Security & network*). With it off, a changed server key is still let through, but it opens a
  critical incident and an audit entry.
- After you reinstall a server, use *Reset* on the pinned key and paste the new fingerprint.
- Check the hash chain of the audit log from time to time: `glinko audit` on the command line (exit code 1 if it is broken).
- Glinko is beta software without an independent audit. Read [SECURITY-NOTES.md](security/SECURITY-NOTES.md) for the known
  limits, and [COMPARISON.md](COMPARISON.md) for what it does and does not do next to other tools.
