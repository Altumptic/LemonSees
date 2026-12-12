// Strata 1.1: one version number across tag, package, lockfile and changelog; the build fails if they differ.
// Usage: node scripts/check-version.mjs [vX.Y.Z]   (tag defaults to $GITHUB_REF_NAME when it starts with "v")
import fs from "node:fs";
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const v = JSON.parse(read("package.json")).version;
const lock = JSON.parse(read("package-lock.json"));
const log = /^## v(\S+)/m.exec(read("CHANGELOG.md"))?.[1];
const ref = process.argv[2] ?? (process.env.GITHUB_REF_NAME?.startsWith("v") ? process.env.GITHUB_REF_NAME : null);
const seen = { "package.json": v, "package-lock.json": lock.version, "package-lock root": lock.packages?.[""]?.version, "CHANGELOG top": log, ...(ref ? { tag: ref.slice(1) } : {}) };
const bad = Object.entries(seen).filter(([, x]) => x !== v);
if (bad.length) {
  console.error(`Version mismatch (package.json = ${v}): ${bad.map(([k, x]) => `${k} = ${x}`).join(", ")}`);
  process.exit(1);
}
console.log(`Version ${v}: consistent across ${Object.keys(seen).join(", ")}`);
