// Пише server/build-info.json (коміт і час збірки) перед пакуванням. Викликається в CI; локально не потрібен
// (без файлу двигун бере коміт із git). Коміт — з GITHUB_SHA, інакше з git; некоректне значення не записується.
import fs from "node:fs";
import { execFileSync } from "node:child_process";

let commit = process.env.GITHUB_SHA || "";
if (!/^[0-9a-f]{40}$/.test(commit)) {
  try {
    commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    commit = "";
  }
}
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error("build-info: no commit hash available");
  process.exit(1);
}
// Відтворюваність: час збірки — час коміту, а не годинник машини
let builtAt;
try {
  builtAt = execFileSync("git", ["show", "-s", "--format=%cI", commit], { encoding: "utf8" }).trim();
} catch {
  builtAt = new Date().toISOString();
}
fs.writeFileSync(new URL("../server/build-info.json", import.meta.url), JSON.stringify({ commit, builtAt }, null, 2) + "\n");
console.log(`build-info: ${commit.slice(0, 12)} ${builtAt}`);
