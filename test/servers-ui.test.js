// «Сервери й агенти»: спільний стан сервера (hostStatus), фільтри, навантаження, події, агенти — чиста логіка без React,
// плюс перевірки джерел: один і той самий hostStatus, одна основна кнопка, усі рядки мають переклад.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { HOST_STATUS_LABEL, HOST_STATUS_ORDER, countStatuses, hostStatus, isOpenIncident, statusMap } from "../src/lib/hostStatus.js";
import {
  FILTER_IDS,
  agentIndex,
  agentLive,
  agentsSummary,
  attemptsInWindow,
  collection,
  countByFilter,
  filterMatches,
  hostEvents,
  loadTone,
  loadValues,
  openByHost,
  osFamily,
  osLabel,
  routeKind,
  searchMatches,
  sortByUrgency,
  subtitleParts,
} from "../src/components/servers/logic.js";

const H = 3_600_000;
const host = (id, status = "online", extra = {}) => ({ id, name: id, host: "10.0.0.1", user: "soc", status, ...extra });
const inc = (hostId, status, severity, extra = {}) => ({ id: `i-${hostId}-${status}-${severity}`, hostId, status, severity, title: "t", ...extra });

/* ---------------- hostStatus ---------------- */

test("hostStatus: серйозний інцидент без виконавця = «Під атакою»", () => {
  assert.equal(hostStatus(host("a"), [inc("a", "open", "critical")]).id, "attack");
  assert.equal(hostStatus(host("a"), [inc("a", "open", "high")]).id, "attack");
  assert.equal(hostStatus(host("a"), [inc("a", "open", "critical")]).label, "Під атакою");
});

test("hostStatus: інцидент у роботі, середній або низький = «Розслідуємо»", () => {
  assert.equal(hostStatus(host("a"), [inc("a", "investigating", "critical")]).id, "investigating");
  assert.equal(hostStatus(host("a"), [inc("a", "open", "medium")]).id, "investigating");
  assert.equal(hostStatus(host("a"), [inc("a", "open", "low")]).id, "investigating");
});

test("hostStatus: закриті й стримані інциденти, а також чужі, не враховуються", () => {
  assert.equal(hostStatus(host("a"), [inc("a", "closed", "critical"), inc("a", "mitigated", "high"), inc("b", "open", "critical")]).id, "ok");
  assert.equal(isOpenIncident({ status: "mitigated" }), false);
});

test("hostStatus: без звʼязку — «Немає звʼязку», але атака важливіша", () => {
  assert.equal(hostStatus(host("a", "offline"), []).id, "offline");
  assert.equal(hostStatus(host("a", "error"), []).id, "offline");
  assert.equal(hostStatus(host("a", "offline"), [inc("a", "investigating", "medium")]).id, "offline");
  assert.equal(hostStatus(host("a", "offline"), [inc("a", "open", "critical")]).id, "attack");
});

test("hostStatus: невідоме ніколи не стає «Усе добре»", () => {
  assert.equal(hostStatus(host("a"), null).id, "unknown");
  assert.equal(hostStatus(host("a", "connecting"), []).id, "connecting");
  assert.equal(hostStatus(host("a", "offline"), null).id, "offline");
  assert.equal(hostStatus(host("a"), []).id, "ok");
});

test("hostStatus: лічильники й найвища важливість", () => {
  const s = hostStatus(host("a"), [inc("a", "open", "medium"), inc("a", "open", "critical"), inc("a", "investigating", "high")]);
  assert.equal(s.open, 3);
  assert.equal(s.serious, 1);
  assert.equal(s.worst, "critical");
  assert.equal(hostStatus(host("a"), []).worst, null);
});

