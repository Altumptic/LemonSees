// Package-manager templates: the generator fills version and SHA-256 from SHA256SUMS and fails closed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { generate, parseSums, assertStable, FILES, TARGETS, PackagingError } from "../scripts/gen-packaging.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const fx = (n) => fs.readFileSync(path.join(root, "test", "fixtures", n), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const STABLE = fx("SHA256SUMS.stable");
const V = "3.8.0";
const sumOf = (name) => parseSums(STABLE).get(name);
const refuses = (fn, re) => assert.throws(fn, (e) => e instanceof PackagingError && re.test(e.message));

test("stable version: every default target is filled, no placeholder is left", () => {
  const files = generate({ version: V, sumsText: STABLE });
  assert.deepEqual([...files.keys()].sort(), ["aur/.SRCINFO", "aur/PKGBUILD", "homebrew/lemonsees.rb", "scoop/lemonsees.json"]);
  for (const [p, c] of files) {
    assert.ok(!/@VERSION@|@SHA256:/.test(c), `${p} still has a placeholder`);
    assert.ok(!c.includes("\r"), `${p} has CRLF`);
  }
});

test("homebrew cask: both dmg checksums, stable livecheck, zap lists only the config dir, no auto_updates claim", () => {
  const c = generate({ version: V, sumsText: STABLE }).get("homebrew/lemonsees.rb");
  assert.ok(c.includes(`version "${V}"`));
  assert.ok(c.includes(sumOf(`LemonSees-${V}-arm64.dmg`)) && c.includes(sumOf(`LemonSees-${V}-x64.dmg`)));
  assert.match(c, /strategy :github_latest/);
  assert.ok(!/auto_updates/.test(c));
  const zap = [...c.matchAll(/^\s*zap\s+trash:\s*(.+)$/gm)];
  assert.equal(zap.length, 1);
  assert.equal(zap[0][1].trim(), '"~/Library/Application Support/LemonSees/config"');
});

