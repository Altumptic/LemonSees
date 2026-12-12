// Supply-chain guards: pinned actions, fuses configuration, wasm hash helper.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { unpinnedActions, bareNpmCi, run } from "../scripts/check-release.mjs";
import { wasmSha256 } from "../scripts/wasm-hash.mjs";

const require = createRequire(import.meta.url);
const fuses = require("../scripts/fuses.cjs");
const { FuseV1Options } = require("@electron/fuses");

test("unpinnedActions: tags and branches are flagged, SHAs and local actions are not", () => {
  const sha = "a".repeat(40);
  const yaml = [
    "      - uses: actions/checkout@v7",
    `      - uses: actions/cache@${sha} # v6.1.0`,
    "      - uses: ./local-action",
    "    - uses: foo/bar@main",
    `      uses: foo/baz@${"b".repeat(39)}`,
  ].join("\n");
  assert.deepEqual(unpinnedActions(yaml), ["actions/checkout@v7", "foo/bar@main", `foo/baz@${"b".repeat(39)}`]);
});

test("bareNpmCi flags npm ci without --ignore-scripts only", () => {
  assert.equal(bareNpmCi("- run: npm ci --ignore-scripts\n- run: npm ci\n# npm ci").length, 1);
});

test("repository workflows are pinned, use --ignore-scripts, and the fuses hook is wired", () => {
  assert.deepEqual(run(), []);
});

test("fuse config: dangerous features off, asar-only fuses not forced on (asar is disabled)", () => {
  const c = fuses.fuseConfig;
  assert.equal(c[FuseV1Options.RunAsNode], false);
  assert.equal(c[FuseV1Options.EnableNodeOptionsEnvironmentVariable], false);
  assert.equal(c[FuseV1Options.EnableNodeCliInspectArguments], false);
  assert.equal(c[FuseV1Options.GrantFileProtocolExtraPrivileges], false);
  assert.notEqual(c[FuseV1Options.OnlyLoadAppFromAsar], true);
  assert.notEqual(c[FuseV1Options.EnableEmbeddedAsarIntegrityValidation], true);
  assert.ok(Object.isFrozen(c));
});

test("fuses hook: binary path per platform and mac re-signing", () => {
  const ctx = (electronPlatformName) => ({ appOutDir: join("out", "x"), electronPlatformName, packager: { appInfo: { productFilename: "LemonSees" }, executableName: "lemonsees" } });
  assert.equal(fuses.binaryPath(ctx("win32")), join("out", "x", "LemonSees.exe"));
  assert.equal(fuses.binaryPath(ctx("linux")), join("out", "x", "lemonsees"));
  assert.equal(fuses.binaryPath(ctx("darwin")), join("out", "x", "LemonSees.app", "Contents", "MacOS", "LemonSees"));
  assert.equal(fuses.flipOptions(ctx("darwin")).resetAdHocDarwinSignature, true);
  assert.equal(fuses.flipOptions(ctx("win32")).resetAdHocDarwinSignature, false);
});

test("fuses hook fails closed when the executable is missing", async () => {
  await assert.rejects(() => fuses.afterPack({ appOutDir: join(tmpdir(), "no-such-dir-ls"), electronPlatformName: "linux", packager: { appInfo: { productFilename: "LemonSees" }, executableName: "lemonsees" } }), /not found/);
});

test("wasm-hash matches an independent SHA-256", () => {
  const dir = mkdtempSync(join(tmpdir(), "ls-wasm-"));
  try {
    const f = join(dir, "a.wasm");
    const bytes = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
    writeFileSync(f, bytes);
    assert.equal(wasmSha256(f), createHash("sha256").update(bytes).digest("hex"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
