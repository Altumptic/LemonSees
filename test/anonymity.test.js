// Що може видати оператора: маршрут, який тихо слабшає, і його власні імена в трафіку.
// Кожен тест підіймає справжні локальні сервери й дивиться, що бачить другий бік.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import http from "node:http";
import dgram from "node:dgram";
import dns from "node:dns";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "glinko-anon-"));
process.env.SHOK_CONFIG_DIR = tmp;
const vault = await import("../server/vault.js");
vault.initVault(tmp);
const netp = await import("../server/netproxy.js");
const { dispatch } = await import("../server/integrations.js");
const { HostConnection, setSshHooks } = await import("../server/ssh.js");
const db = await import("../server/db.js");
const { checkPushRoute } = await import("../server/agent.js");

const DIRECT = { proxy: { type: "none", host: "", port: 0, user: "", pass: "" }, applySsh: true, applyOutbound: true, killSwitch: true, requireProxy: false, isolateStreams: true, lockedByEnv: false };
netp.setNetConfig(DIRECT);

const closers = [];
after(() => {
  netp.setNetConfig(DIRECT);
  db.closeAllTunnels();
  closers.forEach((c) => c());
});

async function listen(srv) {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  closers.push(() => srv.close());
  return srv.address().port;
}

/** SOCKS5-сервер, який лише записує, чи до нього звернулися, і відмовляє. */
async function countingSocks() {
  const seen = { count: 0 };
  const port = await listen(net.createServer((c) => {
    seen.count++;
    c.on("error", () => {});
    c.once("data", () => c.end(Buffer.from([5, 0xff])));
  }));
  return { port, seen };
}
const socks = (port) => ({ type: "socks5", host: "127.0.0.1", port, user: "", pass: "" });

test(".onion without a proxy: refused before any name lookup (SSH, TCP, HTTP)", async () => {
  netp.setNetConfig(DIRECT);
  const onion = "expyuzz4wqqyqhjn.onion";
  await assert.rejects(netp.sshSocket({ host: onion, port: 22 }), /onion/);
  await assert.rejects(netp.connectOutbound(onion, 514), /onion/);
  await assert.rejects(netp.netFetch(`http://${onion.toUpperCase()}./x`), /onion/);
  // звичайне імʼя пряме зʼєднання не зачіпає
  assert.equal(await netp.sshSocket({ host: "198.51.100.1", port: 22 }), null);
});

test(".onion with the kill switch off: a failed proxy does not fall back to a direct connection", async () => {
  const dead = await countingSocks();
  netp.setNetConfig({ ...DIRECT, proxy: socks(dead.port), killSwitch: false });
  await assert.rejects(netp.sshSocket({ host: "expyuzz4wqqyqhjn.onion", port: 22 }), /SOCKS5/);
  netp.setNetConfig(DIRECT);
});

test("env-locked route: a proxy saved on one server does not replace it", async () => {
  const locked = await countingSocks();
  const own = await countingSocks();
  netp.setNetConfig(netp.lockNetwork(DIRECT, { type: "socks5", host: "127.0.0.1", port: locked.port, user: "", pass: "" }));
  await assert.rejects(netp.sshSocket({ host: "server.example", port: 22, proxy: socks(own.port) }));
  assert.deepEqual([locked.seen.count, own.seen.count], [1, 0]);
  netp.setNetConfig(DIRECT);
});

test("a restore does not weaken the route this computer already has", () => {
  const tor = { ...DIRECT, proxy: socks(9050), requireProxy: true, strictHostKeys: true, hardenedCrypto: true };
  const bare = { ...DIRECT, killSwitch: false, requireProxy: false, strictHostKeys: false, hardenedCrypto: false, isolateStreams: false };
  const kept = netp.keepRoute(tor, bare);
  assert.deepEqual(kept.proxy, tor.proxy);
  assert.deepEqual([kept.applySsh, kept.applyOutbound, kept.killSwitch, kept.requireProxy, kept.isolateStreams, kept.strictHostKeys, kept.hardenedCrypto], [true, true, true, true, true, true, true]);
  // інший проксі з копії теж не підміняє наявний
  assert.deepEqual(netp.keepRoute(tor, { ...bare, proxy: socks(3128) }).proxy, tor.proxy);
  // чиста установка бере маршрут із копії
  assert.deepEqual(netp.keepRoute({ ...DIRECT, strictHostKeys: true }, tor).proxy, tor.proxy);
  assert.equal(netp.keepRoute({ ...DIRECT, requireProxy: true }, bare).requireProxy, true);
});

/** Двигун на вільному порту. Запущеним вважаємо той, що надрукував власну адресу. */
async function startEngine(env = {}) {
  const probe = net.createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const child = spawn(process.execPath, ["server/index.js", "--no-open"], {
    cwd: ROOT,
    env: { ...process.env, GLINKO_PORT: String(port), GLINKO_HOST: "127.0.0.1", SHOK_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "glinko-anon-engine-")), NODE_TEST_CONTEXT: undefined, ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  closers.push(() => child.kill());
  await new Promise((resolve, reject) => {
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
      if (out.includes(`:${port}`)) resolve();
    });
    child.once("exit", () => reject(new Error("engine did not start")));
  });
  return `http://127.0.0.1:${port}`;
}

