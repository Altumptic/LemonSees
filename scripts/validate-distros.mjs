// The whole engine against a real sshd on one Linux distribution, over the network, with real failed logins.
//
//   node scripts/validate-distros.mjs debian:13
//
// For a throw-away CI machine with Docker: it starts a privileged container with systemd (Alpine: syslog) and attacks it. What LemonSees
// reports is compared with what the container's own log and tools say. Exit code 1 if any check fails.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import nodeOs from "node:os";
import path from "node:path";
import ssh2 from "ssh2";

const image = process.argv[2];
if (process.env.CI !== "true" || !/^[a-z0-9./:-]+$/.test(image ?? "")) {
  console.error("This script makes failed logins on purpose and runs only on a throw-away CI machine: validate-distros.mjs <image>");
  process.exit(2);
}
const PORT = 5392;
const BASE = `http://127.0.0.1:${PORT}`;
const PASS = `Ls-${crypto.randomBytes(12).toString("hex")}`;
const NAME = `ls-${image.replace(/[^a-z0-9]/g, "-")}`;
const tmp = fs.mkdtempSync(path.join(nodeOs.tmpdir(), "ls-distro-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", maxBuffer: 64e6, stdio: ["ignore", "pipe", "inherit"] });
const inside = (script) => docker("exec", NAME, "sh", "-c", script).trim();
let failed = 0;
const rows = [];
function check(name, ok, detail = "") {
  if (!ok) failed++;
  rows.push([ok, name, String(detail)]);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : `  ${detail}`}`);
}
async function until(fn, ms) {
  const end = Date.now() + ms;
  let v;
  do {
    v = await fn().catch(() => null);
    if (v) return v;
    await sleep(400);
  } while (Date.now() < end);
  return v;
}
async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${j.error}`);
  return j;
}

/* ---------- container ---------- */
const family = image.split(":")[0];
const INSTALL = {
  debian: "apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq systemd systemd-sysv openssh-server iproute2 procps >/dev/null",
  ubuntu: "apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq systemd systemd-sysv openssh-server iproute2 procps >/dev/null",
  rockylinux: "dnf install -y -q systemd openssh-server iproute procps-ng",
  fedora: "dnf install -y -q systemd openssh-server iproute procps-ng",
  archlinux: "pacman -Syu --noconfirm --quiet openssh iproute2 procps-ng",
  "opensuse/leap": "zypper -q -n install systemd systemd-sysvinit openssh-server iproute2 procps shadow",
  alpine: "apk add -q openssh-server busybox-openrc",
}[family];
const alpine = family === "alpine";
const keys = ssh2.utils.generateKeyPairSync("ed25519", { comment: "monitor@lemonsees" });
const ca = ssh2.utils.generateKeyPairSync("ed25519", { comment: "test-ca" });
const keyFile = path.join(tmp, "key");
fs.writeFileSync(keyFile, keys.private, { mode: 0o600 });
fs.writeFileSync(
  path.join(tmp, "Dockerfile"),
  `FROM ${image}
RUN ${INSTALL}
RUN mkdir -p /etc/ssh/keys /root/.ssh /run/sshd && chmod 700 /root/.ssh && ssh-keygen -A
COPY authorized_keys /root/.ssh/authorized_keys
COPY authorized_keys /etc/ssh/keys/deploy
COPY ca.pub /etc/ssh/ca.pub
COPY sshd_config /etc/ssh/sshd_config
RUN chmod 600 /root/.ssh/authorized_keys
RUN ${alpine ? "adduser -D -s /bin/sh deploy" : "useradd -m -s /bin/sh deploy"}
${alpine ? "" : "RUN systemctl enable sshd.service 2>/dev/null || systemctl enable ssh.service; systemctl disable ssh.socket 2>/dev/null; rm -f /run/nologin; true"}
# OpenSSH 9.8+ blocks an address after a few failures (good); the test needs the same address to get in afterwards
RUN $(command -v sshd || echo /usr/sbin/sshd) -T -C user=root,host=x,addr=192.0.2.1 | grep -qi '^persourcepenalties' && sed -i '1i PerSourcePenalties no' /etc/ssh/sshd_config || true
CMD ${alpine ? '["sh","-c","syslogd -O /var/log/messages; exec /usr/sbin/sshd -D"]' : '["/bin/sh","-c","exec $(command -v init || echo /usr/lib/systemd/systemd)"]'}
`,
);
fs.writeFileSync(path.join(tmp, "authorized_keys"), `${keys.public}\n`);
fs.writeFileSync(path.join(tmp, "ca.pub"), `${ca.public}\n`);
fs.writeFileSync(
  path.join(tmp, "sshd_config"),
  `PermitRootLogin prohibit-password
PasswordAuthentication no
${alpine ? "" : "UsePAM yes\n"}MaxStartups 50:30:100
TrustedUserCAKeys /etc/ssh/ca.pub
AuthorizedKeysFile /etc/ssh/keys/%u .ssh/authorized_keys
Match User deploy,no-such-user
  PasswordAuthentication yes
`,
);
console.log(`Building ${image}`);
docker("build", "-q", "-t", NAME, tmp);
docker("run", "-d", "--name", NAME, "--hostname", "ls-target", "--privileged", "--cgroupns=private", "--tmpfs", "/run", "--tmpfs", "/run/lock", NAME);
execFileSync("docker", ["exec", "-i", NAME, "chpasswd"], { input: `deploy:${PASS}\n`, stdio: ["pipe", "ignore", "inherit"] });
const ip = docker("inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}", NAME).trim();
const login = (username, auth) =>
  new Promise((resolve) => {
    const c = new ssh2.Client();
    c.on("ready", () => (c.end(), resolve("accepted")));
    c.on("error", (e) => resolve(e.level === "client-authentication" ? "refused" : `error: ${e.message}`));
    c.connect({ host: ip, username, readyTimeout: 20000, ...auth });
  });

