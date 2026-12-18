// Надійність даних аналітика: атомарний запис, відновлення з попередньої копії, ключ сховища, повна копія; сповіщення про стан і історія.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-rel-"));
process.env.SHOK_CONFIG_DIR = dir;
delete process.env.LEMONSEES_MASTER_KEY;
delete process.env.LEMONSEES_VAULT_KEY;
// Дані версії 3.7: відкриті файли налаштувань
fs.writeFileSync(path.join(dir, "hosts.json"), JSON.stringify({ hosts: [{ id: "h_1", name: "SECRET-HOST", host: "10.0.0.1", port: 22, user: "root", authType: "password", password: "pw-plain", interval: 5 }] }, null, 2));
fs.writeFileSync(path.join(dir, "soc.json"), JSON.stringify({ bruteThreshold: 77 }));
fs.writeFileSync(path.join(dir, "rules.json"), JSON.stringify({ rules: [{ id: "r1", name: "SECRET-RULE" }] }));

const cfg = await import("../server/config.js");
const store = await import("../server/store.js");
const { HealthTracker, cleanHealth, effective, describe } = await import("../server/health.js");
const { MetricHistory } = await import("../server/history.js");
const p = (f) => path.join(dir, f);
const raw = (f) => fs.readFileSync(p(f), "utf8");

// ---- сховище ----

test("settings written by 3.7 in plain text are sealed on first start, nothing is lost", () => {
  for (const f of ["hosts.json", "soc.json", "rules.json"]) assert.match(raw(f), /^LSENC2:/, f);
  assert.ok(!raw("hosts.json").includes("SECRET-HOST"));
  const [h] = cfg.loadHosts();
  assert.deepEqual([h.name, h.password], ["SECRET-HOST", "pw-plain"]);
  assert.equal(cfg.loadSoc().bruteThreshold, 77);
  assert.equal(cfg.loadRules()[0].name, "SECRET-RULE");
});

test("a damaged file is replaced by the previous version and kept aside", () => {
  const hosts = cfg.loadHosts();
  cfg.saveHosts(hosts);
  cfg.saveHosts([...hosts, { ...hosts[0], id: "h_2" }]);
  fs.writeFileSync(p("hosts.json"), raw("hosts.json").slice(0, 40)); // обрив посеред запису
  assert.equal(cfg.loadHosts().length, 1, "the previous version");
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith("hosts.json.locked-")));
  assert.deepEqual(store.storageEvents().slice(-2).map((e) => e.kind), ["locked", "recovered"]);
  assert.equal(cfg.loadHosts().length, 1, "and the main file is whole again");
});

test("a vanished file is restored from the previous version; an empty install stays empty", () => {
  cfg.saveMonitors([{ id: "m1" }]);
  cfg.saveMonitors([{ id: "m1" }, { id: "m2" }]);
  fs.rmSync(p("monitors.json"));
  assert.equal(cfg.loadMonitors().length, 1);
  assert.deepEqual(store.readStore(p("never.json"), { a: 1 }), { a: 1 });
  assert.equal(fs.existsSync(p("never.json")), false);
});

test("a file saved only once can be recovered too, also right after the upgrade from plain text", () => {
  const once = p("once.json");
  store.writeStore(once, { a: 1 });
  assert.ok(fs.readFileSync(`${once}.bak`, "utf8").startsWith("LSENC2:"));
  fs.writeFileSync(once, "LSENC2:cut");
  assert.deepEqual(store.readStore(once, null), { a: 1 });

  const old = p("old.json");
  fs.writeFileSync(old, JSON.stringify({ host: "plain-secret-host" }));
  store.readStore(old, null);
  assert.ok(!fs.readFileSync(`${old}.bak`, "utf8").includes("plain-secret-host"), "no plain text is left behind");
  fs.rmSync(old);
  assert.deepEqual(store.readStore(old, null), { host: "plain-secret-host" });
});

test("when a write fails the old data stays and the failure is reported", (t) => {
  cfg.saveIncidents([{ id: "i1", title: "kept" }]);
  t.mock.method(fs, "renameSync", () => {
    throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
  });
  assert.throws(() => cfg.saveIncidents([]));
  t.mock.restoreAll();
  assert.equal(cfg.loadIncidents()[0].title, "kept");
  assert.equal(store.storageEvents().at(-1).kind, "write-failed");
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes(".tmp-")), [], "no leftovers");
});

test("a file the system refuses to open is never treated as missing", (t) => {
  const real = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (f, ...a) => {
    if (String(f).endsWith("dbs.json")) throw Object.assign(new Error("denied"), { code: "EACCES" });
    return real(f, ...a);
  });
  assert.throws(() => cfg.loadDbs(), /dbs\.json/);
});

