// Версія збірки (PSB versioning §1.4–1.5): одна правда для `--version`, `/api/info` і екрана «Про програму».
//
// Номер — з package.json (CI перевіряє, що він дорівнює тегу). Коміт — з `server/build-info.json`, який пише CI перед
// пакуванням (`scripts/build-info.mjs`); у робочій копії без нього — з git, інакше "unknown". Модуль імпортується
// ПЕРШИМ у server/index.js: `--version` друкує відповідь і виходить ще до того, як двигун щось відкриє чи створить.
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const root = new URL("../", import.meta.url);

function readJson(rel) {
  try {
    return JSON.parse(fs.readFileSync(new URL(rel, root), "utf8"));
  } catch {
    return null;
  }
}

function gitCommit() {
  try {
    return execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd: root, timeout: 2000, stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

const pkg = readJson("package.json");
const built = readJson("server/build-info.json");
const SHA_RE = /^[0-9a-f]{7,40}$/;

export const BUILD = Object.freeze({
  version: typeof pkg?.version === "string" ? pkg.version : "dev",
  commit: SHA_RE.test(built?.commit ?? "") ? built.commit.slice(0, 12) : (gitCommit() ?? "unknown"),
  builtAt: typeof built?.builtAt === "string" ? built.builtAt : null,
  channel: /-(alpha|beta|rc)\.\d+$/.test(pkg?.version ?? "") ? pkg.version.match(/-(alpha|beta|rc)\./)[1] : "stable",
});

export const versionLine = () => `LemonSees ${BUILD.version} (commit ${BUILD.commit}${BUILD.builtAt ? `, built ${BUILD.builtAt}` : ""}, channel ${BUILD.channel})`;

if (process.argv.includes("--version") || process.argv.includes("-v")) {
  process.stdout.write(versionLine() + "\n");
  process.exit(0);
}
