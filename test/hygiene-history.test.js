// Історія SSH-гігієни: межі зберігання, порівняння двох останніх сканів, запобіжники від хибних змін, запечатане сховище.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CFG = fs.mkdtempSync(path.join(os.tmpdir(), "ls-hyghist-cfg-"));
process.env.SHOK_CONFIG_DIR = CFG;
const { mountHygiene, pushHistory, snapshotOf, historyOf, HISTORY_PER_HOST, HISTORY_SNAP_KEYS, HISTORY_MAX_KEYS } = await import("../server/hygiene.js");
const { compareScans } = await import("../server/hygienealerts.js");
const { saveHygiene, loadHygiene, saveSoc } = await import("../server/config.js");

const ED = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOsaPnH+kDs2S8IZea60Y+gd2+FeoTvbpM+ECev87Q4g alice@laptop";
const ECDSA = "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBDPW7fodqxG5H2HDLpeq4YhvkOgUad3nxkxbSOlLG7OjRgFLxHhL/U+RrJ5INlM9SqrhHheDZnObyvKiUy5cY80= carol@ci";
const ED_FP = "SHA256:UO3e7fNaujDTrJHSSWU1MosxbDhkcfckgQiWWgGVt3o";
const ECDSA_FP = "SHA256:6djpTzVZncUDyvu3a7EZQfOPCaanDGlNGXrHEe13Kow";

const key = (user, fp, extra = {}) => ({ user, path: `/home/${user}/.ssh/authorized_keys`, key_type: "ssh-ed25519", bits: 256, fingerprint: fp, comment: "secret-comment@x", ...extra });
const host = (over = {}) => ({ sshd_source: "sshd -T", settings: { permitrootlogin: "no", passwordauthentication: "no", maxauthtries: "4" }, keys: [key("alice", ED_FP)], unreadable: [], truncated: false, ...over });
const snap = (h) => ({ host: snapshotOf(h) });

/* ---------------- чисте порівняння ---------------- */

test("compareScans: new key, removed key, worse and better settings", () => {
  const a = snap(host());
  const b = snap(host({ keys: [key("alice", ED_FP), key("bob", ECDSA_FP, { key_type: "ecdsa-sha2-nistp256" })], settings: { permitrootlogin: "yes", passwordauthentication: "no", maxauthtries: "4" } }));
  const d = compareScans(a, b);
  assert.equal(d.comparable, true);
  assert.deepEqual(d.added.map((k) => [k.user, k.fingerprint]), [["bob", ECDSA_FP]]);
  assert.deepEqual(d.removed, []);
  assert.deepEqual(d.settings, [{ key: "permitrootlogin", from: "no", to: "yes", direction: "worse" }]);

  const back = compareScans(b, a);
  assert.deepEqual(back.removed.map((k) => k.user), ["bob"]);
  assert.deepEqual(back.settings, [{ key: "permitrootlogin", from: "yes", to: "no", direction: "better" }]);

  const neutral = compareScans(a, snap(host({ settings: { permitrootlogin: "no", passwordauthentication: "no", maxauthtries: "5" } })));
  assert.deepEqual(neutral.settings, [{ key: "maxauthtries", from: "4", to: "5", direction: "changed" }]);
  const tries = compareScans(a, snap(host({ settings: { permitrootlogin: "no", passwordauthentication: "no", maxauthtries: "10" } })));
  assert.equal(tries.settings[0].direction, "worse");
});

test("compareScans: no comments leak into the diff", () => {
  const d = compareScans(snap(host({ keys: [] })), snap(host()));
  assert.equal(JSON.stringify(d).includes("secret-comment"), false);
  assert.equal(JSON.stringify(snapshotOf(host())).includes("secret-comment"), false);
});

test("compareScans: guards against false changes", () => {
  const a = snap(host());
  // різні джерела налаштувань: значення за замовчуванням не рахуються зміною
  const file = compareScans(a, snap(host({ sshd_source: "file", settings: { permitrootlogin: "yes" } })));
  assert.deepEqual(file.settings, []);
  assert.ok(file.skipped.includes("settings-source"));
  // обрізаний скан: ключі не порівнюються
  const tr = compareScans(a, snap(host({ truncated: true, keys: [] })));
  assert.deepEqual([tr.added, tr.removed], [[], []]);
  assert.ok(tr.skipped.includes("keys-truncated"));
  // нечитаний акаунт у одному зі сканів: його ключі не «зникли»
  const un = compareScans(a, snap(host({ keys: [], unreadable: ["alice:/home/alice/.ssh/authorized_keys"] })));
  assert.deepEqual(un.removed, []);
  assert.ok(un.skipped.includes("keys-unreadable"));
  // неповні дані
  assert.equal(compareScans(null, a).comparable, false);
  assert.equal(compareScans({ host: {} }, a).comparable, false);
  assert.equal(compareScans(a, undefined).comparable, false);
});

