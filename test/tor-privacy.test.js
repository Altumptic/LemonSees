// Tor / проксі: ніщо не йде напряму, ім'я резолвить проксі, окреме коло на ціль, відбиток двигуна.
// Тести підіймають справжні локальні сервери (SOCKS5, HTTP-проксі, UDP/TCP syslog) і перевіряють, що бачить «мережа».
import { test, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import http from "node:http";
import dgram from "node:dgram";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lemonsees-tor-"));
process.env.SHOK_CONFIG_DIR = tmp;
const vault = await import("../server/vault.js");
vault.initVault(tmp);
const netp = await import("../server/netproxy.js");
const { dispatch } = await import("../server/integrations.js");

const DIRECT = { proxy: { type: "none", host: "", port: 0, user: "", pass: "" }, applySsh: true, applyOutbound: true, killSwitch: true, requireProxy: false, isolateStreams: true };
const reset = () => netp.setNetConfig(DIRECT);
after(reset);

const closers = [];
after(() => closers.forEach((c) => c()));

/** HTTP-сервер-мішень: рахує, скільки разів до нього дійшли. */
async function target() {
  const t = { hits: 0, hosts: [] };
  const srv = http.createServer((req, res) => {
    t.hits++;
    t.hosts.push(req.headers.host);
    res.end("ok");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.port = srv.address().port;
  closers.push(() => srv.close());
  return t;
}

/** Мінімальний SOCKS5-сервер: записує, що клієнт сказав (методи, логін, тип адреси, ім'я), і з'єднує з мішенню. */
async function fakeSocks({ to, refuse = false } = {}) {
  const seen = [];
  const srv = net.createServer((c) => {
    const rec = {};
    let buf = Buffer.alloc(0);
    let stage = 0;
    c.on("error", () => {});
    const onData = (d) => {
      buf = Buffer.concat([buf, d]);
      if (stage === 0 && buf.length >= 2 && buf.length >= 2 + buf[1]) {
        rec.methods = [...buf.subarray(2, 2 + buf[1])];
        buf = buf.subarray(2 + buf[1]);
        if (rec.methods.includes(2)) {
          c.write(Buffer.from([5, 2]));
          stage = 1;
        } else {
          c.write(Buffer.from([5, 0]));
          stage = 2;
        }
      }
      if (stage === 1 && buf.length >= 2 && buf.length >= 3 + buf[1] && buf.length >= 3 + buf[1] + buf[2 + buf[1]]) {
        const ul = buf[1];
        const pl = buf[2 + ul];
        rec.user = buf.subarray(2, 2 + ul).toString();
        rec.pass = buf.subarray(3 + ul, 3 + ul + pl).toString();
        buf = buf.subarray(3 + ul + pl);
        c.write(Buffer.from([1, 0]));
        stage = 2;
      }
      if (stage === 2 && buf.length >= 5) {
        const atyp = buf[3];
        let need;
        if (atyp === 3) {
          need = 5 + buf[4] + 2;
          if (buf.length < need) return;
          rec.host = buf.subarray(5, 5 + buf[4]).toString();
        } else if (atyp === 1) {
          need = 10;
          if (buf.length < need) return;
          rec.host = [...buf.subarray(4, 8)].join(".");
        } else {
          need = 22;
          if (buf.length < need) return;
          rec.host = buf.subarray(4, 20).toString("hex");
        }
        rec.atyp = atyp;
        rec.port = buf.readUInt16BE(need - 2);
        seen.push(rec);
        stage = 3;
        c.removeListener("data", onData);
        if (refuse || !to) return c.end(Buffer.from([5, 5, 0, 1, 0, 0, 0, 0, 0, 0]));
        const up = net.connect(to.port, "127.0.0.1");
        up.on("error", () => c.destroy());
        up.once("connect", () => {
          c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
          c.pipe(up);
          up.pipe(c);
        });
      }
    };
    c.on("data", onData);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  closers.push(() => srv.close());
  return { port: srv.address().port, seen };
}

async function deadPort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}
const via = (port, extra = {}) => netp.setNetConfig({ ...DIRECT, proxy: { type: "socks5", host: "127.0.0.1", port, user: "", pass: "" }, ...extra });
const proxyNow = () => netp.getNetConfig().proxy;

/* ---------------- DNS: ім'я резолвить проксі ---------------- */

test("SOCKS5: a hostname reaches the proxy as a domain name (ATYP 3); this machine never resolves it", async () => {
  const t = await target();
  const s = await fakeSocks({ to: t });
  via(s.port);
  // .invalid ніколи не резолвиться локально (RFC 6761): якщо відповідь прийшла, ім'я було передано проксі
  const r = await netp.netFetch(`http://never-resolves-locally.invalid:${t.port}/`, { signal: AbortSignal.timeout(5000) });
  assert.equal(await r.text(), "ok");
  assert.equal(s.seen[0].atyp, 3);
  assert.equal(s.seen[0].host, "never-resolves-locally.invalid");
  reset();
});

test("SOCKS5: IPv4 literal uses ATYP 1, IPv6 literal uses ATYP 4 (not a fake domain)", async () => {
  const t = await target();
  const s = await fakeSocks({ to: t });
  via(s.port);
  (await netp.dial("203.0.113.9", 22, proxyNow())).destroy();
  (await netp.dial("2001:db8::1", 22, proxyNow())).destroy();
  (await netp.dial("::1", 22, proxyNow())).destroy();
  assert.deepEqual(s.seen.map((x) => x.atyp), [1, 4, 4]);
  assert.equal(s.seen[0].host, "203.0.113.9");
  assert.equal(s.seen[1].host, "20010db8000000000000000000000001");
  assert.equal(s.seen[2].host, "00000000000000000000000000000001");
  reset();
});

test("SOCKS5: a domain longer than 255 bytes, an empty host or a bad port is refused before anything is sent", async () => {
  const s = await fakeSocks({});
  via(s.port);
  await assert.rejects(netp.dial("a".repeat(300) + ".example", 22, proxyNow()));
  await assert.rejects(netp.dial("", 22, proxyNow()));
  await assert.rejects(netp.dial("host.example", 0, proxyNow()));
  await assert.rejects(netp.dial("host.example", 70000, proxyNow()));
  assert.equal(s.seen.length, 0);
  reset();
});

/* ---------------- Ізоляція потоків ---------------- */

test("stream isolation: a different SOCKS5 login per target host, stable for the same host", async () => {
  const t = await target();
  const s = await fakeSocks({ to: t });
  via(s.port);
  for (const h of ["a.example", "b.example", "a.example", "A.EXAMPLE"]) (await netp.dial(h, 22, proxyNow())).destroy();
  const [a1, b, a2, a3] = s.seen;
  assert.match(a1.user, /^lsiso-[0-9a-f]{16}$/);
  assert.notEqual(a1.user, b.user, "different hosts must not share a Tor circuit");
  assert.equal(a1.user, a2.user, "same host keeps one circuit");
  assert.equal(a1.user, a3.user, "host names are case-insensitive");
  assert.ok(a1.pass.length >= 1 && a1.pass.length <= 255);
  reset();
});

test("stream isolation: an explicit proxy login is used as given; isolation can be switched off", async () => {
  const t = await target();
  const s = await fakeSocks({ to: t });
  netp.setNetConfig({ ...DIRECT, proxy: { type: "socks5", host: "127.0.0.1", port: s.port, user: "me", pass: "pw" } });
  (await netp.dial("a.example", 22, proxyNow())).destroy();
  assert.equal(s.seen[0].user, "me");
  assert.equal(s.seen[0].pass, "pw");
  via(s.port, { isolateStreams: false });
  (await netp.dial("a.example", 22, proxyNow())).destroy();
  assert.deepEqual(s.seen[1].methods, [0]);
  assert.equal(s.seen[1].user, undefined);
  reset();
});

test("stream isolation: outbound HTTP (update check, geo-IP, integrations) is isolated per host too", async () => {
  const t = await target();
  const s = await fakeSocks({ to: t });
  via(s.port);
  await (await netp.netFetch(`http://one.invalid:${t.port}/`)).text();
  await (await netp.netFetch(`http://two.invalid:${t.port}/`)).text();
  assert.notEqual(s.seen[0].user, s.seen[1].user);
  reset();
});

test("stream isolation: SSH to two servers uses two circuits", async () => {
  const t = await target();
  const s = await fakeSocks({ to: t });
  via(s.port);
  (await netp.sshSocket({ host: "srv-a.example", port: 22 })).destroy();
  (await netp.sshSocket({ host: "srv-b.example", port: 22 })).destroy();
  assert.notEqual(s.seen[0].user, s.seen[1].user);
  assert.equal(s.seen[0].atyp, 3);
  reset();
});

/* ---------------- Збій проксі ніколи не веде напряму ---------------- */

test("proxy down: outbound HTTP never reaches the target directly (kill switch on or off)", async () => {
  const t = await target();
  for (const killSwitch of [true, false]) {
    via(await deadPort(), { killSwitch });
    await assert.rejects(netp.netFetch(`http://127.0.0.1:${t.port}/`, { signal: AbortSignal.timeout(5000) }));
  }
  assert.equal(t.hits, 0);
  reset();
});

test("proxy refuses the request: outbound HTTP fails and the target is never contacted", async () => {
  const t = await target();
  const s = await fakeSocks({ refuse: true });
  via(s.port);
  await assert.rejects(netp.netFetch(`http://127.0.0.1:${t.port}/`, { signal: AbortSignal.timeout(5000) }));
  assert.equal(t.hits, 0);
  reset();
});

test("proxy down: SSH socket is refused by the kill switch, for the global and for a per-host proxy", async () => {
  via(await deadPort(), { killSwitch: true });
  await assert.rejects(netp.sshSocket({ host: "192.0.2.10", port: 22 }), /kill switch/);
  reset();
  await assert.rejects(netp.sshSocket({ host: "192.0.2.10", port: 22, proxy: { type: "socks5", host: "127.0.0.1", port: await deadPort() } }), /kill switch/);
});

test("HTTP CONNECT proxy: the host name is handed to the proxy, header injection is refused", async () => {
  const lines = [];
  const srv = net.createServer((c) => {
    c.on("error", () => {});
    c.once("data", (d) => {
      lines.push(d.toString("latin1"));
      c.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  closers.push(() => srv.close());
  const t = await target();
  netp.setNetConfig({ ...DIRECT, proxy: { type: "http", host: "127.0.0.1", port: srv.address().port, user: "", pass: "" } });
  await assert.rejects(netp.netFetch("https://connect-me.invalid/", { signal: AbortSignal.timeout(5000) }));
  assert.match(lines[0], /^CONNECT connect-me\.invalid:443 HTTP\/1\.1\r\n/);
  const before = lines.length;
  await assert.rejects(netp.dial("evil.example:22\r\nX-Injected: 1\r\n\r\nGET /", 22, proxyNow()));
  await assert.rejects(netp.dial("evil example", 22, proxyNow()));
  assert.equal(lines.length, before, "nothing malformed was sent");
  assert.equal(t.hits, 0);
  reset();
});

/* ---------------- Syslog: UDP/TCP/TLS ---------------- */

const syslogEvent = { kind: "incident", severity: "high", title: "test", text: "t", host: "h" };
const syslogInt = (config) => [{ id: "s1", type: "syslog", enabled: true, events: ["incident"], minSeverity: "info", config }];

async function udpListener() {
  const sock = dgram.createSocket("udp4");
  const got = [];
  sock.on("message", (m) => got.push(m.toString()));
  await new Promise((r) => sock.bind(0, "127.0.0.1", r));
  closers.push(() => sock.close());
  return { port: sock.address().port, got };
}

test("syslog UDP: without a proxy it works; with a proxy it is refused and nothing is sent", async () => {
  const u = await udpListener();
  reset();
  let [r] = await dispatch(syslogInt({ host: "127.0.0.1", port: u.port, protocol: "udp" }), syslogEvent);
  assert.equal(r.ok, true, r.error);
  await new Promise((x) => setTimeout(x, 100));
  assert.equal(u.got.length, 1);

  via((await fakeSocks({})).port);
  [r] = await dispatch(syslogInt({ host: "127.0.0.1", port: u.port, protocol: "udp" }), syslogEvent);
  assert.equal(r.ok, false);
  assert.match(r.error, /UDP/);
  await new Promise((x) => setTimeout(x, 100));
  assert.equal(u.got.length, 1, "no datagram left while the proxy is on");
  reset();
});

test("syslog TCP/TLS: goes through the proxy with the name resolved by the proxy", async () => {
  const sink = await target();
  const s = await fakeSocks({ to: sink });
  via(s.port);
  const a = await dispatch(syslogInt({ host: "syslog-tcp.invalid", port: sink.port, protocol: "tcp" }), syslogEvent);
  assert.equal(a[0].ok, true, a[0].error);
  assert.equal(s.seen[0].atyp, 3);
  assert.equal(s.seen[0].host, "syslog-tcp.invalid");
  const b = await dispatch(syslogInt({ host: "syslog-tls.invalid", port: sink.port, protocol: "tls" }), syslogEvent);
  assert.equal(b[0].ok, false); // мішень не говорить TLS; важливо, що ім'я пішло в проксі:
  assert.equal(s.seen[1].host, "syslog-tls.invalid");
  reset();
});

test("syslog TCP: proxy down means the collector is not contacted directly", async () => {
  let hits = 0;
  const srv = net.createServer((c) => {
    hits++;
    c.destroy();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  closers.push(() => srv.close());
  via(await deadPort(), { killSwitch: false });
  const [r] = await dispatch(syslogInt({ host: "127.0.0.1", port: srv.address().port, protocol: "tcp" }), syslogEvent);
  assert.equal(r.ok, false);
  assert.equal(hits, 0);
  reset();
});

/* ---------------- Інвентар вихідних шляхів ---------------- */

test("inventory: only the audited files open sockets or use fetch", () => {
  const ALLOWED = new Set(["netproxy.js", "db.js", "cli.js", "integrations.js"]);
  const PRIMS = /\b(?:fetch|ufetch)\(|\bnet\.connect\(|\btls\.connect\(|\bdgram\.createSocket\(|\bhttps?\.request\(|\bhttps?\.get\(|\bdns\.(?:lookup|resolve)|\bnew WebSocket\(|\bcreateConnection\(/;
  const bad = [];
  for (const f of fs.readdirSync(path.join(ROOT, "server")).filter((x) => x.endsWith(".js"))) {
    if (ALLOWED.has(f)) continue;
    const src = fs.readFileSync(path.join(ROOT, "server", f), "utf8");
    src.split("\n").forEach((line, i) => {
      if (!/^\s*(\/\/|\*)/.test(line) && PRIMS.test(line)) bad.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, [], "a new outbound path must go through netproxy.js and be listed in docs/security/TOR.md");
  // syslog не відкриває сокети сам, а питає політику проксі
  const integ = fs.readFileSync(path.join(ROOT, "server", "integrations.js"), "utf8").replace(/\/\/.*$/gm, "");
  assert.ok(!/\bnet\.connect\(|\btls\.connect\(/.test(integ), "integrations.js must not open TCP itself");
  assert.match(integ, /outboundViaProxy\(\)/, "UDP syslog must consult the proxy policy");
  // db.js ходить лише на 127.0.0.1 (тунель SSH)
  const db = fs.readFileSync(path.join(ROOT, "server", "db.js"), "utf8");
  assert.ok(!/http\.request\(\s*\{\s*host:(?![\s"]*127\.0\.0\.1)/.test(db));
});

/* ---------------- «Лише через проксі» і зависання ---------------- */

test("only through a proxy: without a proxy nothing goes direct (SSH, HTTP, syslog TCP and UDP, self-signed integrations)", async () => {
  const t = await target();
  netp.setNetConfig({ ...DIRECT, requireProxy: true });
  await assert.rejects(netp.sshSocket({ host: "127.0.0.1", port: t.port }), /Пряме зʼєднання заборонено/);
  await assert.rejects(netp.netFetch(`http://127.0.0.1:${t.port}/`), /Пряме зʼєднання заборонено/);
  await assert.rejects(netp.connectOutbound("127.0.0.1", t.port), /Пряме зʼєднання заборонено/);
  const event = { id: "e1", kind: "test", title: "t", text: "x", host: "h", severity: "critical", at: Date.now() };
  const udp = dgram.createSocket("udp4");
  let datagrams = 0;
  udp.on("message", () => datagrams++);
  await new Promise((r) => udp.bind(0, "127.0.0.1", r));
  closers.push(() => udp.close());
  const all = [
    { type: "syslog", config: { host: "127.0.0.1", port: udp.address().port, protocol: "udp" } },
    { type: "elastic", config: { url: `http://127.0.0.1:${t.port}`, index: "x", insecure: true } },
  ].map((i, n) => ({ id: String(n), name: i.type, enabled: true, minSeverity: "info", events: [], ...i }));
  const results = [];
  await dispatch(all, event, { force: true, onStatus: (id, st) => results.push(st) });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(results.length, 2);
  assert.ok(results.every((r) => r.ok === false), JSON.stringify(results));
  assert.equal(t.hits + datagrams, 0);
  reset();
});

test("only through a proxy: a dead proxy blocks SSH even with the kill switch off", async () => {
  const port = await deadPort();
  via(port, { killSwitch: false, requireProxy: true });
  await assert.rejects(netp.sshSocket({ host: "127.0.0.1", port: 22 }));
  via(port, { killSwitch: true, applySsh: false, requireProxy: true });
  await assert.rejects(netp.sshSocket({ host: "127.0.0.1", port: 22 }), /Пряме зʼєднання заборонено/);
  reset();
});

test("before the network settings are read nothing connects", () => {
  const code = 'const n = await import("./server/netproxy.js"); for (const f of [() => n.sshSocket({ host: "127.0.0.1", port: 9 }), () => n.netFetch("http://127.0.0.1:9/"), () => n.connectOutbound("127.0.0.1", 9)]) console.log(await f().then(() => "open", (e) => e.message));';
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.stdout.match(/маршрут ще не завантажено/g)?.length, 3, r.stdout + r.stderr);
});

test("a proxy that closes the connection halfway gives an error, not an endless wait", async () => {
  const srv = net.createServer((c) => c.once("data", () => c.end()));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  closers.push(() => srv.close());
  for (const type of ["socks5", "http"]) {
    const p = { type, host: "127.0.0.1", port: srv.address().port };
    const late = new Promise((r) => setTimeout(r, 3000, "still waiting").unref());
    assert.match(await Promise.race([netp.dial("srv.invalid", 22, p, 1000).catch((e) => e.message), late]), /Проксі закрив зʼєднання/, type);
  }
});

/* ---------------- Сідінг із середовища ---------------- */

test("LEMONSEES_SOCKS5 parsing: host:port, brackets for IPv6, optional scheme; garbage fails closed", () => {
  assert.deepEqual(netp.parseEnvProxy({ LEMONSEES_SOCKS5: "tor:9050" }), { type: "socks5", host: "tor", port: 9050, user: "", pass: "" });
  assert.deepEqual(netp.parseEnvProxy({ LEMONSEES_SOCKS5: "socks5h://127.0.0.1:9150" }), { type: "socks5", host: "127.0.0.1", port: 9150, user: "", pass: "" });
  assert.equal(netp.parseEnvProxy({ LEMONSEES_SOCKS5: "[::1]:9050" }).host, "::1");
  assert.equal(netp.parseEnvProxy({}), null);
  assert.equal(netp.parseEnvProxy({ LEMONSEES_SOCKS5: "  " }), null);
  for (const bad of ["tor", "tor:0", "tor:99999", "tor:abc", ":9050", "a b:9050", "http://tor:9050", "tor:9050/x", "tor:9050\r\nX"]) {
    assert.throws(() => netp.parseEnvProxy({ LEMONSEES_SOCKS5: bad }), /LEMONSEES_SOCKS5/, bad);
  }
});

test("env-locked network: the proxy, kill switch and routing flags cannot be weakened at runtime", () => {
  const p = netp.parseEnvProxy({ LEMONSEES_SOCKS5: "tor:9050" });
  const locked = netp.lockNetwork({ ...DIRECT, applySsh: false, applyOutbound: false, killSwitch: false, requireProxy: false, hardenedCrypto: false }, p);
  assert.equal(locked.proxy.host, "tor");
  assert.deepEqual([locked.applySsh, locked.applyOutbound, locked.killSwitch, locked.requireProxy], [true, true, true, true]);
  assert.equal(locked.hardenedCrypto, false, "unrelated settings stay the analyst's choice");
  assert.equal(locked.lockedByEnv, true);
  assert.equal(netp.lockNetwork({ ...DIRECT }, null).lockedByEnv, undefined);
});

/* ---------------- Відбиток веб-режиму (справжній двигун) ---------------- */

/** Запущеним вважаємо двигун, що надрукував власну адресу: вибраний порт міг встигнути зайняти двигун з іншого тесту. */
async function startEngine(env) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = await new Promise((res) => {
      const s = net.createServer().listen(0, "127.0.0.1", () => {
        const p = s.address().port;
        s.close(() => res(p));
      });
    });
    const child = spawn(process.execPath, ["server/index.js", "--no-open"], {
      cwd: ROOT,
      env: { ...process.env, LEMONSEES_PORT: String(port), LEMONSEES_HOST: "127.0.0.1", SHOK_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "ls-tor-cfg-")), NODE_TEST_CONTEXT: undefined, ...env },
      stdio: ["ignore", "pipe", "inherit"],
    });
    closers.push(() => child.kill());
    const started = await new Promise((res) => {
      let out = "";
      child.stdout.on("data", (b) => { out += b; if (out.includes(`:${port}`)) res(true); });
      child.once("exit", () => res(false));
    });
    if (started) return { base: `http://127.0.0.1:${port}`, child };
  }
  throw new Error("engine did not start on a free port in 5 attempts");
}

test("engine fingerprint: no X-Powered-By, version only after sign-in, generic 404 and error bodies", async () => {
  const token = "t".repeat(32);
  const { base } = await startEngine({ LEMONSEES_TOKEN: token });
  const anon = await fetch(base + "/api/info");
  assert.equal(anon.headers.get("x-powered-by"), null);
  const info = await anon.json();
  assert.deepEqual(Object.keys(info).sort(), ["auth", "authed"]);
  assert.equal(info.authed, false);

  const login = await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const full = await (await fetch(base + "/api/info", { headers: { cookie } })).json();
  assert.match(full.version, /^\d+\.\d+\.\d+/);
  assert.ok("commit" in full);

  for (const [method, p, headers, body] of [
    ["POST", "/nope", {}, undefined],
    ["DELETE", "/api/nope", { cookie }, undefined],
    ["GET", "/api/nope", { cookie }, undefined],
    ["GET", "/assets/missing-0000.js", {}, undefined],
    ["POST", "/api/network", { cookie, "content-type": "application/json" }, "{bad json"],
  ]) {
    const r = await fetch(base + p, { method, headers, body });
    const text = await r.text();
    assert.ok([400, 404].includes(r.status), `${method} ${p} -> ${r.status}`);
    assert.ok(!/Cannot (GET|POST|DELETE)|Express|SyntaxError|node_modules|at .*\.js:\d+/i.test(text), `${method} ${p}: ${text.slice(0, 120)}`);
    assert.ok(text.length < 80, text);
    assert.equal(r.headers.get("x-powered-by"), null);
  }
});

test("engine: without a token the local UI still sees the full /api/info", async () => {
  const { base } = await startEngine({});
  const info = await (await fetch(base + "/api/info")).json();
  assert.ok(info.version && info.authed === true);
});

test("engine: LEMONSEES_SOCKS5 seeds Tor routing with the kill switch and the UI cannot weaken it", async () => {
  const { base } = await startEngine({ LEMONSEES_SOCKS5: "127.0.0.1:1" });
  const n = await (await fetch(base + "/api/network")).json();
  assert.equal(n.proxy.type, "socks5");
  assert.equal(n.proxy.host, "127.0.0.1");
  assert.equal(n.proxy.port, 1);
  assert.equal(n.killSwitch, true);
  assert.equal(n.lockedByEnv, true);
  const put = await fetch(base + "/api/network", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ proxy: { type: "none" }, killSwitch: false, applySsh: false, applyOutbound: false, hardenedCrypto: false }) });
  const after = await put.json();
  assert.equal(after.proxy.type, "socks5");
  assert.equal(after.killSwitch, true);
  assert.equal(after.applySsh, true);
  assert.equal(after.applyOutbound, true);
  assert.equal(after.hardenedCrypto, false);
  const again = await (await fetch(base + "/api/network")).json();
  assert.equal(again.proxy.type, "socks5");
  // відновлення копії, у якій проксі немає, теж не знімає замок
  const post = (p, body) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const passphrase = "correct horse battery staple";
  const blob = await post("/api/backup/export", { full: true, passphrase });
  assert.equal((await post("/api/backup/import", { blob, passphrase, restore: true })).restored, true);
  // справжній вихідний запит іде в проксі (тут порт 1, мертвий), а не напряму
  const egress = await fetch(base + "/api/network/test", { method: "POST" });
  assert.equal(egress.status, 502);
});

test("engine: a malformed LEMONSEES_SOCKS5 stops the engine instead of running unprotected", () => {
  const r = spawnSync(process.execPath, ["server/index.js", "--no-open"], { cwd: ROOT, env: { ...process.env, LEMONSEES_PORT: "0", SHOK_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "ls-tor-bad-")), LEMONSEES_SOCKS5: "not a proxy", NODE_TEST_CONTEXT: undefined }, encoding: "utf8", timeout: 20000 });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /LEMONSEES_SOCKS5/);
});

/** Двигун із одним збереженим сервером; повертає кількість прямих підключень до нього. */
async function directHits({ network, env = {}, damage }) {
  let hits = 0;
  const srv = net.createServer((c) => (hits++, c.destroy()));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  closers.push(() => srv.close());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-tor-boot-"));
  fs.writeFileSync(path.join(dir, "network.json"), JSON.stringify(network));
  damage?.(dir);
  fs.writeFileSync(path.join(dir, "hosts.json"), JSON.stringify({ hosts: [{ id: "h_1", name: "a", host: "127.0.0.1", port: srv.address().port, user: "u", authType: "password", password: "x", interval: 5 }] }));
  const { base } = await startEngine({ SHOK_CONFIG_DIR: dir, ...env });
  // чекаємо, доки двигун справді спробує підключитися: інакше нуль нічого не доводить
  let host;
  for (let i = 0; i < 50 && !["error", "offline"].includes(host?.status); i++) {
    await new Promise((r) => setTimeout(r, 100));
    host = (await (await fetch(base + "/api/state")).json()).hosts?.[0];
  }
  assert.ok(["error", "offline"].includes(host?.status), JSON.stringify(host));
  return { hits, network: await (await fetch(base + "/api/network")).json() };
}
const DEAD = { ...DIRECT, proxy: { type: "socks5", host: "127.0.0.1", port: 1, user: "", pass: "" } };

test("engine start: with a saved proxy or GLINKO_SOCKS5 not even the first connection goes direct", async () => {
  const [saved, env, plain] = await Promise.all([directHits({ network: DEAD }), directHits({ network: DIRECT, env: { LEMONSEES_SOCKS5: "127.0.0.1:1" } }), directHits({ network: DIRECT })]);
  assert.equal(saved.hits, 0, "saved proxy");
  assert.equal(env.hits, 0, "proxy from the environment");
  assert.ok(plain.hits > 0, "control: without a proxy the server is reached, so the zeros above mean something");
});

test("engine start: damaged network settings block direct connections instead of forgetting the proxy", async () => {
  const r = await directHits({ network: DEAD, damage: (dir) => fs.writeFileSync(path.join(dir, "network.json"), "{ not json") });
  assert.equal(r.hits, 0);
  assert.equal(r.network.requireProxy, true);
});
