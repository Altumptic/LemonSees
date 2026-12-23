// The desktop shell must not open connections of its own outside the engine (and so outside the proxy and kill switch).
// Found on 2026-12-23 with a Chromium net log of the installed 3.9.0-rc.4 .deb: on start it fetched
// https://redirector.gvt1.com/edgedl/chrome/dict/en-us-10-2.bdic although every window has spellcheck: false.
// Checked by hand with Electron 45.8: setSpellCheckerEnabled(false) alone still downloads; clearing the languages does not.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const main = fs.readFileSync(new URL("../electron/main.js", import.meta.url), "utf8");

test("desktop: the spellchecker is off and has no languages, so Chromium downloads no dictionary", () => {
  const create = main.indexOf("win = new BrowserWindow(");
  const langs = main.indexOf("session.defaultSession.setSpellCheckerLanguages([])");
  const off = main.indexOf("session.defaultSession.setSpellCheckerEnabled(false)");
  assert.ok(langs > 0 && off > 0, "both calls are present");
  assert.ok(langs < create && off < create, "they run before the first window is created");
  assert.match(main, /spellcheck: false/);
});
