// End-to-end validation: the real engine, a real sshd, real failed logins. Nothing is mocked.
//
// For a throw-away machine only (CI): it makes failed logins and a suspicious one on purpose. It refuses to run elsewhere.
// The workflow prepares sshd and two accounts, then passes:
//   LS_SSH_USER, LS_SSH_KEY        an administrator that logs in with a key (the monitoring account)
//   LS_TEST_USER, LS_TEST_PASS     an ordinary account with a password
//
// Exit code 1 if any check fails.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import nodeOs from "node:os";
import path from "node:path";
import ssh2 from "ssh2";
import WebSocket from "ws";

if (process.env.CI !== "true") {
  console.error("This script makes failed logins on purpose and runs only on a throw-away CI machine.");
  process.exit(2);
}
const { LS_SSH_USER: user, LS_SSH_KEY: keyPath, LS_TEST_USER: testUser, LS_TEST_PASS: testPass } = process.env;
const PORT = 5391;
const BASE = `http://127.0.0.1:${PORT}`;
const windows = process.platform === "win32";
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(nodeOs.tmpdir(), "ls-ssh-")));
const dir = path.join(tmp, "config");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
function check(name, ok, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : `  ${detail}`}`);
}
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
  } catch (e) {
    check(name, false, String(e?.stack || e).split("\n").slice(0, 3).join(" | "));
  }
  console.log(`     (${name}: ${Date.now() - t} ms)`);
}
async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${j.error}`);
  return j;
}
/** Чекає на умову, а не на час: повертає перше істинне значення або останнє отримане. */
async function until(fn, ms) {
  const end = Date.now() + ms;
  let v;
  do {
    v = await fn().catch(() => null);
    if (v) return v;
    await sleep(500);
  } while (Date.now() < end);
  return v;
}
/** Справжня спроба входу паролем. */
const login = (username, password) =>
  new Promise((resolve) => {
    const c = new ssh2.Client();
    c.on("ready", () => (c.end(), resolve("accepted")));
    c.on("error", (e) => resolve(e.level === "client-authentication" ? "refused" : `error: ${e.message}`));
    c.connect({ host: "127.0.0.1", port: 22, username, password, readyTimeout: 30000 });
  });

const engine = spawn(process.execPath, ["server/index.js"], {
  env: { ...process.env, SHOK_CONFIG_DIR: dir, LEMONSEES_PORT: String(PORT), SHOK_NO_OPEN: "1", LS_TEST_PASS: "" },
  stdio: ["ignore", "inherit", "inherit"],
});
let crashed = null;
engine.on("exit", (code, signal) => (crashed = `${code ?? signal}`));

const hostState = async (id) => (await api("GET", "/api/state")).hosts.find((h) => h.id === id);
const addHost = (h) => api("POST", "/api/hosts", { host: "127.0.0.1", port: 22, interval: 5, ...h });

await step("engine", async () => {
  const info = await until(() => api("GET", "/api/info"), 30000);
  check("engine is running with the Rust core", info?.core?.backend === "wasm", JSON.stringify(info?.core));
});

const watched = path.join(tmp, "watched.txt").replaceAll("\\", "/");
fs.writeFileSync(watched, "one");
let id;

await step("connection and metrics over SSH", async () => {
  await api("PUT", "/api/soc", { ...(await api("GET", "/api/soc")), suspectThreshold: 5, sweepMinutes: 1, autoIncidents: true, fimPaths: [watched] });
  id = (await addHost({ name: "admin", user, authType: "key", keyPath })).id;
  const s = await until(async () => {
    const h = await hostState(id);
    return h.metrics && h;
  }, 120000);
  const h = s || (await hostState(id));
  check("host is online", h.status === "online", `${h.status} ${h.error}`);
  const m = h.metrics;
  check("host name", m?.hostname?.split(".")[0].toLowerCase() === nodeOs.hostname().split(".")[0].toLowerCase(), m?.hostname);
  check("total memory", Math.abs(m?.memTotalMb - nodeOs.totalmem() / 1048576) < (nodeOs.totalmem() / 1048576) * 0.03, `${m?.memTotalMb} MB`);
  check("uptime", Math.abs(m?.uptimeSec - nodeOs.uptime()) < 180, `${m?.uptimeSec} s`);
  check("server key is pinned on first use", /\S{20,}/.test((await api("GET", "/api/hosts")).find((x) => x.id === id)?.hostKey || ""));
});

