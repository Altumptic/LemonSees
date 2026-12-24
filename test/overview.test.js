// «Огляд безпеки»: чиста логіка чисел (src/lib/overviewCore.js). Головне правило: невідоме — null, ніколи не 0.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  HOUR,
  MIN,
  attackersInWindow,
  avgReaction,
  bucketCounts,
  buildFeed,
  countWindow,
  countriesOf,
  cpuLevel,
  criticalOpen,
  diff,
  fill,
  findPeak,
  formatDuration,
  hostPosture,
  ipState,
  mergeThreats,
  minutesDisplay,
  openAt,
  openAtReliable,
  openBySeverity,
  openSeries,
  pctChange,
  pluralForm,
  reactionSeries,
  sortHosts,
  windowCompare,
} from "../src/lib/overviewCore.js";
import { responseTimes, techniqueOf } from "../src/lib/analytics.ts";

const inc = (o) => ({ id: "i", title: "t", severity: "high", status: "open", hostId: "h1", assignee: "", detail: "", category: "", createdAt: 0, updatedAt: 0, timeline: [], ...o });

test("pctChange: no previous period or a zero baseline gives null, not a fake percentage", () => {
  assert.equal(pctChange(120, 100), 20);
  assert.equal(pctChange(50, 100), -50);
  assert.equal(pctChange(100, 100), 0);
  assert.equal(pctChange(5, 0), null);
  assert.equal(pctChange(5, null), null);
  assert.equal(pctChange(null, 5), null);
  assert.equal(diff(5, null), null);
  assert.equal(diff(5, 3), 2);
});

test("windowCompare: 24 h of a 48 h series compares with the 24 h before it", () => {
  const series = [...Array(24).fill(10), ...Array(24).fill(20)];
  const w = windowCompare(series, 24 * HOUR);
  assert.deepEqual([w.value, w.prev, w.bins, w.partial], [480, 240, 24, false]);
});

test("windowCompare: 7 days is partial (only 48 h exist) and has no previous period", () => {
  const w = windowCompare(Array(48).fill(1), 7 * 24 * HOUR);
  assert.equal(w.partial, true);
  assert.equal(w.value, 48);
  assert.equal(w.prev, null);
});

test("windowCompare: a 15-minute period is rounded up to one hour and says so", () => {
  const w = windowCompare([1, 2, 3, 4], 15 * MIN);
  assert.deepEqual([w.value, w.prev, w.bins, w.rounded], [4, 3, 1, true]);
});

test("windowCompare: unknown series stays unknown", () => {
  for (const s of [null, undefined, []]) {
    const w = windowCompare(s, HOUR);
    assert.equal(w.value, null);
    assert.equal(w.prev, null);
  }
});

test("countWindow counts the window and the previous one; a truncated source has no previous", () => {
  const now = 100 * HOUR;
  const times = [now - 1 * HOUR, now - 2 * HOUR, now - 30 * HOUR, now - 40 * HOUR, now - 50 * HOUR];
  assert.deepEqual(countWindow(times, 24 * HOUR, now), { value: 2, prev: 2, partial: false });
  // журнал сягає лише 30 годин назад: вікно 24 год повне, попереднє — ні
  const cut = countWindow(times, 24 * HOUR, now, now - 30 * HOUR);
  assert.equal(cut.partial, false);
  assert.equal(cut.prev, null);
  assert.equal(countWindow(times, 48 * HOUR, now, now - 30 * HOUR).partial, true);
  assert.deepEqual(countWindow(null, HOUR, now), { value: null, prev: null, partial: false });
});

test("bucketCounts puts events into hourly bins, newest last, and clamps fresh ones into the last bin", () => {
  const anchor = 10 * HOUR;
  const out = bucketCounts([anchor - 1, anchor - HOUR - 1, anchor + 5, anchor - 5 * HOUR, 0], anchor, 4);
  assert.deepEqual(out, [0, 0, 1, 2]);
});

test("findPeak finds a real spike and ignores a flat series or tiny numbers", () => {
  const spike = Array(24).fill(50);
  spike[17] = 400;
  assert.deepEqual(findPeak(spike), { index: 17, value: 400 });
  assert.equal(findPeak(Array(24).fill(50)), null);
  assert.equal(findPeak([1, 2, 9, 1, 2]), null, "below the absolute floor");
  assert.equal(findPeak([0, 0, 0]), null);
  assert.equal(findPeak(null), null);
  assert.equal(findPeak([100, 90, 120]), null, "not twice the median");
});

