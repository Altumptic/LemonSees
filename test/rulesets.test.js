// Набори правил (lemonsees.rules/v1): круговий обіг, ворожий ввід, дублікати, імпорт лише вимкненим. Справжнє Rust-ядро, де воно є.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.SHOK_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ls-rulesets-cfg-"));
const { core } = await import("../server/core/index.js");
const rs = await import("../server/ruleset.js");
const { mountExtensions } = await import("../server/extensions.js");
const { loadRules } = await import("../server/config.js");
const have = core.available();

const R = (over = {}) => ({ id: "a1", name: "Test rule", source: "journal", pattern: "Failed password for .* from", threshold: 3, windowMin: 10, groupBy: "ip", severity: "high", technique: "T1110", category: "brute-force", ...over });
const ok = () => ""; // перевірку шаблону в чистих тестах формату підміняємо; ядро перевіряється окремо
const file = (rulesYaml, head = "") => `apiVersion: lemonsees.rules/v1\nkind: RuleSet\n${head}rules:\n${rulesYaml}`;

test("round trip: export → preview gives the same rules, checksum ok, nothing invalid", () => {
  const rules = [R(), R({ id: "b2", name: "File rule", source: "file", path: "/var/log/auth.log", pattern: "\\d+ \"quoted\" # hash: x", groupBy: "none", technique: "", category: "" })];
  const text = rs.exportRuleSet(rules, { name: "My Set", author: "Alice", version: "2" });
  assert.match(text, /^# LemonSees detection rule set/);
  assert.ok(!/enabled|hosts|lastHit/.test(text), "local state must not leak into the file");
  const p = rs.previewRuleSet(text, [], { problem: ok });
  assert.equal(p.namespace, "my-set");
  assert.equal(p.checksum.ok, true);
  assert.deepEqual(p.counts, { new: 2, changed: 0, duplicate: 0, invalid: 0, importable: 2 });
  assert.equal(p.items[0].id, "my-set.a1");
  assert.equal(p.items[1].rule.pattern, rules[1].pattern);
  assert.equal(p.items[1].rule.path, "/var/log/auth.log");
  assert.equal(p.meta.author, "Alice");
  assert.equal(p.meta.version, "2");
});

test("export strips the namespace so a re-export does not stack prefixes; ids stay unique", () => {
  const text = rs.exportRuleSet([R({ id: "my-set.a1" }), R({ id: "other.a1", name: "Second", pattern: "x" })], { name: "X" });
  const { rules } = rs.parseRuleSet(text);
  assert.deepEqual(rules.map((r) => r.rule.id), ["a1", "a1-2"]);
});

test("tampered body: checksum mismatch is reported (it is not a signature)", () => {
  const text = rs.exportRuleSet([R()], { name: "S" }).replace("threshold: 3", "threshold: 1");
  const p = rs.previewRuleSet(text, [], { problem: ok });
  assert.equal(p.checksum.ok, false);
  assert.ok(p.warnings.includes("checksum"));
});

test("hand-written file without checksum is accepted with a notice", () => {
  const p = rs.previewRuleSet(file("  - id: x\n    name: X\n    pattern: foo\n"), [], { problem: ok });
  assert.ok(p.warnings.includes("no-checksum"));
  assert.equal(p.items[0].rule.threshold, 1);
  assert.equal(p.items[0].rule.windowMin, 15);
});

test("hostile: YAML aliases / billion laughs are refused (maxAliasCount 0)", () => {
  const bomb = [
    "a: &a [x, x, x, x, x, x, x, x, x]",
    "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]",
    "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b]",
    "d: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c]",
    "e: &e [*d, *d, *d, *d, *d, *d, *d, *d, *d]",
    "f: &f [*e, *e, *e, *e, *e, *e, *e, *e, *e]",
  ].join("\n");
  const t0 = Date.now();
  assert.throws(() => rs.parseRuleSet(`apiVersion: lemonsees.rules/v1\nkind: RuleSet\n${bomb}\nrules: [*f]\n`), rs.RuleSetError);
  assert.ok(Date.now() - t0 < 2000, "must fail fast, not expand");
  // простий аліас теж заборонений
  assert.throws(() => rs.parseRuleSet(file("  - &r {id: x, name: X, pattern: foo}\n  - *r\n")), rs.RuleSetError);
  // merge-ключ не діє: це просто невідоме поле
  const m = rs.parseRuleSet(file("  - <<: {id: x}\n    name: X\n    pattern: foo\n"));
  assert.equal(m.rules[0].rule, null);
  assert.match(m.rules[0].error, /Невідоме поле/);
});

test("hostile: custom tags and non-core scalars are refused or inert", () => {
  assert.throws(() => rs.previewRuleSet(file("  - id: x\n    name: !!js/function 'function(){}'\n    pattern: foo\n"), [], { problem: ok }), rs.RuleSetError);
  assert.throws(() => rs.previewRuleSet(file("  - id: x\n    name: !custom X\n    pattern: foo\n"), [], { problem: ok }), /tag/);
  // YAML 1.1-«сюрпризи» не перетворюються на інші типи: no/yes/null лишаються рядками або відхиляються типом
  const p = rs.previewRuleSet(file("  - id: x\n    name: X\n    pattern: foo\n    category: yes\n"), [], { problem: ok });
  assert.equal(p.items[0].rule.category, "yes");
});

test("hostile: oversize file and too many rules", () => {
  assert.throws(() => rs.parseRuleSet("a".repeat(rs.MAX_BYTES + 1)), /завеликий/);
  const many = Array.from({ length: rs.MAX_RULES + 1 }, (_, i) => `  - {id: r${i}, name: N, pattern: foo}`).join("\n");
  assert.throws(() => rs.parseRuleSet(file(many + "\n")), /Забагато правил/);
  // багатобайтові символи рахуються в байтах
  assert.throws(() => rs.parseRuleSet("ж".repeat(rs.MAX_BYTES / 2 + 1)), /завеликий/);
});

test("hostile: deep nesting does not crash the parser", () => {
  const deep = "[".repeat(5000) + "]".repeat(5000);
  assert.throws(() => rs.parseRuleSet(`apiVersion: lemonsees.rules/v1\nkind: RuleSet\nrules: ${deep}\n`), rs.RuleSetError);
});

test("hostile: prototype-pollution keys are rejected at any depth and Object.prototype stays clean", () => {
  for (const k of ["__proto__", "constructor", "prototype"]) {
    assert.throws(() => rs.parseRuleSet(file(`  - id: x\n    name: X\n    pattern: foo\n    ${k}: {polluted: true}\n`)), rs.RuleSetError, k);
    assert.throws(() => rs.parseRuleSet(`apiVersion: lemonsees.rules/v1\nkind: RuleSet\n${k}: {polluted: true}\nrules:\n  - {id: x, name: X, pattern: foo}\n`), rs.RuleSetError, k);
    assert.throws(() => rs.parseRuleSet(`apiVersion: lemonsees.rules/v1\nkind: RuleSet\nmetadata: {${k}: 1}\nrules:\n  - {id: x, name: X, pattern: foo}\n`), rs.RuleSetError, k);
  }
  assert.throws(() => rs.parseRuleSet(file('  - {id: x, name: X, pattern: foo, "__proto__": {polluted: 1}}\n')), rs.RuleSetError);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

test("hostile: unknown fields, wrong types and out-of-range numbers make the rule invalid with a reason", () => {
  const cases = [
    ["    extra: 1\n", /Невідоме поле/],
    ["    threshold: \"3\"\n", /цілим числом/],
    ["    threshold: 0\n", /цілим числом/],
    ["    threshold: 1.5\n", /цілим числом/],
    ["    windowMin: 5000\n", /цілим числом/],
    ["    severity: urgent\n", /допустимо/],
    ["    source: shell\n", /допустимо/],
    ["    source: file\n    path: relative/x\n", /абсолютний/],
    ["    path: /var/log/x\n", /лише для source: file/],
    ["    groupBy: host\n", /допустимо/],
    ['    technique: "12345678901234567"\n', /задовге/],
    ["    technique: 1110\n", /рядком/],
  ];
  for (const [extra, re] of cases) {
    const p = rs.previewRuleSet(file(`  - id: x\n    name: X\n    pattern: foo\n${extra}`), [], { problem: ok });
    assert.equal(p.items[0].status, "invalid", extra);
    assert.match(p.items[0].reason, re, extra);
  }
  // керівні та приховані символи (trojan source) у текстових полях
  const p = rs.previewRuleSet(file('  - id: x\n    name: "evil \\u202E name"\n    pattern: foo\n'), [], { problem: ok });
  assert.equal(p.items[0].status, "invalid");
  const q = rs.previewRuleSet(file("  - id: x\n    name: X\n    pattern: foo\n    category: \"a\\nb\"\n"), [], { problem: ok });
  assert.equal(q.items[0].status, "invalid");
  // довгий шаблон
  const long = rs.previewRuleSet(file(`  - id: x\n    name: X\n    pattern: ${"a".repeat(501)}\n`), [], { problem: ok });
  assert.equal(long.items[0].status, "invalid");
  // id із простору імен або великими літерами
  for (const id of ["A", "a/b", "-a", "a b", "x".repeat(39)]) {
    const r = rs.previewRuleSet(file(`  - id: "${id}"\n    name: X\n    pattern: foo\n`), [], { problem: ok });
    assert.equal(r.items[0].status, "invalid", id);
  }
});

test("structure: wrong apiVersion/kind/top-level fields are refused", () => {
  assert.throws(() => rs.parseRuleSet("apiVersion: lemonsees.rules/v2\nkind: RuleSet\nrules: []\n"), /apiVersion/);
  assert.throws(() => rs.parseRuleSet("apiVersion: lemonsees.rules/v1\nkind: Other\nrules: []\n"), /kind/);
  assert.throws(() => rs.parseRuleSet(file("  - {id: x, name: X, pattern: foo}\n", "extra: 1\n")), /верхнього рівня/);
  assert.throws(() => rs.parseRuleSet(file("  - {id: x, name: X, pattern: foo}\n", "metadata: {sha256: zz}\n")), /sha256/);
  assert.throws(() => rs.parseRuleSet("just a string"), rs.RuleSetError);
  assert.throws(() => rs.parseRuleSet("- a\n- b\n"), rs.RuleSetError);
  assert.throws(() => rs.parseRuleSet("a: 1\na: 2\n"), rs.RuleSetError, "duplicate keys");
  assert.throws(() => rs.parseRuleSet(42), rs.RuleSetError);
  assert.throws(() => rs.parseRuleSet(file("")), rs.RuleSetError);
});

test("duplicates: same id twice in a file; same id vs existing; same detection under another id", () => {
  const dupFile = rs.previewRuleSet(file("  - {id: x, name: A, pattern: foo}\n  - {id: x, name: B, pattern: bar}\n"), [], { problem: ok });
  assert.deepEqual(dupFile.items.map((i) => i.status), ["new", "invalid"]);
  assert.match(dupFile.items[1].reason, /Повторний id/);

  const text = file("  - {id: x, name: A, pattern: foo}\n", "metadata: {name: Pack}\n");
  const first = rs.previewRuleSet(text, [], { problem: ok }).items[0].rule;
  const existing = [{ ...first, enabled: true, hosts: ["h1"], lastHit: 5 }];
  assert.equal(rs.previewRuleSet(text, existing, { problem: ok }).items[0].status, "duplicate");

  const changedText = file("  - {id: x, name: A, pattern: foo, threshold: 9}\n", "metadata: {name: Pack}\n");
  const ch = rs.previewRuleSet(changedText, existing, { problem: ok }).items[0];
  assert.equal(ch.status, "changed");
  assert.deepEqual(ch.changedFields, ["threshold"]);
  assert.equal(ch.current.threshold, 1);

  const own = [{ id: "rule_mine", name: "Mine", source: "journal", path: "", pattern: "foo", threshold: 1, windowMin: 15, groupBy: "none", severity: "medium", technique: "", category: "" }];
  const tw = rs.previewRuleSet(file("  - {id: y, name: Other, pattern: foo}\n"), own, { problem: ok }).items[0];
  assert.equal(tw.status, "duplicate");
  assert.match(tw.reason, /Mine/);
});

test("namespacing: ids never collide with local ids and are bounded", () => {
  const p = rs.previewRuleSet(file("  - {id: sudo, name: A, pattern: foo}\n", "metadata: {name: \"Дуже довга назва набору для перевірки меж, яку не варто довіряти\"}\n"), [{ id: "sudo", name: "mine", pattern: "zzz", source: "journal", threshold: 1, windowMin: 15 }], { problem: ok });
  assert.equal(p.namespace, "import"); // кирилицю у простір імен не беремо
  assert.equal(p.items[0].id, "import.sudo");
  const q = rs.previewRuleSet(file("  - {id: " + "x".repeat(38) + ", name: A, pattern: foo}\n", "metadata: {name: \"" + "a".repeat(100) + "\"}\n"), [], { problem: ok });
  assert.ok(q.items[0].id.length <= 64, "fits the 64-byte rule id limit");
});

test("core: invalid and non-linear patterns are rejected by the Rust engine, not by JS", { skip: !have && "wasm core not built" }, () => {
  const text = file(
    ["  - {id: ok, name: A, pattern: 'Failed password for .* from'}", "  - {id: backref, name: B, pattern: '(a)\\1'}", "  - {id: look, name: C, pattern: '(?=x)y'}", "  - {id: broken, name: D, pattern: '(unclosed'}", "  - {id: ci, name: E, pattern: '(?i)root'}"].join("\n") + "\n",
  );
  const p = rs.previewRuleSet(text, []);
  assert.deepEqual(p.items.map((i) => i.status), ["new", "invalid", "invalid", "invalid", "new"]);
  assert.match(p.items[1].reason, /рушієм/);
});

test("core: a catastrophic-backtracking pattern is harmless (linear engine) and evaluation stays fast", { skip: !have && "wasm core not built" }, () => {
  const p = rs.previewRuleSet(file("  - {id: bt, name: A, pattern: '(a+)+$'}\n"), []);
  assert.equal(p.items[0].status, "new");
  const t0 = Date.now();
  core.rules("a".repeat(4000) + "!\n", [{ id: "bt", pattern: "(a+)+$", threshold: 1, window_min: 5 }], { now_ms: Date.now(), tz_offset_min: 0 });
  assert.ok(Date.now() - t0 < 1500);
});

test("without the core a rule is invalid (fail closed)", () => {
  const real = core.available;
  core.available = () => false;
  try {
    const p = rs.previewRuleSet(file("  - {id: x, name: A, pattern: foo}\n"), []);
    assert.equal(p.items[0].status, "invalid");
    assert.match(p.items[0].reason, /ядро/);
  } finally {
    core.available = real;
  }
});

test("shipped examples parse, validate in the core and have a correct checksum", { skip: !have && "wasm core not built" }, () => {
  const dir = new URL("../rules/examples/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".yaml"));
  assert.ok(files.length >= 3);
  for (const f of files) {
    const p = rs.previewRuleSet(fs.readFileSync(new URL(f, dir), "utf8"), []);
    assert.equal(p.counts.invalid, 0, f);
    assert.equal(p.checksum.ok, true, f);
    assert.ok(p.counts.new >= 1, f);
  }
});

/* ---------------- Маршрути: перегляд нічого не зберігає, імпорт лише вимкненим ---------------- */

function mount() {
  const routes = {};
  const app = { get: (p, h) => (routes[`GET ${p}`] = h), post: (p, h) => (routes[`POST ${p}`] = h), put: (p, h) => (routes[`PUT ${p}`] = h), delete: (p, h) => (routes[`DELETE ${p}`] = h), use() {} };
  const audit = [];
  mountExtensions(app, { hosts: () => [], conns: new Map(), addIncident() {}, audit: (a, t, m) => audit.push([a, t, m]), saveHosts() {} });
  const call = async (key, body) => {
    let status = 200;
    let json;
    const res = { status(c) { status = c; return this; }, json(j) { json = j; return this; }, setHeader() {}, set() {} };
    await routes[key]({ body, query: {}, params: {}, headers: {} }, res);
    return { status, json };
  };
  return { call, audit };
}

test("routes: preview saves nothing; apply imports only accepted ids, DISABLED, no hosts; audit has no patterns", { skip: !have && "wasm core not built" }, async () => {
  const { call, audit } = mount();
  const text = rs.exportRuleSet([R({ id: "one" }), R({ id: "two", name: "Two", pattern: "other" })], { name: "Pack" });
  const before = loadRules().length;
  const pv = await call("POST /api/rules/import/preview", { text });
  assert.equal(pv.status, 200);
  assert.equal(pv.json.counts.new, 2);
  assert.equal(loadRules().length, before, "preview must not persist");

  const none = await call("POST /api/rules/import/apply", { text, accept: [] });
  assert.equal(none.status, 400);
  const forged = await call("POST /api/rules/import/apply", { text, accept: ["pack.nope", "rule_x"] });
  assert.equal(forged.status, 400, "ids that are not in the validated plan are ignored");

  const ap = await call("POST /api/rules/import/apply", { text, accept: ["pack.one"] });
  assert.equal(ap.status, 200);
  assert.deepEqual([ap.json.added, ap.json.updated], [1, 0]);
  const saved = loadRules();
  assert.equal(saved.length, before + 1);
  const r = saved.find((x) => x.id === "pack.one");
  assert.equal(r.enabled, false);
  assert.deepEqual(r.hosts, []);
  assert.ok(!saved.some((x) => x.id === "pack.two"));
  const entry = audit.find((a) => a[0] === "rules.import");
  assert.ok(entry && !JSON.stringify(entry).includes("Failed password"));

  // повторний імпорт того ж файлу — дублікат, а змінене правило не вмикається знову саме
  const again = await call("POST /api/rules/import/preview", { text });
  assert.equal(again.json.items[0].status, "duplicate");
  const edited = rs.exportRuleSet([R({ id: "one", threshold: 50 })], { name: "Pack" });
  const ch = await call("POST /api/rules/import/preview", { text: edited });
  assert.equal(ch.json.items[0].status, "changed");
  const up = await call("POST /api/rules/import/apply", { text: edited, accept: ["pack.one"] });
  assert.deepEqual([up.json.added, up.json.updated], [0, 1]);
  assert.equal(loadRules().find((x) => x.id === "pack.one").threshold, 50);
  assert.equal(loadRules().find((x) => x.id === "pack.one").enabled, false);
});

test("routes: hostile file gives a 400 with a message, never a crash; invalid rules cannot be applied", { skip: !have && "wasm core not built" }, async () => {
  const { call } = mount();
  assert.equal((await call("POST /api/rules/import/preview", { text: "a: &a [1]\nb: *a\n" })).status, 400);
  assert.equal((await call("POST /api/rules/import/preview", {})).status, 400);
  const bad = file("  - {id: bad, name: B, pattern: '(a)\\1'}\n", "metadata: {name: Bad}\n");
  assert.equal((await call("POST /api/rules/import/apply", { text: bad, accept: ["bad.bad"] })).status, 400);
});

test("routes: export returns YAML for chosen rules only and needs a selection", { skip: !have && "wasm core not built" }, async () => {
  const { call } = mount();
  assert.equal((await call("POST /api/rules/export", { ids: [] })).status, 400);
  assert.equal((await call("POST /api/rules/export", { ids: ["pack.one"], name: "Out" })).status, 200);
  assert.equal((await call("POST /api/rules/export", { ids: ["nonexistent"] })).status, 400);
});

test("a rule that is valid for the Rust engine but not for JS (inline flag) can still be saved through PUT /api/rules", { skip: !have && "wasm core not built" }, async () => {
  const { call } = mount();
  const res = await call("PUT /api/rules", { rules: [{ id: "ci", name: "ci", pattern: "(?i)root", threshold: 1, windowMin: 5 }] });
  assert.equal(res.status, 200);
});

test("hidden characters (soft hyphen, word joiner, C1, line separator, bidi isolates) are rejected in text fields", () => {
  for (const ch of ["­", "⁠", "\u0085", " ", "⁦", "​", "‮", "﻿"]) {
    const p = rs.parseRuleSet(file(`  - {id: x, name: "A${ch}B", pattern: foo}\n`));
    assert.equal(p.rules[0].rule, null, `U+${ch.codePointAt(0).toString(16)}`);
    assert.match(p.rules[0].error, /приховані/);
  }
});