test("engine: restoring a full backup made without a proxy keeps this computer's proxy", async () => {
  const base = await startEngine();
  const call = (p, method, body) => fetch(base + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }).then((r) => r.json());
  const passphrase = "correct horse battery staple";
  const blob = await call("/api/backup/export", "POST", { full: true, passphrase }); // копія без проксі
  await call("/api/network", "PUT", { proxy: { type: "socks5", host: "127.0.0.1", port: 1 }, requireProxy: true });
  const r = await call("/api/backup/import", "POST", { blob, passphrase, restore: true });
  assert.equal(r.restored, true);
  assert.equal(r.routeKept, true);
  const now = await call("/api/network", "GET");
  assert.deepEqual([now.proxy.type, now.proxy.port, now.requireProxy], ["socks5", 1, true]);
});

test("a connection still being made is dropped when the route changes", async () => {
  netp.setNetConfig(DIRECT);
  let closed = false;
  let accepted;
  const got = new Promise((r) => (accepted = r));
  const port = await listen(net.createServer((c) => {
    c.on("error", () => {});
    c.on("close", () => (closed = true));
    c.resume();
    accepted(); // мовчить: рукостискання SSH не завершується
  }));
  const conn = new HostConnection({ id: "h", host: "127.0.0.1", port, user: "u", authType: "password", password: "x" });
  const pending = conn.connect().catch((e) => e);
  await got;
  conn.dispose();
  const out = await Promise.race([pending, new Promise((r) => setTimeout(() => r("still pending"), 2000))]);
  assert.notEqual(out, "still pending");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(closed, true);
});

/** Назва цього компʼютера та імʼя його користувача не мають потрапити до стороннього сервісу. */
const ME = [os.hostname(), os.userInfo().username].filter((s) => s && s.length > 2);
const assertNotMe = (text) => {
  for (const s of ME) assert.ok(!text.toLowerCase().includes(s.toLowerCase()), `the operator's "${s}" is in: ${text}`);
};
const EVENT = { id: "e1", at: Date.now(), severity: "high", kind: "test", title: "Alert", text: "Something happened", host: "" };

test("syslog, Splunk and Datadog-style payloads carry a neutral source name, not this computer's", async () => {
  netp.setNetConfig(DIRECT);
  const udp = dgram.createSocket("udp4");
  const line = new Promise((r) => udp.once("message", (m) => r(m.toString())));
  await new Promise((r) => udp.bind(0, "127.0.0.1", r));
  closers.push(() => udp.close());
  let body = "";
  const port = await listen(http.createServer((req, res) => {
    req.on("data", (d) => (body += d));
    req.on("end", () => res.end("{}"));
  }));
  await dispatch(
    [
      { id: "s", type: "syslog", name: "s", enabled: true, minSeverity: "info", config: { host: "127.0.0.1", port: udp.address().port, protocol: "udp" } },
      { id: "p", type: "splunk", name: "p", enabled: true, minSeverity: "info", config: { url: `http://127.0.0.1:${port}`, token: "t" } },
    ],
    EVENT,
    { force: true },
  );
  const sent = await line;
  assert.match(sent, /^<\d+>\S+ glinko CEF:0\|/);
  assertNotMe(sent);
  assert.equal(JSON.parse(body).host, "glinko");
  assertNotMe(body);
  // Datadog має фіксовану адресу, тож перевіряємо сам код: імені цього компʼютера в ньому не питають
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "server", "integrations.js"), "utf8"), /os\.hostname\(|os\.userInfo\(/);
});

