// The real engine through the real Tor network, with a firewall that counts every packet the engine tries to send past Tor.
//
// For a throw-away Linux CI machine only: it needs passwordless sudo, changes the firewall and stops the Tor service.
// scripts/ci-sshd.sh prepares sshd and the account (LS_SSH_USER, LS_SSH_KEY); this script makes an onion service for that sshd.
// The engine runs in its own group. The firewall lets that group reach this machine only, except the DNS port, and counts the rest.
//
// Exit code 1 if any check fails.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import nodeOs from "node:os";
import path from "node:path";

if (process.env.CI !== "true" || process.platform !== "linux") {
  console.error("This script changes the firewall and the Tor service and runs only on a throw-away Linux CI machine.");
  process.exit(2);
}
const PORT = 5392;
const BASE = `http://127.0.0.1:${PORT}`;
const GROUP = "glinko-leak";
const dir = path.join(fs.mkdtempSync(path.join(nodeOs.tmpdir(), "ls-tor-")), "config");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sudo = (...args) => execFileSync("sudo", args, { encoding: "utf8" });

let failed = 0;
function check(name, ok, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : `  ${detail}`}`);
}
async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${j.error}`);
  return j;
}
async function until(fn, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v || Date.now() > end) return v;
    await sleep(1000);
  }
}

/* ---------- firewall: loopback without DNS is allowed for the engine's group, everything else is refused and counted ---------- */
sudo("groupadd", "-f", GROUP);
for (const t of ["iptables", "ip6tables"]) {
  const rule = (...r) => sudo(t, "-A", "OUTPUT", "-m", "owner", "--gid-owner", GROUP, ...r);
  for (const p of ["udp", "tcp"]) rule("-p", p, "--dport", "53", "-j", "REJECT");
  rule("-o", "lo", "-j", "ACCEPT");
  rule("-j", "REJECT");
}
const refused = () =>
  ["iptables", "ip6tables"].flatMap((t) => sudo(t, "-L", "OUTPUT", "-v", "-n", "-x").split("\n")).filter((l) => /REJECT/.test(l) && /owner GID match/.test(l)).reduce((a, l) => a + Number(l.trim().split(/\s+/)[0]), 0);
const zero = () => ["iptables", "ip6tables"].forEach((t) => sudo(t, "-Z", "OUTPUT"));
/** node у групі, за якою стежить фаєрвол; змінні передаються явно, бо sudo-rs не підтримує --preserve-env */
const inGroup = (args, { env = {}, ...options }) =>
  spawn("sudo", ["setpriv", `--reuid=${process.getuid()}`, `--regid=${GROUP}`, "--init-groups", "env", ...Object.entries({ HOME: process.env.HOME, PATH: process.env.PATH, ...env }).map(([k, v]) => `${k}=${v}`), process.execPath, ...args], options);

// The control: without it a zero below would prove nothing
await new Promise((r) => inGroup(["-e", 'const n=require("net");n.connect(443,"1.1.1.1").on("error",()=>{});require("dns").resolve("example.com",()=>{});setTimeout(()=>process.exit(),2000)'], { stdio: "inherit" }).on("exit", r));
check("control: the firewall sees a direct connection and a DNS query", refused() >= 2, `${refused()} packets`);
zero();

/* ---------- the analyst's Tor, and a second one with an onion service for the local sshd ---------- */
// Two processes, as in life: the analyst's Tor stops below, the server's does not. With one process for both, a restarted Tor can
// fetch the outdated descriptor of its own service, and then it does not ask the same directory again for 15 minutes.
const tor = (what) => sudo("systemctl", what, "tor@default");
tor("restart");
const own = fs.mkdtempSync(path.join(nodeOs.tmpdir(), "ls-onion-"));
const onionLog = path.join(own, "log");
fs.writeFileSync(path.join(own, "torrc"), `DataDirectory ${own}/data\nSocksPort 0\nHiddenServiceDir ${own}/hs\nHiddenServicePort 22 127.0.0.1:22\nLog [rend]info [general]notice file ${onionLog}\n`);
const service = spawn("tor", ["-f", path.join(own, "torrc"), "--defaults-torrc", "/dev/null"], { stdio: "ignore" });
const onion = await until(async () => fs.readFileSync(path.join(own, "hs", "hostname"), "utf8").trim(), 60000);
check("Tor made an onion address", /^[a-z2-7]{56}\.onion$/.test(onion || ""));
const booted = await until(async () => /Bootstrapped 100%/.test(sudo("journalctl", "-u", "tor@default", "--no-pager", "-n", "200")), 180000);
check("Tor is connected to its network", !!booted);
const uploads = () => fs.readFileSync(onionLog, "utf8").match(/hidden service descriptor: finished with status 200/g)?.length || 0;
await until(async () => uploads() >= 6, 180000);
check("the onion address is published", uploads() >= 6, `${uploads()} directories`);

