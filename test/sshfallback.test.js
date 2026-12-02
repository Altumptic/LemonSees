// SSH-гігієна без ядра: JS-дзеркало (server/sshfallback.js) має давати ТОЙ САМИЙ результат, що й Rust (core/.../ssh.rs).
// Головний тест диференційний: однакові згенеровані дані → ядро й дзеркало → глибоке порівняння. Якщо ядра немає, він пропускається.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { core } from "../server/core/index.js";
import { parseHost, judge, fingerprint, b64Decode } from "../server/sshfallback.js";

const have = core.available();
const NOW = 1_793_780_101;
const NOW_MS = NOW * 1000;

// Реальні ключі (ssh-keygen), як у test/hygiene.test.js
const ED = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOsaPnH+kDs2S8IZea60Y+gd2+FeoTvbpM+ECev87Q4g alice@laptop";
const ECDSA = "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBDPW7fodqxG5H2HDLpeq4YhvkOgUad3nxkxbSOlLG7OjRgFLxHhL/U+RrJ5INlM9SqrhHheDZnObyvKiUy5cY80= carol@ci";
const RSA1024 = "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAAAgQDV4SEBmw/0d+fJs3/dt3d/YhyJBTZw2bqycX2J2RlJ43WJ7pPPmJSmTLHMsM4Mfu6eEFz57oY8w7ZQwK8c/Gli/7RYoBFRrrn177af4JQfBYVoaBiT1A71gd5JWOssvuFzV6b6lqqnAlVpk8BA817jBUpW+bJ5rsFaYMAKCxHtwQ== old@weak";

const base = (text, over = {}) => ({ sshd_text: "", sshd_source: "unavailable", keys: [{ user: "alice", path: "/home/alice/.ssh/authorized_keys", text }], oldest_line: "", now_ms: NOW_MS, tz_offset_min: 0, seed: 1, ...over });

test("known keys: type, size, fingerprint and options are what ssh-keygen reports", () => {
  const h = parseHost(base([ED, ECDSA, RSA1024, `from="10.0.0.0/8",command="/bin/true x",restrict ${ED}`].join("\n")));
  assert.deepEqual(h.keys.map((k) => [k.key_type, k.bits]), [["ssh-ed25519", 256], ["ecdsa-sha2-nistp256", 256], ["ssh-rsa", 1024], ["ssh-ed25519", 256]]);
  assert.match(h.keys[0].fingerprint, /^SHA256:[A-Za-z0-9+/]{43}$/);
  assert.deepEqual([h.keys[3].from_restricted, h.keys[3].forced_command, h.keys[3].restricted], [true, true, true], "quoted option values with spaces and commas do not confuse the parser");
  assert.equal(h.keys[3].comment, "alice@laptop");
});

test("sshd: effective settings, defaults only for a file, Match stops a file", () => {
  const t = "PermitRootLogin = Yes\npasswordauthentication no\nmaxauthtries 9\nPermitRootLogin no\nMatch User bob\nPasswordAuthentication yes\n";
  const f = parseHost(base("", { sshd_source: "file", sshd_text: t }));
  assert.equal(f.settings.permitrootlogin, "yes", "the first value wins, case-insensitive, '=' allowed");
  assert.equal(f.settings.passwordauthentication, "no", "nothing after Match");
  assert.ok(f.defaulted.includes("x11forwarding") && !f.defaulted.includes("maxauthtries"));
  const e = parseHost(base("", { sshd_source: "sshd -T", sshd_text: "permitrootlogin without-password\nmatch all\nx11forwarding yes" }));
  assert.equal(e.settings.permitrootlogin, "prohibit-password");
  assert.equal(e.settings.x11forwarding, "yes", "sshd -T has no Match blocks to stop at");
  assert.deepEqual(e.defaulted, []);
  assert.equal(parseHost(base("", { sshd_source: "bogus" })).sshd_source, "unavailable");
});

test("garbage never throws and bad lines are counted", () => {
  const h = parseHost(base(["# c", "", "nonsense", "ssh-ed25519 !!!!", "ssh-ed25519 AAAA", ED].join("\r\n")));
  assert.equal(h.keys.length, 1);
  assert.equal(h.skipped_lines, 3);
  for (const bad of [null, undefined, {}, { keys: "x" }, { keys: [null, 5] }]) assert.doesNotThrow(() => parseHost(bad ?? {}));
  assert.doesNotThrow(() => judge({}));
  assert.doesNotThrow(() => judge({ hosts: [null, 5, {}] }));
});

