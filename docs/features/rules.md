# Detection rules and rule files

A rule is a regular expression over a log of the host, a threshold and a time window. When the threshold is reached, an incident
opens. The expression runs in the Rust core in linear time; look-around and back-references are not supported.

## Rule sets

Open **Response · SOAR → Detection rules → Rule sets**. Three sets come with LemonSees: web server access logs, `sudo` and `su`,
and the Linux audit log. **View** shows what would be added; nothing changes until you press **Add rules**. The path in the web set
is `/var/log/nginx/access.log`: change it if your server writes elsewhere. The account that LemonSees uses must be able to read the
file. If it cannot, the rule says so.

## Files

```yaml
lemonsees_rules: 1            # format version
rules:
  - name: "Web: path traversal"
    source: file              # journal | file | eventlog (Windows)
    path: /var/log/nginx/access.log
    pattern: '"[A-Z]+ [^"]*\.\./'
    ignore_case: true         # optional
    threshold: 3
    window_min: 60
    group_by: ip              # optional: ip | user
    severity: medium          # critical | high | medium | low | info
    technique: T1190          # optional
    category: web attack      # optional
    enabled: true             # optional
```

- Export and import on the same page, or with `lemonsees rules export` and `lemonsees rules import <file> [--apply]`.
- An import only adds rules. A rule with the same source, path and pattern is not added twice.
- The list of hosts and the last hit are not exported: they belong to your installation.
- Limits: 512 KB per file, 200 rules.
- **Read what a file from someone else would add before you apply it.** A rule can only count lines, but it decides which file is
  read on your hosts.

To share a set with others, send a pull request that adds a file to [`server/rulepacks`](../../server/rulepacks) and an example line to
`test/rulefile.test.js` (one that matches and one that does not).

## Sigma

The import also reads [Sigma](https://sigmahq.io) rules, one or several in a file. Only rules whose meaning can be kept are
translated. All others are listed with the reason and are **not** imported.

| Supported | Not supported |
|---|---|
| `logsource`: Linux journal services (`sshd`, `sudo`, `cron`, …), `auditd`, web servers, Windows event channels (Security, System, Application, PowerShell, Defender, Sysmon, …) | Categories that need an agent, such as `process_creation`; cloud products |
| Keywords; fields with `contains`, `startswith`, `endswith`, `re`, `all`; wildcards; lists | Other modifiers (`base64`, `cidr`, `windash`, …), `null` |
| `condition`: a name, `or`, `and` (up to three parts), `1 of x*`, `all of x*`, `them` | `not`, brackets, `count()`, `timeframe`, correlation rules |

What is different from a Sigma backend, so that you can judge a translated rule:

- Logs are lines of text, so the value of a field is searched in the whole line. Only `EventID`, `auditd` fields and `sc-status` are
  tied to their field. A rule can therefore match more than the original.
- Matching ignores case, as in Sigma. The threshold is 1 and the window 60 minutes; adjust them after the import.
- Text in the Windows event log is translated into the language of the system, so a rule that looks for English text finds nothing on
  a system in another language.
