// PSB versioning §1.4: одна правда про версію; `--version` друкує номер і коміт і нічого не створює й не запускає.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

test("--version prints the package version and a commit, exits 0 and touches nothing", () => {
  const cfg = path.join(os.tmpdir(), `ls-version-${process.pid}-${Date.now()}`);
  const r = spawnSync(process.execPath, ["server/index.js", "--version"], { cwd: root, env: { ...process.env, SHOK_CONFIG_DIR: cfg, NODE_TEST_CONTEXT: undefined }, encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 0, r.stderr);
  // Без регулярного виразу з даних: порівнюємо префікс рядком, а коміт окремо
  const prefix = `LemonSees ${pkg.version} (commit `;
  assert.ok(r.stdout.startsWith(prefix), r.stdout);
  assert.match(r.stdout.slice(prefix.length), /^([0-9a-f]{7,12}|unknown)[,)]/);
  assert.ok(!fs.existsSync(cfg), "no config directory, vault key or migration happens for --version");
});

test("the channel follows the version string", async () => {
  const { BUILD } = await import("../server/buildinfo.js");
  const expected = /-(alpha|beta|rc)\.\d+$/.exec(pkg.version)?.[1] ?? "stable";
  assert.equal(BUILD.channel, expected);
  assert.equal(BUILD.version, pkg.version);
});

test("the version is the same in package.json, package-lock.json and the top of the changelog", () => {
  const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  const top = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8").match(/^## v(\S+)/m)?.[1];
  assert.equal(top, pkg.version, "the newest changelog entry names this version");
});