test("base64 and fingerprint helpers match Node's own", () => {
  const blob = crypto.randomBytes(77);
  assert.deepEqual(Buffer.from(b64Decode(blob.toString("base64"))), blob);
  assert.deepEqual(Buffer.from(b64Decode(blob.toString("base64").replace(/=+$/, ""))), blob, "padding is optional");
  assert.equal(b64Decode("A"), null);
  assert.equal(b64Decode("AB$D"), null);
  assert.equal(fingerprint(blob), `SHA256:${crypto.createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`);
});

// ---------- диференційний тест ----------

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const wire = (b) => Buffer.concat([Buffer.from([(b.length >>> 24) & 255, (b.length >>> 16) & 255, (b.length >>> 8) & 255, b.length & 255]), b]);
const str = (s) => wire(Buffer.from(s));
const mp = (bits) => {
  const bytes = Math.ceil(bits / 8);
  const b = crypto.randomBytes(bytes);
  b[0] = (b[0] & (0xff >> (8 * bytes - bits))) | (1 << ((bits - 1) % 8));
  return b;
};

function genBlob(r, type) {
  switch (type) {
    case "ssh-rsa": return Buffer.concat([str(type), wire(Buffer.from([1, 0, 1])), wire(Buffer.concat([r() < 0.5 ? Buffer.from([0]) : Buffer.alloc(0), mp(pick(r, [512, 1024, 1023, 2047, 2048, 3072, 4096, 8]))]))]);
    case "ssh-dss": return Buffer.concat([str(type), wire(mp(pick(r, [1024, 512]))), wire(mp(160)), wire(mp(1024)), wire(mp(1024))]);
    case "ecdsa-sha2-nistp256": return Buffer.concat([str(type), str("nistp256"), wire(crypto.randomBytes(65))]);
    case "ecdsa-sha2-nistp384": return Buffer.concat([str(type), str("nistp384"), wire(crypto.randomBytes(97))]);
    case "ecdsa-sha2-nistp521": return Buffer.concat([str(type), str("nistp521"), wire(crypto.randomBytes(133))]);
    default: return Buffer.concat([str(type), wire(crypto.randomBytes(32))]);
  }
}
const TYPES = ["ssh-rsa", "ssh-dss", "ssh-ed25519", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521", "sk-ssh-ed25519@openssh.com", "sk-ecdsa-sha2-nistp256@openssh.com"];
const OPTS = ["", "", "", 'from="10.0.0.0/8,!10.1.1.1"', 'command="echo a b, c"', "restrict", 'no-pty,from="a b",command="x \\" y"', 'FROM="*"', 'environment="A=1,B=2",restrict', 'command="unterminated', "no-port-forwarding,,command=x", 'from="a\\'];
const COMMENTS = ["", "alice@laptop", "  spaced  ", "ключ-Олі", "x".repeat(300), "emoji 🔑 key", "tab\tinside", "ÄÖ"];

function genLine(r, fps) {
  const roll = r();
  if (roll < 0.04) return "";
  if (roll < 0.08) return "# a comment line";
  if (roll < 0.12) return pick(r, ["garbage", "ssh-ed25519", "ssh-ed25519 !!!!", "ssh-ed25519 AAAA x", " ssh-ed25519", "x".repeat(17_000)]);
  const type = pick(r, TYPES);
  let blob = genBlob(r, type);
  if (roll < 0.17) blob = blob.subarray(0, Math.floor(r() * blob.length)); // обрізаний blob
  let declared = type;
  if (roll > 0.17 && roll < 0.21) declared = pick(r, TYPES); // тип у рядку не збігається з blob
  let b64 = blob.toString("base64");
  if (r() < 0.3) b64 = b64.replace(/=+$/, "");
  if (r() < 0.04) b64 = b64.slice(0, -1);
  const o = pick(r, OPTS);
  const c = pick(r, COMMENTS);
  const line = `${o ? o + " " : ""}${declared} ${b64}${c ? (r() < 0.5 ? " " : "\t") + c : ""}`;
  fps.push({ user: null, blob });
  return r() < 0.1 ? `  ${line}  ` : line;
}

const SSHD = ["PermitRootLogin yes", "permitrootlogin no", "PermitRootLogin=prohibit-password", "PasswordAuthentication yes", "passwordauthentication no", "PermitEmptyPasswords yes", "MaxAuthTries 3", "MaxAuthTries 10", "maxauthtries +8", "MaxAuthTries x", "MaxAuthTries 99999999999", "X11Forwarding yes", "PubkeyAuthentication no", "KbdInteractiveAuthentication yes", "Port 22", "# PermitRootLogin yes", "  ", "Match User bob", "Match all", 'PermitRootLogin "yes"', "PermitRootLogin without-password", "PermitRootLogin\tYES  ", "Ünïcode Yes", "PermitRootLogin ÀÉÎ", "X11Forwarding İYES", "x".repeat(1500)];

function genUsage(r, users, fps, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = fps.length && r() < 0.7 ? pick(r, fps) : null;
    const fp = f ? fingerprint(f.blob) : `SHA256:${crypto.randomBytes(32).toString("base64").replace(/=+$/, "")}`;
    const days = Math.floor(r() * 400);
    const d = new Date(NOW_MS - days * 86_400_000 - Math.floor(r() * 86_400_000));
    const stamp = r() < 0.5 ? d.toISOString().replace(/\.\d+Z$/, "+0000") : `${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ${String(d.getUTCDate()).padStart(2)} ${d.toISOString().slice(11, 19)}`;
    out.push(`${stamp} srv sshd[${i}]: Accepted publickey for ${pick(r, users)} from 198.51.100.${i % 250} port 4${i} ssh2: ED25519 ${fp}`);
    if (r() < 0.1) out.push(`${stamp} srv sshd[${i}]: Accepted password for ${pick(r, users)} from 198.51.100.1 port 1 ssh2`);
    if (r() < 0.05) out.push(`${stamp} srv sshd[1]: Accepted publickey for ${pick(r, users)} from x`);
  }
  return out.join(r() < 0.2 ? "\r\n" : "\n") + (r() < 0.5 ? "\n" : "");
}