test("audit: a line cut off by a power failure does not glue to the next one or hide later entries", () => {
  fs.rmSync(p("audit.jsonl"), { force: true });
  cfg.appendAudit({ action: "one" });
  fs.appendFileSync(p("audit.jsonl"), "LSENC2:AAAA");
  cfg.appendAudit({ action: "two" });
  assert.deepEqual(cfg.loadAudit(10).map((e) => e.action), ["two", "one"]);
  assert.equal(cfg.verifyAudit().ok, false, "the damaged line is still reported honestly");
  assert.equal(cfg.verifyAudit().brokenAt, 2);
});

// ---- ключ ----

const freshVault = (env, d, tag) => {
  for (const k of ["LEMONSEES_MASTER_KEY", "LEMONSEES_VAULT_KEY"]) delete process.env[k];
  Object.assign(process.env, env);
  return import(`../server/vault.js?${tag}`).then((v) => (v.initVault(d), v));
};

test("a damaged vault key stops the start instead of being replaced", async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ls-key-"));
  fs.writeFileSync(path.join(d, ".vault.key"), Buffer.alloc(10, 7));
  await assert.rejects(freshVault({}, d, "short"), /\.vault\.key/);
  assert.equal(fs.readFileSync(path.join(d, ".vault.key")).length, 10, "left as it was");
});

test("master password: a random salt per installation, data sealed with the old fixed salt still opens", async () => {
  const d1 = fs.mkdtempSync(path.join(os.tmpdir(), "ls-salt1-"));
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "ls-salt2-"));
  const env = { LEMONSEES_MASTER_KEY: "correct horse battery" };
  const a = await freshVault(env, d1, "salt1");
  const b = await freshVault(env, d2, "salt2");
  assert.equal(fs.readFileSync(path.join(d1, ".vault.salt")).length, 16);
  const blob = a.sealBlob("x", "f");
  assert.throws(() => b.openBlob(blob, "f"), undefined, "the same password on another installation gives another key");
  const again = await freshVault(env, d1, "salt1b");
  assert.equal(again.openBlob(blob, "f"), "x", "the same installation opens it after a restart");
  assert.equal(again.needsReseal(blob, "f"), false);
  // Запис версії 3.7
  const key = crypto.scryptSync(env.LEMONSEES_MASTER_KEY, "lemonsees-vault-v1", 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from("f"));
  const enc = Buffer.concat([c.update("old"), c.final()]);
  const old = "LSENC2:" + Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
  assert.equal(a.openBlob(old, "f"), "old");
  assert.equal(a.needsReseal(old, "f"), true);
  delete process.env.LEMONSEES_MASTER_KEY;
});

// ---- повна копія ----

test("full backup restores hosts with secrets, baselines and settings; bad records are skipped and counted", () => {
  const before = cfg.dumpStores({ hosts: cfg.loadHosts(), dbs: [], incidents: [{ id: "inc_1", title: "T", severity: "high", status: "open", createdAt: 5, updatedAt: 6, rule: "x", auto: true, timeline: [{ at: 5, text: "a" }] }], monitors: [], fimBaselines: { h_1: { at: 1, files: [{ path: "/etc/passwd", sha256: "aa" }] } } });
  cfg.saveHosts([]);
  cfg.saveFimBaselines({});
  const r = cfg.restoreStores({ full: true, ...JSON.parse(JSON.stringify(before)), hosts: [...before.hosts, { id: "../evil", host: "x" }, { id: "h_9" }] });
  assert.equal(r.skipped, 2);
  assert.equal(cfg.loadHosts()[0].password, "pw-plain");
  assert.equal(cfg.loadHosts()[0].id, "h_1");
  assert.deepEqual([cfg.loadIncidents()[0].createdAt, cfg.loadIncidents()[0].updatedAt, cfg.loadIncidents()[0].rule], [5, 6, "x"]);
  assert.equal(cfg.loadFimBaselines().h_1.files[0].path, "/etc/passwd");
  assert.equal(cfg.loadSoc().bruteThreshold, 77);
  cfg.restoreStores({ hosts: [] });
  assert.equal(cfg.loadHosts().length, 1, "a settings-only copy never touches hosts");
});

// ---- сповіщення про стан ----

const MIN = 60_000;
const C = cleanHealth({ cpu: 90, disk: 90, forMin: 5, offlineMin: 3 });

test("a short peak raises nothing; a lasting one raises once; recovery clears once, with hysteresis", () => {
  const h = new HealthTracker();
  const at = (min, cpu) => h.metrics("a", { cpu, memPct: 10 }, C, min * MIN).map((e) => `${e.type}:${e.key}`);
  assert.deepEqual(at(0, 99), []);
  assert.deepEqual(at(4, 99), []);
  assert.deepEqual(at(4.5, 50), [], "the peak ended");
  assert.deepEqual(at(5, 99), []);
  assert.deepEqual(at(9, 99), []);
  assert.deepEqual(at(10, 99), ["raise:cpu"]);
  assert.deepEqual(at(11, 99), [], "once");
  assert.deepEqual(at(12, 88), [], "just under the limit is not recovery");
  assert.deepEqual(at(20, 88), []);
  assert.deepEqual(at(21, 70), []);
  assert.deepEqual(at(24, 70), ["clear:cpu"]);
  assert.deepEqual(h.active("a"), []);
});

