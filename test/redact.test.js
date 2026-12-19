// Режим приватності: чиста логіка пошуку чутливих фрагментів (src/lib/redactCore.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findRedactions, isIPv6, tokensFromHosts } from "../src/lib/redactCore.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const cut = (text, tokens) => findRedactions(text, tokens).map(([a, b]) => text.slice(a, b));

test("IPv4 is found inside text, versions and out-of-range numbers are not", () => {
  assert.deepEqual(cut("Brute force from 203.0.113.9 on port 22", []), ["203.0.113.9"]);
  assert.deepEqual(cut("v3.7.0 build 1.2.3", []), []);
  assert.deepEqual(cut("999.1.1.1 and 10.0.0.256", []), []);
  assert.deepEqual(cut("10.0.0.1, 10.0.0.2", []), ["10.0.0.1", "10.0.0.2"]);
});

test("IPv6 is found; clock times and hex-like words are not", () => {
  assert.deepEqual(cut("from 2001:db8::1 now", []), ["2001:db8::1"]);
  assert.deepEqual(cut("peer ::1", []), ["::1"]);
  assert.deepEqual(cut("addr 2001:0db8:0000:0000:0000:0000:0000:0001.", []), ["2001:0db8:0000:0000:0000:0000:0000:0001"]);
  assert.deepEqual(cut("at 12:34:56 and 09:15", []), []);
  assert.equal(isIPv6("1:2:3:4:5:6:7:8:9"), false);
  assert.equal(isIPv6("1::2::3"), false);
  assert.equal(isIPv6("12345::1"), false);
});

test("configured host names and users match as whole words, case-insensitively", () => {
  const tokens = tokensFromHosts([{ name: "web-prod-01", host: "web01.example.com", user: "deploy" }, { name: "x", host: "ab", user: "" }]);
  assert.deepEqual(tokens.sort(), ["deploy", "web-prod-01", "web01.example.com"].sort());
  assert.deepEqual(cut("Host WEB-PROD-01 user deploy", tokens), ["WEB-PROD-01", "deploy"]);
  assert.deepEqual(cut("redeployed and web-prod-011", tokens), [], "no partial-word matches");
  assert.deepEqual(cut("ssh deploy@web01.example.com", tokens), ["deploy", "web01.example.com"]);
});

test("overlaps merge; very long or empty input is skipped; no regex is built from host values", () => {
  assert.deepEqual(findRedactions("10.0.0.1", ["10.0.0.1", "10.0.0"]), [[0, 8]]);
  assert.deepEqual(findRedactions("", ["abc"]), []);
  assert.deepEqual(findRedactions("a".repeat(30000), ["aaa"]), []);
  // метасимволи в імені хоста не ламаються й не інтерпретуються
  assert.deepEqual(cut("host (a+)+$ here", ["(a+)+$"]), ["(a+)+$"]);
  assert.deepEqual(cut("aaaaaaaaaaaaaaaaaaaaaaaa!", ["(a+)+$"]), []);
  assert.deepEqual(cut("x .* y", [".*."]), []);
  assert.ok(!/new RegExp/.test(fs.readFileSync(path.join(ROOT, "src/lib/redactCore.js"), "utf8")));
});

test("the privacy mode is wired: a named toggle in the top bar and in Settings, strings in every complete language, CSS in the tokens", () => {
  const top = fs.readFileSync(path.join(ROOT, "src/components/Topbar.tsx"), "utf8");
  assert.match(top, /aria-pressed=\{settings\.privacyMode\}/);
  assert.match(top, /aria-label=\{t\("Режим приватності"\)\}/);
  const i18n = fs.readFileSync(path.join(ROOT, "src/lib/i18n.ts"), "utf8");
  for (const key of ["Режим приватності", "Окреме коло на кожен сервер"]) assert.equal(i18n.split(`  ${JSON.stringify(key)}:`).length - 1, 4, `${key}: EN, PL, DE and FR`);
  const css = fs.readFileSync(path.join(ROOT, "src/styles.css"), "utf8");
  const block = css.slice(css.indexOf("::highlight(ls-redact)"), css.indexOf("/* Таблиці даних"));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(block), "no new colours outside the tokens");
  assert.match(fs.readFileSync(path.join(ROOT, "src/lib/settings.ts"), "utf8"), /privacyMode: false/);
});
