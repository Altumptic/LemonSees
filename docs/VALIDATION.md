# Validation on real servers

This page records how LemonSees behaves on real Linux servers. It is the evidence behind the claims in the README.

**Status: no results yet.** Until the first runs are published here, treat every claim about real-world accuracy as
unverified. The engine has been tested on synthetic logs and a fake SSH host only.

## Method

For each host:

1. Record the environment: distribution, kernel, OpenSSH version (`ssh -V`), where SSH logs live
   (journald, `auth.log`, `secure`), and timezone.
2. Count events in the raw logs for a fixed window (for example, the last 48 hours): failed logins, invalid users,
   successful logins, and PAM failures.
3. Count the same events in LemonSees for the same window.
4. Compare. Differences are issues. A difference is either a parsing bug, a window or timezone bug, or an intentional
   rule. Write down which.
5. Check file-integrity results for the critical paths listed in the README: is each change real?

Counts are compared exactly where the log is complete. Where the log rotated during the window, say so.

## Protocol for the alerts (about 30 minutes, one server you own)

Use a test server or a VM you control, a second machine to log in from, and a read-only SSH account for LemonSees.
Every step below is something **you** do on your own server; LemonSees itself only reads.

**A. Suspicious login** (success after many failures from one address)

1. In *Settings → SOC* set *Suspicious login threshold* to 5 and leave *Automatic incidents* on.
2. From the second machine, fail the password 6 times for an account (`ssh wrong@server`, wrong password), then log in
   successfully with the right password.
3. Within one sweep (default 5 minutes) one incident titled *Підозрілий вхід на <host>* (suspicious login) appears, severity **critical** for a
   public address with a password, **medium** for an internal one. Exactly one, not two (on Debian/Ubuntu journald and
   `auth.log` both hold the event; it must be counted once).
4. Put the second machine's address on the allow-list (*Settings → SOC*), repeat step 2 with another account: no new incident.
5. Repeat step 2 with `LEMONSEES_CORE=off` set for the engine: the same incident appears (JavaScript path).

**B. SSH hygiene change**

1. *Endpoints → SSH hygiene → Scan fleet* once: this is the baseline, nothing is raised.
2. On the server, append a new public key to an account's `~/.ssh/authorized_keys`.
3. Scan again: one incident *Новий SSH-ключ на <host>* (new SSH key), severity **medium** (or **high** for `root`, a weak key, or a key
   missing from your expected list). Scan a third time: no duplicate.
4. Set `PasswordAuthentication yes` in `sshd_config`, reload sshd, scan: one incident *Погіршення налаштувань SSH на <host>* (settings got worse), **high**.
   Undo the change afterwards.
5. Repeat step 3 with `LEMONSEES_CORE=off`: same results.

**C. Data at rest**

1. Open the config directory (see SECURITY-NOTES). `incidents.json`, `audit.jsonl`, `fim-baseline.json` and
   `ssh-hygiene.json` start with `LSENC2:`; no host name, IP or key fingerprint is readable in them.
2. `curl http://127.0.0.1:5199/api/audit/verify` (add the session cookie in web mode) returns `"ok": true`.

Record each result in the table below, including "passed". A failed step is an issue: open it with the step letter and
number, distribution, OpenSSH version and what you saw (no raw logs, no real addresses).

## Results

| Date | Distribution and version | OpenSSH | Log source | Window | Events in logs | Events in LemonSees | Difference and cause |
|---|---|---|---|---|---|---|---|

_No entries yet. See [TESTING.md](TESTING.md) to contribute a run._

## Known differences

None confirmed on real servers yet.

## What we measure next

- Time from install to the first useful screen.
- Accuracy of timestamp parsing for each distribution's default log format.
- Behaviour when the log is very large (a rotated, multi-gigabyte `auth.log`).
