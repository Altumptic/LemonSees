// Comparison lab: Glinko against the tools people use for the same jobs on one Linux server.
//
//   GLINKO_LAB=1 node bench/compare/lab.mjs            (needs Docker; builds two images from ubuntu:24.04)
//
// One target container gets a known set of problems: three attackers with exact numbers of failed SSH logins (one of them then
// logs in), three file changes plus one change of time stamp only, and eight hardening mistakes. Each tool is run the way its
// documentation says and scored against that ground truth:
//   - logins:     Glinko (over SSH, nothing installed)  vs  fail2ban-regex with the stock sshd filter (installed on the host)
//   - files:      Glinko FIM (over SSH)                 vs  AIDE with a config limited to the same paths (installed on the host)
//   - hardening:  Glinko posture checks (over SSH)      vs  Lynis `audit system` (installed on the host)
// It also measures what each tool costs the monitored host: packages and disk it needs, CPU time inside the target's cgroup
// during one run, and the files it leaves behind. Results go to bench/compare/results/<date>.json and .md.
//
// The attackers only attack the lab's own container on a private Docker network.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ssh2 from "ssh2";

if (process.env.GLINKO_LAB !== "1") {
  console.error("Set GLINKO_LAB=1 to run the comparison lab (it builds Docker images and makes failed SSH logins against its own container).");
  process.exit(2);
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "glinko-lab-"));
const NET = "glinko-lab";
const SUBNET = "172.30.77";
const TARGET_IP = `${SUBNET}.10`;
const T = "glinko-lab-target";
const PORT = 5398;
const BASE = `http://127.0.0.1:${PORT}`;
const PASS = `Lab-${crypto.randomBytes(9).toString("hex")}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 256e6, stdio: ["pipe", "pipe", "pipe"], ...opts });
const docker = (...a) => sh("docker", a).trim();
const inside = (script) => sh("docker", ["exec", T, "sh", "-c", script]).trim();
const insideOk = (script) => {
  try {
    return { code: 0, out: inside(script) };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout ?? ""}${e.stderr ?? ""}`.trim() };
  }
};
const now = () => performance.now();

/* ---------------- ground truth ---------------- */
const ATTACKERS = [
  { ip: `${SUBNET}.11`, user: "deploy", fails: 12, thenLogin: false, label: "password guessing on one account" },
  { ip: `${SUBNET}.12`, users: ["admin", "test", "oracle", "ubnt", "pi"], fails: 5, thenLogin: false, label: "five accounts that do not exist" },
  { ip: `${SUBNET}.13`, user: "deploy", fails: 6, thenLogin: true, label: "six failures, then the right password" },
];
const FIM = [
  { id: "F1", path: "/etc/ssh/sshd_config", change: "content changed", script: "printf '\\n# lab change\\n' >> /etc/ssh/sshd_config", expect: true },
  { id: "F2", path: "/root/.ssh/authorized_keys", change: "a key appended", script: "echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIKqsTHVhkTzOGlsKCMZpKKBeDz8RHgJWkeUnpEDKLLX lab-intruder' >> /root/.ssh/authorized_keys", expect: true },
  { id: "F3", path: "/etc/sudoers.d/90-lab", change: "new file", script: "echo 'deploy ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/90-lab && chmod 440 /etc/sudoers.d/90-lab", expect: true },
  { id: "F4", path: "/etc/hosts", change: "time stamp only (content unchanged)", script: "touch -d '2020-01-01 00:00' /etc/hosts", expect: false },
];
const HARDENING = [
  { id: "H1", what: "X11Forwarding yes", glinko: ["ssh-x11"], lynis: /X11Forwarding/i },
  { id: "H2", what: "MaxAuthTries 10", glinko: ["ssh-maxauth"], lynis: /MaxAuthTries/i },
  { id: "H3", what: "PermitUserEnvironment yes", glinko: ["ssh-userenv"], lynis: /PermitUserEnvironment/i },
  { id: "H4", what: "weak MAC hmac-md5 offered", glinko: ["ssh-crypto"], lynis: /hmac-md5|\bMACs?\b/i },
  { id: "H5", what: "second UID 0 account (toor)", glinko: ["uid0"], lynis: /AUTH-9204|UID 0|toor/i },
  { id: "H6", what: "/etc/shadow mode 644", glinko: ["file-perms"], lynis: /shadow/i },
  { id: "H7", what: "world-writable file in /etc", glinko: ["ww-etc", "ww-files"], lynis: /world.?writable|FILE-7524|\/etc\/lab-ww/i },
  { id: "H8", what: "PasswordAuthentication yes", glinko: ["ssh-pass"], lynis: /PasswordAuthentication/i },
];

