// Сторінка «Інциденти»: строк реакції, вкладки, висновок, пояснення простими словами, блокування, експорт.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as L from "../src/components/incidents/logic.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);
const inc = (o = {}) => ({ id: "inc_1042", title: "t", severity: "high", status: "open", hostId: "h1", assignee: "", detail: "", category: "", createdAt: NOW - HOUR, updatedAt: NOW, timeline: [], ...o });

test("response targets: one place, critical 1 h, high 4 h", () => {
  assert.equal(L.SLA_HOURS.critical, 1);
  assert.equal(L.SLA_HOURS.high, 4);
  assert.ok(L.SLA_HOURS.medium > L.SLA_HOURS.high && L.SLA_HOURS.low > L.SLA_HOURS.medium && L.SLA_HOURS.info > L.SLA_HOURS.low);
});

test("sla: left, overdue, done, unknown", () => {
  assert.deepEqual(L.sla(inc({ severity: "high", createdAt: NOW - HOUR }), NOW), { state: "left", ms: 3 * HOUR, targetMs: 4 * HOUR });
  const over = L.sla(inc({ severity: "critical", createdAt: NOW - 62 * MIN }), NOW);
  assert.equal(over.state, "overdue");
  assert.equal(over.ms, 2 * MIN);
  assert.equal(L.sla(inc({ status: "mitigated", createdAt: NOW - 30 * DAY }), NOW).state, "done");
  assert.equal(L.sla(inc({ status: "closed", createdAt: NOW - 30 * DAY }), NOW).state, "done");
  assert.equal(L.sla(inc({ createdAt: 0 }), NOW).state, "unknown");
  assert.equal(L.sla(inc({ createdAt: undefined }), NOW).state, "unknown");
});

test("durationParts never shows zero and picks a sensible unit", () => {
  assert.deepEqual(L.durationParts(10_000), { unit: "m", n: 1 });
  assert.deepEqual(L.durationParts(2 * MIN), { unit: "m", n: 2 });
  assert.deepEqual(L.durationParts(59 * MIN), { unit: "m", n: 59 });
  assert.deepEqual(L.durationParts(59.6 * MIN), { unit: "h", n: 1 }, "rounds to the nearest minute, never shows 60 min");
  assert.deepEqual(L.durationParts(59.4 * MIN), { unit: "m", n: 59 });
  assert.deepEqual(L.durationParts(HOUR), { unit: "h", n: 1 });
  assert.deepEqual(L.durationParts(5 * HOUR + 30 * MIN), { unit: "h", n: 5 });
  assert.deepEqual(L.durationParts(2 * DAY + HOUR), { unit: "d", n: 2 });
  assert.deepEqual(L.durationParts(-5), { unit: "m", n: 1 });
});

const sample = [
  inc({ id: "inc_1", severity: "critical", status: "open", assignee: "", createdAt: NOW - 62 * MIN }),
  inc({ id: "inc_2", severity: "critical", status: "investigating", assignee: "O.Kovalenko", createdAt: NOW - 54 * MIN }),
  inc({ id: "inc_3", severity: "high", status: "open", assignee: "  ", createdAt: NOW - 5 * HOUR }),
  inc({ id: "inc_4", severity: "medium", status: "mitigated", assignee: "a.lin", createdAt: NOW - 3 * DAY }),
  inc({ id: "inc_5", severity: "low", status: "closed", assignee: "o.kovalenko", createdAt: NOW - 9 * DAY }),
];

test("tabs: open = not closed, mine matches the name case-insensitively, unassigned ignores blanks", () => {
  assert.deepEqual(L.tabCounts(sample, "o.kovalenko"), { open: 4, mine: 1, unassigned: 2, closed: 1 });
  assert.equal(L.inTab(sample[4], "mine", "o.kovalenko"), false, "closed incidents are not mine");
  assert.equal(L.inTab(sample[1], "mine", "o.KOVALENKO"), true);
});

test("tabs: with no name mine is unknown (null), never 0", () => {
  assert.equal(L.tabCounts(sample, "").mine, null);
  assert.equal(L.tabCounts(sample, "   ").mine, null);
  assert.equal(L.inTab(sample[1], "mine", ""), false);
});

