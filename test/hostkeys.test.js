// Ключ хоста: known_hosts аналітика (вектори з реального ssh-keygen 9.6), рішення про підключення, ручне закріплення
// і повний шлях через ssh2 до справжнього SSH-сервера в процесі.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ssh2 from "ssh2";
import { globMatch, hostsMatch, keyType, knownHostsName, knownHostsVerdict, loadKnownHosts, normalizeFingerprint, parseKnownHosts } from "../server/hostkeys.js";
import { HostConnection, fingerprint, setSshHooks, verifyHostKey } from "../server/ssh.js";
import { setNetConfig, getNetConfig } from "../server/netproxy.js";

// config.js пише в теку налаштувань: лише тимчасова
process.env.SHOK_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kh-config-"));
const { sanitizeHost } = await import("../server/config.js");

// Згенеровано: ssh-keygen -t ed25519 / -t ecdsa; `ssh-keygen -H`; відбитки з `ssh-keygen -lf`
const ED = "AAAAC3NzaC1lZDI1NTE5AAAAIA3XwxnaH6UBaBGyHTfrI8nBNyWgl61ETZ4Vmnkhpeoo";
const ED_FP = "SHA256:7tUJhuDSXWTGNYcMDh+H+np05l1tY6DoPN82poU5E8c";
const EC = "AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBLZXSqXzbfN4ksPRLe5UdDoV4JTNF+UHckEhIaWjBx/O7Kut5A5RWcsZUGy4qFYAymgZY3NcCO7isMSmFWnxRbE=";
const EC_FP = "SHA256:6r0Zsh3lYrR8YF5lTVb6Gu2q7XTHE5usrM3UQboHAXg";
const HASHED = `|1|uNQJTqJYPyNcpVHJaAC7w2UZyjQ=|cOEJAMacO0rf4P1kRenokgBuJC0= ssh-ed25519 ${ED}
|1|yj5LDN25ABqvmTg+ifdC6HSkHFA=|TGRRCdWFDwFqvzH5irCwxEIejkQ= ecdsa-sha2-nistp256 ${EC}
`;
const PLAIN = `example.org ssh-ed25519 ${ED}\n[example.org]:2222 ecdsa-sha2-nistp256 ${EC}\n`;
const ed = Buffer.from(ED, "base64");
const ec = Buffer.from(EC, "base64");
// ssh2 sometimes writes a generated private key that its own parseKey cannot read back (seen on Windows CI):
// take a pair it can read, and the public blob straight from the OpenSSH public line
function readablePair() {
  for (let i = 0; i < 20; i++) {
    const k = ssh2.utils.generateKeyPairSync("ed25519");
    if (!(ssh2.utils.parseKey(k.private) instanceof Error)) return k;
  }
  throw new Error("ssh2 produced no readable key in 20 tries");
}
const blobOf = (pub) => Buffer.from(pub.trim().split(/\s+/)[1], "base64");
const other = blobOf(ssh2.utils.generateKeyPairSync("ed25519").public);

test("fingerprints are the same as ssh-keygen -lf", () => {
  assert.equal(fingerprint(ed), ED_FP);
  assert.equal(fingerprint(ec), EC_FP);
  assert.equal(keyType(ed), "ssh-ed25519");
  assert.equal(keyType(ec), "ecdsa-sha2-nistp256");
  assert.equal(keyType(Buffer.from([0, 0, 0, 200, 1])), "");
});

test("hashed entries written by ssh-keygen -H match the right name and port, and only those", () => {
  const e = parseKnownHosts(HASHED);
  assert.equal(e.length, 2);
  assert.equal(knownHostsVerdict(e, "example.org", 22, ed).status, "match");
  assert.equal(knownHostsVerdict(e, "EXAMPLE.org", 22, ed).status, "match", "host names compare without case, as in OpenSSH");
  assert.equal(knownHostsVerdict(e, "example.org", 2222, ec).status, "match");
  assert.equal(knownHostsVerdict(e, "example.org", 2222, ed).status, "unknown", "port 2222 has only an ECDSA key: another type is unknown, not a mismatch");
  assert.equal(knownHostsVerdict(e, "example.net", 22, ed).status, "unknown");
});

test("plain entries give the same verdicts as hashed ones", () => {
  const e = parseKnownHosts(PLAIN);
  assert.equal(knownHostsVerdict(e, "example.org", 22, ed).status, "match");
  assert.equal(knownHostsVerdict(e, "example.org", 2222, ec).status, "match");
});

test("a different key of the same type is a mismatch and names the line", () => {
  const v = knownHostsVerdict(parseKnownHosts(`# comment\n${PLAIN}`), "example.org", 22, other);
  assert.equal(v.status, "mismatch");
  assert.equal(v.line, 2);
});