await step("every scan answers over SSH", async () => {
  const t0 = Date.now();
  const log = await api("POST", `/api/hosts/${id}/threats?geo=0`, {}).catch((e) => e.message);
  check("login log answers within a minute", typeof log !== "string" && Date.now() - t0 < 60000, `${typeof log === "string" ? log : log.total + " failed"}, ${Date.now() - t0} ms`);
  // Дві команди водночас, багато разів: на Windows одна з них зрідка чекала на ввід до таймауту
  const times = [];
  for (let i = 0; i < (windows ? 12 : 2); i++) {
    const t = Date.now();
    await api("POST", `/api/hosts/${id}/security`, {});
    times.push(Date.now() - t);
  }
  check("parallel commands never stall", Math.max(...times) < 60000, `${times.join(", ")} ms`);
  for (const what of ["security", "vulns", "processes", "persistence", "connections", "compliance"]) {
    const t = Date.now();
    const r = await api("POST", `/api/hosts/${id}/${what}?geo=0`, {});
    check(`scan: ${what}`, !!r && !r.error && Object.keys(r).length > 0, `${JSON.stringify(r).length} bytes, ${Date.now() - t} ms`);
  }
  const ports = JSON.stringify((await api("POST", `/api/hosts/${id}/connections?geo=0`, {})).listening);
  check("the SSH port is listed as open", /\b22\b/.test(ports));
});

await step("file integrity over SSH", async () => {
  await api("POST", `/api/hosts/${id}/fim-baseline`, {});
  check("no change without a change", (await api("POST", `/api/hosts/${id}/fim`, {})).changed === 0);
  fs.writeFileSync(watched, "two");
  const r = await api("POST", `/api/hosts/${id}/fim`, {});
  const f = r.files.find((x) => x.path === watched);
  check("a changed file is reported, and only it", r.changed === 1 && f?.status === "modified", `${r.changed} changed`);
  check("its hash is right", f?.sha256 === crypto.createHash("sha256").update("two").digest("hex"));
});

await step("a real attack: failed logins, then a successful one", async () => {
  const threats = () => api("POST", `/api/hosts/${id}/threats?geo=0`, {});
  const before = await threats();
  check("the login log is readable for an administrator", before.source !== "denied", before.source);
  const N = 6;
  for (let i = 0; i < N; i++) {
    const r = await login("ls-no-such-user", `wrong-${i}`);
    if (r !== "refused") check(`failed login ${i + 1} was refused`, false, r);
  }
  let r;
  await until(async () => ((r = await threats()).total - before.total >= N), 60000);
  check("failed logins are counted exactly", r.total - before.total === N, `made ${N}, counted ${r.total - before.total}`);
  if (r.total - before.total !== N) {
    // Що система насправді записала: без цього причину видно лише здогадом
    const [f, args] = windows
      ? ["powershell", ["-NoProfile", "-Command", "Get-WinEvent -LogName OpenSSH/Operational -MaxEvents 40 | % { $_.Id,$_.LevelDisplayName,$_.Message -join ' ' }; Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 3 | % { ($_.Properties | % { $_.Value }) -join '|' }"]]
      : process.platform === "darwin"
        ? ["sudo", ["log", "show", "--style", "syslog", "--info", "--debug", "--last", "5m", "--predicate", 'process BEGINSWITH "sshd" OR (process == "opendirectoryd" AND eventMessage CONTAINS "ls-no-such-user") OR eventMessage CONTAINS "Failed password" OR eventMessage CONTAINS "Invalid user"']]
        : ["sudo", ["journalctl", "-n", "60", "--no-pager"]];
    const d = spawnSync(f, args, { encoding: "utf8", maxBuffer: 64e6 });
    console.log("--- system log\n" + (d.stdout + d.stderr).split("\n").slice(-120).join("\n") + "\n---");
  }
  const a = r.attackers.find((x) => x.ip === "127.0.0.1");
  check("attacker address and name", !!a && r.users.some((u) => u.user === "ls-no-such-user"), JSON.stringify(r.users));

  check("the test account logs in", (await login(testUser, testPass)) === "accepted");
  const hit = await until(async () => (await threats()).suspects.find((s) => s.ip === "127.0.0.1" && s.user.toLowerCase().endsWith(testUser.toLowerCase())), 60000);
  check("the login after the failures is marked suspicious", !!hit, JSON.stringify(hit));
  const mine = async () => (await api("GET", "/api/incidents")).filter((x) => /вхід|login/i.test(x.title));
  await until(async () => (await mine()).length > 0, 150000);
  const inc = await mine();
  check("exactly one incident was opened by the scheduled sweep", inc.length === 1, inc.map((x) => `${x.severity}: ${x.title}`).join("; "));
});