test("summary: open, overdue and the oldest waiting incident (mitigated does not wait)", () => {
  const s = L.summarize(sample, NOW);
  assert.equal(s.open, 4);
  assert.equal(s.overdue, 2);
  assert.equal(s.oldestMs, 5 * HOUR);
  assert.deepEqual(L.summarize([], NOW), { open: 0, overdue: 0, oldestMs: null });
  assert.equal(L.summarize([sample[3], sample[4]], NOW).oldestMs, null);
});

test("sort: severity first, then the nearest deadline; mitigated and closed last", () => {
  const ids = L.sortIncidents([...sample].reverse(), NOW).map((i) => i.id);
  assert.deepEqual(ids, ["inc_1", "inc_2", "inc_3", "inc_4", "inc_5"]);
});

test("filters: severity, host, status, overdue, origin and free text", () => {
  const f = (o) => ({ ...L.NO_FILTERS, ...o });
  assert.equal(L.activeFilterCount(L.NO_FILTERS), 0);
  assert.equal(L.activeFilterCount(f({ sev: "high", q: " x " })), 2);
  assert.equal(L.matchesFilters(sample[0], f({ sev: "high" }), NOW), false);
  assert.equal(L.matchesFilters(sample[0], f({ host: "h2" }), NOW), false);
  assert.equal(L.matchesFilters(sample[0], f({ overdueOnly: true }), NOW), true);
  assert.equal(L.matchesFilters(sample[1], f({ overdueOnly: true }), NOW), false);
  assert.equal(L.matchesFilters(inc({ auto: true }), f({ origin: "manual" }), NOW), false);
  assert.equal(L.matchesFilters(inc({ auto: false }), f({ origin: "manual" }), NOW), true);
  assert.equal(L.matchesFilters(inc({ title: "SSH brute force from 203.0.113.41" }), f({ q: "203.0.113.41" }), NOW), true);
  assert.equal(L.matchesFilters(inc({ id: "inc_1042" }), f({ q: "inc-1042" }), NOW), true);
});

test("displayId keeps the real identifier recognisable", () => {
  assert.equal(L.displayId("inc_1042"), "INC-1042");
  assert.equal(L.displayId("inc_1f3a9c02"), "INC-1F3A9C02");
  assert.equal(L.displayId("other"), "other");
});

test("addresses: strict validation, public only for blocking", () => {
  for (const ok of ["203.0.113.41", "8.8.8.8", "2001:db8::1", "::1", "fe80::1"]) assert.ok(L.isIp(ok), ok);
  for (const bad of ["256.1.1.1", "1.2.3", "01.2.3.4", "1.2.3.4.5", "abc", "1.2.3.4; rm -rf /", "$(id)", "", "12:34:56", ":::"]) assert.equal(L.isIp(bad), false, bad);
  for (const priv of ["10.0.0.5", "127.0.0.1", "172.16.4.4", "172.31.0.1", "192.168.1.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1"]) assert.equal(L.isPublicIp(priv), false, priv);
  for (const pub of ["203.0.113.41", "172.32.0.1", "8.8.8.8", "2001:db8::1"]) assert.equal(L.isPublicIp(pub), true, pub);
});

test("extractIps finds addresses in text, without version numbers or timestamps", () => {
  assert.deepEqual(L.extractIps("from 203.0.113.41 port 22, again 203.0.113.41 and 198.51.100.7"), ["203.0.113.41", "198.51.100.7"]);
  assert.deepEqual(L.extractIps("openssl 3.0.2-0ubuntu1.15 at 12:34:56"), []);
  assert.deepEqual(L.extractIps("version 1.2.3.4.5"), []);
  assert.deepEqual(L.extractIps("src 2001:db8::7 ok"), ["2001:db8::7"]);
  assert.equal(L.extractIps(Array.from({ length: 50 }, (_, i) => `203.0.113.${i + 1}`).join(" ")).length, 20);
});