/* ---------------- images ---------------- */
const keys = ssh2.utils.generateKeyPairSync("ed25519", { comment: "glinko-lab" });
fs.writeFileSync(path.join(tmp, "key"), keys.private, { mode: 0o600 });
fs.writeFileSync(path.join(tmp, "authorized_keys"), `${keys.public}\n`);
fs.writeFileSync(
  path.join(tmp, "sshd_config"),
  `PermitRootLogin prohibit-password
PasswordAuthentication yes
KbdInteractiveAuthentication no
UsePAM yes
X11Forwarding yes
MaxAuthTries 10
PermitUserEnvironment yes
MACs +hmac-md5
MaxStartups 100:30:200
Subsystem sftp /usr/lib/openssh/sftp-server
`,
);
fs.writeFileSync(
  path.join(tmp, "aide-lab.conf"),
  `database_in=file:/var/lib/aide/lab.db
database_out=file:/var/lib/aide/lab.db.new
database_new=file:/var/lib/aide/lab.db.new
gzip_dbout=no
/etc/ssh/sshd_config$ R+sha256
/root/.ssh R+sha256
/etc/sudoers.d R+sha256
/etc/hosts$ R+sha256
/etc/passwd$ R+sha256
/etc/shadow$ R+sha256
`,
);
fs.writeFileSync(
  path.join(tmp, "Dockerfile.target"),
  `FROM ubuntu:24.04
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends openssh-server rsyslog iproute2 procps sudo lynis aide fail2ban >/dev/null && rm -rf /var/lib/apt/lists/*
RUN useradd -m -s /bin/bash deploy && mkdir -p /run/sshd /root/.ssh /var/lib/aide && chmod 700 /root/.ssh && ssh-keygen -A
COPY authorized_keys /root/.ssh/authorized_keys
COPY sshd_config /etc/ssh/sshd_config
COPY aide-lab.conf /etc/aide/lab.conf
RUN chmod 600 /root/.ssh/authorized_keys && sed -i '/imklog/d' /etc/rsyslog.conf \\
 && useradd -o -u 0 -g 0 -M -d /root -s /bin/bash toor \\
 && chmod 644 /etc/shadow && touch /etc/lab-ww && chmod 666 /etc/lab-ww
CMD ["/bin/sh","-c","rsyslogd; exec /usr/sbin/sshd -D"]
`,
);
fs.writeFileSync(
  path.join(tmp, "danted.conf"),
  `logoutput: stderr
internal: 0.0.0.0 port = 1080
external: eth0
socksmethod: none
clientmethod: none
user.privileged: root
user.unprivileged: nobody
client pass { from: 0.0.0.0/0 to: 0.0.0.0/0 }
socks pass { from: 0.0.0.0/0 to: 0.0.0.0/0 }
`,
);
fs.writeFileSync(path.join(tmp, "Dockerfile.proxy"), "FROM ubuntu:24.04\nRUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends dante-server >/dev/null && rm -rf /var/lib/apt/lists/*\nCOPY danted.conf /etc/danted.conf\nCMD [\"/usr/sbin/danted\", \"-f\", \"/etc/danted.conf\"]\n");
fs.writeFileSync(path.join(tmp, "Dockerfile.attacker"), "FROM ubuntu:24.04\nRUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends openssh-client sshpass >/dev/null && rm -rf /var/lib/apt/lists/*\n");

const results = { date: new Date().toISOString(), glinkoCommit: "", target: "", tools: {}, logins: {}, fim: {}, hardening: {}, cost: {} };
try {
  results.glinkoCommit = sh("git", ["-C", ROOT, "rev-parse", "--short", "HEAD"]).trim();
} catch {
  /* not a git checkout */
}

