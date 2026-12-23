// GLINKO_* — основні змінні середовища, LEMONSEES_* — старі імена (працюють і далі); GLINKO_* має пріоритет.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { envVar, setEnvVar } from "../server/env.js";
import { parseEnvProxy } from "../server/netproxy.js";
import { loadTls } from "../server/tls.js";
import { healthUrl } from "../server/cli.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const NAMES = ["TOKEN", "MASTER_KEY", "VAULT_KEY", "ALLOWED_HOSTS", "HOST", "PORT", "SOCKS5", "SECURE_COOKIE", "TLS", "TLS_CERT", "TLS_KEY", "CORE", "URL", "ONION_CLIENTS"];

test("envVar: each variable is read under the new and under the old name", () => {
  for (const n of NAMES) {
    assert.equal(envVar(n, { [`GLINKO_${n}`]: "new" }), "new", n);
    assert.equal(envVar(n, { [`LEMONSEES_${n}`]: "old" }), "old", n);
    assert.equal(envVar(n, {}), undefined, n);
  }
});

test("envVar: GLINKO_* wins when both are set", () => {
  assert.equal(envVar("PORT", { GLINKO_PORT: "1", LEMONSEES_PORT: "2" }), "1");
});

test("envVar: an empty value counts as unset, so an empty GLINKO_X does not hide LEMONSEES_X", () => {
  assert.equal(envVar("TOKEN", { GLINKO_TOKEN: "", LEMONSEES_TOKEN: "old" }), "old");
  assert.equal(envVar("TOKEN", { GLINKO_TOKEN: "", LEMONSEES_TOKEN: "" }), undefined);
  assert.equal(envVar("TOKEN", { GLINKO_TOKEN: "new", LEMONSEES_TOKEN: "" }), "new");
  assert.equal(envVar("TOKEN", { LEMONSEES_TOKEN: "" }) || "", "");
});

test("envVar: other prefixes (SHOK_*) are not touched", () => {
  assert.equal(envVar("PORT", { SHOK_PORT: "9" }), undefined);
});

test("setEnvVar writes the new name and drops the old one so they cannot disagree", () => {
  const env = { LEMONSEES_VAULT_KEY: "old" };
  setEnvVar("VAULT_KEY", "new", env);
  assert.equal(envVar("VAULT_KEY", env), "new");
  assert.equal(env.LEMONSEES_VAULT_KEY, undefined);
});

test("SOCKS5: new name, old name, precedence, error text names both", () => {
  assert.equal(parseEnvProxy({ GLINKO_SOCKS5: "tor:9050" }).host, "tor");
  assert.equal(parseEnvProxy({ LEMONSEES_SOCKS5: "tor:9050" }).port, 9050);
  assert.equal(parseEnvProxy({ GLINKO_SOCKS5: "a:1", LEMONSEES_SOCKS5: "b:2" }).host, "a");
  assert.equal(parseEnvProxy({ GLINKO_SOCKS5: "  " }), null);
  assert.equal(parseEnvProxy({}), null);
  assert.throws(() => parseEnvProxy({ GLINKO_SOCKS5: "junk" }), /GLINKO_SOCKS5.*LEMONSEES_SOCKS5/);
});

test("health URL: ports and TLS under both prefixes", () => {
  assert.equal(healthUrl({ GLINKO_PORT: "8443", GLINKO_TLS: "self" }), "https://127.0.0.1:8443");
  assert.equal(healthUrl({ LEMONSEES_PORT: "8443" }), "http://127.0.0.1:8443");
  assert.equal(healthUrl({ GLINKO_PORT: "7000", LEMONSEES_PORT: "8000" }), "http://127.0.0.1:7000");
  assert.equal(healthUrl({ GLINKO_TLS_CERT: "/c", GLINKO_TLS_KEY: "/k" }), "https://127.0.0.1:5199");
  assert.throws(() => healthUrl({ GLINKO_PORT: "0" }), /GLINKO_PORT/);
});

