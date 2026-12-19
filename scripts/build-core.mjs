// Збірка Rust-ядра у WebAssembly → server/core/lemonsees_core.wasm (+ .sha256).
// Потрібно: rustup toolchain з core/rust-toolchain.toml (target wasm32-unknown-unknown).
// Якщо шлях до репозиторію містить пробіли/кирилицю і лінкер (mingw) скаржиться — задайте ASCII-каталог: LS_CORE_TARGET_DIR=D:/rust/ls-target
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const coreDir = join(root, "core");
const target = process.env.LS_CORE_TARGET_DIR || process.env.CARGO_TARGET_DIR || join(coreDir, "target");
const optional = process.argv.includes("--optional");
const verify = process.argv.includes("--verify"); // друга збірка в іншій теці має дати той самий файл

/** Шляхи цієї машини не потрапляють у файл: інакше результат залежав би від того, де лежить репозиторій. */
const build = (cwd, targetDir) => {
  const cargoHome = process.env.CARGO_HOME || join(homedir(), ".cargo");
  const flags = [`--remap-path-prefix=${cwd}=/lemonsees/core`, `--remap-path-prefix=${cargoHome}=/cargo`];
  return spawnSync("cargo", ["build", "--release", "--locked", "--target", "wasm32-unknown-unknown", "-p", "lemonsees-wasm"], {
    cwd,
    stdio: "inherit",
    env: { ...process.env, CARGO_TARGET_DIR: targetDir, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") },
    shell: process.platform === "win32",
  });
};
const wasmIn = (targetDir) => join(targetDir, "wasm32-unknown-unknown", "release", "lemonsees_wasm.wasm");
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const r = build(coreDir, target);
if (r.status !== 0) {
  if (optional) {
    console.warn("[build-core] Rust недоступний або збірка не вдалась — сервер працюватиме без ядра (резервний шлях). Це не помилка.");
    process.exit(0);
  }
  process.exit(r.status ?? 1);
}
const out = wasmIn(target);
if (verify) {
  const other = mkdtempSync(join(tmpdir(), "ls-core-"));
  cpSync(coreDir, join(other, "src"), { recursive: true, filter: (p) => !/[\\/]core[\\/]target([\\/]|$)/.test(p) });
  const second = build(join(other, "src"), join(other, "target"));
  const [a, b] = [hash(out), second.status === 0 ? hash(wasmIn(join(other, "target"))) : "build failed"];
  rmSync(other, { recursive: true, force: true });
  if (a !== b) {
    console.error(`[build-core] NOT reproducible: ${a} and ${b}`);
    process.exit(1);
  }
  console.log("[build-core] two builds in different folders are identical");
}
const dest = join(root, "server", "core", "lemonsees_core.wasm");
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(out, dest);
const sha = hash(dest);
writeFileSync(dest + ".sha256", sha + "\n");
console.log(`[build-core] ${dest} (${(statSync(dest).size / 1024).toFixed(0)} KiB) sha256=${sha}`);
