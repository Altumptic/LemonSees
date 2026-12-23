// Кожне повідомлення про помилку, яке двигун пише українською, інтерфейс уміє показати мовою користувача.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ENGINE_TEXT, engineText } from "../src/lib/engineText.ts";

const i18n = fs.readFileSync(new URL("../src/lib/i18n.ts", import.meta.url), "utf8");
const known = new Set(ENGINE_TEXT.map((r) => r[0]));
const dir = new URL("../server/", import.meta.url);

// Повідомлення, які бачить лише консоль під час запуску, а не інтерфейс
const CONSOLE_ONLY = new Set(["vault.js"]);

/** Рядки після `new Error(`, `fail(` та `error:` з `${…}`, заміненими на {0}, {1}… */
function messages(file) {
  const src = fs.readFileSync(new URL(file, dir), "utf8");
  const out = [];
  for (const m of src.matchAll(/(?:new Error\(|\bfail\(|\berror: |Error\([^"`\n]{0,40}\? )(?:"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`)/g)) {
    let n = 0;
    const text = m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2].replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, () => `{${n++}}`);
    if (/[а-яіїєґ]/i.test(text)) out.push(text);
  }
  return out;
}

test("every error message of the engine has a translation", () => {
  let seen = 0;
  const missing = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js") && !CONSOLE_ONLY.has(x)))
    for (const text of messages(f)) {
      seen++;
      if (!known.has(text) && !i18n.includes(`${JSON.stringify(text)}:`)) missing.push(`${f}: ${text}`);
    }
  assert.ok(seen > 120, `the scan still finds messages (${seen})`);
  assert.deepEqual(missing, []);
});

test("every row has five languages with the same variable parts and no Ukrainian left", () => {
  const vars = (s) => (s.match(/\{\d\}/g) || []).sort().join();
  for (const row of ENGINE_TEXT) {
    assert.equal(row.length, 5, row[0]);
    for (const cell of row) assert.equal(vars(cell), vars(row[0]), cell);
    for (const cell of row.slice(1)) assert.doesNotMatch(cell, /[а-яіїєґ]/i);
  }
});

test("a composed message is translated with its inner part; unknown text and data stay as they are", () => {
  const t = (s) => engineText(s, "en", t) ?? s;
  assert.equal(t("SOCKS5: проксі відмовив (код 5) — kill switch блокує пряме зʼєднання"), "SOCKS5: the proxy refused (code 5). The kill switch blocks the direct connection");
  assert.equal(t("Ключ хоста змінився (очікувався SHA256:a, отримано SHA256:b). Можлива MITM-атака — зʼєднання заблоковано."), "The host key changed (expected SHA256:a, got SHA256:b). This may be a man-in-the-middle attack, so the connection was blocked.");
  assert.equal(t("HTTP 302: перенаправлення заборонено"), "HTTP 302: redirects are not allowed");
  assert.equal(t("сервер-бухгалтерія"), "сервер-бухгалтерія");
  assert.equal(engineText("З'єднання закрито", "ru", t), "Connection closed", "a partly translated language shows English");
});

test("a long hostile message does not slow the interface down", () => {
  const t0 = performance.now();
  for (const s of [": ".repeat(1900), "Ключ хоста " + "не збігається із записом у ".repeat(140), "Не вдалося прочитати " + ": ".repeat(1900)]) engineText(s, "en", (x) => x);
  assert.ok(performance.now() - t0 < 200);
});