test("PostgreSQL with no user set logs in as postgres on every path, and no PG* variable of this computer is sent", async () => {
  const env = { PGAPPNAME: "operator-laptop", PGOPTIONS: "-c search_path=operator", PGDATABASE: "operator-db", PGUSER: "operator" };
  const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  const paths = {
    query: (cfg, conn) => db.runQuery(cfg, conn, "select 1"),
    schema: (cfg, conn) => db.getSchema(cfg, conn),
    browse: (cfg, conn) => db.browseTable(cfg, conn, { schema: "public", table: "t" }),
    update: (cfg, conn) => db.updateRow(cfg, conn, { schema: "public", table: "t", pk: { id: 1 }, changes: { a: 2 } }),
  };
  try {
    for (const [name, run] of Object.entries(paths)) {
      Object.assign(process.env, env);
      let startup;
      const got = new Promise((r) => (startup = r));
      const port = await listen(net.createServer((c) => {
        c.on("error", () => {});
        c.once("data", (d) => {
          startup(d.subarray(8).toString().split("\0").filter(Boolean));
          c.destroy();
        });
      }));
      const conn = { forwardOut: async () => net.connect(port, "127.0.0.1") };
      await run({ id: `anon-pg-${name}`, type: "postgres", dbHost: "127.0.0.1", dbPort: port, user: "", password: "" }, conn).catch(() => {});
      const fields = await got;
      const sent = Object.fromEntries(Array.from({ length: fields.length / 2 }, (_, i) => [fields[i * 2], fields[i * 2 + 1]]));
      const { user, database, client_encoding, statement_timeout, ...extra } = sent;
      assert.deepEqual([user, database, extra], ["postgres", "postgres", {}], name);
    }
  } finally {
    for (const [k, v] of Object.entries(before)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});

test("push mode does not write a direct address of this computer onto a server while a proxy is in use", () => {
  const tor = { ...DIRECT, proxy: socks(9050) };
  assert.throws(() => checkPushRoute("https://203.0.113.5:5199/api/agent/ingest", tor), /onion/);
  assert.throws(() => checkPushRoute("https://me.example/api/agent/ingest", { ...DIRECT, requireProxy: true }), /onion/);
  assert.doesNotThrow(() => checkPushRoute("http://expyuzz4wqqyqhjn.onion/api/agent/ingest", tor));
  assert.doesNotThrow(() => checkPushRoute("https://203.0.113.5:5199/api/agent/ingest", DIRECT));
  assert.doesNotThrow(() => checkPushRoute("", tor));
});

test("import from ~/.ssh/config does not tick hosts that would sign in as this computer's user or with its default key", async () => {
  const { preselect } = await import("../src/lib/sshimport.ts");
  const e = { ready: true, userSource: "config", keySource: "config" };
  assert.equal(preselect(e), true);
  assert.equal(preselect({ ...e, userSource: "local" }), false);
  assert.equal(preselect({ ...e, keySource: "default" }), false);
  assert.equal(preselect({ ...e, ready: false }), false);
});

test("the route check says how SSH goes, not only how web requests go", () => {
  netp.setNetConfig({ ...DIRECT, proxy: socks(9050) });
  assert.equal(netp.sshRoute(), "proxy");
  netp.setNetConfig({ ...DIRECT, proxy: socks(9050), applySsh: false });
  assert.equal(netp.sshRoute(), "direct");
  netp.setNetConfig({ ...DIRECT, requireProxy: true });
  assert.equal(netp.sshRoute(), "blocked");
  netp.setNetConfig(DIRECT);
  assert.equal(netp.sshRoute(), "direct");
});

test("engine: a partial network update does not switch off the protections it did not mention", async () => {
  const base = await startEngine();
  const put = (body) => fetch(base + "/api/network", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  await put({ proxy: { type: "socks5", host: "127.0.0.1", port: 1 }, requireProxy: true });
  const now = await put({ hardenedCrypto: false });
  assert.deepEqual([now.proxy.type, now.proxy.port, now.requireProxy, now.killSwitch, now.hardenedCrypto], ["socks5", 1, true, true, false]);
});

test("a restore keeps the proxy or bastion this computer already uses for a server", async () => {
  const config = await import("../server/config.js");
  const host = (o) => config.sanitizeHost({ name: o.host, user: "u", authType: "password", password: "x", ...o }, { id: o.id });
  config.saveHosts([host({ id: "h_a", host: "a.example", proxy: socks(9050) }), host({ id: "h_b", host: "b.example", jumpHostId: "h_a" }), host({ id: "h_c", host: "c.example", proxy: socks(9050) })]);
  // у копії ті самі сервери без маршруту; третій має інший id (доданий заново)
  const copy = [["h_a", "a.example"], ["h_b", "b.example"], ["h_zz", "c.example"]].map(([id, at]) => ({ id, host: at, port: 22, user: "u", authType: "password", password: "x" }));
  config.restoreStores({ full: true, hosts: copy });
  const now = Object.fromEntries(config.loadHosts().map((h) => [h.host, h]));
  assert.equal(now["a.example"].proxy.port, 9050);
  assert.equal(now["b.example"].jumpHostId, "h_a");
  assert.equal(now["c.example"].proxy.port, 9050);
  config.saveHosts([]);
});

test("PostgreSQL takes no password or database from this computer's PG* variables", async () => {
  const before = { PGPASSWORD: process.env.PGPASSWORD, PGDATABASE: process.env.PGDATABASE };
  process.env.PGPASSWORD = "operator-secret";
  process.env.PGDATABASE = "operator-db";
  try {
    let startup;
    let password;
    const gotStartup = new Promise((r) => (startup = r));
    const gotPassword = new Promise((r) => (password = r));
    const port = await listen(net.createServer((c) => {
      c.on("error", () => {});
      c.once("data", (d) => {
        startup(d.subarray(8).toString().split("\0"));
        c.once("data", (p) => {
          password(p.subarray(5, -1).toString());
          c.destroy();
        });
        c.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 3])); // AuthenticationCleartextPassword
      });
    }));
    const conn = { forwardOut: async () => net.connect(port, "127.0.0.1") };
    await db.runQuery({ id: "anon-pg-env", type: "postgres", dbHost: "127.0.0.1", dbPort: port, user: "", password: "" }, conn, "select 1").catch(() => {});
    const fields = await gotStartup;
    assert.equal(fields[fields.indexOf("database") + 1], "postgres");
    assert.equal(await gotPassword, "");
  } finally {
    for (const [k, v] of Object.entries(before)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});

test("MongoDB's greeting does not describe this computer's operating system", async () => {
  let greeted;
  const got = new Promise((r) => (greeted = r));
  const port = await listen(net.createServer((c) => {
    c.on("error", () => {});
    c.once("data", (d) => {
      greeted(d.toString("latin1"));
      c.destroy();
    });
  }));
  const conn = { forwardOut: async () => net.connect(port, "127.0.0.1") };
  db.getSchema({ id: "anon-mongo", type: "mongodb", dbHost: "127.0.0.1", dbPort: port, user: "", password: "" }, conn).catch(() => {});
  const hello = await got;
  assert.match(hello, /driver/);
  for (const s of [os.type(), os.release(), os.arch(), os.platform()]) assert.ok(!hello.includes(s), `the operator's OS detail "${s}" is sent`);
});

test("privacy mode also hides the operator's profile name and the user folder in paths", async () => {
  const { findRedactions, tokensFromHosts } = await import("../src/lib/redactCore.js");
  const hide = (text, tokens = []) => findRedactions(text, tokens).map(([a, b]) => text.slice(a, b));
  assert.deepEqual(hide("Ключ C:\\Users\\Olena\\.ssh\\id_ed25519"), ["Olena"]);
  assert.deepEqual(hide("/home/olena/.ssh/key and /Users/olena.k/key"), ["olena", "olena.k"]);
  assert.deepEqual(hide("Відповідальний: Olena Koval", tokensFromHosts([], "Olena Koval")), ["Olena Koval"]);
  assert.deepEqual(hide("GET /home HTTP/1.1"), []);
});

test("desktop: data erased once does not come back from the folder of the app's old name", async () => {
  const { migrateOldConfig, markErased } = await import("../electron/migrate.js");
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), "glinko-anon-appdata-"));
  fs.mkdirSync(path.join(appData, "SHOK", "config"), { recursive: true });
  fs.writeFileSync(path.join(appData, "SHOK", "config", "hosts.json"), "{}");
  const configDir = path.join(appData, "new", "config");
  migrateOldConfig(appData, configDir);
  assert.equal(fs.existsSync(path.join(configDir, "hosts.json")), true); // оновлення зі старого імені переносить дані
  fs.rmSync(configDir, { recursive: true, force: true });
  markErased(configDir);
  migrateOldConfig(appData, configDir);
  assert.equal(fs.existsSync(path.join(configDir, "hosts.json")), false);
});