test("facts: kind from the engine's rule key; numbers only when the data has them", () => {
  const brute = inc({ rule: "ssh-bruteforce", title: "SSH brute force on web", detail: "Detected automatically: 1204 failed sign-ins in 24 h (threshold 300)." });
  const fb = L.facts(brute);
  assert.equal(fb.kind, "brute");
  assert.equal(fb.failures, 1204);
  assert.equal(fb.events, 1204);
  assert.deepEqual(fb.ips, []);

  const sus = inc({
    rule: "ssh-suspect:h1:203.0.113.88:admin",
    title: "Підозрілий вхід на web: admin з 203.0.113.88",
    detail: "Успішний вхід (password) користувача admin з 203.0.113.88 після 12 невдалих спроб з цієї ж адреси.",
  });
  const fs_ = L.facts(sus);
  assert.equal(fs_.kind, "suspect");
  assert.equal(fs_.user, "admin");
  assert.equal(fs_.failures, 12);
  assert.deepEqual(fs_.ips, ["203.0.113.88"]);
  assert.equal(fs_.events, null, "events are unknown, not the failure count");

  const key = L.facts(inc({ rule: "ssh-newkey:h1:root:SHA256:abc", detail: "" }));
  assert.equal(key.kind, "sshkey");
  assert.equal(key.user, "root");

  assert.equal(L.facts(inc({ detail: "MITRE T1548 matched" })).technique, "T1548");
  assert.equal(L.facts(inc({})).technique, null);
  assert.equal(L.facts(inc({ events: 7, ips: ["203.0.113.9", "bad"] })).events, 7);
  assert.deepEqual(L.facts(inc({ ips: ["203.0.113.9", "bad"] })).ips, ["203.0.113.9"]);
  assert.equal(L.kindOf(inc({ rule: "health:offline-all" })), "health");
  assert.equal(L.kindOf(inc({ rule: "fim-change" })), "fim");
  assert.equal(L.kindOf(inc({ category: "brute-force" })), "brute", "manual incident falls back to category");
  assert.equal(L.kindOf(inc({})), "generic");
});