test("@revoked blocks the key wherever it stands in the file, even after a matching line", () => {
  const e = parseKnownHosts(`example.org ssh-ed25519 ${ED}\n@revoked * ssh-ed25519 ${ED}\n`);
  assert.equal(knownHostsVerdict(e, "example.org", 22, ed).status, "revoked");
  assert.equal(knownHostsVerdict(e, "anything.example", 22, ed).status, "revoked");
});

test("@cert-authority lines are not taken as host keys", () => {
  const e = parseKnownHosts(`@cert-authority example.org ssh-ed25519 ${ED}\n`);
  assert.equal(knownHostsVerdict(e, "example.org", 22, ed).status, "unknown");
});

test("patterns: wildcards, comma lists and negation", () => {
  assert.ok(hostsMatch("*.example.org", "web.example.org"));
  assert.ok(!hostsMatch("*.example.org", "example.org"));
  assert.ok(hostsMatch("web?.example.org,db.example.org", "web1.example.org"));
  assert.ok(hostsMatch("web?.example.org,db.example.org", "db.example.org"));
  assert.ok(!hostsMatch("*.example.org,!bad.example.org", "bad.example.org"));
  assert.ok(hostsMatch("[203.0.113.7]:2222", knownHostsName("203.0.113.7", 2222)));
  assert.equal(knownHostsName("Host", 22), "host");
});

test("glob matching stays fast on hostile patterns (no RegExp backtracking)", () => {
  const t0 = Date.now();
  assert.equal(globMatch("*a*a*a*a*a*a*a*a*a*a*a*b", "a".repeat(4000)), false);
  assert.ok(Date.now() - t0 < 500);
});

test("broken lines are skipped: bad base64, type that does not match the blob, missing fields, overlong", () => {
  const e = parseKnownHosts(
    [`example.org ssh-ed25519 not*base64`, `example.org ssh-rsa ${ED}`, `example.org ssh-ed25519`, `@unknown example.org ssh-ed25519 ${ED}`, `x ${"A".repeat(20000)}`, `ok.example ssh-ed25519 ${ED}`].join("\n"),
  );
  assert.deepEqual(e.map((x) => x.hosts), ["ok.example"]);
});

test("loadKnownHosts reads the given files and skips missing ones", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kh-"));
  const f = path.join(dir, "known_hosts");
  fs.writeFileSync(f, HASHED);
  const e = loadKnownHosts([path.join(dir, "nope"), f]);
  assert.equal(e.length, 2);
  assert.equal(e[0].file, f);
});

/* ---------- рішення ---------- */
const kh = (status) => () => ({ status, line: 3, file: "/home/a/.ssh/known_hosts" });

test("pinned key that matches is allowed; a different one is blocked in strict mode", () => {
  assert.deepEqual(verifyHostKey({ hostKey: ED_FP }, ed, true, kh("unknown")).allow, true);
  const d = verifyHostKey({ hostKey: ED_FP }, other, true, kh("unknown"));
  assert.equal(d.allow, false);
  assert.equal(d.change.blocked, true);
  assert.match(d.message, /MITM/);
});

test("non-strict mode lets a changed key through but still reports it (no silent acceptance)", () => {
  const d = verifyHostKey({ hostKey: ED_FP }, other, false, kh("unknown"));
  assert.equal(d.allow, true);
  assert.deepEqual([d.change.expected, d.change.blocked], [ED_FP, false]);
  assert.equal(d.pin, false, "the pinned key is not replaced by itself");
});

test("first contact: known_hosts match pins with source known_hosts, no entry pins as tofu", () => {
  const m = verifyHostKey({}, ed, true, kh("match"));
  assert.deepEqual([m.allow, m.pin, m.source], [true, true, "known_hosts"]);
  const u = verifyHostKey({}, ed, true, kh("unknown"));
  assert.deepEqual([u.allow, u.pin, u.source], [true, true, "tofu"]);
});

test("first contact: a known_hosts mismatch is blocked in strict mode and names the file and line", () => {
  const d = verifyHostKey({}, ed, true, kh("mismatch"));
  assert.equal(d.allow, false);
  assert.equal(d.pin, false);
  assert.match(d.message, /known_hosts:3/);
});

test("a revoked key is blocked even with strict host keys off", () => {
  const d = verifyHostKey({}, ed, false, kh("revoked"));
  assert.equal(d.allow, false);
  assert.equal(d.change.source, "revoked");
});

test("a pinned key that is revoked later is blocked too", () => {
  const d = verifyHostKey({ hostKey: ED_FP }, ed, false, kh("revoked"));
  assert.equal(d.allow, false);
  assert.equal(d.change.source, "revoked");
});