test("openAt / openSeries reconstruct the number of open incidents at a moment", () => {
  const list = [
    inc({ id: "a", createdAt: 10, status: "open", updatedAt: 10 }),
    inc({ id: "b", createdAt: 5, status: "closed", updatedAt: 20 }),
    inc({ id: "c", createdAt: 30, status: "investigating", updatedAt: 30 }),
  ];
  assert.equal(openAt(list, 4), 0);
  assert.equal(openAt(list, 15), 2); // a, b
  assert.equal(openAt(list, 25), 1); // b закрито о 20
  assert.equal(openAt(list, 40), 2); // a, c
  assert.deepEqual(openSeries(list, 40, 40, 4), [1, 1, 1, 2].map((x, i) => [openAt(list, 10), openAt(list, 20), openAt(list, 30), openAt(list, 40)][i]));
});

test("openBySeverity counts everything but closed (as the Incidents page); criticalOpen only those waiting for a decision", () => {
  const list = [inc({ id: "1", severity: "critical", createdAt: 5 }), inc({ id: "2", severity: "critical", status: "investigating", createdAt: 1 }), inc({ id: "3", severity: "critical", status: "closed" }), inc({ id: "4", severity: "high", status: "mitigated" }), inc({ id: "5", severity: "medium" })];
  assert.deepEqual(openBySeverity(list), { critical: 2, high: 1, medium: 1, low: 0, info: 0 }, "mitigated is still open");
  assert.deepEqual(criticalOpen(list).map((i) => i.id), ["2", "1"], "oldest first");
});

const human = (at) => ({ at, text: "Статус → investigating" });
test("avgReaction averages only incidents that got a human reaction; no reactions is null, not 0", () => {
  const list = [
    inc({ createdAt: 100 * MIN, timeline: [{ at: 100 * MIN, text: "" }, human(110 * MIN)] }),
    inc({ createdAt: 120 * MIN, timeline: [{ at: 120 * MIN, text: "" }, { at: 150 * MIN, text: "Взято в роботу: o.kovalenko" }] }),
    inc({ createdAt: 130 * MIN, timeline: [{ at: 130 * MIN, text: "" }] }), // ще без реакції
    inc({ createdAt: 10 * MIN, timeline: [{ at: 10 * MIN, text: "" }, human(11 * MIN)] }), // поза вікном
  ];
  assert.deepEqual(avgReaction(list, 90 * MIN, 200 * MIN), { value: 20, n: 2 });
  assert.deepEqual(avgReaction([list[2]], 0, 1e12), { value: null, n: 0 });
  assert.deepEqual(reactionSeries(list, 90 * MIN, 150 * MIN, 2), [10, 30]);
});

test("avgReaction ignores entries the engine writes itself (updates, auto-close, FIM changes)", () => {
  const auto = inc({
    createdAt: 100 * MIN,
    timeline: [
      { at: 100 * MIN, text: "Автостворено: 40 невдалих логінів" },
      { at: 100 * MIN, text: "Оновлення: 55 невдалих логінів за 24 год" },
      { at: 101 * MIN, text: "Update: 60 failed sign-ins in 24 h" },
      { at: 102 * MIN, text: "Стан відновився: 80%" },
      { at: 102 * MIN, text: "Закрито автоматично" },
      { at: 103 * MIN, text: "/etc/passwd [abcdef012345 644]" },
    ],
  });
  assert.deepEqual(avgReaction([auto], 0, 1e12), { value: null, n: 0 });
});

test("openAt uses the closing entry of the timeline; openAtReliable says when it has to guess", () => {
  const closed = inc({ id: "c", createdAt: 10, status: "closed", updatedAt: 90, timeline: [{ at: 10, text: "x" }, { at: 30, text: "Статус → closed" }, { at: 90, text: "нотатка" }] });
  assert.equal(openAt([closed], 20), 1);
  assert.equal(openAt([closed], 50), 0, "closed at 30, a later note (updatedAt 90) does not reopen it");
  assert.equal(openAtReliable([closed], 20), true);
  const guess = inc({ id: "g", createdAt: 10, status: "closed", updatedAt: 40, timeline: [] });
  assert.equal(openAtReliable([guess], 20), false);
  assert.equal(openAtReliable([guess], 50), true, "closed before the moment: no guessing needed");
});

test("minutesDisplay switches to hours after two hours", () => {
  assert.deepEqual(minutesDisplay(48.2), { num: 48, unit: "min" });
  assert.deepEqual(minutesDisplay(150), { num: 2.5, unit: "h" });
  assert.equal(minutesDisplay(null), null);
});

