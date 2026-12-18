// Runs the REAL collectors against a real system and compares their answers with independent sources. No SSH and no mocks:
// the same scripts that LemonSees sends over SSH are handed to the local shell.
//
//   node scripts/validate-host.mjs                     this computer
//   node scripts/validate-host.mjs --docker <name>     a running container (its own /proc, files and tools)
//
// Exit code 1 if any check fails. CI runs it on Windows, macOS, FreeBSD, OpenBSD and several Linux distributions.
import { spawn, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import nodeOs from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(nodeOs.tmpdir(), "ls-validate-"));
process.env.SHOK_CONFIG_DIR = path.join(tmp, "config");
const at = process.argv.indexOf("--docker");
const container = at > 0 ? process.argv[at + 1] : "";
const windows = process.platform === "win32" && !container;

const load = (f) => import(new URL(`../server/${f}`, import.meta.url));
const { detectOs, OS_LABEL, posixCommand } = await load("platform.js");
const { Poller } = await load("collector.js");
const { collectFacts } = await load("facts.js");
const { runChecks } = await load("checks.js");
const { collectProcesses, collectPersistence } = await load("edr.js");
const { collectConnections, listeningPorts, runTool } = await load("netops.js");
const { collectThreats, countRecentFailed } = await load("threats.js");
const { scanFim, diffFim } = await load("fim.js");
const { collectHost } = await load("hygiene.js");
const { tailLog } = await load("logs.js");
const { ruleCount } = await load("extensions.js");
const { detectDatabases } = await load("db.js");

const conn = {
  ready: true,
  os: undefined,
  async exec(raw, { timeout = 60000, stdin = "" } = {}) {
    const command = this.os && this.os !== "windows" ? posixCommand(raw) : raw; // так само, як у ssh.js
    const [file, args] = container ? ["docker", ["exec", "-i", container, "sh", "-c", command]] : windows ? ["cmd.exe", ["/d", "/c", command]] : ["sh", ["-c", command]];
    return new Promise((resolve, reject) => {
      const p = spawn(file, args, { windowsVerbatimArguments: windows });
      const out = [];
      let stderr = "";
      const t = setTimeout(() => {
        p.kill("SIGKILL");
        reject(new Error(`timeout after ${timeout} ms`));
      }, timeout);
      p.on("error", reject);
      p.stdout.on("data", (d) => out.push(d));
      p.stderr.on("data", (d) => (stderr += d));
      p.on("close", (code) => {
        clearTimeout(t);
        resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr, truncated: false });
      });
      p.stdin.on("error", () => {});
      p.stdin.end(stdin);
    });
  },
};
/** Незалежний еталон для контейнера: інша команда, ніж у збирачах. */
const inside = (cmd) => execFileSync("docker", ["exec", container, "sh", "-c", cmd], { encoding: "utf8" }).trim();

