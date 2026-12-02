// Регресія, знайдена на справжньому хості (Kali, OpenSSH 10.3, лише journald): з OpenSSH 9.8 події входу пише процес
// `sshd-session` (і `sshd-auth`), а не `sshd`. Запит `journalctl _COMM=sshd` повертав нуль: не було ні лічильника підбору,
// ні сторінки загроз, ні сповіщень про підозрілий вхід, ні використання ключів. Кожен запит журналу sshd мусить брати всі три.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = fs.readdirSync(path.join(root, "server")).filter((f) => f.endsWith(".js")).map((f) => path.join("server", f));

test("every journalctl query for sshd also matches sshd-session and sshd-auth (OpenSSH 9.8+)", () => {
  let seen = 0;
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    for (const m of src.matchAll(/journalctl[^\n]*?_COMM=sshd\b[^\n]*/g)) {
      seen++;
      assert.match(m[0], /_COMM=sshd _COMM=sshd-session _COMM=sshd-auth\b/, `${f}: ${m[0].slice(0, 120)}`);
    }
  }
  assert.ok(seen >= 7, `found ${seen} queries; the check must actually look at them`);
});

test("the generated scripts carry the fix (not only the source text)", async () => {
  const { rawScript } = await import("../server/threats.js");
  const { usageScript } = await import("../server/hygiene.js");
  assert.match(rawScript({ hours: 3 }), /journalctl _COMM=sshd _COMM=sshd-session _COMM=sshd-auth /);
  assert.equal(usageScript("ab12").match(/_COMM=sshd-session/g).length, 2);
});