test("hostPosture: attack, investigating, attention, ok, offline, and never ok while data is not loaded", () => {
  const h = { id: "h1", status: "online", alerts: [] };
  const open = (o) => inc({ hostId: "h1", ...o });
  assert.equal(hostPosture(h, [open({ severity: "critical", status: "open" })]), "attack");
  assert.equal(hostPosture(h, [open({ severity: "high", status: "open" })]), "attack");
  assert.equal(hostPosture(h, [open({ severity: "critical", status: "investigating" })]), "investigating");
  assert.equal(hostPosture(h, [open({ severity: "low", status: "open" })]), "investigating");
  assert.equal(hostPosture(h, [open({ severity: "critical", status: "closed" })]), "ok");
  assert.equal(hostPosture(h, [open({ severity: "high", status: "open", rule: "health:offline", category: "availability" })]), "investigating", "no connection is not an attack");
  assert.equal(hostPosture(h, [open({ severity: "critical", status: "open", rule: "health:disk", category: "resources" })]), "investigating", "a full disk is not an attack");
  assert.equal(hostPosture(h, [open({ hostId: "other", severity: "critical" })]), "ok", "another host's incident does not count");
  assert.equal(hostPosture({ ...h, alerts: ["cpu"] }, []), "attention");
  assert.equal(hostPosture(h, []), "ok");
  assert.equal(hostPosture(h, [], false), "unknown");
  assert.equal(hostPosture({ ...h, status: "offline" }, []), "offline");
  assert.equal(hostPosture({ ...h, status: "error" }, [], false), "offline");
  assert.equal(hostPosture({ ...h, status: "connecting" }, []), "connecting");
});

test("sortHosts puts the burning ones first, stable by name", () => {
  const hosts = [
    { id: "a", name: "a-ok", status: "online" },
    { id: "b", name: "b-attack", status: "online" },
    { id: "c", name: "c-off", status: "offline" },
    { id: "d", name: "d-inv", status: "online" },
  ];
  const incs = [inc({ hostId: "b", severity: "critical" }), inc({ hostId: "d", severity: "medium" })];
  assert.deepEqual(sortHosts(hosts, incs).map((x) => x.h.id), ["b", "d", "c", "a"]);
});

test("cpuLevel: unknown stays unknown", () => {
  assert.equal(cpuLevel(null), null);
  assert.equal(cpuLevel(12), "low");
  assert.equal(cpuLevel(51), "mid");
  assert.equal(cpuLevel(97), "high");
});

const report = (o) => ({ attackers: [], users: [], accepted: [], countries: [], total: 0, uniqueIps: 0, at: 1000, source: "ok", ...o });

test("mergeThreats sums hosts, merges the same IP, and treats denied or missing reports as unknown", () => {
  const a = report({ total: 30, at: 1000, hourly: [1, 2, 3], attackers: [{ ip: "1.1.1.1", count: 20, geo: { country: "China", countryCode: "CN", city: "", isp: "" }, lastMs: 500 }, { ip: "2.2.2.2", count: 10, geo: null, lastMs: 900 }], countries: [{ cc: "CN", country: "China", count: 20 }], suspects: [{ ip: "2.2.2.2", user: "deploy", method: "password", accepted_ms: 5, failures_before: 4 }] });
  const b = report({ total: 15, at: 2000, hourly: [0, 1, 1], attackers: [{ ip: "1.1.1.1", count: 15, geo: null, lastMs: 700 }], countries: [{ cc: "CN", country: "China", count: 15 }] });
  const m = mergeThreats([
    { hostId: "a", hostName: "A", report: a },
    { hostId: "b", hostName: "B", report: b },
    { hostId: "c", hostName: "C", report: report({ source: "denied", total: 0, hourly: [0, 0, 0] }) },
    { hostId: "d", hostName: "D", report: null },
  ]);
  assert.equal(m.total, 45);
  assert.deepEqual(m.hourly, [1, 3, 4]);
  assert.equal(m.anchor, 2000);
  assert.equal(m.hostsKnown, 2);
  assert.equal(m.hostsTotal, 4);
  assert.deepEqual(m.attackers.map((x) => [x.ip, x.count, x.hosts.join("+"), x.lastMs]), [["1.1.1.1", 35, "A+B", 700], ["2.2.2.2", 10, "A", 900]]);
  assert.deepEqual(m.countries, [{ cc: "CN", country: "China", count: 35 }]);
  assert.equal(ipState("2.2.2.2", m), "logged-in");
  assert.equal(ipState("1.1.1.1", m), "watching");
});

test("mergeThreats: no readable host means no data at all (null), not zero attacks", () => {
  assert.equal(mergeThreats([]), null);
  assert.equal(mergeThreats([{ hostId: "a", hostName: "A", report: null }, { hostId: "b", hostName: "B", report: report({ source: "denied" }) }]), null);
});

test("mergeThreats: if one host has no hourly series the combined series is unknown", () => {
  const m = mergeThreats([
    { hostId: "a", hostName: "A", report: report({ hourly: [1, 2] }) },
    { hostId: "b", hostName: "B", report: report({}) },
  ]);
  assert.equal(m.hourly, null);
});

