// Ті самі наскрізні сценарії гігієни (скан → порівняння → інциденти → планувальник), але БЕЗ Rust-ядра.
// Запускаємо файл у дочірньому процесі з LEMONSEES_CORE=off: ядро вмикається під час імпорту, тож перемкнути його всередині процесу не можна.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

test("hygiene end-to-end scenarios pass with the Rust core switched off, and none is skipped", () => {
  const r = spawnSync(process.execPath, ["--test", path.join(here, "hygiene-alerts-e2e.test.js")], {
    env: { ...process.env, LEMONSEES_CORE: "off", NODE_TEST_CONTEXT: undefined },
    encoding: "utf8",
    timeout: 120_000,
  });
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 0, out.slice(-3000));
  assert.match(out, /# fail 0/);
  assert.match(out, /# pass [1-9]/);
  assert.match(out, /# skipped 0/, "nothing may be skipped: that would hide a scenario that needs the core");
});
