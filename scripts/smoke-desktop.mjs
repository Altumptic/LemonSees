// Starts an INSTALLED desktop build the way a user does and checks that it really works: the window draws, the engine and
// the Rust core run, the page has no errors, and data survives a restart. Used by .github/workflows/installers.yml.
//
//   node scripts/smoke-desktop.mjs <label> <version> <data folder> <program> [arguments...]
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [label, version, data, program, ...args] = process.argv.slice(2);
const DEBUG = 9333;
const BASE = "http://127.0.0.1:5199";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
function check(name, ok, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${name}${detail === "" ? "" : `  ${detail}`}`);
}
async function until(fn, ms) {
  const end = Date.now() + ms;
  do {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(300);
  } while (Date.now() < end);
  return null;
}
const json = async (url, opt) => (await fetch(url, opt)).json();

async function session(run) {
  const t = Date.now();
  const p = spawn(program, [...args, `--remote-debugging-port=${DEBUG}`], { stdio: ["ignore", "inherit", "inherit"] });
  let exit = null;
  p.on("exit", (c, s) => (exit = `${c ?? s}`));
  p.on("error", (e) => (exit = e.message));
  const info = await until(() => json(`${BASE}/api/info`), 90000);
  check("starts", !!info, info ? `engine answers after ${Date.now() - t} ms` : `exit: ${exit}`);
  if (!info) {
    p.kill();
    return;
  }
  const page = await until(async () => (await json(`http://127.0.0.1:${DEBUG}/json/list`)).find((x) => x.type === "page" && x.url.startsWith(BASE)), 30000);
  check("window opens", !!page, page?.title);
  if (page) {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
    let n = 0;
    const waiting = new Map();
    const errors = [];
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      const done = waiting.get(m.id);
      if (typeof done === "function") return done(m.result ?? m);
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (m.method === "Log.entryAdded" && m.params.entry.level === "error") errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ""}`);
    };
    const cdp = (method, params = {}) => new Promise((res) => (waiting.set(++n, res), ws.send(JSON.stringify({ id: n, method, params }))));
    const evaluate = async (expression) => (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
    await cdp("Runtime.enable");
    await cdp("Log.enable");
    await run({ info, evaluate, cdp });
    check("no errors in the page", errors.length === 0, errors.slice(0, 5).join(" | "));
    ws.close();
  }
  // Закриваємо так, як це робить система: вікно, потім процес
  const v = await json(`http://127.0.0.1:${DEBUG}/json/version`).catch(() => null);
  if (v) {
    const b = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise((r) => ((b.onopen = r), (b.onerror = r)));
    b.send(JSON.stringify({ id: 1, method: "Browser.close" }));
  }
  const gone = await until(async () => !(await fetch(`${BASE}/api/info`).then(() => true, () => false)), 20000);
  check("closing the window stops the engine", !!gone);
  if (!gone) p.kill();
  await until(async () => exit !== null, 10000);
}

await session(async ({ info, evaluate, cdp }) => {
  check("version", info.version === version, `${info.version}, commit ${info.commit}`);
  check("Rust core", info.core?.backend === "wasm", JSON.stringify(info.core));
  check("the interface draws", !!(await until(() => evaluate("(document.querySelector('h1')?.innerText.length > 1) && document.body.innerText.length > 200"), 20000)), await evaluate("document.querySelector('h1')?.innerText"));
  await json(`${BASE}/api/monitors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "smoke-canary", url: `${BASE}/api/info` }) });
  check("data is saved", JSON.stringify(await json(`${BASE}/api/monitors`)).includes("smoke-canary"));
  const shot = await cdp("Page.captureScreenshot", { format: "png" });
  if (shot.data) {
    fs.mkdirSync("smoke", { recursive: true });
    fs.writeFileSync(path.join("smoke", `${label}.png`), Buffer.from(shot.data, "base64"));
  }
});
await session(async () => {
  check("data survives a restart", JSON.stringify(await json(`${BASE}/api/monitors`)).includes("smoke-canary"));
});

const files = fs.existsSync(data) ? fs.readdirSync(data) : [];
check("data folder is where the documentation says", files.length > 0, `${data}: ${files.join(", ")}`);
const readable = files.filter((f) => fs.statSync(path.join(data, f)).isFile() && fs.readFileSync(path.join(data, f), "utf8").includes("smoke-canary"));
check("data on disk is encrypted", readable.length === 0, readable.join(", "));
console.log(`     key storage: ${files.includes("vault.key.os") ? "operating system" : files.includes(".vault.key") ? "file next to the data" : "none found"}`);
console.log(failed ? `\n${label}: ${failed} check(s) FAILED` : `\n${label}: all checks passed`);
process.exit(failed ? 1 : 0);
