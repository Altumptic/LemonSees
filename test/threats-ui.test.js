// Екран «Атаки й загрози» і матриця MITRE: чиста логіка (src/lib/threatsUi.ts) і читабельність теплової шкали в обох темах.
// Модуль без імпортів; TypeScript знімається тим самим oxc, що й у збірці (vite).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";

const ROOT = new URL("..", import.meta.url);
const { transformWithOxc } = await import("vite");
const tsSrc = fs.readFileSync(new URL("src/lib/threatsUi.ts", ROOT), "utf8");
const js = (await transformWithOxc(tsSrc, "threatsUi.ts")).code;
const dir = fs.mkdtempSync(path.join(process.env.TEMP || os.tmpdir(), "threats-ui-"));
const file = path.join(dir, "threatsUi.mjs");
fs.writeFileSync(file, js);
const M = await import(pathToFileURL(file).href);
fs.rmSync(dir, { recursive: true, force: true });

const geo = (cc, country, lat, lon) => ({ countryCode: cc, country, city: "", isp: "", lat, lon });
const rep = (over = {}) => ({ attackers: [], users: [], accepted: [], countries: [], total: 0, uniqueIps: 0, at: Date.UTC(2026, 0, 1, 12), ...over });

test("merge: the same IP hitting two servers is counted once, totals add up, hosts are kept", () => {
  const a = rep({
    total: 150,
    uniqueIps: 2,
    attackers: [
      { ip: "185.220.101.4", count: 100, geo: geo("NL", "Netherlands", 52, 5), lastMs: 2000, firstMs: 1000, users: 3 },
      { ip: "103.27.108.19", count: 50, geo: geo("CN", "China", 31, 121), lastMs: 500, users: 1 },
    ],
    users: [{ user: "root", count: 120 }, { user: "admin", count: 30 }],
    countries: [{ cc: "NL", country: "Netherlands", count: 100 }, { cc: "CN", country: "China", count: 50 }],
    hourly: [1, 2, 3],
    suspects: [{ ip: "103.27.108.19", user: "deploy", method: "password", accepted_ms: 10, failures_before: 40 }],
  });
  const b = rep({
    total: 30,
    uniqueIps: 1,
    attackers: [{ ip: "185.220.101.4", count: 30, geo: null, lastMs: 3000, firstMs: 900, users: 5 }],
    users: [{ user: "root", count: 30 }],
    countries: [{ cc: "NL", country: "Netherlands", count: 30 }],
    hourly: [10, 20],
    source: "partial",
  });
  const m = M.mergeReports([{ hostId: "a", hostName: "web-1", report: a }, { hostId: "b", hostName: "web-2", report: b }]);
  assert.equal(m.total, 180);
  assert.equal(m.attackers.length, 2);
  const top = m.attackers[0];
  assert.equal(top.ip, "185.220.101.4");
  assert.equal(top.count, 130);
  assert.deepEqual(top.hosts.map((h) => h.name), ["web-1", "web-2"]);
  assert.equal(top.firstMs, 900);
  assert.equal(top.lastMs, 3000);
  assert.equal(top.users, 5);
  assert.deepEqual(m.users[0], { user: "root", count: 150 });
  assert.equal(m.countries[0].cc, "NL");
  assert.equal(m.countries[0].count, 130);
  assert.equal(m.countries[0].ips, 1);
  assert.deepEqual(m.hourly, [1, 12, 23], "hourly series are aligned on the right edge");
  assert.equal(m.source, "partial", "the worst source wins");
  assert.equal(m.suspects[0].hostName, "web-1");
  assert.deepEqual(m.targets.map((t) => [t.name, t.count]), [["web-1", 150], ["web-2", 30]]);
  assert.equal(m.uniqueIps, 2);
});

test("merge: nothing in, nothing invented; bad numbers never become NaN", () => {
  const m = M.mergeReports([]);
  assert.equal(m.total, 0);
  assert.equal(m.attackers.length, 0);
  assert.equal(m.hourly.length, 0);
  const bad = M.mergeReports([{ hostId: "a", hostName: "x", report: rep({ total: NaN, attackers: [{ ip: "1.2.3.4", count: -5, geo: null }] }) }]);
  assert.equal(bad.total, 0);
  assert.equal(bad.attackers[0].count, 0);
});