/* ---------------- межі зберігання ---------------- */

test("pushHistory keeps the last N scans per host and drops vanished hosts", () => {
  let h = {};
  for (let i = 1; i <= HISTORY_PER_HOST + 5; i++) h = pushHistory(h, [{ id: "a", error: null, host: host() }, { id: "gone", error: null, host: host() }], i, ["a", "gone"]);
  assert.equal(h.a.length, HISTORY_PER_HOST);
  assert.equal(h.a.at(-1).at, HISTORY_PER_HOST + 5);
  assert.equal(h.a[0].at, 6, "the oldest were evicted");
  h = pushHistory(h, [], 99, ["a"]);
  assert.deepEqual(Object.keys(h), ["a"]);
});

test("pushHistory: a failed host adds no snapshot, so a failure never looks like 'all keys removed'", () => {
  let h = pushHistory({}, [{ id: "a", error: null, host: host() }], 1, ["a"]);
  h = pushHistory(h, [{ id: "a", error: "timeout", host: {} }], 2, ["a"]);
  assert.equal(h.a.length, 1);
  assert.equal(historyOf(h.a, "a", "A").diff, null);
});

test("snapshots and the whole history are bounded", () => {
  const big = host({ keys: Array.from({ length: HISTORY_SNAP_KEYS + 50 }, (_, i) => key("u", `SHA256:${i}`)) });
  const s = snapshotOf(big);
  assert.equal(s.keys.length, HISTORY_SNAP_KEYS);
  assert.equal(s.truncated, true, "a cut snapshot is marked truncated so its keys are never compared");
  // загальна стеля: багато хостів із повними зрізами витісняють найстаріше, але лишають по зрізу на хост
  const ids = Array.from({ length: 120 }, (_, i) => `h${i}`);
  let h = {};
  for (let round = 1; round <= HISTORY_PER_HOST; round++) h = pushHistory(h, ids.map((id) => ({ id, error: null, host: big })), round, ids);
  const total = Object.values(h).reduce((a, l) => a + l.reduce((b, x) => b + x.host.keys.length + 1, 0), 0);
  assert.ok(total <= HISTORY_MAX_KEYS, `total ${total} within ${HISTORY_MAX_KEYS}`);
  assert.ok(ids.every((id) => h[id].length >= 1), "every host keeps at least its latest scan");
});

test("snapshotOf ignores hostile shapes", () => {
  const s = snapshotOf({ sshd_source: { x: 1 }, settings: { "bad key!": "x", ok: "y".repeat(500) }, keys: [{ user: "u".repeat(500), bits: "NaN" }], unreadable: [1, null] });
  assert.equal(s.sshd_source.length <= 32, true);
  assert.deepEqual(Object.keys(s.settings), ["ok"]);
  assert.equal(s.settings.ok.length, 64);
  assert.equal(s.keys[0].user.length, 64);
  assert.equal(s.keys[0].bits, null);
  assert.doesNotThrow(() => snapshotOf(null));
});

/* ---------------- наскрізно: скан → історія → API → запечатано ---------------- */

const NOW = 1_793_780_101;
function makeHost() {
  const state = { keys: { alice: [ED] }, settings: { permitrootlogin: "no", passwordauthentication: "no", permitemptypasswords: "no", maxauthtries: "4" }, ready: true, fail: false };
  const conn = {
    get ready() { return state.ready; },
    async exec(cmd) {
      if (state.fail) throw new Error("boom");
      const n = /@@NOW:([0-9a-f]+)@@/.exec(cmd)[1];
      if (cmd.includes("@@KEYS:")) {
        const files = Object.entries(state.keys).flatMap(([user, ks]) => [`@@FILE:${n}@@\t${user}\t/home/${user}/.ssh/authorized_keys`, ...ks, "", `@@ENDFILE:${n}@@`]);
        const sshd = Object.entries(state.settings).map(([k, v]) => `${k} ${v}`);
        return { code: 0, stderr: "", stdout: [`@@NOW:${n}@@ ${NOW} +0200`, `@@SSHD:${n}@@`, "SOURCE sshd -T", ...sshd, `@@KEYS:${n}@@`, ...files, `@@END:${n}@@`, ""].join("\n") };
      }
      return { code: 0, stderr: "", stdout: [`@@NOW:${n}@@ ${NOW} +0200`, `@@OLDEST:${n}@@`, "2025-01-01T00:00:00+0000 h sshd[1]: x", `@@USAGE:${n}@@`, "", `@@END:${n}@@`, ""].join("\n") };
    },
  };
  return { state, conn };
}