test("statusMap і countStatuses узгоджені, а порядок «що горить першим» повний", () => {
  const hosts = [host("a"), host("b"), host("c", "offline"), host("d")];
  const incs = [inc("a", "open", "critical"), inc("b", "investigating", "medium")];
  const m = statusMap(hosts, incs);
  assert.deepEqual([...m.values()].map((x) => x.id), ["attack", "investigating", "offline", "ok"]);
  assert.deepEqual(countStatuses(hosts, incs), { attack: 1, offline: 1, investigating: 1, unknown: 0, connecting: 0, ok: 1 });
  assert.deepEqual([...HOST_STATUS_ORDER].sort(), Object.keys(HOST_STATUS_LABEL).sort());
});

/* ---------------- фільтри ---------------- */

test("filterMatches / countByFilter: «Не на звʼязку» включає підключення", () => {
  assert.equal(filterMatches("all", "ok"), true);
  assert.equal(filterMatches("offline", "connecting"), true);
  assert.equal(filterMatches("offline", "offline"), true);
  assert.equal(filterMatches("ok", "unknown"), false);
  assert.equal(filterMatches("attack", "investigating"), false);
  assert.deepEqual(countByFilter(["attack", "ok", "ok", "offline", "connecting", "investigating", "unknown"]), { all: 7, attack: 1, investigating: 1, ok: 2, offline: 2 });
  assert.deepEqual([...FILTER_IDS], ["all", "attack", "investigating", "ok", "offline"]);
});

test("sortByUrgency: атака, нема звʼязку, розслідуємо, усе добре; далі за назвою", () => {
  const hosts = [host("zeta"), host("beta"), host("alpha"), host("gamma", "offline"), host("delta")];
  const incs = [inc("delta", "open", "high"), inc("beta", "investigating", "low")];
  const order = sortByUrgency(hosts, statusMap(hosts, incs)).map((h) => h.id);
  assert.deepEqual(order, ["delta", "gamma", "beta", "alpha", "zeta"]);
});

test("searchMatches: назва, адреса, користувач і теги, без урахування регістру", () => {
  const h = host("web-prod-01", "online", { host: "10.20.0.11", tags: ["prod", "web"] });
  assert.ok(searchMatches(h, "WEB"));
  assert.ok(searchMatches(h, "10.20.0"));
  assert.ok(searchMatches(h, "prod"));
  assert.ok(searchMatches(h, ""));
  assert.ok(!searchMatches(h, "db-"));
});

/* ---------------- навантаження: невідоме ≠ 0 ---------------- */

test("loadValues: хост без звʼязку або без метрик не показує застарілих цифр", () => {
  const m = { cpu: 40, memPct: 50, diskPct: 60 };
  assert.deepEqual(loadValues(host("a", "online", { metrics: m })), { cpu: 40, mem: 50, disk: 60 });
  assert.deepEqual(loadValues(host("a", "offline", { metrics: m })), { cpu: null, mem: null, disk: null });
  assert.deepEqual(loadValues(host("a", "online", { metrics: null })), { cpu: null, mem: null, disk: null });
  assert.deepEqual(loadValues(host("a", "online", { metrics: { cpu: null, memPct: 10, diskPct: 20 } })), { cpu: null, mem: 10, disk: 20 });
});

test("loadValues: диск — найповніший розділ", () => {
  const h = host("a", "online", { metrics: { cpu: 1, memPct: 1, diskPct: 30, disks: [{ pct: 30 }, { pct: 91 }, { pct: 55 }] } });
  assert.equal(loadValues(h).disk, 91);
});

test("loadTone: пороги й невідоме", () => {
  assert.equal(loadTone("cpu", 74), "ok");
  assert.equal(loadTone("cpu", 75), "warn");
  assert.equal(loadTone("cpu", 90), "bad");
  assert.equal(loadTone("mem", 79), "ok");
  assert.equal(loadTone("mem", 80), "warn");
  assert.equal(loadTone("disk", 95), "bad");
  assert.equal(loadTone("cpu", null), null);
  assert.equal(loadTone("cpu", NaN), null);
});

/* ---------------- ОС, маршрут ---------------- */