let failed = 0;
const results = [];
function check(name, ok, detail = "") {
  if (!ok) failed++;
  results.push(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `  ${detail}` : ""}`);
}
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
  } catch (e) {
    check(name, false, String(e?.stack || e).split("\n").slice(0, 3).join(" | "));
  }
  results.push(`     (${name}: ${Date.now() - t} ms)`);
}
const near = (a, b, pct) => Math.abs(a - b) <= Math.max(1, (b * pct) / 100);

const os = await detectOs(conn);
conn.os = os;
results.push(`# ${OS_LABEL[os]}${container ? ` in container ${container}` : ""}`);
if (!container) check("operating system", os === { win32: "windows" }[process.platform] || os === process.platform, `${os} / ${process.platform}`);

await step("metrics", async () => {
  const p = new Poller(conn, { id: "x", interval: 5 }, () => {});
  await p.tick();
  check("metrics collected", p.state.status === "online", p.state.error);
  const m = p.state.metrics;
  const total = container ? +inside("grep MemTotal /proc/meminfo").match(/\d+/)[0] * 1024 : nodeOs.totalmem();
  check("total memory", near(m.memTotalMb, total / 1048576, 3), `${m.memTotalMb} MB, expected ${Math.round(total / 1048576)}`);
  check("used memory is plausible", m.memUsedMb > 0 && m.memUsedMb <= m.memTotalMb, `${m.memUsedMb} MB`);
  const cores = container ? +inside("grep -c ^processor /proc/cpuinfo") : nodeOs.cpus().length;
  check("processor count", m.cores === cores || cores === 0, `${m.cores}, expected ${cores}`);
  check("cpu load in range", Number.isFinite(m.cpu) && m.cpu >= 0 && m.cpu <= 100, `${m.cpu}%`);
  const host = container ? inside("cat /etc/hostname") : nodeOs.hostname();
  check("host name", m.hostname.split(".")[0].toLowerCase() === host.split(".")[0].toLowerCase(), `${m.hostname} / ${host}`);
  check("system name and kernel", !!m.osName && m.kernel !== "-", `${m.osName}, ${m.kernel}`);
  const up = container ? parseFloat(inside("cat /proc/uptime")) : nodeOs.uptime();
  check("uptime", Math.abs(m.uptimeSec - up) < 180, `${m.uptimeSec} s, expected ${Math.round(up)}`);
  check("disks found", m.disks.length > 0 && m.disks.every((d) => d.pct >= 0 && d.pct <= 100 && d.totalKb > 0), m.disks.map((d) => `${d.mount} ${d.pct}%`).slice(0, 5).join(", "));
  if (!container) {
    const s = fs.statfsSync(windows ? `${process.env.SystemDrive}\\` : "/");
    check("root disk size", near(m.diskTotalKb, (s.blocks * s.bsize) / 1024, 6), `${m.diskTotalKb} KB, expected ${Math.round((s.blocks * s.bsize) / 1024)}`);
  }
});

const servers = [];
const listen = (host) => new Promise((resolve, reject) => {
  const s = net.createServer((c) => c.on("error", () => {}));
  s.once("error", reject);
  s.listen(0, host, () => {
    servers.push(s);
    resolve(s.address().port);
  });
});
const pub = container ? 0 : await listen("0.0.0.0");
const loop = container ? 0 : await listen("127.0.0.1");

await step("facts and checks", async () => {
  const f = await collectFacts(conn);
  check("facts: system", f.os === os && !!f.pretty, f.pretty);
  if (!container) {
    const find = (port) => (f.ports ?? []).filter((p) => p.port === port && p.proto === "tcp");
    check("an open port on all interfaces is seen as public", find(pub).some((p) => p.public), JSON.stringify(find(pub)));
    check("a loopback port is seen as not public", find(loop).length > 0 && find(loop).every((p) => !p.public), JSON.stringify(find(loop)));
  }
  const r = runChecks(f);
  const n = (s) => r.filter((x) => x.status === s).length;
  check("no check crashed", !r.some((x) => x.evidence === "check failed to run"), r.filter((x) => x.evidence === "check failed to run").map((x) => x.id).join(", "));
  // У голому контейнері немає ні sshd, ні systemd, ні фаєрвола: «невідомо» там правильна відповідь, тож поріг нижчий
  check(container ? "checks answer where the container has data" : "at least half of the checks have an answer", n("ok") + n("bad") >= r.length / (container ? 4 : 2), `${n("ok")} ok, ${n("bad")} bad, ${n("unknown")} unknown`);
  results.push(...r.map((x) => `       ${x.status.padEnd(7)} ${x.id.padEnd(16)} ${x.evidence}`));
});

await step("processes", async () => {
  const r = await collectProcesses(conn);
  check("processes listed", r.total >= (container ? 1 : 5), `${r.total}`);
  check("process fields", r.processes.every((p) => p.pid > 0 && p.comm && p.cpu >= 0 && p.mem >= 0 && p.uptimeSec >= 0), JSON.stringify(r.processes[0]));
});

await step("persistence", async () => {
  const r = await collectPersistence(conn);
  check("autostart places listed", r.counts.enabled + r.counts.running + r.counts.cron + r.startup.length > 0 || !!container, JSON.stringify({ ...r.counts, startup: r.startup.length }));
});

await step("network", async () => {
  const r = await collectConnections(conn);
  if (container) return check("connections answered", Array.isArray(r.listening), `${r.listenCount} listening`);
  const ports = await listeningPorts(conn);
  check("listening ports", ports.includes(pub) && ports.includes(loop), `${pub}, ${loop} of ${ports.length}`);
  check("port tool: open", (await runTool(conn, "port", "127.0.0.1", loop)).output.startsWith("OPEN"));
  const dead = await listen("127.0.0.1");
  await new Promise((res) => servers.pop().close(res));
  check("port tool: closed", (await runTool(conn, "port", "127.0.0.1", dead)).output.startsWith("CLOSED"));
});

await step("file integrity", async () => {
  const ref = windows ? "C:/Windows/System32/drivers/etc/hosts" : "/etc/passwd";
  const extra = container ? "/tmp/ls-validate.txt" : path.join(fs.realpathSync(tmp), "watched.txt").replaceAll("\\", "/");
  const write = (text) => (container ? inside(`printf %s '${text}' > ${extra}`) : fs.writeFileSync(extra, text));
  write("one");
  const a = await scanFim(conn, [extra]);
  const sha = container ? inside(`sha256sum ${ref}`).split(" ")[0] : crypto.createHash("sha256").update(fs.readFileSync(ref)).digest("hex");
  check("file hash matches an independent one", a.find((f) => f.path === ref)?.sha256 === sha, ref);
  check("custom path is watched", a.find((f) => f.path === extra)?.sha256 === crypto.createHash("sha256").update("one").digest("hex"), extra);
  const hashes = a.filter((f) => !f.missing && f.sha256 !== "?" && f.size > 0).map((f) => `${f.sha256}`);
  check("no hash repeats for different files", new Set(hashes).size >= hashes.length - 2, `${hashes.length} files`);
  const baseline = { at: Date.now(), files: [...a] };
  check("an unchanged system shows no changes", diffFim(await scanFim(conn, [extra]), baseline).changed === 0);
  write("two");
  const d = diffFim(await scanFim(conn, [extra]), baseline);
  check("a changed file is reported, and only it", d.changed === 1 && d.files.find((f) => f.path === extra)?.status === "modified", `${d.changed}`);
});

await step("logins and logs", async () => {
  const r = await collectThreats(conn, false);
  check("login log: access state is known", ["ok", "denied", "partial"].includes(r.source), `${r.source}, ${r.total} failed, ${r.accepted.length} successful sources`);
  const n = await countRecentFailed(conn);
  check("no access to the log is not zero attacks", r.source !== "denied" || n === null || n > 0, String(n));
  const log = windows ? "eventlog:System" : os === "linux" && !container ? "journal" : os === "darwin" ? "journal" : "/var/log/messages";
  const t = await tailLog(conn, log, 50);
  check("log tail", typeof t.readable === "boolean" && (!t.readable || t.lines.length > 0 || !!container), `${log}: readable ${t.readable}, ${t.lines.length} lines`);
  const rule = { source: windows ? "eventlog" : "journal", path: windows ? "System" : "", pattern: ".", threshold: 1, windowMin: 1440, groupBy: "none" };
  const c = await ruleCount(conn, rule);
  check("custom rule", !!c && (c.count > 0 || !c.readable || !!container), JSON.stringify(c));
});

await step("SSH hygiene", async () => {
  const r = await collectHost(conn, { id: "x", name: "local" });
  check("hygiene scan is complete", !r.error && typeof r.sshd_source === "string", `${r.sshd_source}, ${r.keys?.length} keys, ${r.unreadable?.length} unreadable`);
});

await step("databases", async () => {
  const r = await detectDatabases(conn);
  check("database search", Array.isArray(r), `${r.length} found`);
});

for (const s of servers) s.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(results.join("\n"));
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