test("a restore onto a computer with its own route takes no per-server proxy from the backup, and keeps bastions reachable", async () => {
  const config = await import("../server/config.js");
  const host = (o) => config.sanitizeHost({ name: o.host, user: "u", authType: "password", password: "x", ...o }, { id: o.id });
  const row = (id, at, more) => ({ id, host: at, port: 22, user: "u", authType: "password", password: "x", ...more });
  // тут: бастіон і сервер за ним; у копії ті самі сервери під іншими id, без бастіону, і ще один зі своїм проксі
  config.saveHosts([host({ id: "h_new_bastion", host: "bastion.example" }), host({ id: "h_web", host: "web.example", jumpHostId: "h_new_bastion" })]);
  config.restoreStores({ full: true, hosts: [row("h_old_bastion", "bastion.example"), row("h_old_web", "web.example"), row("h_work", "work.example", { proxy: socks(8080) })] }, { globalSsh: true });
  let now = Object.fromEntries(config.loadHosts().map((h) => [h.host, h]));
  assert.equal(now["work.example"].proxy.type, "none");
  assert.equal(now["web.example"].jumpHostId, "h_old_bastion");
  // бастіону в копії немає зовсім: лишаємо наявний запис, щоб сервер не став недосяжним
  config.saveHosts([host({ id: "h_b", host: "bastion.example" }), host({ id: "h_web", host: "web.example", jumpHostId: "h_b" })]);
  config.restoreStores({ full: true, hosts: [row("h_web", "web.example")] }, { globalSsh: false });
  now = Object.fromEntries(config.loadHosts().map((h) => [h.host, h]));
  assert.equal(now["web.example"].jumpHostId, "h_b");
  assert.ok(now["bastion.example"], "the bastion record must survive the restore");
  config.saveHosts([]);
});

test("push mode: a server behind a bastion counts as hidden, and only an explicit choice writes a direct address", () => {
  const url = "https://203.0.113.5:5199/api/agent/ingest";
  assert.throws(() => checkPushRoute(url, DIRECT, { jumpHostId: "h_b" }), (e) => e.code === "exposes-address");
  assert.equal(checkPushRoute(url, DIRECT, { jumpHostId: "h_b" }, true), url);
  assert.equal(checkPushRoute(url, DIRECT, {}), url);
});

test("the route check says when SSH would fall back to direct", () => {
  netp.setNetConfig({ ...DIRECT, proxy: socks(9050), killSwitch: false });
  assert.equal(netp.sshRoute(), "fallback");
  netp.setNetConfig({ ...DIRECT, proxy: socks(9050), killSwitch: false, requireProxy: true });
  assert.equal(netp.sshRoute(), "proxy");
  netp.setNetConfig(DIRECT);
});

test("engine: the agent routes refuse a direct engine address while the route is hidden", async () => {
  const base = await startEngine();
  const call = async (p, method, body) => {
    const r = await fetch(base + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  await call("/api/network", "PUT", { proxy: { type: "socks5", host: "127.0.0.1", port: 1 } });
  const added = await call("/api/hosts", "POST", { name: "h", host: "192.0.2.10", user: "u", authType: "password", password: "x" });
  const push = { mode: "push", interval: 30, pushUrl: "https://203.0.113.5:5199/api/agent/ingest" };
  for (const action of ["command", "deploy"]) {
    const r = await call(`/api/agents/${added.body.id}/${action}`, "POST", push);
    assert.deepEqual([r.status, r.body.code], [400, "exposes-address"], action);
  }
  const allowed = await call(`/api/agents/${added.body.id}/command`, "POST", { ...push, exposeAddress: true });
  assert.equal(allowed.status, 200);
  assert.ok(allowed.body.command);
});

test("a connection still dialing its proxy is dropped when the route changes", async () => {
  let asked;
  let answer;
  let banner = false;
  let closed = false;
  const greeted = new Promise((r) => (asked = r));
  const port = await listen(net.createServer((c) => {
    c.on("error", () => {});
    c.on("close", () => (closed = true));
    c.once("data", () => {
      answer = () => {
        c.write(Buffer.from([5, 0]));
        c.once("data", () => {
          c.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 22]));
          c.on("data", (d) => (banner ||= d.toString().startsWith("SSH-")));
        });
      };
      asked();
    });
  }));
  netp.setNetConfig({ ...DIRECT, proxy: socks(port), isolateStreams: false });
  const conn = new HostConnection({ id: "h2", host: "server.example", port: 22, user: "u", authType: "password", password: "x" });
  const pending = conn.connect().then(() => "connected", () => "refused");
  await greeted;
  conn.dispose();
  answer();
  const out = await Promise.race([pending, new Promise((r) => setTimeout(() => r("still pending"), 3000))]);
  assert.equal(out, "refused");
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual([closed, banner], [true, false]);
  netp.setNetConfig(DIRECT);
});

