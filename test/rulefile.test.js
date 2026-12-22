// Правила у файлах: експорт і повторний імпорт, вбудовані набори, підмножина Sigma та нові формати часу.
import test from "node:test";
import assert from "node:assert/strict";
import { core } from "../server/core/index.js";
import { exportRules, parseRuleFile, fromSigma, rulePacks, MAX_FILE } from "../server/rulefile.js";
import { parseLineTime } from "../server/authfallback.js";

const have = core.available();
const NOW = 1_793_780_101_000;
/** Кількість збігів у справжньому рушії правил. */
function hits(rule, lines) {
  const r = core.rules(lines.join("\n"), [{ id: "r", pattern: rule.pattern, threshold: 1, window_min: rule.windowMin || 60, group_by: "none", ignore_case: !!rule.ignoreCase }], { now_ms: NOW, tz_offset_min: 0 });
  assert.ok(!r.error, JSON.stringify(r.error));
  return r.results[0].in_window;
}

test("export and import give the same rules; local ids and host lists do not travel", () => {
  const rule = { id: "rule_1", name: "A: \"b\" 'c' ї", enabled: false, source: "file", path: "/var/log/x.log", pattern: "a\\d+: \"[x]'#", ignoreCase: true, threshold: 3, windowMin: 10, groupBy: "ip", severity: "high", technique: "T1110", category: "c", hosts: ["h_1"], lastHit: 5 };
  const text = exportRules([rule]);
  assert.ok(!text.includes("h_1") && !text.includes("rule_1"));
  const { id, hosts, lastHit, ...same } = rule;
  assert.deepEqual(parseRuleFile(text), { rules: [same], skipped: [] });
});

test("a file that is not a rule set is refused with a reason", () => {
  assert.throws(() => parseRuleFile("a: [1"), /YAML/);
  assert.throws(() => parseRuleFile("hello: 1"), /Sigma/);
  assert.throws(() => parseRuleFile("[1, 2]"), /Sigma/);
  assert.throws(() => parseRuleFile(""), /немає правил/);
  assert.throws(() => parseRuleFile("lemonsees_rules: 2\nrules: []"), /новішою/);
  assert.throws(() => parseRuleFile("x".repeat(MAX_FILE + 1)), /завеликий/);
  assert.throws(() => parseRuleFile("a: !!js/function 'function(){}'"), /YAML/);
});

test("values that people write in other ways keep their meaning, and an empty document at the end is ignored", () => {
  const file = (v) => parseRuleFile(`lemonsees_rules: 1\nrules:\n  - {name: n, pattern: abc, enabled: ${v}, threshold: 0x10, technique: ~}\n---\n`).rules[0];
  for (const v of ["false", "False", "FALSE"]) assert.equal(file(v).enabled, false, v);
  assert.equal(file("True").enabled, true);
  assert.equal(file("true").threshold, 16);
  assert.equal(file("true").technique, "");
});

test("an alias bomb stays small", () => {
  const bomb = `a: &a [x,x,x,x,x,x,x,x,x]\n${"bcdefghi".split("").map((c, i) => `${c}: &${c} [${Array(9).fill(`*${"abcdefgh"[i]}`).join(",")}]`).join("\n")}\nlemonsees_rules: 1\nrules: *i\n`;
  const t = Date.now();
  const r = parseRuleFile(bomb);
  assert.equal(r.rules.length, 0);
  assert.ok(Date.now() - t < 2000);
});

// ---- Sigma ----

const sigma = (logsource, detection, more = "") => parseRuleFile(`title: T\nlogsource: ${JSON.stringify(logsource)}\ndetection: ${JSON.stringify(detection)}\nlevel: high\ntags: [attack.persistence, attack.t1136.001]\n${more}`);
const one = (...a) => {
  const r = sigma(...a);
  assert.deepEqual(r.skipped, []);
  return r.rules[0];
};
const LINUX = { product: "linux", service: "sshd" };
const WIN = { product: "windows", service: "security" };

test("Sigma: keywords, wildcards and special characters", { skip: !have }, () => {
  const r = one(LINUX, { keywords: ["Corrupted check bytes", "a.b*c(d)"], condition: "keywords" });
  assert.deepEqual([r.source, r.severity, r.technique, r.ignoreCase], ["journal", "high", "T1136.001", true]);
  assert.equal(hits(r, ["sshd: CORRUPTED CHECK BYTES on input", "x a.bZZc(d) y", "aXbc(d)"]), 2);
});

test("Sigma: a Windows event id with one field", { skip: !have }, () => {
  const r = one(WIN, { selection: { EventID: [4728, 4732], "TargetUserName|contains": "Admins" }, condition: "selection" });
  assert.deepEqual([r.source, r.path], ["eventlog", "Security"]);
  const line = (id, t) => `2026-11-04T08:15:00+0000 Security Microsoft-Windows-Security-Auditing EventID=${id} Level=0: ${t}`;
  assert.equal(hits(r, [line(4728, "group Domain Admins"), line(4728, "group Users"), line(47280, "Admins"), line(4625, "Admins")]), 1);
});