console.log("building images (ubuntu:24.04)");
docker("build", "--network", "host", "-q", "-t", "glinko-lab-target", "-f", path.join(tmp, "Dockerfile.target"), tmp);
docker("build", "--network", "host", "-q", "-t", "glinko-lab-attacker", "-f", path.join(tmp, "Dockerfile.attacker"), tmp);
docker("build", "--network", "host", "-q", "-t", "glinko-lab-proxy", "-f", path.join(tmp, "Dockerfile.proxy"), tmp);
for (const old of ["glinko-lab-proxy"]) {
  try {
    docker("rm", "-f", old);
  } catch {
    /* not there */
  }
}
try {
  docker("rm", "-f", T);
} catch {
  /* not there */
}
try {
  docker("network", "rm", NET);
} catch {
  /* not there */
}
docker("network", "create", "--subnet", `${SUBNET}.0/24`, NET);
docker("run", "-d", "--name", T, "--hostname", "lab-target", "--network", NET, "--ip", TARGET_IP, "glinko-lab-target");
execFileSync("docker", ["exec", "-i", T, "chpasswd"], { input: `deploy:${PASS}\n` });

// CPU time of the whole container in microseconds: cgroup v2 (cpu.stat) or v1 (cpuacct.usage, nanoseconds)
const cpu = () => {
  const v = inside("cat /sys/fs/cgroup/cpu.stat 2>/dev/null || echo v1 $(cat /sys/fs/cgroup/cpuacct/cpuacct.usage)");
  const v2 = /usage_usec (\d+)/.exec(v);
  return v2 ? Number(v2[1]) : Number(/^v1 (\d+)/.exec(v)?.[1]) / 1000;
};
/** CPU time spent inside the target container while fn runs, and the files changed on its disk (logs and caches excluded). */
async function measure(label, fn) {
  inside("touch /tmp/.lab-mark && sleep 1");
  const c0 = cpu();
  const t0 = now();
  const value = await fn();
  const ms = Math.round(now() - t0);
  const cpuMs = Math.round((cpu() - c0) / 1000);
  const written = inside("find / -xdev -newer /tmp/.lab-mark -type f 2>/dev/null | grep -vE '^/(proc|sys|tmp/\\.lab-mark)' | grep -vE '^/var/log/(auth\\.log|syslog|wtmp|btmp|lastlog)$' | sort | head -n 40")
    .split("\n")
    .filter(Boolean);
  return { value, wallMs: ms, targetCpuMs: cpuMs, filesWritten: written, label };
}