test("a stopped poller does not report over the connection that replaced it", async () => {
  const { Poller } = await import("../server/collector.js");
  let fail;
  let reports = 0;
  const conn = { os: "linux", ready: false, exec: () => new Promise((_, reject) => (fail = reject)) };
  const poller = new Poller(conn, { id: "h", interval: 5 }, () => reports++);
  const tick = poller.tick();
  await new Promise((r) => setImmediate(r));
  poller.stop();
  fail(new Error("Connection lost before handshake"));
  await tick;
  assert.equal(reports, 0);
});

test("a redirect to .onion is not looked up directly either", async (t) => {
  netp.setNetConfig(DIRECT);
  const asked = [];
  const real = dns.lookup;
  t.mock.method(dns, "lookup", (name, ...rest) => {
    asked.push(name);
    return real(name, ...rest);
  });
  const port = await listen(http.createServer((req, res) => res.writeHead(302, { location: "http://expyuzz4wqqyqhjn.onion/" }).end()));
  await assert.rejects(netp.netFetch(`http://127.0.0.1:${port}/`), /onion/);
  assert.deepEqual(asked.filter((n) => /onion/i.test(n)), []);
});

test("the route check answers with the SSH route", async () => {
  netp.setNetConfig(DIRECT);
  const port = await listen(http.createServer((req, res) => res.end('{"ip":"203.0.113.9"}')));
  const r = await netp.egressCheck(`http://127.0.0.1:${port}/`);
  assert.deepEqual([r.ip, r.viaProxy, r.ssh], ["203.0.113.9", false, "direct"]);
});

test("a restore never leaves servers cut off, and never swaps one server's route for another", async () => {
  // лише «Лише через проксі» без самого проксі: проксі з копії приймаємо, і ним іде все
  const only = { ...DIRECT, requireProxy: true };
  const taken = netp.keepRoute(only, { ...DIRECT, proxy: socks(9050), applySsh: false });
  assert.deepEqual([taken.proxy.port, taken.requireProxy, taken.applySsh, taken.applyOutbound], [9050, true, true, true]);
  // тут проксі лише для запитів, а SSH свідомо напряму: «Лише через проксі» з копії не повинно його перекрити
  const webOnly = { ...DIRECT, proxy: socks(3128), applySsh: false };
  const kept = netp.keepRoute(webOnly, { ...DIRECT, proxy: socks(9050), requireProxy: true });
  assert.deepEqual([kept.proxy.port, kept.applySsh, kept.requireProxy], [3128, false, false]);
  // у сервера тут власний проксі, а в копії до нього ведуть через бастіон: бастіон не має його обходити
  const config = await import("../server/config.js");
  const row = (id, at, more) => ({ id, host: at, port: 22, user: "u", authType: "password", password: "x", ...more });
  config.saveHosts([config.sanitizeHost(row("h_a", "a.example", { proxy: socks(9050) }), { id: "h_a" })]);
  config.restoreStores({ full: true, hosts: [row("h_a", "a.example", { jumpHostId: "h_b" }), row("h_b", "b.example")] });
  const a = config.loadHosts().find((h) => h.host === "a.example");
  assert.deepEqual([a.proxy.port, a.jumpHostId], [9050, ""]);
  config.saveHosts([]);
});

test("applying a Tor preset turns on 'only through a proxy' only where that blocks nothing the analyst chose", async () => {
  const { turnsOnOnlyProxy } = await import("../src/lib/route.ts");
  const none = { type: "none", host: "", port: 0 };
  const net0 = { requireProxy: false, applySsh: true, applyOutbound: true, proxy: none };
  assert.equal(turnsOnOnlyProxy(net0, socks(9050)), true);
  assert.equal(turnsOnOnlyProxy(net0, socks(1080)), false);
  assert.equal(turnsOnOnlyProxy({ ...net0, applyOutbound: false }, socks(9050)), false);
  assert.equal(turnsOnOnlyProxy({ ...net0, applySsh: false }, socks(9150)), false);
  // Tor уже стоїть, а перемикач вимкнули свідомо: повторне застосування його не повертає
  assert.equal(turnsOnOnlyProxy({ ...net0, proxy: socks(9050) }, socks(9050)), false);
});

