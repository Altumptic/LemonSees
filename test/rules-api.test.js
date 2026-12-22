// Правила через справжній двигун: набір, імпорт файлу, повтор, експорт; і командний рядок поверх того самого API.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { main } from "../server/cli.js";

test("rule sets and files through the running engine", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-rules-"));
  // A free port, not a fixed one: another program or a parallel test may hold it
  const PORT = await new Promise((res) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
  const BASE = `http://127.0.0.1:${PORT}`;
  const engine = spawn(process.execPath, ["server/index.js"], { env: { ...process.env, SHOK_CONFIG_DIR: path.join(dir, "config"), LEMONSEES_PORT: String(PORT), SHOK_NO_OPEN: "1" }, stdio: "ignore" });
  const exited = new Promise((r) => engine.on("exit", r));
  t.after(async () => {
    engine.kill();
    await exited;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  // A busy machine can take a while to load the engine: wait up to a minute
  for (let i = 0; i < 300; i++) {
    if (await fetch(`${BASE}/api/info`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const api = async (method, url, body) => {
    const r = await fetch(BASE + url, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const count = async () => (await api("GET", "/api/rules")).body.rules.length;
  const start = await count();

  assert.deepEqual((await api("GET", "/api/rules/packs")).body.map((p) => p.id), ["auditd", "sudo", "web"]);
  const shown = (await api("POST", "/api/rules/import", { pack: "web" })).body;
  assert.equal(shown.applied, false);
  assert.equal(await count(), start, "a preview adds nothing");
  const n = (await api("POST", "/api/rules/import", { pack: "web", apply: true })).body.added.length;
  assert.equal(await count(), start + n);
  const again = (await api("POST", "/api/rules/import", { pack: "web", apply: true })).body;
  assert.deepEqual([again.added.length, again.duplicates], [0, n]);

  // Правило з недозволеним шляхом відхиляється тим самим перевіряльником, що й у формі
  const bad = 'lemonsees_rules: 1\nrules:\n  - {name: evil, source: file, path: "var/log/x", pattern: root}\n  - {name: brackets, source: journal, pattern: "a("}\n  - {name: fine, source: journal, pattern: "abc"}\n';
  const r = (await api("POST", "/api/rules/import", { text: bad })).body;
  assert.deepEqual([r.added.map((x) => x.name), r.skipped.map((x) => x.name)], [["fine"], ["evil", "brackets"]]);
  const hidden = 'lemonsees_rules: 1\nrules:\n  - {name: "ab\\u202Ec\\u200Bd", source: journal, pattern: "xyz"}\n';
  assert.equal((await api("POST", "/api/rules/import", { text: hidden })).body.added[0].name, "abcd", "invisible characters are removed");
  for (const body of [{ pack: "nope" }, { text: "x" }, {}]) assert.equal((await api("POST", "/api/rules/import", body)).status, 400);

  // Командний рядок: експорт у файл і повторний імпорт нічого не додають
  const lines = [];
  const cli = (...a) => main([...a, "--url", BASE], { log: (s) => lines.push(s) });
  const file = path.join(dir, "rules.yml");
  assert.equal(await cli("rules", "export", file), 0);
  assert.equal(await cli("rules", "import", file, "--apply"), 0);
  assert.match(lines.at(-1), new RegExp(`^0 added, ${start + n} already present, 0 skipped$`));
  assert.equal(await cli("status"), 0);
  assert.equal(await cli("incidents", "--fail"), 0);
  assert.equal(await cli("audit"), 0);
  assert.match(lines.at(-1), /intact: \d+ entries/);

  const keys = await api("POST", "/api/hygiene/expected/parse", { text: "SHA256:UO3e7fNaujDTrJHSSWU1MosxbDhkcfckgQiWWgGVt3o,Alice" });
  assert.equal(keys.body.keys[0].owner, "Alice");
  assert.equal((await api("POST", "/api/hygiene/expected/parse", { text: "nothing" })).status, 400);
});