let engine;
function start() {
  engine = inGroup(["server/index.js", "--no-open"], { env: { SHOK_CONFIG_DIR: dir, GLINKO_PORT: String(PORT), SHOK_NO_OPEN: "1" }, stdio: ["ignore", "inherit", "inherit"] });
}
async function stop() {
  const gone = new Promise((r) => engine.on("exit", r));
  sudo("pkill", "-G", GROUP);
  await gone;
}
const state = async (id) => (await api("GET", "/api/state")).hosts.find((h) => h.id === id);

try {
  start();
  if (!(await until(() => api("GET", "/api/info"), 30000))) throw new Error("the engine did not start");
  const addHost = (h) => api("POST", "/api/hosts", { port: 22, user: process.env.LS_SSH_USER, authType: "key", keyPath: process.env.LS_SSH_KEY, interval: 5, ...h });

  // "Only through a proxy" before any proxy is set
  const net = await api("PUT", "/api/network", { ...(await api("GET", "/api/network")), requireProxy: true });
  // Приманки: пряме підключення до адреси або локальний DNS-запит імені одразу потрапили б у лічильник
  const byAddress = await addHost({ name: "by-address", host: "203.0.113.5" });
  await addHost({ name: "by-name", host: "leak-canary.example.com" });
  await until(async () => (await state(byAddress.id)).status === "error", 20000);
  check("no proxy yet: nothing leaves", refused() === 0 && (await state(byAddress.id)).status === "error", `${refused()} packets, ${(await state(byAddress.id)).error}`);

  await api("PUT", "/api/network", { ...net, proxy: { type: "socks5", host: "127.0.0.1", port: 9050 } });
  const t0 = Date.now();
  const { id } = await addHost({ name: "onion", host: onion });
  const online = () => until(async () => { const h = await state(id); return h.status === "online" && h.metrics && h; }, 240000);
  let h = await online();
  check("a server is monitored through the real Tor network", !!h, h ? `first metrics after ${Date.now() - t0} ms` : JSON.stringify(await state(id)).slice(0, 300));
  const scan = await api("POST", `/api/hosts/${id}/threats?geo=0`, {}).catch((e) => ({ error: e.message }));
  check("a scan answers through Tor", !scan.error, scan.error || "");
  check("nothing left past Tor", refused() === 0, `${refused()} packets`);

  const direct = (await (await fetch("https://api.ipify.org?format=json")).json()).ip;
  const seen = await until(() => api("POST", "/api/network/test"), 120000);
  check("other services see a different address", !!seen && seen.viaProxy && seen.ip !== direct);

  await stop();
  start();
  h = await online();
  check("after a restart the server is back, through Tor", !!h);
  check("the restart sent nothing past Tor", refused() === 0, `${refused()} packets`);

  tor("stop");
  const lost = await until(async () => (await state(id)).status !== "online", 120000);
  await sleep(15000); // кілька спроб перепідключення
  check("Tor stops: the server is lost, not reached directly", !!lost && refused() === 0, `${refused()} packets, ${(await state(id)).error}`);
  tor("start");
  h = await online();
  check("Tor is back: the server is back without a restart", !!h, h ? "" : JSON.stringify(await state(id)).slice(0, 300));
  check("in total nothing left past Tor", refused() === 0, `${refused()} packets`);
} catch (e) {
  check("the run finished", false, e.stack);
} finally {
  await stop().catch(() => {});
  service.kill();
}
process.exit(failed ? 1 : 0);