test("a restore onto servers that have their own proxies keeps their kill switch and circuits", () => {
  const bare = { ...DIRECT, killSwitch: false, isolateStreams: false, requireProxy: true };
  const kept = netp.keepRoute(DIRECT, bare, { hostRoutes: true });
  // kill switch і окремі кола лишаються; «Лише через проксі» без проксі перекрило б сервери без власного маршруту
  assert.deepEqual([kept.killSwitch, kept.isolateStreams, kept.requireProxy], [true, true, false]);
  // загальний проксі з копії лише додає захист, тож його приймаємо разом із «Лише через проксі»
  const tor = netp.keepRoute(DIRECT, { ...bare, proxy: socks(9050), requireProxy: true }, { hostRoutes: true });
  assert.deepEqual([tor.proxy.port, tor.requireProxy, tor.killSwitch], [9050, true, true]);
  // без жодного власного маршруту діє копія
  assert.equal(netp.keepRoute(DIRECT, bare).killSwitch, false);
});

test("a restore matches a server by address only together with its user, and prefers the one that has a route", async () => {
  const config = await import("../server/config.js");
  const row = (id, at, more) => ({ id, host: at, port: 22, user: "u", authType: "password", password: "x", ...more });
  const save = (rows) => config.saveHosts(rows.map((r) => config.sanitizeHost(r, { id: r.id })));
  // той самий сервер під двома користувачами; root доданий заново після копії, вже з Tor
  save([row("h_deploy", "s.example", { user: "deploy" }), row("h_root_new", "s.example", { user: "root", proxy: socks(9050) })]);
  config.restoreStores({ full: true, hosts: [row("h_root_old", "s.example", { user: "root" })] });
  assert.equal(config.loadHosts()[0].proxy.port, 9050);
  // однакова внутрішня адреса за різними бастіонами — це різні машини: чужий бастіон їй не дістається
  save([row("h_a", "bastion-a.example"), row("h_x", "10.0.0.5", { jumpHostId: "h_a" })]);
  config.restoreStores({ full: true, hosts: [row("h_b", "bastion-b.example"), row("h_y", "10.0.0.5", { jumpHostId: "h_b" })] });
  const now = config.loadHosts();
  assert.equal(now.find((h) => h.host === "10.0.0.5").jumpHostId, "h_b");
  assert.equal(now.length, 2);
  config.saveHosts([]);
});

test("engine: a restore keeps per-server proxies and the kill switch where the global proxy does not carry SSH", async () => {
  const base = await startEngine();
  const call = (p, method, body) => fetch(base + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }).then((r) => r.json());
  const passphrase = "correct horse battery staple";
  const own = { type: "socks5", host: "127.0.0.1", port: 2 };
  const added = await call("/api/hosts", "POST", { name: "h", host: "192.0.2.10", user: "u", authType: "password", password: "x", proxy: own });
  await call("/api/network", "PUT", { killSwitch: false });
  const blob = await call("/api/backup/export", "POST", { full: true, passphrase });
  // тепер: kill switch увімкнено, а загальний проксі веде лише веб-запити
  await call("/api/network", "PUT", { killSwitch: true });
  await call("/api/backup/import", "POST", { blob, passphrase, restore: true });
  assert.equal((await call("/api/network", "GET")).killSwitch, true, "a server has its own proxy");
  await call("/api/network", "PUT", { proxy: { type: "socks5", host: "127.0.0.1", port: 1 }, applySsh: false });
  await call(`/api/hosts/${added.id}`, "DELETE");
  await call("/api/backup/import", "POST", { blob, passphrase, restore: true });
  const hosts = (await call("/api/hosts", "GET")) ?? [];
  const list = Array.isArray(hosts) ? hosts : hosts.hosts;
  assert.equal(list.find((h) => h.host === "192.0.2.10")?.proxy?.port, 2);
});

test("a proxy that Node takes from the environment still carries what would go direct", async (t) => {
  netp.setNetConfig(DIRECT);
  const before = { flag: process.env.NODE_USE_ENV_PROXY, proxy: process.env.HTTPS_PROXY };
  Object.assign(process.env, { NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: "http://127.0.0.1:1" });
  const global = t.mock.method(globalThis, "fetch", async () => new Response("env"));
  try {
    assert.equal(await (await netp.netFetch("https://example.invalid/")).text(), "env");
    assert.equal(global.mock.callCount(), 1);
  } finally {
    before.flag === undefined ? delete process.env.NODE_USE_ENV_PROXY : (process.env.NODE_USE_ENV_PROXY = before.flag);
    before.proxy === undefined ? delete process.env.HTTPS_PROXY : (process.env.HTTPS_PROXY = before.proxy);
  }
});

