// Package-manager files (scripts/gen-packages.mjs): the Glinko identifiers sit next to the LemonSees ones, share the release files and checksums.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");
const SHA = /^[0-9a-f]{64}$/;
const cask = (f) => {
  const t = read(f);
  const sums = [...t.matchAll(/(?:arm|intel):\s+"([0-9a-f]{64})"/g)].map((m) => m[1]);
  return { t, sums, version: t.match(/^ {2}version "(.+)"/m)[1] };
};

test("Homebrew: glinko@beta uses the same checksums and files as lemonsees@beta", () => {
  const o = cask("Casks/lemonsees@beta.rb");
  const n = cask("Casks/glinko@beta.rb");
  assert.match(n.t, /^cask "glinko@beta" do/m);
  assert.equal(n.version, o.version);
  assert.equal(n.sums.length, 2);
  assert.deepEqual(n.sums, o.sums);
  n.sums.forEach((s) => assert.match(s, SHA));
  assert.match(n.t, /url "https:\/\/github\.com\/Altumptic\/Glinko\/releases\/download\/v#\{version\}\/LemonSees-#\{version\}-#\{arch\}\.dmg"/);
  assert.match(n.t, /app "LemonSees\.app"/);
  assert.match(n.t, /conflicts_with cask: "lemonsees@beta"/);
  assert.match(n.t, /zap trash: "~\/Library\/Application Support\/LemonSees"/);
  // the old cask is unchanged except for the pointer to the new name
  assert.match(o.t, /^cask "lemonsees@beta" do/m);
  assert.match(o.t, /url "https:\/\/github\.com\/Altumptic\/LemonSees\/releases/);
  assert.match(o.t, /LemonSees is now Glinko/);
});

test("Scoop: glinko-beta.json mirrors lemonsees-beta.json", () => {
  const o = JSON.parse(read("packaging/scoop/lemonsees-beta.json"));
  const n = JSON.parse(read("packaging/scoop/glinko-beta.json"));
  assert.equal(n.version, o.version);
  assert.equal(n.architecture["64bit"].hash, o.architecture["64bit"].hash);
  assert.match(n.architecture["64bit"].hash, SHA);
  assert.equal(n.architecture["64bit"].url, o.architecture["64bit"].url.replace("/LemonSees/", "/Glinko/"));
  assert.match(n.architecture["64bit"].url, /\/LemonSees-[^/]+-win-x64\.zip$/);
  assert.deepEqual(n.shortcuts, [["LemonSees.exe", "Glinko"]]);
});

test("AUR: glinko-bin replaces lemonsees-bin and keeps the release file names", () => {
  const o = read("packaging/aur/PKGBUILD");
  const n = read("packaging/aur/glinko-bin/PKGBUILD");
  assert.match(o, /^pkgname=lemonsees-bin$/m);
  assert.match(n, /^pkgname=glinko-bin$/m);
  assert.match(n, /^url="https:\/\/github\.com\/Altumptic\/Glinko"$/m);
  assert.match(n, /^provides=\(.*'lemonsees-bin'.*\)$/m);
  assert.match(n, /^conflicts=\(.*'lemonsees-bin'.*\)$/m);
  const pick = (t, k) => t.match(new RegExp(`^${k}=(.*)$`, "m"))[1];
  for (const k of ["_version", "pkgver", "sha256sums", "source", "noextract"]) assert.equal(pick(n, k), pick(o, k));
  assert.match(pick(n, "sha256sums"), /[0-9a-f]{64}/);
});

test("winget: Altumptic.Glinko.Beta has the same three files and checksum as the old identifier", () => {
  const dir = (id) => `packaging/winget/${id}`;
  const files = (id) => readdirSync(join(root, dir(id))).sort();
  assert.deepEqual(files("Altumptic.Glinko.Beta"), files("Altumptic.LemonSees.Beta").map((f) => f.replace("LemonSees", "Glinko")));
  const g = (suffix) => read(`${dir("Altumptic.Glinko.Beta")}/Altumptic.Glinko.Beta${suffix}.yaml`);
  const l = (suffix) => read(`${dir("Altumptic.LemonSees.Beta")}/Altumptic.LemonSees.Beta${suffix}.yaml`);
  for (const s of ["", ".installer", ".locale.en-US"]) assert.match(g(s), /^PackageIdentifier: Altumptic\.Glinko\.Beta$/m);
  const sha = (t) => t.match(/^ {4}InstallerSha256: ([0-9A-F]{64})$/m)[1];
  assert.equal(sha(g(".installer")), sha(l(".installer")));
  assert.match(g(".installer"), /InstallerUrl: https:\/\/github\.com\/Altumptic\/Glinko\/releases\/download\/v[^/]+\/LemonSees-[^/]+-setup\.exe/);
  assert.match(g(".locale.en-US"), /^PackageName: Glinko$/m);
  assert.match(l(".locale.en-US"), /^PackageName: LemonSees \(pre-release\)$/m);
  assert.equal(g("").match(/^PackageVersion: (.+)$/m)[1], l("").match(/^PackageVersion: (.+)$/m)[1]);
});

test("packages.yml validates the Glinko files as well", () => {
  const w = read(".github/workflows/packages.yml");
  assert.match(w, /Casks\/\*\.rb/); // every cask, so glinko@beta too
  assert.match(w, /packaging\/scoop\/\*\.json/);
  assert.match(w, /Get-ChildItem packaging\/winget -Directory/);
  assert.match(w, /cd \/home\/u\/pkg\/glinko-bin && sudo -u u makepkg/);
  assert.match(w, /pacman -R --noconfirm glinko-bin/);
  assert.match(w, /pacman -R --noconfirm lemonsees-bin/);
});
