# Rule sets: sharing custom detection rules as files

LemonSees can export your custom detection rules to a file and import such a file on another machine. The format is LemonSees' own (`apiVersion: lemonsees.rules/v1`). It is **not** Sigma and makes no claim of compatibility with Sigma, Wazuh or any other rule language. Nothing here is uploaded anywhere: the file goes where you put it.

Code: `server/ruleset.js` (format, parser, preview), routes in `server/extensions.js`, UI in `src/pages/RulesShare.tsx`. Tests: `test/rulesets.test.js`. Examples: `rules/examples/`.

## What a rule is

A rule counts lines of a host's journal (or one log file) that match a regular expression, optionally per IP or per user, inside a trailing time window. When the count reaches the threshold on a host, an incident is raised. This is the existing "custom rules" feature; sets only move the definitions around. A rule has no memory and no state, so it cannot express "a new address", "a rare process" or any sequence.

## File format

```yaml
apiVersion: lemonsees.rules/v1
kind: RuleSet
metadata:
  name: example-ssh-root        # optional; its latin letters/digits become the id namespace
  author: Alice                 # optional
  version: "1"                  # optional, string
  created: 2026-12-12T00:00:00.000Z
  sha256: <64 hex>              # optional, see below
rules:
  - id: ssh-root-accepted       # required: [a-z0-9][a-z0-9._-]{0,37}
    name: Успішний вхід root по SSH   # required, <= 120
    pattern: sshd.*Accepted \S+ for root from   # required, <= 500 characters, Rust regex syntax
    source: journal             # journal (default) | file
    path: /var/log/auth.log     # only with source: file; absolute
    threshold: 1                # integer 1..1000000, default 1
    windowMin: 60               # integer 1..1440, default 15
    groupBy: none               # none (default) | ip | user
    severity: high              # critical|high|medium|low|info, default medium
    technique: T1078            # optional, <= 16
    category: credential access # optional, <= 60
```

Not in the file, on purpose: `enabled`, `hosts`, `lastHit`. Those are local state.

Limits: file 256 KiB, 100 rules per file, 200 rules stored in total (the Rust core's per-set limit). Unknown fields anywhere are an error for that rule (or for the file, at the top level). Strings must be strings and numbers must be integers (`threshold: "3"` is invalid). Control characters and hidden bidirectional/zero-width characters are rejected in every text field.

`sha256` is the SHA-256 of a canonical JSON form of the normalised rules (fixed field order), not of the YAML text, so comments and formatting do not change it. It detects accidental damage and hand edits. It is **not a signature**: anyone who edits a file can recompute it, and it says nothing about who wrote the file.

## Export

Rules page, **Export rule set**: choose rules, set a name and optional author, download `lemonsees-rules.yaml`. The ids in the file are the local ids without a namespace prefix.

## Import

Rules page, **Import rule set**, pick a file. The engine parses and validates it and shows a preview. Nothing is saved yet. Each rule is one of:

| Status | Meaning | Selected by default |
|---|---|---|
| new | Not present locally | yes |
| changed | Same namespaced id exists with different content; the preview lists the changed fields | no |
| duplicate | Same id and content, or the same detection (source, path, pattern, threshold, window, grouping, severity, technique, category) under another local rule | cannot be selected |
| invalid | Field error, or the pattern is rejected by the Rust regex engine; the reason is shown | cannot be selected |

Then **Import as disabled** applies exactly the rules you ticked. The server parses and validates the file again on apply and only honours ids that are in its own plan; the preview result is not trusted.

Safety properties:

- Imported rules are always saved **disabled** with no host binding, so nothing fires until you enable them. Replacing a `changed` rule also disables it.
- Ids become `<namespace>.<id>`, where the namespace is the latin slug of `metadata.name` (max 24 characters) or `import`. A file cannot overwrite a rule outside its own namespace. Local ids chosen by hand that happen to equal a namespaced id can be replaced, but only when you tick that `changed` row.
- Regular expressions are validated only by the Rust core (the `regex` crate: linear time, no backreferences or lookaround). JavaScript never executes an imported pattern. Without the core every imported rule is invalid (fail closed); with the core present the JS `RegExp` pre-check in rule saving is no longer applied, because the Rust engine is the authority and accepts syntax JS does not, such as `(?i)`.
- YAML is parsed with the `yaml` package (2.9.1, ISC licence, no dependencies and no install scripts, checked on the npm registry) with `maxAliasCount: 0` (aliases refused, so no expansion bombs), merge keys off, the `core` schema (unknown tags are errors), duplicate keys refused and a bounded depth. Parsed data is copied field by field into new objects; `__proto__`, `constructor` and `prototype` keys are refused at any depth.
- The audit log records `rules.export` and `rules.import` with counts and the set namespace, not the patterns.

## Examples

`rules/examples/` has three small sets and a README that says what they do not cover. They are examples of the format, not a coverage claim.

## Not done

- No signatures or trust model for shared files; the checksum is not authentication.
- No remote catalogue or download: files are moved by you.
- No Sigma/Wazuh conversion.
- No rule versioning inside a store beyond "same id, different content".