test("every disk is watched on its own; an unmounted disk clears; unknown values change nothing", () => {
  const h = new HealthTracker();
  const run = (min, disks) => h.metrics("a", { cpu: null, memPct: null, disks }, C, min * MIN).map((e) => `${e.type}:${e.key}`);
  run(0, [{ mount: "/", pct: 50 }, { mount: "/data", pct: 98 }]);
  assert.deepEqual(run(1, [{ mount: "/", pct: 50 }, { mount: "/data", pct: 98 }]), ["raise:disk:/data"]);
  assert.deepEqual(run(2, [{ mount: "/", pct: 50 }, { mount: "/data", pct: null }]), []);
  assert.deepEqual(h.active("a"), ["disk:/data"]);
  assert.deepEqual(run(3, [{ mount: "/", pct: 50 }]), ["clear:disk:/data"]);
});

test("offline: only after the delay, once, and cleared on return; the load timer restarts after a gap", () => {
  const h = new HealthTracker();
  const link = (min, on) => h.link("a", on, C, min * MIN).map((e) => e.type);
  h.metrics("a", { cpu: 99, memPct: 1 }, C, 0);
  assert.deepEqual(link(1, false), []);
  assert.deepEqual(link(3, false), []);
  assert.deepEqual(link(4, false), ["raise"]);
  assert.deepEqual(link(9, false), []);
  assert.deepEqual(link(10, true), ["clear"]);
  assert.deepEqual(h.metrics("a", { cpu: 99, memPct: 1 }, C, 10 * MIN), [], "ten minutes without data are not ten minutes of load");
});

test("after a restart an open alert is still closed by recovery", () => {
  const h = new HealthTracker();
  h.seed("a", "disk:/");
  h.seed("a", "offline");
  assert.deepEqual(h.link("a", true, C, 0).map((e) => e.type), ["clear"]);
  const run = (min) => h.metrics("a", { cpu: 1, memPct: 1, disks: [{ mount: "/", pct: 40 }] }, C, min * MIN).map((e) => `${e.type}:${e.key}`);
  assert.deepEqual(run(0), []);
  assert.deepEqual(run(1), ["clear:disk:/"]);
});

test("host limits override global ones; 0 turns a check off; input is clamped", () => {
  assert.equal(effective({ cpu: 80 }, { cpu: "95" }).cpu, 95);
  assert.equal(effective({ cpu: 80 }, { cpu: "" }).cpu, 80, "an empty field means the global value");
  assert.deepEqual(cleanHealth({ cpu: 500, disk: "x" }, { partial: true }), { cpu: 100 });
  const h = new HealthTracker();
  const off = effective({ disk: 0 }, {});
  h.metrics("a", { disks: [{ mount: "/", pct: 100 }] }, off, 0);
  assert.deepEqual(h.metrics("a", { disks: [{ mount: "/", pct: 100 }] }, off, 60 * MIN), []);
  assert.equal(describe({ field: "disk", value: 98, limit: 90, what: "/data" }, { name: "db" }, C).severity, "critical");
});

// ---- історія ----

test("history keeps the peak, survives a restart and stays bounded", () => {
  const h = new MetricHistory({}, 1);
  const t0 = Date.parse("2026-12-18T00:00:00Z");
  for (let i = 0; i < 3 * 1440; i++) h.push("a", t0 + i * MIN, { cpu: i === 4000 ? 100 : 10, memPct: 20, diskPct: 30, netRxBps: 1, netTxBps: 1, connections: 1 });
  const now = t0 + 3 * 1440 * MIN;
  const day = h.query("a", 1440, now);
  assert.ok(day.points.length <= 480);
  assert.ok(Math.max(...day.points.map((q) => q.cpuMax)) === 100, "the one-minute peak is visible");
  assert.ok(Math.max(...day.points.map((q) => q.cpu)) < 100, "and the average stays an average");
  const saved = JSON.parse(JSON.stringify(h));
  assert.ok(saved.a[0].length <= 2880 && saved.a[1].length <= 96);
  const r = new MetricHistory(saved, 1);
  assert.ok(r.query("a", 1440, now).points.length > 400);
  assert.deepEqual(r.query("zzz", 60).points, []);
  assert.deepEqual(new MetricHistory({ a: "bad", b: [[1], [[1, 2]]] }).query("b", 60).points, [], "damaged data is ignored");
});

test("unknown metrics stay unknown in the history", () => {
  const h = new MetricHistory();
  const now = Date.now();
  h.push("a", now, { cpu: null, memPct: 5 });
  assert.equal(h.query("a", 15, now).points[0].cpu, null);
  assert.equal(h.query("a", 60, now).points[0].cpu, null);
});