test("first contact with strict host keys off: a key that known_hosts contradicts is let through but never pinned", () => {
  const d = verifyHostKey({}, ed, false, kh("mismatch"));
  assert.deepEqual([d.allow, d.pin, d.change.blocked], [true, false, false]);
});

test("a failing known_hosts reader falls back to first-use trust, it does not crash the connection", () => {
  const d = verifyHostKey({}, ed, true, () => {
    throw new Error("EACCES");
  });
  assert.deepEqual([d.allow, d.source], [true, "tofu"]);
});

/* ---------- ручне закріплення ---------- */
test("expected fingerprint: accepted from ssh-keygen output, refused when malformed", () => {
  assert.equal(normalizeFingerprint(ED_FP), ED_FP);
  assert.equal(normalizeFingerprint(ED_FP.slice(7)), ED_FP);
  assert.equal(normalizeFingerprint(""), "");
  assert.throws(() => normalizeFingerprint("SHA256:short"));
  assert.throws(() => normalizeFingerprint("MD5:aa:bb"));
  assert.equal(normalizeFingerprint(ED_FP + "="), ED_FP, "base64 padding is accepted");
  const t0 = Date.now();
  assert.throws(() => normalizeFingerprint("SHA256:" + "=".repeat(100000) + "x"));
  assert.ok(Date.now() - t0 < 200, "long input is refused before any parsing");
});

test("a host saved with an expected fingerprint is pinned before the first connection; reset clears it", () => {
  const h = sanitizeHost({ host: "203.0.113.7", authType: "password", password: "x", expectedHostKey: ED_FP });
  assert.equal(h.hostKey, ED_FP);
  assert.equal(sanitizeHost({ host: "203.0.113.7", authType: "password", password: "x", resetHostKey: true }, h).hostKey, "");
  assert.equal(sanitizeHost({ host: "203.0.113.7", authType: "password", password: "x" }, h).hostKey, ED_FP, "an edit without the field keeps the pin");
  assert.throws(() => sanitizeHost({ host: "203.0.113.7", authType: "password", password: "x", expectedHostKey: "nonsense" }));
});

/* ---------- повний шлях через ssh2 ---------- */
async function server() {
  const hostKey = readablePair();
  const srv = new ssh2.Server({ hostKeys: [hostKey.private] }, (client) => {
    client.on("authentication", (ctx) => (ctx.method === "password" && ctx.password === "pw" ? ctx.accept() : ctx.reject(["password"])));
    client.on("ready", () => client.on("session", (accept) => accept().on("exec", (acc) => {
      const s = acc();
      s.write("ok\n");
      s.exit(0);
      s.end();
    })));
    client.on("error", () => {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const blob = blobOf(hostKey.public);
  return { srv, port: srv.address().port, blob, fp: fingerprint(blob) };
}

function connectWith(cfg, knownHostsText) {
  const events = { pins: [], changes: [] };
  setSshHooks({
    knownHosts: (c, key) => knownHostsVerdict(parseKnownHosts(knownHostsText), c.host, c.port, key),
    onHostKey: (id, fp, source) => events.pins.push({ fp, source }),
    onHostKeyChange: (id, ch) => events.changes.push(ch),
  });
  const conn = new HostConnection({ id: "h1", host: "127.0.0.1", user: "u", authType: "password", password: "pw", ...cfg });
  conn.scheduleReconnect = () => {};
  return { conn, events, run: () => conn.connect().then(() => "connected", (e) => `refused: ${conn.lastError || e.message}`) };
}

test("end to end: known_hosts with the right key pins it; with a wrong key the connection is refused", async () => {
  const saved = getNetConfig();
  setNetConfig({ ...saved, strictHostKeys: true });
  const s = await server();
  try {
    const good = connectWith({ port: s.port }, `[127.0.0.1]:${s.port} ssh-ed25519 ${s.blob.toString("base64")}\n`);
    assert.equal(await good.run(), "connected");
    assert.deepEqual(good.events.pins, [{ fp: s.fp, source: "known_hosts" }]);
    good.conn.dispose();

    const bad = connectWith({ port: s.port }, `[127.0.0.1]:${s.port} ssh-ed25519 ${other.toString("base64")}\n`);
    const r = await bad.run();
    assert.match(r, /^refused: .*known_hosts/);
    assert.equal(bad.events.pins.length, 0);
    assert.equal(bad.events.changes[0].blocked, true);
    bad.conn.dispose();

    const pinnedElse = connectWith({ port: s.port, hostKey: ED_FP }, "");
    assert.match(await pinnedElse.run(), /^refused: .*MITM/);
    pinnedElse.conn.dispose();
  } finally {
    setNetConfig(saved);
    s.srv.close();
  }
});