function genHost(r) {
  const users = ["alice", "bob", "root", "deploy", "ключ", "", "a".repeat(80)];
  const fps = [];
  const files = Array.from({ length: 1 + Math.floor(r() * 4) }, () => {
    const user = pick(r, users);
    const unreadable = r() < 0.1;
    const text = Array.from({ length: Math.floor(r() * 12) }, () => genLine(r, fps)).join(r() < 0.2 ? "\r\n" : "\n") + (r() < 0.5 ? "\n" : "");
    return { user, path: `/home/${user}/.ssh/authorized_keys`, text, unreadable, truncated: r() < 0.05 };
  });
  const source = pick(r, ["sshd -T", "file", "unavailable", "weird"]);
  const sshd = Array.from({ length: Math.floor(r() * 10) }, () => pick(r, SSHD)).join(r() < 0.2 ? "\r\n" : "\n");
  const oldest = r() < 0.15 ? "garbage line" : `${new Date(NOW_MS - Math.floor(r() * 500 * 86_400_000)).toISOString().replace(/\.\d+Z$/, "+0000")} srv sshd[1]: x`;
  const tz = pick(r, [0, 120, -300, 330]);
  return { params: { sshd_text: sshd, sshd_source: source, keys: files, oldest_line: oldest, now_ms: NOW_MS, tz_offset_min: tz, seed: 7 }, usage: genUsage(r, users, fps, Math.floor(r() * 30)) };
}

const norm = (v) => JSON.parse(JSON.stringify(v));

test("DIFFERENTIAL: parse_host — the Rust core and the JS mirror agree on 400 generated hosts", { skip: !have }, () => {
  const r = rng(20261202);
  let keys = 0;
  let skipped = 0;
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const { params, usage } = genHost(r);
    const a = norm(core.sshParse(params, usage));
    const b = norm(parseHost(params, usage));
    assert.deepEqual(b, a, `host #${i}`);
    keys += a.keys.length;
    skipped += a.skipped_lines;
    for (const k of a.keys) seen.add(`${k.key_type}/${k.bits}`);
  }
  // чесна перевірка того, що генератор справді щось перевіряє, а не порівнює порожнечу
  assert.ok(keys > 500, `generator produced ${keys} keys`);
  assert.ok(skipped > 100, `generator produced ${skipped} bad lines`);
  assert.ok(seen.size >= 10, `generator covered ${seen.size} type/size combinations`);
});

