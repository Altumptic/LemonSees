// Шифрування у спокої (EX-001 закрито): інциденти, журнал аудиту, базові лінії FIM, розібрані ключі SSH.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-atrest-"));
process.env.SHOK_CONFIG_DIR = dir;
delete process.env.LEMONSEES_MASTER_KEY;
delete process.env.LEMONSEES_VAULT_KEY;

// Відкриті (старі) файли кладемо ДО першого імпорту конфігу: саме так виглядає оновлення зі старої версії
const PLAIN_AUDIT = (() => {
  const chain = (prev, body) => crypto.createHash("sha256").update(prev + body).digest("hex");
  let prev = "";
  return Array.from({ length: 3 }, (_, i) => {
    const body = JSON.stringify({ at: Date.now() - (3 - i) * 1000, actor: "old", action: `legacy${i}` });
    const h = chain(prev, body);
    prev = h;
    return JSON.stringify({ ...JSON.parse(body), h });
  });
})();
const SECRET_INCIDENT = "SECRET-INCIDENT-TITLE-9f3a";
const SECRET_FP = "SHA256:" + "Z".repeat(43);
fs.writeFileSync(path.join(dir, "audit.jsonl"), PLAIN_AUDIT.join("\n") + "\n");
fs.writeFileSync(path.join(dir, "incidents.json"), JSON.stringify({ incidents: [{ id: "i1", title: SECRET_INCIDENT, severity: "high", status: "open", createdAt: 1 }] }));
fs.writeFileSync(path.join(dir, "fim-baseline.json"), JSON.stringify({ h1: { files: { "/etc/passwd": "abc" } } }));
fs.writeFileSync(path.join(dir, "ssh-hygiene.json"), JSON.stringify({ expected: [{ fingerprint: SECRET_FP }] }));

const cfg = await import("../server/config.js");
const raw = (f) => fs.readFileSync(path.join(dir, f), "utf8");

test("legacy plaintext files are encrypted on startup, nothing is lost, the audit chain still verifies", () => {
  for (const f of ["incidents.json", "fim-baseline.json", "ssh-hygiene.json", "audit.jsonl"]) {
    assert.match(raw(f), /^LSENC2:/, `${f} is sealed`);
  }
  assert.ok(!raw("incidents.json").includes(SECRET_INCIDENT));
  assert.ok(!raw("ssh-hygiene.json").includes("SHA256"));
  assert.ok(!raw("audit.jsonl").includes("legacy"));
  assert.equal(cfg.loadIncidents()[0].title, SECRET_INCIDENT, "readable back through the API");
  assert.equal(cfg.loadHygiene().expected[0].fingerprint, SECRET_FP);
  assert.equal(cfg.loadFimBaselines().h1.files["/etc/passwd"], "abc");
  assert.deepEqual(cfg.loadAudit(10).map((e) => e.action).reverse(), ["legacy0", "legacy1", "legacy2"]);
  assert.deepEqual(cfg.verifyAudit(), { ok: true, entries: 3, chained: 3, brokenAt: null });
});

test("migration is idempotent: a second run changes nothing", () => {
  const before = ["incidents.json", "audit.jsonl"].map(raw);
  assert.deepEqual(cfg.migrateAtRest(), []);
  assert.deepEqual(["incidents.json", "audit.jsonl"].map(raw), before);
});

test("new writes are encrypted too, with a fresh nonce each time", () => {
  cfg.saveIncidents([{ id: "i2", title: SECRET_INCIDENT, severity: "low", status: "open", createdAt: 2 }]);
  const a = raw("incidents.json");
  cfg.saveIncidents([{ id: "i2", title: SECRET_INCIDENT, severity: "low", status: "open", createdAt: 2 }]);
  const b = raw("incidents.json");
  assert.notEqual(a, b, "same data, different ciphertext");
  assert.ok(!b.includes(SECRET_INCIDENT));
  cfg.appendAudit({ actor: "t", action: "after-migration" });
  const last = raw("audit.jsonl").trim().split("\n").at(-1);
  assert.match(last, /^LSENC2:/);
  assert.ok(!last.includes("after-migration"));
  assert.equal(cfg.verifyAudit().ok, true, "new encrypted entries extend the old chain");
  assert.equal(cfg.loadAudit(1)[0].action, "after-migration");
});

test("no temporary files are left behind", () => {
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes(".tmp-")), []);
});

test("a file cannot be swapped for another one of the same directory (the file name is authenticated)", () => {
  const hyg = raw("ssh-hygiene.json");
  fs.rmSync(path.join(dir, "incidents.json.bak"), { force: true }); // без попередньої версії, з якої можна відновитись
  fs.writeFileSync(path.join(dir, "incidents.json"), hyg);
  assert.deepEqual(cfg.loadIncidents(), [], "decryption fails, so it is treated as empty…");
  const locked = fs.readdirSync(dir).filter((f) => f.startsWith("incidents.json.locked-"));
  assert.equal(locked.length, 1, "…but the file is moved aside, never overwritten");
  assert.equal(fs.readFileSync(path.join(dir, locked[0]), "utf8"), hyg);
});

test("tampering with one byte of a sealed file is detected, and the file is kept for recovery", () => {
  cfg.saveFimBaselines({ h1: { files: {} } });
  fs.rmSync(path.join(dir, "fim-baseline.json.bak"), { force: true });
  const s = raw("fim-baseline.json");
  const mid = Math.floor(s.length / 2);
  fs.writeFileSync(path.join(dir, "fim-baseline.json"), s.slice(0, mid) + (s[mid] === "A" ? "B" : "A") + s.slice(mid + 1));
  assert.deepEqual(cfg.loadFimBaselines(), {});
  assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith("fim-baseline.json.locked-")).length, 1);
});

test("WRONG KEY: nothing is destroyed — audit lines the key cannot open survive pruning", async () => {
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "ls-atrest-key-"));
  process.env.SHOK_CONFIG_DIR = d2;
  process.env.LEMONSEES_VAULT_KEY = "11".repeat(32);
  const c1 = await import("../server/config.js?key1");
  c1.appendAudit({ actor: "t", action: "written-with-key-1" });
  process.env.LEMONSEES_VAULT_KEY = "22".repeat(32);
  const c2 = await import("../server/config.js?key2");
  assert.equal(c2.verifyAudit().ok, false, "the log cannot be verified with another key");
  assert.deepEqual(c2.loadAudit(10), [], "and is not readable");
  const before = fs.readFileSync(path.join(d2, "audit.jsonl"), "utf8");
  assert.equal(c2.pruneAudit(0), 0, "pruning must not delete what it cannot read");
  assert.equal(fs.readFileSync(path.join(d2, "audit.jsonl"), "utf8"), before);
  process.env.LEMONSEES_VAULT_KEY = "11".repeat(32);
  const c3 = await import("../server/config.js?key3");
  assert.equal(c3.loadAudit(10)[0].action, "written-with-key-1", "with the right key it is all still there");
  delete process.env.LEMONSEES_VAULT_KEY;
  process.env.SHOK_CONFIG_DIR = dir;
});

test("pruning still removes old readable entries", () => {
  fs.writeFileSync(path.join(dir, "audit.jsonl"), "");
  cfg.appendAudit({ actor: "t", action: "recent" });
  assert.equal(cfg.pruneAudit(1), 0);
  assert.equal(cfg.pruneAudit(-1), 1, "a retention in the past removes everything");
  assert.equal(raw("audit.jsonl"), "");
});