test("Sigma: auditd fields in any order, `all`, and `1 of`", { skip: !have }, () => {
  const audit = { product: "linux", service: "auditd" };
  const r = one(audit, { sel_a: { type: "EXECVE", a0: "chmod", "a1|startswith": "777" }, sel_b: { type: "SYSTEM_SHUTDOWN" }, condition: "1 of sel_*" });
  assert.equal(r.path, "/var/log/audit/audit.log");
  const L = (t) => `type=${t}`;
  assert.equal(hits(r, [L('EXECVE msg=audit(1793780100.000:1): argc=3 a0="chmod" a1="777" a2="/x"'), L('EXECVE msg=audit(1793780100.000:1): a0="chmod" a1="600"'), L("SYSTEM_SHUTDOWN msg=audit(1793780100.000:2): x")]), 2);
  const all = one(LINUX, { s: { "message|contains|all": ["foo", "bar"] }, condition: "s" });
  assert.equal(hits(all, ["foo bar", "bar then foo", "foo only"]), 2);
});

test("Sigma: what cannot keep its meaning is skipped with a reason", () => {
  const bad = [
    [LINUX, { a: ["xx"], f: ["yy"], condition: "a and not f" }, /not/],
    [LINUX, { a: ["xx"], condition: "a | count() > 5" }, /counting/],
    [LINUX, { a: ["xx"], condition: "a", timeframe: "5m" }, /timeframe/],
    [LINUX, { a: ["*"], condition: "a" }, /almost anything/],
    [LINUX, { a: { "x|base64offset": "y" }, condition: "a" }, /modifier/],
    [LINUX, { a: { x: null }, condition: "a" }, /no plain value/],
    [LINUX, { a: ["xx"], condition: "b" }, /unknown search/],
    [LINUX, { a: { p1: "aa", p2: "bb", p3: "cc", p4: "dd" }, condition: "a" }, /more than three/],
    [LINUX, { a: Array(200).fill("long keyword"), condition: "a" }, /longer/],
    [{ product: "windows", category: "process_creation" }, { a: ["xx"], condition: "a" }, /agent/],
    [{ product: "okta" }, { a: ["xx"], condition: "a" }, /not supported/],
  ];
  for (const [src, det, re] of bad) {
    const r = sigma(src, det);
    assert.equal(r.rules.length, 0, JSON.stringify(det).slice(0, 80));
    assert.match(r.skipped[0].reason, re);
  }
});

test("Sigma: several documents in one file; one bad rule does not stop the others", () => {
  const doc = (title, cond) => `title: ${title}\nlogsource: {product: linux}\ndetection:\n  k: [word]\n  condition: ${cond}\n`;
  const r = parseRuleFile([doc("good", "k"), doc("bad", "not k"), doc("also good", "all of them")].join("---\n"));
  assert.deepEqual([r.rules.map((x) => x.name), r.skipped.map((x) => x.name)], [["good", "also good"], ["bad"]]);
  assert.equal(fromSigma.length, 1);
});

// ---- вбудовані набори ----

