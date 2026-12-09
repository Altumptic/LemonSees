// «Стерти всі дані» (CRA Annex I 2(m), GDPR ст. 17) і видалення старих закритих інцидентів (GDPR ст. 5(1)(e)).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import net from "node:net";
import { fileURLToPath } from "node:url";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-erase-"));
process.env.SHOK_CONFIG_DIR = dir;
delete process.env.LEMONSEES_VAULT_KEY;
delete process.env.LEMONSEES_MASTER_KEY;
const cfg = await import("../server/config.js");

test("erase removes every file LemonSees made, the key last, and leaves other files alone", () => {
  cfg.saveIncidents([{ id: "i1", title: "x", severity: "low", status: "open", createdAt: 1 }]);
  cfg.appendAudit({ actor: "t", action: "a" });
  cfg.saveHygiene({ expected: [] });
  cfg.saveSoc({ ...cfg.loadSoc() });
  fs.writeFileSync(path.join(dir, "incidents.json.locked-123"), "x");
  fs.mkdirSync(path.join(dir, "tls"));
  fs.writeFileSync(path.join(dir, "tls", "key.pem"), "k");
  fs.writeFileSync(path.join(dir, "vault.key.os"), "k");
  fs.writeFileSync(path.join(dir, "my-notes.txt"), "not ours");
  assert.ok(fs.existsSync(path.join(dir, ".vault.key")));

  const r = cfg.eraseAllData(dir);
  assert.deepEqual(r.left, []);
  for (const f of ["incidents.json", "audit.jsonl", "ssh-hygiene.json", "soc.json", "incidents.json.locked-123", "tls", ".vault.key", "vault.key.os"]) {
    assert.ok(!fs.existsSync(path.join(dir, f)), `${f} removed`);
  }
  assert.ok(fs.existsSync(path.join(dir, "my-notes.txt")), "a file LemonSees did not make is kept");
  assert.ok(r.removed.indexOf(".vault.key") > r.removed.indexOf("incidents.json"), "the key goes after the data");
});

test("erase of a missing or empty directory is a no-op, never a throw", () => {
  assert.deepEqual(cfg.eraseAllData(path.join(dir, "does-not-exist")), { removed: [], left: [] });
});

test("only CLOSED incidents older than the retention are removed; 0 keeps everything", () => {
  const day = 86_400_000;
  const now = 1_800_000_000_000;
  const list = [
    { id: "old-closed", status: "closed", updatedAt: now - 40 * day },
    { id: "new-closed", status: "closed", updatedAt: now - 5 * day },
    { id: "old-open", status: "open", updatedAt: now - 400 * day },
    { id: "old-investigating", status: "investigating", updatedAt: now - 400 * day },
  ];
  assert.deepEqual(cfg.expireIncidents(list, 30, now).map((i) => i.id), ["new-closed", "old-open", "old-investigating"]);
  assert.equal(cfg.expireIncidents(list, 0, now).length, 4);
  assert.equal(cfg.expireIncidents(list, undefined, now).length, 4);
});

test("the incident retention setting is validated and defaults to 0 (keep)", () => {
  assert.equal(cfg.saveSoc({ ...cfg.loadSoc(), incidentRetentionDays: "abc" }).incidentRetentionDays, 0);
  assert.equal(cfg.saveSoc({ ...cfg.loadSoc(), incidentRetentionDays: 99999 }).incidentRetentionDays, 3650);
  assert.equal(cfg.saveSoc({ ...cfg.loadSoc(), incidentRetentionDays: 30 }).incidentRetentionDays, 30);
  assert.equal(cfg.saveSoc({ ...cfg.loadSoc(), incidentRetentionDays: 0 }).incidentRetentionDays, 0);
});

test("END TO END: the erase route needs the exact phrase, then empties the directory and stops the engine", async () => {
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "ls-erase-e2e-"));
  const port = await new Promise((res) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const child = spawn(process.execPath, ["server/index.js"], { cwd: root, env: { ...process.env, LEMONSEES_PORT: String(port), SHOK_CONFIG_DIR: d2, SHOK_NO_OPEN: "1", NODE_TEST_CONTEXT: undefined }, stdio: "ignore" });
  const exited = new Promise((r) => child.on("exit", r));
  const base = `http://127.0.0.1:${port}`;
  const post = (p, body) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify(body) });
  try {
    let up = false;
    for (let i = 0; i < 150 && !up; i++) {
      await new Promise((r) => setTimeout(r, 200));
      up = await fetch(base + "/api/info").then((r) => r.ok, () => false);
    }
    assert.ok(up, "engine started");
    await post("/api/incidents", { title: "to be erased", severity: "low" });
    assert.ok(fs.readdirSync(d2).length > 0);
    assert.equal((await post("/api/data/erase", { confirm: "erase" })).status, 400, "a wrong phrase erases nothing");
    assert.ok(fs.existsSync(path.join(d2, ".vault.key")));
    const r = await post("/api/data/erase", { confirm: "ERASE ALL DATA" });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.ok, true);
    assert.equal(await Promise.race([exited.then(() => "exited"), new Promise((res) => setTimeout(() => res("still running"), 5000))]), "exited");
    assert.deepEqual(fs.readdirSync(d2), [], "nothing is left");
  } finally {
    child.kill();
  }
});