test("restore, every combination: no server starts seeing the analyst or gets cut off", async () => {
  const { keepHostRoutes } = await import("../server/config.js");
  const bools = [true, false];
  const nets = (proxy) => [DIRECT.proxy, proxy].flatMap((p) => bools.flatMap((applySsh) => bools.flatMap((applyOutbound) => bools.flatMap((killSwitch) => bools.map((requireProxy) => ({ ...DIRECT, proxy: p, applySsh, applyOutbound, killSwitch, requireProxy }))))));
  // як двигун вирішує, куди піде SSH (ssh.js + sshSocket): 2 — напряму, 1 — напряму, коли проксі впаде, 0 — сервер не бачить аналітика
  const ssh = (h, list, n) => {
    if (h.jumpHostId) {
      const jump = list.find((x) => x.id === h.jumpHostId);
      return !jump || ssh(jump, list, n).blocked ? { rank: 0, blocked: true } : { rank: 0, blocked: false };
    }
    if (h.proxy.type !== "none" || (n.applySsh && n.proxy.type !== "none")) return { rank: n.killSwitch || n.requireProxy ? 0 : 1, blocked: false };
    return n.requireProxy ? { rank: 0, blocked: true } : { rank: 2, blocked: false };
  };
  const web = (n) => (n.applyOutbound && n.proxy.type !== "none" ? { direct: false, blocked: false } : { direct: !n.requireProxy, blocked: n.requireProxy });
  const host = (id, at, route) => ({ id, host: at, port: 22, user: "u", proxy: route === "own" ? socks(1111) : { ...DIRECT.proxy }, jumpHostId: route === "bastion" ? `${id}-jump` : "" });
  const list = (suffix, route, jumpRoute) => [{ ...host(`s${suffix}`, "s.example", route), jumpHostId: route === "bastion" ? `b${suffix}` : "" }, host(`b${suffix}`, "b.example", jumpRoute)];

  const broken = new Map();
  let checked = 0;
  for (const current of nets(socks(9050)))
    for (const backup of nets(socks(9150)))
      for (const route of ["direct", "own", "bastion"])
        for (const copyRoute of ["direct", "own", "bastion"])
          for (const jumpRoute of ["direct", "own"])
            for (const copyJump of ["direct", "own"])
              for (const suffix of ["", "-copy"]) {
                const have = list("", route, jumpRoute);
                const plan = netp.restorePlan(current, backup, have);
                const copy = [...list(suffix, copyRoute, copyJump), host("n-own", "new-own.example", "own"), host("n-direct", "new-direct.example", "direct")];
                const after = keepHostRoutes(have, copy, plan.globalSsh);
                const configured = current.proxy.type !== "none" || current.requireProxy || have.some((h) => h.proxy.type !== "none");
                const fail = (what) => {
                  if (!broken.has(what)) broken.set(what, { current, backup, route, copyRoute, jumpRoute, copyJump, suffix });
                };
                checked++;
                for (const was of have) {
                  const now = after.find((h) => h.host === was.host);
                  if (!now) {
                    fail("a server was lost");
                    continue;
                  }
                  const [before, next] = [ssh(was, have, current), ssh(now, after, plan.network)];
                  if (!before.blocked && !next.blocked && next.rank > before.rank) fail("a server now sees more");
                  if (before.blocked && next.rank > 0) fail("a blocked server is now reached directly");
                  if (configured && !before.blocked && next.blocked) fail("a reachable server is now cut off");
                }
                // сервери, яких тут не було: через свій проксі в копії — ніколи не напряму; за наявного проксі для SSH — теж
                const added = (at) => ssh(after.find((h) => h.host === at), after, plan.network);
                if (added("new-own.example").rank === 2) fail("a server from the backup lost its proxy and is reached directly");
                if (plan.globalSsh && added("new-direct.example").rank === 2) fail("a server from the backup skips the proxy set here");
                // чужий проксі набирається напряму, повз заданий тут: сам проксі побачив би аналітика
                if (plan.globalSsh && after.some((h) => h.proxy.type !== "none" && !have.some((c) => c.host === h.host && c.proxy.port === h.proxy.port))) fail("a proxy from the backup bypasses the one set here");
                const [before, next] = [web(current), web(plan.network)];
                if (!before.direct && next.direct) fail("web requests now go direct");
                if (configured && !before.blocked && next.blocked) fail("web requests are now cut off");
              }
  assert.equal(checked, 32 * 32 * 72);
  assert.deepEqual(Object.fromEntries(broken), {});
});

test("a restore never leaves servers as each other's bastion, and remaps a bastion only to the same machine", async () => {
  const { keepHostRoutes } = await import("../server/config.js");
  const h = (id, at, jumpHostId = "") => ({ id, host: at, port: 22, user: "u", proxy: { ...DIRECT.proxy }, jumpHostId });
  // тут web ходить через gw, а в копії навпаки: жоден набір сам кола не має
  const after = keepHostRoutes([h("gw", "gw.example"), h("web", "web.example", "gw")], [h("gw", "gw.example", "web"), h("web", "web.example")], false);
  assert.deepEqual(after.map((x) => [x.id, x.jumpHostId]), [["gw", ""], ["web", "gw"]]);
  // та сама внутрішня адреса за іншим бастіоном — інша машина, і маршрут через неї не веде
  const current = [h("a", "bastion-a.example"), h("ja", "10.0.0.1", "a"), h("t", "target.internal", "ja")];
  const backup = [h("a", "bastion-a.example"), h("b", "bastion-b.example"), h("jb", "10.0.0.1", "b"), h("t", "target.internal")];
  const now = keepHostRoutes(current, backup, false);
  const at = (id) => now.find((x) => x.id === id);
  assert.equal(at(at(at("t").jumpHostId).jumpHostId).host, "bastion-a.example");
});

test("bastions that lead back to each other are refused, not followed forever", async () => {
  const cfg = (id, jumpHostId) => ({ id, host: `${id}.example`, port: 22, user: "u", authType: "password", password: "x", jumpHostId });
  const conns = {};
  setSshHooks({ jump: (id) => conns[id] ?? null });
  conns.a = new HostConnection(cfg("a", "b"));
  conns.b = new HostConnection(cfg("b", "a"));
  try {
    await assert.rejects(conns.a.connect(), /по колу/);
  } finally {
    conns.a.dispose();
    conns.b.dispose();
    setSshHooks({ jump: () => null });
  }
});