const engine = spawn(process.execPath, [path.join(ROOT, "server/index.js")], {
  env: { ...process.env, SHOK_CONFIG_DIR: path.join(tmp, "config"), GLINKO_PORT: String(PORT), SHOK_NO_OPEN: "1", HOME: tmp },
  stdio: ["ignore", "ignore", "inherit"],
});
async function api(method, url, body, retried = false) {
  const t0 = now();
  let r;
  try {
    r = await fetch(BASE + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    // A kept-alive socket that the engine closed while idle fails within milliseconds, before the request reaches it: send once more
    if (!retried && e.cause?.code === "UND_ERR_SOCKET" && now() - t0 < 100) return api(method, url, body, true);
    throw e;
  }
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${j.error}`);
  return j;
}
const apiLogged = (method, url, body, t0 = now()) => api(method, url, body).catch((e) => {
  throw new Error(`${method} ${url} failed after ${Math.round(now() - t0)} ms (engine ${engine.exitCode === null ? "running" : `exited ${engine.exitCode}`}): ${e.cause?.message ?? e.message}`);
});
async function until(fn, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v || Date.now() > end) return v;
    await sleep(500);
  }
}
const attack = (a) => {
  const users = a.users ?? Array(a.fails).fill(a.user);
  const tries = users.map((u, i) => `sshpass -p wrong-${i} ssh -q -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o NumberOfPasswordPrompts=1 -o PreferredAuthentications=password -o PubkeyAuthentication=no ${u}@${TARGET_IP} true`);
  if (a.thenLogin) tries.push(`sshpass -p '${PASS}' ssh -q -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o PreferredAuthentications=password -o PubkeyAuthentication=no ${a.user}@${TARGET_IP} true && echo LOGGED-IN`);
  return sh("docker", ["run", "--rm", "--network", NET, "--ip", a.ip, "glinko-lab-attacker", "sh", "-c", tries.map((t) => `${t} || true`).join("; ")]);
};

try {
  await until(async () => inside("ss -tln | grep -q ':22 ' && echo up") === "up", 30000);
  results.target = `${inside(". /etc/os-release; echo $PRETTY_NAME")}, ${inside("ssh -V 2>&1")}`;
  results.tools = {
    glinko: JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version,
    lynis: inside("lynis --version"),
    aide: inside("aide --version 2>&1 | head -n 1"),
    fail2ban: inside("fail2ban-regex --version 2>&1 | head -n 1"),
  };
  console.log(results.target);
  await until(() => api("GET", "/api/info"), 30000);
  const { id } = await api("POST", "/api/hosts", { name: "lab-target", host: TARGET_IP, port: 22, user: "root", authType: "key", keyPath: path.join(tmp, "key"), interval: 120 });
  await until(async () => (await api("GET", "/api/state")).hosts.find((h) => h.id === id)?.metrics, 60000);

  // The default threshold for "success after failures" is 10; the lab's third attacker fails 6 times, so the lab sets 5
  await api("PUT", "/api/soc", { ...(await api("GET", "/api/soc")), suspectThreshold: 5 });

  /* ---- 1. logins ---- */
  for (const a of ATTACKERS) {
    const out = attack(a);
    a.loggedIn = out.includes("LOGGED-IN");
  }
  await sleep(2000);
  const g = await measure("glinko threats", async () => {
    let r;
    await until(async () => ((r = await api("POST", `/api/hosts/${id}/threats?geo=0`, {})).total >= 23), 30000);
    return r;
  });
  const glinkoByIp = Object.fromEntries((g.value.attackers ?? []).map((x) => [x.ip, x.count ?? x.attempts]));
  const f2b = await measure("fail2ban-regex", async () => insideOk("fail2ban-regex --print-all-matched /var/log/auth.log /etc/fail2ban/filter.d/sshd.conf").out);
  const f2bByIp = {};
  for (const m of f2b.value.matchAll(/from (\d+\.\d+\.\d+\.\d+)/g)) f2bByIp[m[1]] = (f2bByIp[m[1]] ?? 0) + 1;
  results.logins = {
    attackers: ATTACKERS.map((a) => ({
      ip: a.ip,
      label: a.label,
      truth: a.fails,
      loggedIn: a.loggedIn,
      glinko: glinkoByIp[a.ip] ?? 0,
      fail2banRegexMatches: f2bByIp[a.ip] ?? 0,
    })),
    glinkoSuspects: (g.value.suspects ?? []).map((s) => `${s.ip} ${s.user}`),
    glinkoSource: g.value.source,
    fail2banSuccessAfterFailures: "not reported (fail2ban counts failures to ban; it has no notion of a later success)",
    cost: { glinko: { wallMs: g.wallMs, targetCpuMs: g.targetCpuMs, filesWritten: g.filesWritten }, fail2banRegex: { wallMs: f2b.wallMs, targetCpuMs: f2b.targetCpuMs, filesWritten: f2b.filesWritten } },
  };

  /* ---- 2. file integrity ---- */
  const gBase = await measure("glinko fim baseline", () => api("POST", `/api/hosts/${id}/fim-baseline`, {}));
  const aBase = await measure("aide init", async () => insideOk("aide --config /etc/aide/lab.conf --init 2>&1 | tail -n 3; mv /var/lib/aide/lab.db.new /var/lib/aide/lab.db && echo initialised").out);
  await sleep(1100);
  for (const c of FIM) inside(c.script);
  const gScan = await measure("glinko fim", () => api("POST", `/api/hosts/${id}/fim`, {}));
  const aScan = await measure("aide check", async () => insideOk("aide --config /etc/aide/lab.conf --check 2>&1").out);
  // AIDE lists each entry as "<type and flags>: <path>" (summary) and again in the detail section; no pattern built from a path
  const aideLines = aScan.value.split("\n").map((l) => l.trim());
  const aideHit = (p) => aideLines.some((l) => l.endsWith(`: ${p}`) || l === `File: ${p}` || l.endsWith(` ${p}`));
  const gFile = (p) => gScan.value.files?.find((x) => x.path === p);
  results.fim = {
    changes: FIM.map((c) => ({ id: c.id, path: c.path, change: c.change, expected: c.expect, glinko: gFile(c.path)?.status ?? "not reported", aide: aideHit(c.path) ? "reported" : "not reported" })),
    aideInit: aBase.value.split("\n").slice(-3),
    aideOutput: aScan.value.split("\n").filter((l) => /^(Added|Removed|Changed) entries|^[fdl][ +\-.:!A-Za-z]{8,}: \//.test(l)).slice(0, 30),
    cost: {
      glinko: { baseline: { wallMs: gBase.wallMs, targetCpuMs: gBase.targetCpuMs, filesWritten: gBase.filesWritten }, scan: { wallMs: gScan.wallMs, targetCpuMs: gScan.targetCpuMs, filesWritten: gScan.filesWritten } },
      aide: { init: { wallMs: aBase.wallMs, targetCpuMs: aBase.targetCpuMs, filesWritten: aBase.filesWritten }, check: { wallMs: aScan.wallMs, targetCpuMs: aScan.targetCpuMs, filesWritten: aScan.filesWritten } },
    },
  };

  /* ---- 3. hardening ---- */
  const gPost = await measure("glinko posture", () => apiLogged("POST", `/api/hosts/${id}/security`, {}));
  const lyn = await measure("lynis", async () => insideOk("lynis audit system --quick --no-colors >/tmp/lynis.out 2>&1; cat /var/log/lynis-report.dat").out);
  const lynisLines = lyn.value.split("\n").filter((l) => /^(warning|suggestion)\[\]=/.test(l));
  const lynisDetails = lyn.value.split("\n").filter((l) => /^details\[\]=/.test(l));
  const glinkoIds = new Set((gPost.value.findings ?? []).map((f) => f.check));
  results.hardening = {
    issues: HARDENING.map((h) => {
      const hits = [...lynisLines, ...lynisDetails].filter((l) => h.lynis.test(l));
      return { id: h.id, what: h.what, glinko: h.glinko.some((c) => glinkoIds.has(c)) ? "found" : "missed", glinkoCheck: h.glinko.find((c) => glinkoIds.has(c)) ?? "", lynis: hits.length ? "found" : "missed", lynisEvidence: hits.slice(0, 2).map((l) => l.slice(0, 160)) };
    }),
    glinkoFindings: gPost.value.findings?.length ?? 0,
    glinkoScore: gPost.value.score,
    lynisWarnings: lynisLines.filter((l) => l.startsWith("warning")).length,
    lynisSuggestions: lynisLines.filter((l) => l.startsWith("suggestion")).length,
    lynisHardeningIndex: Number(/^hardening_index=(\d+)/m.exec(lyn.value)?.[1] ?? NaN),
    lynisTestsPerformed: Number(/^lynis_tests_done=(\d+)/m.exec(lyn.value)?.[1] ?? NaN),
    cost: { glinko: { wallMs: gPost.wallMs, targetCpuMs: gPost.targetCpuMs, filesWritten: gPost.filesWritten }, lynis: { wallMs: lyn.wallMs, targetCpuMs: lyn.targetCpuMs, filesWritten: lyn.filesWritten } },
  };
  fs.writeFileSync(path.join(tmp, "lynis-report.dat"), lyn.value);

  /* ---- 4. background cost of Glinko's metric poll ---- */
  await api("PUT", `/api/hosts/${id}`, { name: "lab-target", host: TARGET_IP, port: 22, user: "root", authType: "key", keyPath: path.join(tmp, "key"), interval: 5 });
  await sleep(8000);
  const bg = await measure("glinko poll 60 s", () => sleep(60000));
  results.cost.glinkoPollPerMinute = { intervalSeconds: 5, targetCpuMs: bg.targetCpuMs, filesWritten: bg.filesWritten };
} finally {
  engine.kill();
}

/* ---- 5. operator anonymity: the server must see only the proxy, and nothing may go direct when the proxy is down ---- */
{
  const PROXY_IP = `${SUBNET}.20`;
  const ENGINE_IP = `${SUBNET}.1`; // the Docker gateway: what the target sees when the engine connects directly
  docker("run", "-d", "--name", "glinko-lab-proxy", "--network", NET, "--ip", PROXY_IP, "glinko-lab-proxy");
  const port2 = PORT + 1;
  const anon = spawn(process.execPath, [path.join(ROOT, "server/index.js")], {
    // GLINKO_SOCKS5 is the documented Tor setting: it routes SSH and HTTP through the proxy and locks the kill switch on
    env: { ...process.env, SHOK_CONFIG_DIR: path.join(tmp, "config-anon"), GLINKO_PORT: String(port2), SHOK_NO_OPEN: "1", HOME: tmp, GLINKO_SOCKS5: `${PROXY_IP}:1080` },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const api2 = async (method, url, body) => {
    const r = await fetch(`http://127.0.0.1:${port2}${url}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${j.error}`);
    return j;
  };
  const accepted = () => {
    const by = {};
    for (const m of inside("grep 'Accepted publickey for root' /var/log/auth.log || true").matchAll(/from (\d+\.\d+\.\d+\.\d+)/g)) by[m[1]] = (by[m[1]] ?? 0) + 1;
    return by;
  };
  try {
    await until(() => api2("GET", "/api/info"), 30000);
    const before = accepted();
    const { id: aid } = await api2("POST", "/api/hosts", { name: "via-proxy", host: TARGET_IP, port: 22, user: "root", authType: "key", keyPath: path.join(tmp, "key"), interval: 120 });
    const online = await until(async () => (await api2("GET", "/api/state")).hosts.find((h) => h.id === aid)?.metrics, 60000);
    const posture = await api2("POST", `/api/hosts/${aid}/security`, {}).then((r) => r.findings?.length ?? 0, (e) => e.message);
    await sleep(1500);
    const mid = accepted();
    const net = await api2("GET", "/api/network").catch(() => null);
    docker("stop", "-t", "1", "glinko-lab-proxy");
    await sleep(1000);
    const killed = await api2("POST", `/api/hosts/${aid}/security`, {}).then(() => "scan succeeded (unexpected)", (e) => e.message);
    // reconnect attempts after the proxy went away must not reach the server directly either
    await sleep(8000);
    const after = accepted();
    const delta = (a, b, ip) => (b[ip] ?? 0) - (a[ip] ?? 0);
    results.anonymity = {
      route: `GLINKO_SOCKS5=${PROXY_IP}:1080 (Dante SOCKS5 server on the lab network)`,
      connected: !!online,
      postureFindingsThroughProxy: posture,
      loginsSeenByServer: { fromProxy: delta(before, mid, PROXY_IP), fromEngineDirect: delta(before, mid, ENGINE_IP) },
      killSwitchLocked: net ? { killSwitch: net.killSwitch, locked: net.locked ?? null } : "not read",
      proxyDown: { scan: killed, newLoginsFromEngineDirect: delta(mid, after, ENGINE_IP), newLoginsFromProxy: delta(mid, after, PROXY_IP) },
    };
  } finally {
    anon.kill();
    try {
      docker("rm", "-f", "glinko-lab-proxy");
    } catch {
      /* gone */
    }
  }
}