const genExpected = (r, hosts) => {
  const all = hosts.flatMap((h) => h.keys.map((k) => k.fingerprint));
  if (!all.length || r() < 0.4) return [];
  return Array.from({ length: Math.floor(r() * 5) }, () => ({ fingerprint: r() < 0.9 ? pick(r, all) : `SHA256:${"B".repeat(43)}`, owner: pick(r, ["Alice", "", "Боб"]), purpose: "x", hosts: r() < 0.5 ? [] : [pick(r, ["h0", "h1", "zzz"])] }));
};

test("DIFFERENTIAL: judge — the Rust core and the JS mirror agree on 300 generated fleets", { skip: !have }, () => {
  const r = rng(77);
  let findings = 0;
  const codes = new Set();
  for (let i = 0; i < 300; i++) {
    const n = 1 + Math.floor(r() * 4);
    const parsed = Array.from({ length: n }, (_, j) => {
      const { params, usage } = genHost(r);
      const host = norm(core.sshParse(params, usage));
      // один и тот же ключ на нескольких хостах/акаунтах, чтобы сработали «общие» правила
      return { id: `h${j}`, name: pick(r, [`web-${j}`, "same", "Ключ-хост"]), error: r() < 0.12 ? pick(r, ["timeout", "", "x".repeat(300), "ошибка"]) : null, host };
    });
    if (n > 1 && r() < 0.6) {
      const shared = parsed[0].host.keys[0];
      if (shared) for (const p of parsed.slice(1)) p.host.keys.push({ ...shared, user: pick(r, ["alice", "bob"]) });
    }
    const input = { hosts: parsed, expected: genExpected(r, parsed.map((p) => p.host)), stale_days: pick(r, [0, 0, 7, 30, 180, 5, 99999]), now_ms: NOW_MS };
    const a = norm(core.sshJudge(input));
    const b = norm(judge(input));
    assert.deepEqual(b, a, `fleet #${i}`);
    findings += a.findings.length;
    for (const f of a.findings) codes.add(f.code);
  }
  assert.ok(findings > 400, `generator produced ${findings} findings`);
  assert.ok(codes.size >= 12, `generator exercised ${codes.size} different rules: ${[...codes].sort().join(", ")}`);
});

test("judge: caps and ordering", { skip: !have }, () => {
  const many = Array.from({ length: 600 }, (_, i) => ({ id: `h${i}`, name: `n${i}`, error: "down", host: {} }));
  const a = norm(core.sshJudge({ hosts: many, now_ms: NOW_MS }));
  assert.deepEqual(norm(judge({ hosts: many, now_ms: NOW_MS })), a);
  assert.equal(a.hosts_total, 500);
  assert.equal(a.truncated, true);
});

test("BOUNDARY: a key used exactly stale_days ago is stale, one day less is not (both engines)", { skip: !have }, () => {
  const day = 86_400_000;
  const mk = (ageMs) => {
    const host = parseHost({ ...base(ED), sshd_source: "sshd -T", sshd_text: "permitrootlogin no", oldest_line: new Date(NOW_MS - 400 * day).toISOString().replace(/\.\d+Z$/, "+0000") + " h sshd[1]: x" },
      `${new Date(NOW_MS - ageMs).toISOString().replace(/\.\d+Z$/, "+0000")} h sshd[1]: Accepted publickey for alice from 1.2.3.4 port 1 ssh2: ED25519 ${fingerprint(b64Decode(ED.split(" ")[1]))}`);
    const input = { hosts: [{ id: "a", name: "a", error: null, host }], stale_days: 30, now_ms: NOW_MS };
    const viaJs = judge(input).findings.filter((f) => f.code === "KEY_STALE").length;
    const viaCore = core.sshJudge(input).findings.filter((f) => f.code === "KEY_STALE").length;
    assert.equal(viaJs, viaCore);
    return viaJs;
  };
  assert.equal(mk(30 * day), 1, "exactly 30 days");
  assert.equal(mk(30 * day + 5000), 1);
  assert.equal(mk(29 * day + day - 1000), 0, "29 days 23h 59m");
});