test("TLS: GLINKO_TLS=self works like LEMONSEES_TLS=self", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-env-tls-"));
  const r = await loadTls(dir, { GLINKO_TLS: "self" });
  assert.ok(r && r.cert && r.key);
  assert.equal(await loadTls(dir, {}), null);
});

/* ---------------- the engine itself ---------------- */

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });

// Other test files start engines of their own on ports picked the same way, so a picked port
// can be taken again before this engine binds it; it then dies and the other engine answers.
// So an engine counts as started only once it prints its own address; if it exits first, the
// port was taken and it is started again on a new one.
async function withEngine(makeEnv, fn) {
  const base = { ...process.env, SHOK_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "ls-env-cfg-")), SHOK_NO_OPEN: "1", NODE_TEST_CONTEXT: undefined };
  for (const k of Object.keys(base)) if (/^(GLINKO|LEMONSEES)_/.test(k)) delete base[k];
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = await freePort();
    const child = spawn(process.execPath, ["server/index.js", "--no-open"], { cwd: ROOT, env: { ...base, ...makeEnv(port) }, stdio: ["ignore", "pipe", "ignore"] });
    const started = await new Promise((res) => {
      let out = "";
      child.stdout.on("data", (b) => { out += b; if (out.includes(`:${port}`)) res(true); });
      child.once("exit", () => res(false));
    });
    if (!started) continue;
    try {
      return await fn(port);
    } finally {
      child.kill();
    }
  }
  throw new Error("engine did not start on a free port in 5 attempts");
}
async function waitUp(port) {
  for (let i = 0; i < 200; i++) {
    const ok = await fetch(`http://127.0.0.1:${port}/api/info`).then((r) => r.status > 0, () => false);
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}
const login = (port, token) => fetch(`http://127.0.0.1:${port}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) }).then((r) => r.status);

for (const prefix of ["GLINKO", "LEMONSEES"]) {
  test(`engine honours ${prefix}_PORT, ${prefix}_HOST and ${prefix}_TOKEN`, async () => {
    await withEngine((port) => ({ [`${prefix}_PORT`]: String(port), [`${prefix}_HOST`]: "127.0.0.1", [`${prefix}_TOKEN`]: "tok-" + prefix }), async (port) => {
      assert.ok(await waitUp(port), "engine started on the configured port");
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/info`).then((r) => r.json())).auth, true);
      assert.equal(await login(port, "tok-" + prefix), 200);
      assert.equal(await login(port, "wrong"), 401);
    });
  });
}

test("engine: when both are set, GLINKO_PORT and GLINKO_TOKEN win", async () => {
  const other = await freePort();
  await withEngine((port) => ({ GLINKO_PORT: String(port), LEMONSEES_PORT: String(other), GLINKO_TOKEN: "new-token", LEMONSEES_TOKEN: "old-token" }), async (port) => {
    assert.ok(await waitUp(port));
    assert.equal(await login(port, "new-token"), 200);
    assert.equal(await login(port, "old-token"), 401);
  });
});

test("engine: a malformed GLINKO_SOCKS5 stops the engine (fail closed), naming the variable", async () => {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, ["server/index.js", "--no-open"], { cwd: ROOT, encoding: "utf8", timeout: 30000, env: { ...process.env, GLINKO_PORT: "0", GLINKO_SOCKS5: "junk", SHOK_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "ls-env-s5-")), SHOK_NO_OPEN: "1", NODE_TEST_CONTEXT: undefined } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /GLINKO_SOCKS5/);
});

test("no source file reads LEMONSEES_* / GLINKO_* straight from process.env (everything goes through envVar)", () => {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!["node_modules", "dist"].includes(e.name)) walk(p); } else if (/\.(js|mjs)$/.test(e.name)) files.push(p); } };
  walk(path.join(ROOT, "server")); walk(path.join(ROOT, "electron"));
  for (const f of files.filter((x) => !x.endsWith("env.js"))) {
    const src = fs.readFileSync(f, "utf8");
    assert.ok(!/\benv\.(LEMONSEES|GLINKO)_[A-Z_]+/.test(src), `${path.relative(ROOT, f)} reads a prefixed variable directly`);
  }
});