function harness(hosts = [{ id: "a", name: "web-01" }]) {
  saveHygiene({});
  saveSoc({ autoIncidents: false, hygieneHours: 24 });
  const { state, conn } = makeHost();
  const routes = {};
  const app = { get: (p, h) => (routes[`GET ${p}`] = h), post: (p, h) => (routes[`POST ${p}`] = h), put: (p, h) => (routes[`PUT ${p}`] = h) };
  const list = [...hosts];
  mountHygiene(app, { hosts: () => list, conns: new Map(list.map((h) => [h.id, conn])), audit() {}, version: "t", addIncident() {}, incidents: () => [] });
  const call = async (method, p, body = {}, query = {}) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await routes[`${method} ${p}`]({ body, query }, res);
    return res;
  };
  return { state, call, list, scan: () => call("POST", "/api/hygiene/scan") };
}

test("end to end: two scans show what changed; the stored file is sealed", async () => {
  const h = harness();
  assert.equal((await h.call("GET", "/api/hygiene/history")).body.hosts.length, 0, "no history before the first scan");
  assert.equal((await h.scan()).code, 200);
  let r = (await h.call("GET", "/api/hygiene/history")).body;
  assert.equal(r.limit, HISTORY_PER_HOST);
  assert.equal(r.hosts[0].scans.length, 1);
  assert.equal(r.hosts[0].diff, null, "one scan has nothing to compare with");

  h.state.keys.bob = [ECDSA];
  h.state.settings.permitrootlogin = "yes";
  assert.equal((await h.scan()).code, 200);
  r = (await h.call("GET", "/api/hygiene/history")).body;
  const hst = r.hosts[0];
  assert.equal(hst.scans.length, 2);
  assert.ok(hst.scans[0].at >= hst.scans[1].at, "newest first");
  assert.deepEqual(hst.diff.added.map((k) => [k.user, k.fingerprint]), [["bob", ECDSA_FP]]);
  assert.deepEqual(hst.diff.settings.map((s) => [s.key, s.direction]), [["permitrootlogin", "worse"]]);

  h.state.keys = { alice: [ED] };
  h.state.settings.permitrootlogin = "no";
  await h.scan();
  const d = (await h.call("GET", "/api/hygiene/history")).body.hosts[0].diff;
  assert.deepEqual(d.removed.map((k) => k.user), ["bob"]);
  assert.deepEqual(d.settings.map((s) => s.direction), ["better"]);
  assert.equal(JSON.stringify(d).includes("carol@ci"), false, "key comments are not in the history");

  // На диску файл запечатаний: відкритого тексту відбитків і коментарів немає
  const raw = fs.readFileSync(path.join(CFG, "ssh-hygiene.json"), "utf8");
  assert.equal(raw.includes(ECDSA_FP), false);
  assert.equal(raw.includes("carol@ci"), false);
  assert.equal(loadHygiene().history.a.length, 3);
});

test("end to end: an unreachable host keeps its history and a later scan compares with the last good one", async () => {
  const h = harness();
  await h.scan();
  h.state.fail = true;
  await h.scan();
  assert.equal(loadHygiene().history.a.length, 1, "the failure left no snapshot");
  h.state.fail = false;
  h.state.keys.bob = [ECDSA];
  await h.scan();
  const d = (await h.call("GET", "/api/hygiene/history")).body.hosts[0].diff;
  assert.deepEqual(d.added.map((k) => k.user), ["bob"], "only the real change is shown, not every key");
});

test("end to end: history of a removed host is dropped, and ?hostId filters", async () => {
  const h = harness([{ id: "a", name: "web-01" }, { id: "b", name: "web-02" }]);
  await h.scan();
  const only = (await h.call("GET", "/api/hygiene/history", {}, { hostId: "b" })).body;
  assert.deepEqual(only.hosts.map((x) => x.id), ["b"]);
  h.list.pop();
  await h.scan();
  assert.deepEqual(Object.keys(loadHygiene().history), ["a"]);
});