test("a restore keeps the kill switch for a server behind a bastion, and circuits where only a proxy is allowed", () => {
  const weak = { ...DIRECT, killSwitch: false, isolateStreams: false };
  const behind = [{ jumpHostId: "", proxy: DIRECT.proxy }, { jumpHostId: "j", proxy: DIRECT.proxy }];
  assert.equal(netp.restorePlan(DIRECT, weak, behind).network.killSwitch, true);
  assert.equal(netp.keepRoute({ ...DIRECT, requireProxy: true }, weak, { hostRoutes: true }).isolateStreams, true);
});

test("import does not tick a host whose config names the default key itself", async () => {
  const { preselect } = await import("../src/lib/sshimport.ts");
  const e = { ready: true, userSource: "config", keySource: "config" };
  for (const keyPath of ["/home/u/.ssh/id_ed25519", "C:\\Users\\u\\.ssh\\id_rsa", "/home/u/.ssh/id_ecdsa_sk"]) assert.equal(preselect({ ...e, keyPath }), false, keyPath);
  assert.equal(preselect({ ...e, keyPath: "/home/u/.ssh/glinko_ed25519" }), true);
});

test("push mode: a proxy that does not carry SSH hides nothing from that server", () => {
  const url = "https://203.0.113.5:5199/api/agent/ingest";
  const webOnly = { ...DIRECT, proxy: socks(9050), applySsh: false };
  assert.equal(checkPushRoute(url, webOnly, {}), url);
  assert.throws(() => checkPushRoute(url, { ...webOnly, requireProxy: true }, {}));
});

test("engine: under GLINKO_SOCKS5 a restore keeps that route, says so, and takes no server proxy from the backup", async () => {
  const base = await startEngine({ GLINKO_SOCKS5: "127.0.0.1:1" });
  const call = (p, method, body) => fetch(base + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }).then((r) => r.json());
  const passphrase = "correct horse battery staple";
  const added = await call("/api/hosts", "POST", { name: "h", host: "192.0.2.10", user: "u", authType: "password", password: "x", proxy: { type: "http", host: "192.0.2.9", port: 3128 } });
  await call("/api/network", "PUT", { isolateStreams: false });
  const blob = await call("/api/backup/export", "POST", { full: true, passphrase });
  await call("/api/network", "PUT", { isolateStreams: true });
  await call(`/api/hosts/${added.id}`, "DELETE");
  const done = await call("/api/backup/import", "POST", { blob, passphrase, restore: true });
  assert.equal(done.routeKept, true);
  assert.equal((await call("/api/network", "GET")).isolateStreams, true);
  const hosts = await call("/api/hosts", "GET");
  assert.equal(hosts.find((h) => h.host === "192.0.2.10").proxy?.type, "none");
});

test("restore, random server sets: no loop, no lost server, and the hops this computer uses stay in place", async () => {
  const { keepHostRoutes } = await import("../server/config.js");
  let seed = 12345;
  const rnd = (n) => ((seed = (seed * 48271) % 2147483647), seed % n);
  const identity = (h) => `${h.user}@${h.host}:${h.port}`;
  const own = (h) => h.proxy.type !== "none" || !!h.jumpHostId;
  // адреси й користувачі навмисно повторюються; бастіоном може бути лише попередній запис, тож самі набори кіл не мають
  const gen = (prefix, reuse) => {
    const list = [];
    for (let i = 0, n = 1 + rnd(5); i < n; i++) {
      const h = { id: `${prefix}${i}`, host: "ABC"[rnd(3)], port: 22, user: "uv"[rnd(2)], proxy: { ...DIRECT.proxy }, jumpHostId: "" };
      const again = reuse?.filter((c) => identity(c) === identity(h) && !list.some((x) => x.id === c.id));
      if (again?.length && rnd(2)) h.id = again[rnd(again.length)].id;
      if (rnd(100) < 35) h.proxy = socks(1 + rnd(9));
      if (i && rnd(100) < 40) h.jumpHostId = list[rnd(i)].id;
      list.push(h);
    }
    return list.sort(() => rnd(3) - 1);
  };
  const chain = (list, h) => {
    const seen = new Set();
    const out = [];
    for (let x = h; x?.jumpHostId; ) {
      if (seen.has(x)) return { loop: true, out };
      seen.add(x);
      x = list.find((r) => r.id === x.jumpHostId);
      if (!x) return { missing: true, out };
      out.push(identity(x));
    }
    return { out };
  };
  const broken = new Map();
  for (let t = 0; t < 20_000; t++) {
    const current = gen("c");
    const backup = gen("b", current);
    const globalSsh = !rnd(2);
    const after = keepHostRoutes(structuredClone(current), structuredClone(backup), globalSsh);
    const fail = (what) => broken.has(what) || broken.set(what, { current, backup, globalSsh });
    for (const r of after) {
      const now = chain(after, r);
      if (now.loop) fail("loop");
      if (now.missing) fail("jump host missing");
      const was = current.find((x) => x.id === r.id);
      if (!was || !own(was)) continue;
      if (!own(r)) fail("a server with its own route became direct");
      const before = chain(current, was).out;
      if (before.join() !== now.out.slice(0, before.length).join()) fail("the hops this computer used changed");
    }
    if (backup.some((b) => !after.some((r) => r.id === b.id))) fail("a server from the backup was lost");
  }
  assert.deepEqual(Object.fromEntries(broken), {});
});