test("osFamily / osLabel: невідома ОС лишається невідомою", () => {
  assert.equal(osFamily({ metrics: { os: "darwin" } }), "macos");
  assert.equal(osFamily({ metrics: { os: "freebsd" } }), "bsd");
  assert.equal(osFamily({ metrics: { osName: "Windows Server 2022" } }), "windows");
  assert.equal(osFamily({ metrics: null }), "unknown");
  assert.equal(osLabel({ metrics: null }), null);
  assert.equal(osLabel({ metrics: { os: "linux", osName: "Ubuntu 24.04.1 LTS" } }), "Ubuntu 24.04.1 LTS");
  assert.equal(osLabel({ metrics: { os: "windows" } }), "Windows");
});

test("routeKind: напряму, бастіон, проксі", () => {
  assert.equal(routeKind({}), "direct");
  assert.equal(routeKind({ jumpHostId: "h1", proxy: { type: "socks5" } }), "bastion");
  assert.equal(routeKind({ jumpHostId: "", proxy: { type: "http" } }), "proxy");
  // маршрут задано середовищем: власний проксі сервера не діє, тож і не називається
  assert.equal(routeKind({ jumpHostId: "", proxy: { type: "http" } }, true), "direct");
  assert.equal(routeKind({ jumpHostId: "h1" }, true), "bastion");
  assert.equal(routeKind({ proxy: { type: "none" } }), "direct");
});

/* ---------------- інциденти й події ---------------- */

test("openByHost і hostEvents беруть лише реальні записи двигуна", () => {
  const incs = [
    inc("a", "open", "high", { timeline: [{ at: 1000, text: "створено" }, { at: 3000, text: "взято в роботу" }] }),
    inc("a", "closed", "low", { timeline: [{ at: 2000, text: "закрито" }] }),
    inc("b", "open", "high", { timeline: [{ at: 9000, text: "чужий" }] }),
  ];
  assert.equal(openByHost(incs).get("a"), 1);
  assert.equal(openByHost(null).size, 0);
  assert.deepEqual(hostEvents("a", incs, 5).map((e) => e.text), ["взято в роботу", "закрито", "створено"]);
  assert.equal(hostEvents("a", incs, 2).length, 2);
  assert.deepEqual(hostEvents("a", null), []);
});

test("attemptsInWindow: вікно з погодинних даних, без вигадування", () => {
  const hourly = Array.from({ length: 48 }, (_, i) => i + 1); // найновіша година = 48
  assert.deepEqual(attemptsInWindow(hourly, 15 * 60_000), { count: 48, hours: 1, capped: false });
  assert.deepEqual(attemptsInWindow(hourly, 3 * H), { count: 48 + 47 + 46, hours: 3, capped: false });
  const week = attemptsInWindow(hourly, 7 * 24 * H);
  assert.equal(week.hours, 48);
  assert.equal(week.capped, true);
  assert.equal(week.count, (48 * 49) / 2);
  assert.equal(attemptsInWindow(undefined, H), null);
  assert.equal(attemptsInWindow([], H), null);
});

/* ---------------- агенти ---------------- */

test("агенти: свіжість, індекс і спосіб збору (невідомий список ≠ «без агента»)", () => {
  const now = 1_000_000_000;
  const agents = [
    { hostId: "a", mode: "push", lastSeen: now - 20_000 },
    { hostId: "b", mode: "pull", lastSeen: now - 6 * 60_000 },
    { hostId: "c", mode: "pull", lastSeen: null },
  ];
  assert.equal(agentLive(agents[0], now), true);
  assert.equal(agentLive(agents[1], now), false);
  assert.equal(agentLive(agents[2], now), false);
  assert.equal(agentLive(undefined, now), false);
  const idx = agentIndex(agents);
  assert.deepEqual(collection("a", idx), { kind: "push", known: true, agent: agents[0] });
  assert.deepEqual(collection("z", idx), { kind: "ssh", known: true, agent: null });
  assert.deepEqual(collection("a", null), { kind: "ssh", known: false, agent: null });
  assert.equal(agentIndex(null), null);
  assert.deepEqual(agentsSummary(agents, 6, now), { installed: 3, total: 6, live: 1, push: 1, pull: 2 });
  assert.equal(agentsSummary(null, 6, now), null);
});