// На macOS типова оболонка — zsh; у Linux CI створює ще й облікові записи з fish і csh
for (const account of [testUser, ...(process.env.LS_SHELL_USERS || "").split(" ").filter(Boolean)]) await step(`an account without rights: ${account}`, async () => {
  const h = await addHost({ name: "ordinary", user: account, authType: "password", password: testPass });
  await until(async () => (await hostState(h.id)).metrics, 120000);
  const s = await hostState(h.id);
  check("metrics work without administrator rights", !!s.metrics && s.status === "online", `${s.status} ${s.error}`);
  const r = await api("POST", `/api/hosts/${h.id}/threats?geo=0`, {});
  check("an unreadable login log is reported as unreadable, not as quiet", r.source === "denied" || r.total > 0, `${r.source}, ${r.total}`);
  check("memory, disk and uptime are real, not zero", s.metrics?.memTotalMb > 500 && s.metrics?.diskTotalKb > 1e6 && s.metrics?.uptimeSec > 10, JSON.stringify(s.metrics)?.slice(0, 500));
  for (const what of ["security", "processes", "persistence"]) {
    const r2 = await api("POST", `/api/hosts/${h.id}/${what}?geo=0`, {}).catch((e) => e.message);
    const honest = typeof r2 === "string" ? /адміністратор/.test(r2) : what !== "processes" || r2.total >= 1;
    if (what === "security") check("open ports are seen without rights, or unknown", r2.portsKnown === false || r2.ports.some((p) => p.port === 22), `${r2.ports?.length} ports`);
    check(`${what}: data or a clear reason, never an empty list`, honest, typeof r2 === "string" ? r2 : `${JSON.stringify(r2).length} bytes`);
  }
  await api("DELETE", `/api/hosts/${h.id}`);
});

await step("terminal", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/term?host=${id}`);
  let out = "";
  ws.on("message", (d) => (out += d.toString()));
  await new Promise((res, rej) => (ws.on("open", res), ws.on("error", rej)));
  await until(async () => out.length > 0, 20000);
  // Відповідь відрізняється від набраного, тож відлуння вводу не зарахується
  ws.send(Buffer.concat([Buffer.from([1]), Buffer.from(windows ? "set /a 41000+1\r\n" : "echo $((41000+1))\n")]));
  check("a command typed in the terminal runs on the host", !!(await until(async () => out.includes("41001"), 20000)), JSON.stringify(out.slice(-200)));
  ws.close();
});

await step("a replaced server key is refused", async () => {
  // ssh2 now and then writes an ed25519 key that it cannot read back (seen once on CI): make another one
  const key = () => {
    for (let i = 0; i < 20; i++) {
      const k = ssh2.utils.generateKeyPairSync("ed25519").private;
      if (!(ssh2.utils.parseKey(k) instanceof Error)) return k;
    }
    throw new Error("ssh2 could not make a readable key");
  };
  let offered = 0;
  const serve = (port) =>
    new Promise((resolve) => {
      const clients = new Set();
      const s = new ssh2.Server({ hostKeys: [key()] }, (c) => {
        clients.add(c);
        c.on("error", () => {});
        c.on("authentication", (ctx) => (offered++, ctx.method === "password" ? ctx.accept() : ctx.reject(["password"])));
        c.on("ready", () => c.on("session", (accept) => accept().on("exec", (ok) => (ok().exit(0)))));
      });
      s.stop = () => new Promise((r) => (s.close(r), clients.forEach((c) => c.end())));
      s.listen(port, "127.0.0.1", () => resolve(s));
    });
  const first = await serve(0);
  const { port } = first.address();
  const h = await addHost({ name: "impostor", port, user: "x", authType: "password", password: "canary" });
  await until(async () => (await api("GET", "/api/hosts")).find((x) => x.id === h.id)?.hostKey, 20000);
  await first.stop();
  offered = 0;
  const second = await serve(port);
  const s = await until(async () => {
    const x = await hostState(h.id);
    return /MITM/.test(x.error) && x;
  }, 60000);
  check("the connection is blocked with a clear reason", !!s, s?.error);
  check("no password was offered to the impostor", offered === 0, `${offered} attempts`);
  await api("DELETE", `/api/hosts/${h.id}`);
  await second.stop();
});

await step("data on disk", async () => {
  const audit = await api("GET", "/api/audit/verify");
  check("audit log chain is intact", audit.ok === true, JSON.stringify(audit));
  const leaks = fs
    .readdirSync(dir, { recursive: true })
    .filter((f) => fs.statSync(path.join(dir, f)).isFile())
    .filter((f) => {
      const t = fs.readFileSync(path.join(dir, f), "utf8");
      return t.includes(testPass) || t.includes("canary") || t.includes("127.0.0.1");
    });
  check("no password or address is readable in the data folder", leaks.length === 0, leaks.join(", "));
});

check("the engine never stopped", crashed === null, crashed ?? "");
engine.kill();
await until(async () => crashed !== null, 5000);
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