test("map bubbles: one per country, weighted centre, countries without coordinates are left off the map", () => {
  const b = M.mapBubbles([
    { ip: "1.1.1.1", count: 90, geo: geo("CN", "China", 30, 120) },
    { ip: "1.1.1.2", count: 10, geo: geo("CN", "China", 40, 130) },
    { ip: "2.2.2.2", count: 20, geo: geo("NL", "Netherlands", 52, 5) },
    { ip: "3.3.3.3", count: 9, geo: geo("XX", "Nowhere") },
    { ip: "4.4.4.4", count: 7, geo: null },
  ]);
  assert.deepEqual(b.map((x) => x.cc).sort(), ["CN", "NL"]);
  const cn = b.find((x) => x.cc === "CN");
  assert.equal(cn.count, 100);
  assert.equal(cn.ips, 2);
  assert.ok(Math.abs(cn.lat - 31) < 1e-9 && Math.abs(cn.lon - 121) < 1e-9);
  assert.equal(cn.level, 3);
  assert.equal(b.find((x) => x.cc === "NL").level, 2);
  assert.equal(M.bubbleLevel(1, 100), 1);
  assert.equal(M.bubbleLevel(1, 0), 1);
});

test("country filter keeps only that country; empty filter keeps all", () => {
  const list = [{ geo: geo("CN", "China") }, { geo: geo("nl", "Netherlands") }, { geo: null }];
  assert.equal(M.filterByCountry(list, null).length, 3);
  assert.equal(M.filterByCountry(list, "NL").length, 1);
  assert.equal(M.filterByCountry(list, "cn").length, 1);
});

test("allow-list is strict: exact or IPv4 CIDR, bad entries never match, /0 is refused", () => {
  assert.equal(M.ipInList("10.1.2.3", ["10.0.0.0/8"]), true);
  assert.equal(M.ipInList("11.1.2.3", ["10.0.0.0/8"]), false);
  assert.equal(M.ipInList("203.0.113.7", ["203.0.113.7"]), true);
  assert.equal(M.ipInList("203.0.113.8", ["203.0.113.7"]), false);
  assert.equal(M.ipInList("8.8.8.8", ["0.0.0.0/0"]), false);
  assert.equal(M.ipInList("8.8.8.8", ["garbage", "1.2.3/24", "1.2.3.4/33", ""]), false);
  assert.equal(M.ipInList("8.8.8.8", undefined), false);
});

test("state: a login that succeeded after failures wins over the allow-list; nothing claims to be blocked", () => {
  const sus = new Set(["1.1.1.1"]);
  assert.equal(M.attackerState("1.1.1.1", sus, ["1.1.1.1"]), "suspect");
  assert.equal(M.attackerState("2.2.2.2", sus, ["2.2.2.2"]), "trusted");
  assert.equal(M.attackerState("3.3.3.3", sus, []), "watching");
  assert.doesNotMatch(tsSrc, /"blocked"/);
});

test("trend compares the last 24 hours with the 24 before; unknown without a full 48 hours or a base", () => {
  const h = [...Array(24).fill(10), ...Array(24).fill(15)];
  assert.equal(M.trend24(h), 50);
  assert.equal(M.trend24(h.slice(10)), null);
  assert.equal(M.trend24([...Array(24).fill(0), ...Array(24).fill(5)]), null);
});

test("peak hour points to the right clock hour; day rhythm folds 48 hours into 24", () => {
  const at = new Date(2026, 5, 10, 14, 30).getTime();
  const hourly = Array(48).fill(1);
  hourly[47 - 3] = 50; // три години тому = 11:00
  const p = M.peakHour(hourly, at);
  assert.equal(p.count, 50);
  assert.equal(new Date(p.startMs).getHours(), 11);
  assert.equal(M.peakHour([0, 0], at), null);
  assert.equal(M.peakHour([], at), null);
  const byHour = M.hourOfDay(hourly, at);
  assert.equal(byHour.length, 24);
  assert.equal(byHour.reduce((s, v) => s + v, 0), hourly.reduce((s, v) => s + v, 0));
  assert.equal(M.busiestHourOfDay(byHour), 11);
  assert.equal(M.busiestHourOfDay(Array(24).fill(0)), null);
});

test("Ukrainian plural form index", () => {
  assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25, 111, 0].map(M.pluralUk), [0, 1, 2, 2, 2, 0, 1, 2, 2, 2]);
});

test("noun form index per language: uk three forms, pl 1 / 2-4 / rest, others singular only for 1", () => {
  assert.deepEqual([1, 2, 5, 21, 22].map((n) => M.pluralIdxFor("uk", n)), [0, 1, 2, 0, 1]);
  assert.deepEqual([1, 2, 5, 12, 21, 22].map((n) => M.pluralIdxFor("pl", n)), [0, 1, 2, 2, 2, 1]);
  assert.deepEqual([0, 1, 2, 21].map((n) => M.pluralIdxFor("en", n)), [2, 0, 2, 2]);
  assert.deepEqual([0, 1, 2].map((n) => M.pluralIdxFor("fr", n)), [2, 0, 2]);
});

