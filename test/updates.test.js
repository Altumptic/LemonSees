// Ручна перевірка оновлень: порівняння версій за SemVer і вибір релізу за каналом (PSB versioning §2).
import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions, parseVersion, pickUpdate } from "../server/updates.js";

test("SemVer ordering, including pre-releases", () => {
  const ordered = ["3.4.0", "3.6.0-rc.1", "3.6.0-rc.2", "3.6.0-rc.10", "3.6.0", "3.6.1", "3.7.0-alpha.1", "3.7.0-beta.1", "3.7.0-rc.1", "3.7.0", "10.0.0"];
  for (let i = 0; i < ordered.length - 1; i++) {
    assert.ok(compareVersions(ordered[i], ordered[i + 1]) < 0, `${ordered[i]} < ${ordered[i + 1]}`);
    assert.ok(compareVersions(ordered[i + 1], ordered[i]) > 0);
  }
  assert.equal(compareVersions("v3.6.0", "3.6.0"), 0);
  assert.equal(parseVersion("3.6"), null);
  assert.equal(parseVersion("latest"), null);
});

const rel = (tag, prerelease = false, extra = {}) => ({ tag_name: tag, prerelease, draft: false, html_url: `https://github.com/Altumptic/LemonSees/releases/tag/${tag}`, published_at: "2026-12-09T00:00:00Z", ...extra });

test("a stable user is never offered a pre-release", () => {
  const r = pickUpdate([rel("v3.7.0-rc.1", true), rel("v3.6.0"), rel("v3.4.0")], "3.4.0", "stable");
  assert.equal(r.latest.version, "3.6.0");
  assert.equal(r.newer, true);
  assert.equal(pickUpdate([rel("v3.7.0-rc.1", true)], "3.6.0", "stable").latest, null);
});

test("a release-candidate user is offered the next pre-release or the stable that passes it", () => {
  assert.equal(pickUpdate([rel("v3.7.0-rc.2", true), rel("v3.6.0")], "3.7.0-rc.1", "rc").latest.version, "3.7.0-rc.2");
  const r = pickUpdate([rel("v3.7.0"), rel("v3.7.0-rc.2", true)], "3.7.0-rc.2", "rc");
  assert.deepEqual([r.latest.version, r.newer], ["3.7.0", true]);
});

test("nothing newer means no offer; drafts, bad tags and foreign links are ignored", () => {
  assert.equal(pickUpdate([rel("v3.6.0")], "3.6.0", "stable").newer, false);
  const junk = [rel("v9.9.9", false, { draft: true }), rel("nightly"), rel("v9.9.8", false, { html_url: "https://evil.example/releases/tag/v9.9.8" }), null, 5];
  assert.equal(pickUpdate(junk, "3.6.0", "stable").latest, null);
  assert.equal(pickUpdate("not a list", "3.6.0", "stable").latest, null);
});

test("after the 2026-12-21 rename GitHub returns release links under Altumptic/Glinko: they are accepted, other repositories are not", () => {
  const glinko = (tag, extra = {}) => rel(tag, true, { html_url: `https://github.com/Altumptic/Glinko/releases/tag/${tag}`, ...extra });
  assert.equal(pickUpdate([glinko("v3.9.0-rc.3")], "3.9.0-rc.2", "rc").latest.version, "3.9.0-rc.3");
  assert.equal(pickUpdate([glinko("v3.9.0-rc.3")], "3.9.0-rc.2", "rc").newer, true);
  for (const bad of ["https://github.com/Altumptic/Glinko-evil/releases/tag/v9.9.9", "https://github.com/Other/Glinko/releases/tag/v9.9.9", "http://github.com/Altumptic/Glinko/releases/tag/v9.9.9"]) {
    assert.equal(pickUpdate([glinko("v9.9.9", { html_url: bad })], "3.9.0", "rc").latest, null, bad);
  }
});

test("update check uses the Glinko repository API; release pages of both repository names are accepted", async () => {
  const { RELEASES_API } = await import("../server/updates.js");
  assert.equal(RELEASES_API, "https://api.github.com/repos/Altumptic/Glinko/releases?per_page=20");
  const r = (repo) => ({ tag_name: "v9.9.9", prerelease: false, draft: false, html_url: `https://github.com/Altumptic/${repo}/releases/tag/v9.9.9` });
  assert.equal(pickUpdate([r("Glinko")], "1.0.0", "stable").latest.version, "9.9.9");
  assert.equal(pickUpdate([r("LemonSees")], "1.0.0", "stable").latest.version, "9.9.9");
  assert.equal(pickUpdate([r("Evil")], "1.0.0", "stable").latest, null);
});