test("built-in packs compile and match real log lines, and only those", { skip: !have }, () => {
  const ip = "203.0.113.5 - - [04/Nov/2026:08:14:00 +0000] ";
  const cases = {
    "Web: search for secrets and backups": [[`${ip}"GET /.env HTTP/1.1" 404 1`, `${ip}"GET /a/dump.SQL HTTP/1.1" 404 1`], [`${ip}"GET /environment HTTP/1.1" 200 1`, `${ip}"GET /sql HTTP/1.1" 200 1`]],
    "Web: secret file was served": [[`${ip}"GET /.git/config HTTP/1.1" 200 92`], [`${ip}"GET /.git/config HTTP/1.1" 404 92`]],
    "Web: path traversal": [[`${ip}"GET /x?f=..%2f..%2fetc HTTP/1.1" 400 1`], [`${ip}"GET /a..b HTTP/1.1" 200 1`]],
    "Web: SQL injection attempts": [[`${ip}"GET /?id=1+UNION+SELECT+1 HTTP/1.1" 200 1`], [`${ip}"GET /union-select-committee HTTP/1.1" 200 1`]],
    "Web: sign-in guessing (401 and 403)": [[`${ip}"POST /login HTTP/1.1" 401 5`], [`${ip}"POST /login HTTP/1.1" 200 401`]],
    "Web: surge of server errors": [[`${ip}"GET / HTTP/1.1" 502 5`], [`${ip}"GET / HTTP/1.1" 200 502`]],
    "sudo: wrong password": [["2026-11-04T08:14:00+0000 h sudo[12]: pam_unix(sudo:auth): authentication failure; logname=bob", "2026-11-04T08:14:00+0000 h sudo[12]:      bob : 3 incorrect password attempts ; TTY=pts/0"], ["2026-11-04T08:14:00+0000 h sshd[1]: authentication failure"]],
    "sudo: account is not allowed to use sudo": [["2026-11-04T08:14:00+0000 h sudo[1]:  bob : user NOT in sudoers ; TTY=pts/0 ; COMMAND=/bin/ls"], ["2026-11-04T08:14:00+0000 h sudo[1]: bob : COMMAND=/bin/ls"]],
    "sudo: interactive root shell": [["2026-11-04T08:14:00+0000 h sudo[1]: bob : TTY=pts/0 ; PWD=/ ; USER=root ; COMMAND=/usr/bin/bash"], ["2026-11-04T08:14:00+0000 h sudo[1]: bob : COMMAND=/usr/bin/bash -c ls"]],
    "su: failed change to another account": [["2026-11-04T08:14:00+0000 h su[5]: FAILED SU (to root) bob on pts/0"], ["2026-11-04T08:14:00+0000 h sudo[5]: FAILED SU"]],
    "auditd: auditing was changed or stopped": [["type=CONFIG_CHANGE msg=audit(1793780100.000:9): op=set audit_enabled=0 old=1 res=1"], ["type=CONFIG_CHANGE msg=audit(1793780100.000:9): op=set audit_enabled=1 old=1 res=1"]],
    "auditd: account or group was added or removed": [["type=ADD_USER msg=audit(1793780100.000:9): pid=1 msg='op=adding user acct=\"x\" res=success'"], ["type=ADD_USER msg=audit(1793780100.000:9): res=failed"]],
    "auditd: program blocked by SELinux": [["type=AVC msg=audit(1793780100.000:9): avc:  denied  { read } for pid=1"], ["type=AVC msg=audit(1793780100.000:9): avc:  granted  { read }"]],
    "auditd: program crashed (possible exploit)": [["type=ANOM_ABEND msg=audit(1793780100.000:9): pid=3 sig=11"], ["type=SYSCALL msg=audit(1793780100.000:9): x"]],
    "auditd: network card in promiscuous mode": [["type=ANOM_PROMISCUOUS msg=audit(1793780100.000:9): dev=eth0 prom=256 old_prom=0"], ["type=ANOM_PROMISCUOUS msg=audit(1793780100.000:9): dev=eth0 prom=0 old_prom=256"]],
  };
  const rules = rulePacks().flatMap((p) => p.rules);
  assert.equal(rulePacks().length, 3);
  assert.deepEqual(rules.map((r) => r.name).sort(), Object.keys(cases).sort(), "every built-in rule has an example");
  for (const r of rules) {
    const [yes, no] = cases[r.name];
    assert.equal(hits(r, yes), yes.length, `${r.name}: should match`);
    assert.equal(hits(r, no), 0, `${r.name}: should not match`);
  }
});

test("without the core, remote grep gets the same pattern in its own syntax", async () => {
  const { toEre } = await import("../server/extensions.js");
  assert.equal(toEre("a(?:b|c)\\d+ \\(?:x [(?:] \\\\d"), "a(b|c)[0-9]+ \\(?:x [(?:] \\\\d");
  for (const r of rulePacks().flatMap((p) => p.rules)) assert.ok(!/\(\?[:=!<]/.test(toEre(r.pattern)), r.name);
});

test("audit and nginx error times count in the window, so an old line does not trigger", { skip: !have }, () => {
  const r = { pattern: "AVC|error", windowMin: 60 };
  assert.equal(hits(r, ["type=AVC msg=audit(1793780000.000:1): x", "type=AVC msg=audit(1793700000.000:1): x", "2026/11/04 08:10:00 [error] a", "2026/11/01 08:10:00 [error] a"]), 2);
});

test("time formats in the JavaScript engine agree with the core", () => {
  const ctx = { nowMs: NOW, tzOffsetMin: 120 };
  assert.equal(parseLineTime("type=USER_AUTH msg=audit(1793780101.250:42): pid=1", ctx), NOW + 250);
  assert.equal(parseLineTime("2026/11/04 10:15:01 [error] 7#7", ctx), NOW);
  for (const s of ["msg=audit(", "msg=audit(1793780101", "msg=audit(1793780101.2", "msg=audit(999999999999999.000:1)", "msg=audit(.123:1)", "2026/13/04 10:15:01 x", "2026/11/04 10:15"]) assert.equal(parseLineTime(s, ctx), null, s);
});

test("glinko_rules is accepted as an alias of lemonsees_rules; export keeps the old key for older installs", () => {
  const body = "rules:\n  - name: A\n    source: journal\n    pattern: foo\n    threshold: 1\n    window_min: 5\n    severity: low\n";
  for (const key of ["lemonsees_rules", "glinko_rules"]) {
    const r = parseRuleFile(`${key}: 1\n${body}`);
    assert.equal(r.rules.length, 1, key);
    assert.equal(r.rules[0].name, "A");
  }
  assert.throws(() => parseRuleFile(`glinko_rules: 2\n${body}`), /новішою/);
  const out = exportRules([{ name: "A", source: "journal", pattern: "foo", threshold: 1, windowMin: 5, severity: "low" }]);
  assert.match(out, /^lemonsees_rules: 1$/m);
  assert.ok(!/glinko_rules/.test(out));
});
