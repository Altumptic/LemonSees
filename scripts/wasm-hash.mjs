// Prints the SHA-256 of the Rust core (WebAssembly) in `sha256sum` format, so the line can be pasted into release notes
// and compared with `sha256sum -c`. Usage: node scripts/wasm-hash.mjs [path-to.wasm] [--raw]
// --raw prints only the hex digest. Exit code 1 if the file is missing. Reads one file; writes nothing.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_WASM = join(root, "server", "core", "lemonsees_core.wasm");

export function wasmSha256(file = DEFAULT_WASM) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const raw = args.includes("--raw");
  const file = resolve(args.find((a) => !a.startsWith("--")) ?? DEFAULT_WASM);
  let hex;
  try {
    hex = wasmSha256(file);
  } catch (e) {
    console.error(`[wasm-hash] cannot read ${file}: ${e.code ?? e.message}`);
    process.exit(1);
  }
  console.log(raw ? hex : `${hex}  ${relative(root, file).split("\\").join("/")}`);
}