const engine = spawn(process.execPath, ["server/index.js"], { env: { ...process.env, SHOK_CONFIG_DIR: path.join(tmp, "config"), LEMONSEES_PORT: String(PORT), SHOK_NO_OPEN: "1" }, stdio: ["ignore", "inherit", "inherit"] });
try {
  const up = await until(async () => (await login("root", { privateKey: keys.private })) === "accepted", 60000);
  check("sshd accepts the key", !!up);
  await until(() => api("GET", "/api/info"), 30000);
  const version = inside("ssh -V 2>&1 || /usr/sbin/sshd -V 2>&1 | head -1").split("\n")[0];
  const system = inside(". /etc/os-release; echo \"$PRETTY_NAME\"");
  console.log(`${system}, ${version}`);

  const t0 = Date.now();
  const { id } = await api("POST", "/api/hosts", { name: "target", host: ip, port: 22, user: "root", authType: "key", keyPath: keyFile, interval: 5 });
  const host = await until(async () => {
    const h = (await api("GET", "/api/state")).hosts.find((x) => x.id === id);
    return h.metrics && h;
  }, 60000);
  const first = Date.now() - t0;
  check("metrics arrive", host?.status === "online" && host.metrics.hostname === "ls-target", `${first} ms after adding the host`);

  // Журнал і LemonSees мають назвати однакові числа. Незалежний підрахунок — прямо в контейнері
  const counted = () =>
    Number(inside(`{ ${alpine ? "cat /var/log/messages" : "journalctl --no-pager -o cat"}; } | grep -cE 'Failed (password|none|publickey)? ?.*from ' || true`));
  const threats = () => api("POST", `/api/hosts/${id}/threats?geo=0`, {});
  const before = await threats();
  check("the login log is readable", before.source === "ok", before.source);
  const results = [];
  for (let i = 0; i < 4; i++) results.push(await login("no-such-user", { password: `wrong-${i}` }));
  for (let i = 0; i < 8; i++) results.push(await login("deploy", { password: `wrong-${i}` }));
  check("12 wrong passwords were refused", results.every((r) => r === "refused"), [...new Set(results)].join(", "));
  let r;
  await until(async () => ((r = await threats()).total - before.total >= 12), 30000);
  check("LemonSees counts exactly 12 failed logins", r.total - before.total === 12, r.total - before.total);
  check("the system's own log says the same", counted() === 12, counted());
  const users = Object.fromEntries(r.users.map((u) => [u.user, u.count ?? u.attempts]));
  check("each account has the right number", users["no-such-user"] === 4 && users.deploy === 8, JSON.stringify(users));
  check("one attacker address", r.attackers.length === 1, r.attackers.map((a) => a.ip).join(", "));
  // Arch locks the account itself after three failures (pam_faillock), so even the right password would be refused
  inside("if command -v faillock >/dev/null; then faillock --user deploy --reset; fi");
  check("the right password works", (await login("deploy", { password: PASS })) === "accepted");
  const hit = await until(async () => (await threats()).suspects.find((s) => s.user === "deploy"), 30000);
  check("the login after the failures is marked suspicious", !!hit, hit && `${hit.ip} ${hit.user}`);

  // двигун сканує і за розкладом; поки триває його сканування, друге відхиляється (409), тож чекаємо своєї черги
  let view;
  for (const end = Date.now() + 120000; !view; ) {
    try {
      view = await api("POST", "/api/hygiene/scan", {});
    } catch (e) {
      if (!/: 409 /.test(e.message) || Date.now() > end) throw e;
      await sleep(1000);
    }
  }
  const h = view.hosts[0];
  const has = (code, user) => view.report.findings.some((f) => f.code === code && (user === undefined || f.user === user));
  check("SSH hygiene: effective settings", h.sshd_source === "sshd -T" && h.settings.passwordauthentication === "no", `${h.sshd_source}, ${JSON.stringify(h.settings)}`);
  check("SSH hygiene: the Match block for one account is found", h.extra.match === "evaluated" && has("MATCH_OVERRIDE", "deploy"), JSON.stringify(h.extra.overrides));
  const fp = inside("ssh-keygen -lf /etc/ssh/keys/deploy").split(" ")[1];
  check("SSH hygiene: keys in a custom file", h.keys.some((k) => k.user === "deploy" && k.path === "/etc/ssh/keys/deploy" && k.fingerprint === fp), `${h.keys.map((k) => `${k.user}:${k.path}`).join(", ")}`);
  check("SSH hygiene: the certificate authority", has("CA_TRUSTED"), h.extra.ca.map((c) => c.fingerprint).join(", "));
  check("SSH hygiene: last use of the key is known", h.keys.some((k) => k.user === "root" && k.uses > 0));
  for (const what of ["security", "vulns", "processes", "persistence", "connections", "compliance"]) {
    const x = await api("POST", `/api/hosts/${id}/${what}?geo=0`, {}).catch((e) => ({ error: e.message }));
    check(`scan: ${what}`, !x.error && Object.keys(x).length > 0, x.error ?? "");
  }
  inside("echo one > /etc/ls-watched");
  await api("PUT", "/api/soc", { ...(await api("GET", "/api/soc")), fimPaths: ["/etc/ls-watched"] });
  await api("POST", `/api/hosts/${id}/fim-baseline`, {});
  inside("echo two > /etc/ls-watched");
  const f = await api("POST", `/api/hosts/${id}/fim`, {});
  check("a changed file is reported", f.files.find((x) => x.path === "/etc/ls-watched")?.status === "modified", `${f.changed} changed`);

  if (failed) console.log(`--- log\n${inside(alpine ? "tail -60 /var/log/messages" : "journalctl --no-pager -n 80")}\n---`);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${system}\n\n${version}. First metrics ${first} ms after adding the host.\n\n| | Check | Detail |\n|---|---|---|\n${rows.map(([ok, n, d]) => `| ${ok ? "ok" : "**FAIL**"} | ${n} | ${d.replace(/[\\|]/g, "\\$&").slice(0, 160)} |`).join("\n")}\n`);
} catch (e) {
  check("the run finished", false, String(e?.stack || e).split("\n").slice(0, 3).join(" | "));
  console.log(execFileSync("sh", ["-c", `docker logs ${NAME} 2>&1 | tail -40`], { encoding: "utf8" }));
} finally {
  engine.kill();
  execFileSync("docker", ["rm", "-f", NAME], { stdio: "ignore" });
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(failed ? `\n${image}: ${failed} check(s) FAILED` : `\n${image}: all checks passed`);
process.exit(failed ? 1 : 0);