test("CSV: quotes, separators and spreadsheet formulas from untrusted values are neutralised", () => {
  const csv = M.attackersCsv(
    [{ ip: "1.2.3.4", count: 5, geo: { countryCode: "CN", country: 'Chi"na', city: "=cmd|' /C calc'!A0", isp: "" }, hosts: [{ id: "a", name: "web-1", count: 5 }], users: 2, lastMs: Date.UTC(2026, 0, 1) }],
    () => "watching",
  );
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^ip,country_code,/);
  assert.match(lines[1], /"Chi""na"/);
  assert.match(lines[1], /'=cmd/);
  assert.match(lines[1], /2026-01-01T00:00:00\.000Z/);
});

test("IPs are pulled out of free text: valid IPv4 only, no duplicates, version numbers are not IPs", () => {
  assert.deepEqual(M.extractIps("from 185.220.101.4 and 103.27.108.19, again 185.220.101.4."), ["185.220.101.4", "103.27.108.19"]);
  assert.deepEqual(M.extractIps("host 999.1.1.1 and 1.2.3.4.5 and v1.2.3"), []);
  assert.equal(M.extractIps(Array(50).fill(0).map((_, i) => `10.0.0.${i}`).join(" "), 5).length, 5);
});

test("heat levels: none, then four steps by share of the maximum", () => {
  assert.deepEqual([0, 1, 26, 51, 76, 100].map((c) => M.heatLevel(c, 100)), [0, 1, 2, 3, 4, 4]);
  assert.equal(M.heatLevel(5, 0), 0);
  assert.equal(M.heatBackground(0), "var(--surface)");
  assert.match(M.heatBackground(4), /--chart-blocked/);
});

test("every technique and tactic of the catalogue has a plain-language name in Uk and in EN/PL/DE/FR", () => {
  const an = fs.readFileSync(new URL("src/lib/analytics.ts", ROOT), "utf8");
  const techs = [...an.matchAll(/t: \{ id: "(T\d+)"/g)].map((m) => m[1]);
  const tacs = [...an.matchAll(/\{ id: "(TA\d+)", name:/g)].map((m) => m[1]);
  assert.ok(techs.length >= 18 && tacs.length === 13);
  assert.deepEqual(techs.filter((id) => !M.TECH_UK[id]), []);
  assert.deepEqual(tacs.filter((id) => !M.TACTIC_UK[id]), []);
  const i18n = fs.readFileSync(new URL("src/lib/i18n.ts", ROOT), "utf8").replace(/\r\n/g, "\n");
  for (const lang of ["EN", "PL", "DE", "FR"]) {
    const start = i18n.indexOf("{", i18n.indexOf(`const ${lang}: Record<string, string> = {`) + lang.length + 30);
    const d = (0, eval)(`(${i18n.slice(start, i18n.indexOf("\n};", start) + 2)})`);
    const missing = [...Object.values(M.TECH_UK), ...Object.values(M.TACTIC_UK)].filter((s) => !d[s]?.trim());
    assert.deepEqual(missing, [], `${lang}: missing`);
  }
});

/* ---- читабельність теплової шкали: текст --foreground на суміші кольору діаграми з поверхнею ≥ 4.5:1 ---- */

const css = fs.readFileSync(new URL("src/styles.css", ROOT), "utf8").replace(/\r\n/g, "\n");
function tokens(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, selector);
  const out = {};
  for (const m of css.slice(start, css.indexOf("\n}", start)).matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}
const THEMES = { light: tokens(":root"), dark: { ...tokens(":root"), ...tokens(':root[data-theme="dark"]') } };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function toOklab(h) {
  const [r, g, b] = rgb(h).map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const lumLin = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const ratio = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);

for (const [theme, t] of Object.entries(THEMES))
  test(`${theme}: text on every heat level of the MITRE matrix reaches 4.5:1`, () => {
    const fg = lumLin(rgb(t.foreground).map(toLin));
    const bad = [];
    for (const lvl of [1, 2, 3, 4]) {
      const { token, pct } = M.HEAT_MIX[lvl];
      const a = toOklab(t[token.slice(2)]);
      const b = toOklab(t.surface);
      const mixed = a.map((v, i) => (v * pct) / 100 + (b[i] * (100 - pct)) / 100);
      const lin = fromOklab(mixed).map((c) => Math.min(1, Math.max(0, c)));
      const r = ratio(fg, lumLin(lin));
      if (r < 4.5) bad.push(`level ${lvl}: ${r.toFixed(2)}`);
    }
    assert.deepEqual(bad, []);
  });

test("regionName never throws: an unknown code from the engine must not take the page down", () => {
  for (const cc of ["??", "", "ZZZ", "1"]) assert.equal(typeof M.regionName(cc, "en", "??"), "string");
  assert.equal(M.regionName("DE", "en"), "Germany");
});