test("subtitleParts: підзаголовок рахується з реальних станів", () => {
  assert.deepEqual(subtitleParts(["attack", "investigating", "ok", "ok", "offline", "connecting", "unknown"]), { total: 7, attack: 1, investigating: 1, offline: 2, unknown: 1 });
});

/* ---------------- джерела: одна функція стану, одна основна кнопка, переклади ---------------- */

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("екрани беруть стан сервера зі спільного hostStatus", () => {
  for (const p of ["src/pages/Endpoints.tsx", "src/pages/Agents.tsx"]) assert.match(read(p), /from "@\/lib\/hostStatus\.js"/, p);
  assert.match(read("src/components/servers/parts.tsx"), /HOST_STATUS_TONE/);
});

test("на екрані «Сервери й агенти» одна основна кнопка (поза діалогами)", () => {
  const count = (p) => (read(p).match(/variant="primary"/g) ?? []).length;
  assert.equal(count("src/pages/Endpoints.tsx"), 2, "порожній стан і звичайний — по одній (взаємовиключні)");
  assert.equal(count("src/pages/Hosts.tsx"), 1);
  assert.equal(count("src/pages/Agents.tsx"), 1, "лише у діалозі розгортання");
  const ep = read("src/pages/Endpoints.tsx");
  assert.ok(ep.indexOf("hosts.length === 0") < ep.indexOf("<AlertStrip"), "порожній стан повертається раніше");
});

test("кожен україномовний рядок інтерфейсу цих екранів має переклад (EN → PL, DE, FR перевіряє i18n.test.js)", () => {
  const i18n = read("src/lib/i18n.ts");
  const start = i18n.indexOf("{", i18n.indexOf("const EN: Record<string, string> = {") + 2 + 30);
  const EN = (0, eval)(`(${i18n.slice(start, i18n.indexOf("\n};", start) + 2)})`);
  const files = [
    "src/pages/Endpoints.tsx",
    "src/pages/Hosts.tsx",
    "src/pages/Agents.tsx",
    "src/lib/hostStatus.js",
    "src/components/servers/HostForm.tsx",
    "src/components/servers/HostDialogs.tsx",
    "src/components/servers/ServerTable.tsx",
    "src/components/servers/ServerDetail.tsx",
    "src/components/servers/parts.tsx",
  ];
  const missing = [];
  for (const f of files) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
    for (const m of code.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) if (/[\u0400-\u04FF]/.test(m[1]) && !(m[1] in EN)) missing.push(`${f}: ${m[1]}`);
  }
  assert.deepEqual(missing, []);
});

test("loadValues та loadTone не підміняють невідоме нулем", () => {
  const logic = read("src/components/servers/logic.js");
  const body = logic.slice(logic.indexOf("export function loadTone"), logic.indexOf("/* ---------------- Пошук і сортування"));
  assert.doesNotMatch(body, /\?\?\s*0\b|\|\|\s*0\b/);
});

test("hostStatus: engine health incidents (no connection, full disk) are never labelled as an attack", () => {
  const down = inc("a", "open", "high", { rule: "health:offline", category: "availability" });
  const disk = inc("a", "open", "critical", { rule: "health:disk", category: "resources" });
  assert.equal(hostStatus(host("a"), [down]).id, "investigating");
  assert.equal(hostStatus(host("a"), [disk]).serious, 0);
  assert.equal(hostStatus(host("a", "offline"), [down]).id, "offline");
  assert.equal(hostStatus(host("a"), [disk, inc("a", "open", "high", { category: "brute-force", rule: "ssh-bruteforce" })]).id, "attack");
});