test("attackersInWindow filters by last activity only when every attacker has it", () => {
  const list = [{ ip: "a", count: 1, lastMs: 100 }, { ip: "b", count: 1, lastMs: 10 }];
  assert.deepEqual(attackersInWindow(list, 50), { list: [list[0]], filtered: true });
  const noTime = [{ ip: "a", count: 1, lastMs: null }, list[1]];
  assert.deepEqual(attackersInWindow(noTime, 50), { list: noTime, filtered: false });
});

test("countriesOf skips attackers without geolocation", () => {
  const g = (cc, country) => ({ country, countryCode: cc, city: "", isp: "" });
  const rows = countriesOf([{ ip: "a", count: 5, geo: g("NL", "Netherlands") }, { ip: "b", count: 3, geo: null }, { ip: "c", count: 4, geo: g("NL", "Netherlands") }, { ip: "d", count: 1, geo: g("DE", "Germany") }]);
  assert.deepEqual(rows, [{ cc: "NL", country: "Netherlands", count: 9 }, { cc: "DE", country: "Germany", count: 1 }]);
  assert.deepEqual(countriesOf([{ ip: "x", count: 5, geo: null }]), []);
});

test("buildFeed: newest first, no duplicates, entries without a time are dropped", () => {
  const e = (id, at) => ({ id, at, severity: "info", title: id });
  const feed = buildFeed([e("a", 10), e("b", 30), e("a", 99), e("c", null), e("d", 20), e("e", NaN)], 3);
  assert.deepEqual(feed.map((x) => x.id), ["b", "d", "a"]);
});

test("formatDuration, fill and pluralForm", () => {
  assert.equal(formatDuration(14 * MIN), "14 хв");
  assert.equal(formatDuration(65 * MIN), "1 год 5 хв");
  assert.equal(formatDuration(120 * MIN), "2 год");
  assert.equal(formatDuration(26 * 60 * MIN), "1 д 2 год");
  assert.equal(formatDuration(10_000), "<1 хв");
  assert.equal(formatDuration(null), null);
  assert.equal(formatDuration(-5), null);
  assert.equal(fill("{a} з {b} {c}", { a: 1, b: "x" }), "1 з x {c}");
  assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25].map((n) => pluralForm("uk", n)), [0, 1, 2, 2, 2, 0, 1, 2]);
  assert.deepEqual([1, 2, 5, 12, 21, 22].map((n) => pluralForm("pl", n)), [0, 1, 2, 2, 2, 1]);
  assert.deepEqual([1, 2, 21].map((n) => pluralForm("en", n)), [0, 2, 2]);
});

test("the Overview screen never shows an invented number", () => {
  // Захист від регресу: екран не має містити жорстко вписаних «макетних» чисел і зовнішніх запитів
  const files = ["../src/pages/Dashboard.tsx", "../src/components/overview/model.ts", "../src/components/overview/MetricRow.tsx", "../src/components/overview/useOverviewData.ts"];
  for (const f of files) {
    const s = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(!/8\s?824|1,24 млн|185\.220\.101\.4/.test(s), `${f} contains a mock-up number`);
    assert.ok(!/\bfetch\(|XMLHttpRequest|https?:\/\//.test(s.replace(/\/\/.*$/gm, "")), `${f} makes or names an external request`);
  }
});

test("mergeThreats: addresses without a country are unknown, not a country called ??", () => {
  const m = mergeThreats([{ hostId: "a", hostName: "A", report: report({ total: 13, attackers: [{ ip: "172.18.0.5", count: 13, geo: null, lastMs: 5 }], countries: [{ cc: "??", country: "??", count: 13 }] }) }]);
  assert.deepEqual(m.countries, []);
  assert.equal(m.total, 13);
});

test("analytics: engine entries are not a response, same as on the overview", () => {
  const auto = inc({ createdAt: 1000, timeline: [{ at: 1000, text: "Created automatically" }, { at: 1000, text: "/etc/hosts [30a96d7c9fd1 644]" }] });
  assert.equal(responseTimes([auto]).mttaMinutes, null);
  const picked = inc({ createdAt: 0, timeline: [{ at: 0, text: "Created automatically" }, { at: 5 * MIN, text: "Status → investigating" }] });
  assert.equal(responseTimes([auto, picked]).mttaMinutes, 5);
});

test("the engine's own incidents get the right ATT&CK technique in both languages", () => {
  for (const [title, category, id] of [
    ["Suspicious sign-in on web-01: deploy from 172.18.0.5", "credential access", "T1110"],
    ["Підозрілий вхід на web-01: deploy з 172.18.0.5", "credential access", "T1110"],
    ["New SSH key on db-01: account glinko", "persistence", "T1098"],
    ["Новий SSH-ключ на db-01: акаунт glinko", "persistence", "T1098"],
    ["FIM: files changed on web-01: 1", "integrity", "T1565"],
  ]) assert.equal(techniqueOf({ title, category })?.id, id, title);
});