test("AUR: PKGBUILD and .SRCINFO carry the same version, source and checksum; no sandbox switch-off", () => {
  const f = generate({ version: V, sumsText: STABLE });
  const b = f.get("aur/PKGBUILD");
  const s = f.get("aur/.SRCINFO");
  const sum = sumOf(`LemonSees-${V}-linux-x64.tar.gz`);
  assert.ok(b.includes(`pkgver=${V}`) && b.includes(`sha256sums=('${sum}')`));
  assert.ok(s.includes(`pkgver = ${V}`) && s.includes(`sha256sums = ${sum}`));
  const dep = (t) => [...t.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
  const pkgDepends = dep(/^depends=\((.*)\)$/m.exec(b)[1]);
  const srcDepends = [...s.matchAll(/^\tdepends = (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(pkgDepends, srcDepends);
  assert.ok(/linux-x64\.tar\.gz/.test(s) && /linux-x64\.tar\.gz/.test(b));
  assert.ok(!/--no-sandbox/.test(b));
  assert.ok(/^pkgname = lemonsees-bin$/m.test(s));
});

test("scoop: valid JSON with the zip checksum", () => {
  const j = JSON.parse(generate({ version: V, sumsText: STABLE }).get("scoop/lemonsees.json"));
  assert.equal(j.version, V);
  assert.equal(j.architecture["64bit"].hash, sumOf(`LemonSees-${V}-win-x64.zip`));
  assert.ok(j.architecture["64bit"].url.endsWith(`/v${V}/LemonSees-${V}-win-x64.zip`));
});

test("winget is opt-in, marked blocked, and uses schema 1.6.0", () => {
  assert.ok(![...generate({ version: V, sumsText: STABLE }).keys()].some((k) => k.startsWith("winget/")));
  const f = generate({ version: V, sumsText: STABLE, targets: ["winget"] });
  assert.equal(f.size, 3);
  for (const [p, c] of f) {
    assert.ok(p.includes(`/LemonSees/${V}/`), p);
    assert.match(c, /^# BLOCKED until code signing \(roadmap M5\)/);
    assert.match(c, /ManifestVersion: 1\.6\.0/);
  }
  const inst = [...f].find(([p]) => p.endsWith(".installer.yaml"))[1];
  assert.ok(inst.includes(sumOf(`LemonSees-${V}-setup.exe`)));
});

test("pre-release and malformed versions are refused for every target", () => {
  for (const v of ["3.8.0-rc.1", "3.8.0-rc.2", "3.8.0-beta.1", "3.8.0+build", "v3.8.0", "3.8", "03.8.0", "", "3.8.0 ", "../3.8.0"]) {
    for (const t of Object.keys(TARGETS)) refuses(() => generate({ version: v, sumsText: STABLE, targets: [t] }), /stable/);
  }
  assert.throws(() => assertStable(undefined), PackagingError);
  // even with a complete, valid sums file for the rc
  refuses(() => generate({ version: "3.8.0-rc.1", sumsText: fx("SHA256SUMS.rc") }), /pre-release/);
});

test("invalid checksum lines make the whole run fail", () => {
  const good = STABLE.split("\n")[0];
  const bad = [
    "abc  LemonSees-3.8.0-arm64.dmg", // short
    "g".repeat(64) + "  LemonSees-3.8.0-arm64.dmg", // not hex
    "a".repeat(63) + "  LemonSees-3.8.0-arm64.dmg",
    "a".repeat(65) + "  LemonSees-3.8.0-arm64.dmg",
    "a".repeat(64) + " LemonSees-3.8.0-arm64.dmg", // one space only
    "a".repeat(64) + "  ../evil",
    "a".repeat(64) + "  dir/evil",
    "a".repeat(64),
    "random text",
  ];
  for (const line of bad) refuses(() => generate({ version: V, sumsText: `${STABLE}${line}\n` }), /SHA256SUMS/);
  refuses(() => generate({ version: V, sumsText: "" }), /no entries/);
  refuses(() => generate({ version: V, sumsText: "\n\n" }), /no entries/);
  refuses(() => generate({ version: V, sumsText: `${STABLE}${good}\n` }), /twice/);
});

test("a file named in a template but missing from SHA256SUMS fails closed", () => {
  for (const key of Object.keys(FILES)) {
    const name = FILES[key](V);
    const trimmed = STABLE.split("\n").filter((l) => !l.endsWith(`  ${name}`)).join("\n");
    const hit = Object.entries(TARGETS).filter(([, list]) => {
      return list.some(([src]) => fs.readFileSync(path.join(root, "packaging", ...src.split("/")), "utf8").includes(`@SHA256:${key}@`));
    });
    assert.ok(hit.length > 0, `${key} is used by some template`);
    for (const [t] of hit) refuses(() => generate({ version: V, sumsText: trimmed, targets: [t] }), /not listed/);
  }
});

test("accepts sha256sum binary mode (*name), CRLF and upper-case hex; output is lower-case", () => {
  const up = STABLE.replace(/^([0-9a-f]{64})  /gm, (_, h) => `${h.toUpperCase()} *`).replace(/\n/g, "\r\n");
  const files = generate({ version: V, sumsText: up });
  assert.deepEqual(files, generate({ version: V, sumsText: STABLE }));
});

test("output is deterministic", () => {
  assert.deepEqual(generate({ version: V, sumsText: STABLE, targets: ["homebrew", "aur", "scoop", "winget"] }), generate({ version: V, sumsText: STABLE, targets: ["homebrew", "aur", "scoop", "winget"] }));
});

test("unknown target and a template with an unknown placeholder are refused", () => {
  refuses(() => generate({ version: V, sumsText: STABLE, targets: ["chocolatey"] }), /unknown target/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-pkg-"));
  try {
    fs.mkdirSync(path.join(dir, "scoop"));
    fs.writeFileSync(path.join(dir, "scoop", "lemonsees.json"), '{"a":"@SHA256:nope@"}\n');
    refuses(() => generate({ version: V, sumsText: STABLE, targets: ["scoop"], packagingDir: dir }), /unknown checksum key/);
    fs.writeFileSync(path.join(dir, "scoop", "lemonsees.json"), '{"a":"@FOO@"}\n');
    refuses(() => generate({ version: V, sumsText: STABLE, targets: ["scoop"], packagingDir: dir }), /unfilled/);
    fs.writeFileSync(path.join(dir, "scoop", "lemonsees.json"), '{"a":"@VERSION@"}\r\n');
    refuses(() => generate({ version: V, sumsText: STABLE, targets: ["scoop"], packagingDir: dir }), /CRLF/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("release file names follow electron-builder artifactName in package.json", () => {
  const b = pkg.build;
  const expand = (tpl, vars) => tpl.replace(/\$\{(\w+)\}/g, (_, k) => vars[k]);
  const base = { productName: b.productName, version: V };
  assert.equal(FILES.mac_arm64_dmg(V), expand(b.dmg.artifactName, { ...base, arch: "arm64" }));
  assert.equal(FILES.mac_x64_dmg(V), expand(b.dmg.artifactName, { ...base, arch: "x64" }));
  assert.equal(FILES.win_setup_exe(V), expand(b.nsis.artifactName, base));
  assert.equal(FILES.linux_x64_targz(V), expand(b.artifactName, { ...base, os: "linux", arch: "x64", ext: "tar.gz" }));
  assert.equal(FILES.win_x64_zip(V), expand(b.artifactName, { ...base, os: "win", arch: "x64", ext: "zip" }));
  assert.ok(b.mac.target.includes("dmg") && b.win.target.includes("zip") && b.linux.target.includes("tar.gz"));
  assert.equal(b.linux.executableName, "lemonsees");
});

test("templates: LF only, and winget templates say BLOCKED", () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(root, "packaging"))) {
    const c = fs.readFileSync(f, "utf8");
    assert.ok(!c.includes("\r"), `${f} has CRLF`);
    if (f.includes(`${path.sep}winget${path.sep}manifests`)) assert.match(c, /BLOCKED until code signing/);
  }
});

test("CLI: writes files, exits 1 and writes nothing on a pre-release or when --out is inside packaging/", () => {
  const gen = path.join(root, "scripts", "gen-packaging.mjs");
  const run = (args) => spawnSync(process.execPath, [gen, ...args], { encoding: "utf8", cwd: root });
  const sums = path.join(root, "test", "fixtures", "SHA256SUMS.stable");
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "ls-pkgout-"));
  try {
    const ok = run(["--version", V, "--sums", sums, "--out", out]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.ok(fs.existsSync(path.join(out, "aur", ".SRCINFO")));
    const rc = fs.mkdtempSync(path.join(os.tmpdir(), "ls-pkgrc-"));
    const bad = run(["--version", "3.8.0-rc.1", "--sums", path.join(root, "test", "fixtures", "SHA256SUMS.rc"), "--out", rc]);
    assert.equal(bad.status, 1);
    assert.deepEqual(fs.readdirSync(rc), []);
    fs.rmSync(rc, { recursive: true, force: true });
    const inside = run(["--version", V, "--sums", sums, "--out", path.join(root, "packaging", "x")]);
    assert.equal(inside.status, 1);
    assert.ok(!fs.existsSync(path.join(root, "packaging", "x")));
    assert.equal(run(["--version", V, "--sums", sums]).status, 1);
    assert.equal(run(["--version", V, "--sums", path.join(out, "missing"), "--out", out]).status, 1);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("docs/INSTALL.md and packaging READMEs: every relative link points to an existing file", () => {
  for (const doc of ["docs/INSTALL.md", "packaging/README.md", "packaging/linux/README.md"]) {
    const dir = path.dirname(path.join(root, doc));
    const text = fs.readFileSync(path.join(root, doc), "utf8");
    for (const m of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(m[1])) continue;
      assert.ok(fs.existsSync(path.join(dir, m[1])), `${doc}: broken link ${m[1]}`);
    }
  }
});