/* ---- 6. what each tool must install on the host ---- */
function installCost(pkgs) {
  const out = sh("docker", ["run", "--rm", "--network", "host", "ubuntu:24.04", "sh", "-c", `apt-get update -qq >/dev/null && b=$(dpkg-query -W | wc -l) && d=$(du -sxk / 2>/dev/null | cut -f1) && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends ${pkgs} >/dev/null 2>&1; a=$(dpkg-query -W | wc -l); e=$(du -sxk / 2>/dev/null | cut -f1); echo "$((a-b)) $((e-d))"`]).trim();
  const [n, kb] = out.split(" ").map(Number);
  return { packages: n, diskMiB: Math.round((kb / 1024) * 10) / 10 };
}
results.cost.install = {
  glinko: { packages: 0, diskMiB: 0, note: "uses the sshd that is already there" },
  lynis: installCost("lynis"),
  aide: installCost("aide"),
  fail2ban: installCost("fail2ban"),
};

docker("rm", "-f", T);
docker("network", "rm", NET);
const outDir = path.join(ROOT, "bench/compare/results");
fs.mkdirSync(outDir, { recursive: true });
const day = results.date.slice(0, 10);
fs.writeFileSync(path.join(outDir, `${day}.json`), JSON.stringify(results, null, 2) + "\n");
// The kernel build, host ids and MAC address describe the machine that ran the lab, not the target: redacted
const redact = (t) => t.replace(/^((?:os_kernel_version(?:_full)?|linux_kernel_release|linux_kernel_version|hostid2?|network_mac_address\[\])=).*$/gm, "$1[redacted]");
fs.writeFileSync(path.join(outDir, `${day}-lynis-report.dat`), redact(fs.readFileSync(path.join(tmp, "lynis-report.dat"), "utf8")));
console.log(JSON.stringify(results, null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
