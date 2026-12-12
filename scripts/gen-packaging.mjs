#!/usr/bin/env node
// Fills the package-manager templates in packaging/ from a release's SHA256SUMS.
//   node scripts/gen-packaging.mjs --version 3.8.0 --sums path/to/SHA256SUMS --out dir [--targets homebrew,aur,scoop]
// Offline and deterministic: no network, no clock, no randomness. Fails closed (exit 1, nothing written) when
//  - the version is not a plain stable semver (no -rc.N, -beta.N, no leading "v");
//  - a line of SHA256SUMS is not "<64 hex>  <file name>", or a file name repeats;
//  - a file the template needs is not listed in SHA256SUMS;
//  - a placeholder is left unfilled.
// winget is NOT in the default targets: the Windows installer is unsigned (blocked until code signing, M5).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PKG = path.join(ROOT, "packaging");

/** Release file names. Mirror "build" in package.json (artifactName); test/packaging.test.js checks the drift. */
export const FILES = {
  mac_arm64_dmg: (v) => `LemonSees-${v}-arm64.dmg`,
  mac_x64_dmg: (v) => `LemonSees-${v}-x64.dmg`,
  linux_x64_targz: (v) => `LemonSees-${v}-linux-x64.tar.gz`,
  win_setup_exe: (v) => `LemonSees-${v}-setup.exe`,
  win_x64_zip: (v) => `LemonSees-${v}-win-x64.zip`,
};

/** Each target: template files (relative to packaging/) and where they land (relative to --out). */
export const TARGETS = {
  homebrew: [["homebrew/lemonsees.rb", "homebrew/lemonsees.rb"]],
  aur: [
    ["aur/PKGBUILD", "aur/PKGBUILD"],
    ["aur/SRCINFO.template", "aur/.SRCINFO"],
  ],
  scoop: [["scoop/lemonsees.json", "scoop/lemonsees.json"]],
  winget: ["Altumptic.LemonSees.yaml", "Altumptic.LemonSees.installer.yaml", "Altumptic.LemonSees.locale.en-US.yaml"].map((f) => [
    `winget/manifests/a/Altumptic/LemonSees/@VERSION@/${f}`,
    `winget/manifests/a/Altumptic/LemonSees/@VERSION@/${f}`,
  ]),
};
export const DEFAULT_TARGETS = ["homebrew", "aur", "scoop"];

// Stable only: MAJOR.MINOR.PATCH without leading zeros. Anything with "-" or "+" is refused.
const STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SUM_LINE = /^([0-9a-fA-F]{64}) [ *](.+)$/;
const TOKEN = /@SHA256:([a-z0-9_]+)@/g;
const LEFTOVER = /@[A-Z][A-Z0-9_]*(?::[A-Za-z0-9_]+)?@/;

export class PackagingError extends Error {}
const fail = (m) => {
  throw new PackagingError(m);
};

export function assertStable(version) {
  if (typeof version !== "string" || !STABLE.test(version)) {
    fail(`version "${version}" is not a stable MAJOR.MINOR.PATCH (pre-releases such as -rc.N are never packaged; write 3.8.0, not v3.8.0)`);
  }
}

/** SHA256SUMS text → Map(file name → lowercase hex). Every non-blank line must be valid. */
export function parseSums(text) {
  if (typeof text !== "string") fail("SHA256SUMS is not text");
  const map = new Map();
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  lines.forEach((line, i) => {
    if (line.trim() === "") return;
    const m = SUM_LINE.exec(line);
    if (!m) fail(`SHA256SUMS line ${i + 1} is not "<64 hex>  <file name>"`);
    const name = m[2];
    if (/[\u0000-\u001f\u007f/\\]/.test(name) || name === "." || name === "..") fail(`SHA256SUMS line ${i + 1}: unsafe file name`);
    if (map.has(name)) fail(`SHA256SUMS lists "${name}" twice`);
    map.set(name, m[1].toLowerCase());
  });
  if (map.size === 0) fail("SHA256SUMS has no entries");
  return map;
}

function render(template, version, sums, label) {
  const out = template.replaceAll("@VERSION@", version).replace(TOKEN, (_, key) => {
    const namer = FILES[key];
    if (!namer) fail(`${label}: unknown checksum key "${key}"`);
    const name = namer(version);
    const sum = sums.get(name);
    if (!sum) fail(`${label}: "${name}" is not listed in SHA256SUMS`);
    return sum;
  });
  const left = LEFTOVER.exec(out);
  if (left) fail(`${label}: unfilled placeholder ${left[0]}`);
  return out;
}

/** Pure: returns Map(relative output path → file content). Throws PackagingError, never a partial result. */
export function generate({ version, sumsText, targets = DEFAULT_TARGETS, packagingDir = PKG }) {
  assertStable(version);
  const sums = parseSums(sumsText);
  if (!Array.isArray(targets) || targets.length === 0) fail("no targets selected");
  const files = new Map();
  for (const t of targets) {
    if (!Object.hasOwn(TARGETS, t)) fail(`unknown target "${t}" (known: ${Object.keys(TARGETS).join(", ")})`);
    for (const [src, dst] of TARGETS[t]) {
      const file = path.join(packagingDir, ...src.split("/"));
      let tpl;
      try {
        tpl = fs.readFileSync(file, "utf8");
      } catch {
        fail(`template missing: packaging/${src}`);
      }
      if (tpl.includes("\r")) fail(`template has CRLF line endings: packaging/${src}`);
      files.set(dst.replaceAll("@VERSION@", version), render(tpl, version, sums, `packaging/${src}`));
    }
  }
  return files;
}

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!["--version", "--sums", "--out", "--targets"].includes(k) || argv[i + 1] === undefined) fail(`bad argument "${k}"`);
    a[k.slice(2)] = argv[i + 1];
  }
  for (const k of ["version", "sums", "out"]) if (!a[k]) fail(`missing --${k}`);
  return a;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const targets = args.targets ? args.targets.split(",").map((s) => s.trim()) : DEFAULT_TARGETS;
  const out = path.resolve(args.out);
  const rel = path.relative(PKG, out);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) fail("--out must not be inside packaging/ (it would overwrite the templates)");
  let sumsText;
  try {
    sumsText = fs.readFileSync(args.sums, "utf8");
  } catch {
    fail(`cannot read ${args.sums}`);
  }
  const files = generate({ version: args.version, sumsText, targets });
  for (const [p, content] of files) {
    const dest = path.join(out, ...p.split("/"));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, { encoding: "utf8" });
    console.log(`wrote ${path.relative(process.cwd(), dest) || dest}`);
  }
  if (targets.includes("winget")) {
    console.error("warning: winget manifests are BLOCKED until code signing (M5); do not submit them while the Windows installer is unsigned.");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    if (!(e instanceof PackagingError)) throw e;
    console.error(`gen-packaging: ${e.message}`);
    process.exit(1);
  }
}