test("plainSummary: two sentences, unknown details are left out, never invented", () => {
  const withNumbers = L.plainSummary(inc({ rule: "ssh-bruteforce", detail: "1204 failed sign-ins", ips: ["203.0.113.41", "198.51.100.23"] }));
  assert.equal(withNumbers.length, 2);
  assert.match(withNumbers[0].k, /\{n\}.*\{a\}/);
  assert.deepEqual(withNumbers[0].p, { n: "1\u00a0204", a: "2" });

  const bare = L.plainSummary(inc({ rule: "ssh-bruteforce", detail: "" }));
  assert.equal(bare.length, 2);
  assert.equal(bare[0].p, undefined, "no counts known: no numbers in the sentence");
  assert.doesNotMatch(bare[0].k, /\{/);

  const noIp = L.plainSummary(inc({ rule: "ssh-suspect:h:x:y", title: "x", detail: "" }));
  assert.doesNotMatch(noIp[0].k, /\{ip\}|\{u\}/);

  const generic = L.plainSummary(inc({ detail: "Процес nc слухає TCP 4444. Решта тексту." }));
  assert.equal(generic[0].p.s, "Процес nc слухає TCP 4444.");
  assert.equal(L.plainSummary(inc({ category: "x" }))[0].p.c, "x");
  for (const kind of ["health:cpu", "fim-change", "ssh-setting:h:a", "ssh-newca:h:u:f", "ssh-newkey:h:root:f", "custom:x:y"]) assert.equal(L.plainSummary(inc({ rule: kind })).length, 2, kind);
});

test("fillTemplate substitutes and leaves unknown placeholders alone", () => {
  assert.equal(L.fillTemplate("a {x} b {y}", { x: "1" }), "a 1 b {y}");
  assert.equal(L.fillTemplate("no placeholders"), "no placeholders");
});

test("firstSentence is the incident's own text, bounded", () => {
  assert.equal(L.firstSentence("Перше. Друге."), "Перше.");
  assert.equal(L.firstSentence("   "), "");
  assert.ok(L.firstSentence("x".repeat(500)).length <= 220);
});

test("plan: stable ids, a plan for every kind", () => {
  const a = L.planFor(inc({ rule: "ssh-bruteforce" }));
  assert.equal(a.length, 4);
  assert.deepEqual(a.map((x) => x.id), ["brute-0", "brute-1", "brute-2", "brute-3"]);
  assert.ok(L.planFor(inc({})).length >= 3);
  assert.ok(L.planFor(inc({ rule: "custom:x" })).every((x) => x.id.startsWith("generic-")));
  assert.equal(new Set(L.planFor(inc({ rule: "ssh-suspect:a:b:c" })).map((x) => x.id)).size, 4);
});

test("blocking: only public, valid addresses become commands; nothing else can be injected", () => {
  assert.deepEqual(L.blockableIps(["203.0.113.41", "10.0.0.1", "203.0.113.41", "bad; rm -rf /", "198.51.100.23"]), ["203.0.113.41", "198.51.100.23"]);
  const c = L.blockCommands(["203.0.113.41", "2001:db8::5", "192.168.0.9", "$(reboot)"], "INC-1042'; reboot #");
  assert.deepEqual(c.ufw, ["sudo ufw insert 1 deny from 203.0.113.41 to any comment 'INC-1042reboot'", "sudo ufw insert 1 deny from 2001:db8::5 to any comment 'INC-1042reboot'"]);
  assert.deepEqual(c.iptables, ["sudo iptables -I INPUT -s 203.0.113.41 -j DROP", "sudo ip6tables -I INPUT -s 2001:db8::5 -j DROP"]);
  assert.deepEqual(L.blockCommands(["10.1.1.1"]), { ufw: [], iptables: [] });
  assert.deepEqual(L.blockCommands(undefined), { ufw: [], iptables: [] });
  for (const line of [...c.ufw, ...c.iptables]) assert.doesNotMatch(line, /[;&|`$()<>\n]/);
});

test("CSV export: header, ISO times, formula-injection guard, quoting", () => {
  const csv = L.toCsv([inc({ id: "inc_9", title: '=HYPERLINK("http://x")', assignee: "a,b", severity: "critical", createdAt: NOW - 2 * HOUR })], (id) => (id === "h1" ? "web-prod-01" : id), NOW);
  const [head, row] = csv.trimEnd().split("\r\n");
  assert.equal(head, "id,title,severity,status,host,assignee,category,created_at,updated_at,response_deadline,response_state");
  assert.ok(row.startsWith("INC-9,\"'=HYPERLINK(\"\"http://x\"\")\",critical,open,web-prod-01,\"a,b\","));
  assert.match(row, /2026-06-01T10:00:00\.000Z/);
  assert.ok(row.endsWith(",overdue"));
});

test("every string the logic hands to the page has EN, PL, DE and FR translations", () => {
  const src = fs.readFileSync(new URL("../src/lib/i18n.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const dict = (name) => {
    const start = src.indexOf("{", src.indexOf(`const ${name}: Record<string, string> = {`) + name.length + 30);
    return (0, eval)(`(${src.slice(start, src.indexOf("\n};", start) + 2)})`);
  };
  const code = fs.readFileSync(new URL("../src/components/incidents/logic.js", import.meta.url), "utf8");
  const keys = new Set();
  for (const m of code.matchAll(/\bk: "([^"]+)"/g)) keys.add(m[1]);
  const plans = code.slice(code.indexOf("const PLANS"), code.indexOf("/** План дій за видом"));
  for (const m of plans.matchAll(/"([^"]*[а-яіїєґ][^"]*)"/g)) keys.add(m[1]);
  assert.ok(keys.size > 40);
  for (const lang of ["EN", "PL", "DE", "FR"]) {
    const d = dict(lang);
    const missing = [...keys].filter((k) => k !== "{s}" && !d[k]?.trim());
    assert.deepEqual(missing, [], `${lang} is missing`);
    const bad = [...keys].filter((k) => k !== "{s}" && [...k.matchAll(/\{\w+\}/g)].some((p) => !d[k].includes(p[0])));
    assert.deepEqual(bad, [], `${lang} lost a placeholder`);
  }
});
