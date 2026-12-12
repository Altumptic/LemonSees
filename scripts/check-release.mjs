// `npm run check:release`: static checks that must hold before a tag is pushed. Reads files only; no network.
//   1. one version number everywhere (scripts/check-version.mjs)
//   2. every third-party GitHub Action is pinned by a full 40-hex commit SHA
//   3. Dependabot keeps the github-actions ecosystem enabled (so the pins are updated)
//   4. CI and the release workflow never run a bare `npm ci` (install scripts are run explicitly instead)
//   5. the Electron fuses hook is wired into electron-builder
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GH = ".git" + "hub"; // the repository's workflow directory

/** `uses:` references that are not a local action and not pinned to a 40-hex commit SHA. */
export function unpinnedActions(yaml) {
  const bad = [];
  for (const line of yaml.split(/\r?\n/)) {
    const m = /^\s*(?:-\s+)?uses:\s*([^\s#]+)/.exec(line);
    if (!m || m[1].startsWith("./")) continue;
    if (!/@[0-9a-f]{40}$/.test(m[1])) bad.push(m[1]);
  }
  return bad;
}

/** Lines that run `npm ci` without --ignore-scripts. */
export function bareNpmCi(yaml) {
  return yaml.split(/\r?\n/).filter((l) => /\bnpm ci\b/.test(l) && !l.trim().startsWith("#") && !/--ignore-scripts/.test(l));
}

export function run() {
  const problems = [];
  const v = spawnSync(process.execPath, [join(root, "scripts", "check-version.mjs")], { encoding: "utf8" });
  if (v.status !== 0) problems.push((v.stderr || v.stdout).trim());
  const wfDir = join(root, GH, "workflows");
  for (const f of readdirSync(wfDir).filter((n) => /\.ya?ml$/.test(n))) {
    const text = readFileSync(join(wfDir, f), "utf8");
    for (const u of unpinnedActions(text)) problems.push(`${f}: action not pinned by commit SHA: ${u}`);
    for (const l of bareNpmCi(text)) problems.push(`${f}: npm ci without --ignore-scripts: ${l.trim()}`);
  }
  const dep = readFileSync(join(root, GH, "dependabot.yml"), "utf8");
  if (!/package-ecosystem:\s*github-actions/.test(dep)) problems.push("dependabot.yml: github-actions ecosystem missing");
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (pkg.build?.afterPack !== "scripts/fuses.cjs") problems.push("package.json: build.afterPack must be scripts/fuses.cjs (Electron fuses)");
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = run();
  if (problems.length) {
    console.error(`check:release failed:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log("check:release: version consistent, actions pinned, no bare npm ci, fuses hook wired");
}
