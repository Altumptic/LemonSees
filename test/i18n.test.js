// Повні мови не мають пропусків, а технічні назви, шляхи й числа лишаються такими самими в кожному перекладі.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { detectLang } from "../src/lib/lang.ts";

const src = fs.readFileSync(new URL("../src/lib/i18n.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function dict(name) {
  const start = src.indexOf("{", src.indexOf(`const ${name}: Record<string, string> = {`) + name.length + 30);
  return (0, eval)(`(${src.slice(start, src.indexOf("\n};", start) + 2)})`);
}
const EN = dict("EN");
const tokens = (s) => [...new Set((s.match(/https?:\/\/[^\s,)]+|(?:GLINKO|LEMONSEES)_\w+|(?<![\w/])~?\/[a-z][\w./*-]+|\b(?:PermitRootLogin|PasswordAuthentication|AuthorizedKeysCommand|ProxyJump|authorized_keys)\b|\b\d{2,}\b/g) || []).map((t) => t.replace(/[.,]$/, "")))];

for (const lang of ["PL", "DE", "FR"])
  test(`${lang}: every English string has a translation, with the same names, paths and numbers`, () => {
    const d = dict(lang);
    assert.deepEqual(Object.keys(EN).filter((k) => !d[k]?.trim()), [], "missing");
    const wrong = Object.keys(EN).filter((k) => tokens(EN[k]).some((t) => !d[k].replace(/[\s\u00a0\u202f]/g, " ").includes(t)));
    assert.deepEqual(wrong.map((k) => [EN[k], d[k]]), [], "changed a name, path or number");
  });

test("the page announces the chosen language to screen readers", () => {
  assert.match(fs.readFileSync(new URL("../src/lib/settings.ts", import.meta.url), "utf8"), /root\.lang = v\.lang;/);
});

test("the first start uses the first browser language that Glinko has, and English when it has none", () => {
  assert.equal(detectLang(["uk-UA", "en"]), "uk");
  assert.equal(detectLang(["de-AT", "en-US"]), "de");
  assert.equal(detectLang(["ja", "fr-CA"]), "fr");
  assert.equal(detectLang(["ja-JP"]), "en");
  assert.equal(detectLang([]), "en");
});
