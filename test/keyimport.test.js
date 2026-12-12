// Імпорт очікуваних ключів з файлу: сувора розбірка, ліміти, відмова на приватних ключах, помилки не губляться.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.SHOK_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ls-keyimport-cfg-"));
const { parseExpectedFile, mergeExpected, MAX_BYTES, MAX_LINES, MAX_KEYS } = await import("../server/keyimport.js");
const { mountHygiene } = await import("../server/hygiene.js");
const { saveHygiene, loadHygiene } = await import("../server/config.js");

// Реальні публічні ключі й відбитки, звірені з `ssh-keygen -lf -E sha256`
const ED = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOsaPnH+kDs2S8IZea60Y+gd2+FeoTvbpM+ECev87Q4g alice@laptop";
const ED_FP = "SHA256:UO3e7fNaujDTrJHSSWU1MosxbDhkcfckgQiWWgGVt3o";
const ECDSA = "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBDPW7fodqxG5H2HDLpeq4YhvkOgUad3nxkxbSOlLG7OjRgFLxHhL/U+RrJ5INlM9SqrhHheDZnObyvKiUy5cY80= carol@ci";
const ECDSA_FP = "SHA256:6djpTzVZncUDyvu3a7EZQfOPCaanDGlNGXrHEe13Kow";
const RSA1024 = "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAAAgQDV4SEBmw/0d+fJs3/dt3d/YhyJBTZw2bqycX2J2RlJ43WJ7pPPmJSmTLHMsM4Mfu6eEFz57oY8w7ZQwK8c/Gli/7RYoBFRrrn177af4JQfBYVoaBiT1A71gd5JWOssvuFzV6b6lqqnAlVpk8BA817jBUpW+bJ5rsFaYMAKCxHtwQ== old@weak";
const RSA1024_FP = "SHA256:DmgzUgWSjsaRd0Nx+a2g4rWp6vXhaw95UWcg6vvKCCY";
const BOB_FP = "SHA256:cwwaTyq1czQRTe317HCvY1aRlYzaOBEOSvhxtjh4VYI";
const B64 = (key) => key.split(" ")[1];

test("authorized_keys lines give the same SHA-256 fingerprints as ssh-keygen", () => {
  const r = parseExpectedFile([ED, ECDSA, RSA1024].join("\n") + "\n");
  assert.equal(r.ok, true);
  assert.deepEqual(r.entries.map((e) => e.fingerprint), [ED_FP, ECDSA_FP, RSA1024_FP]);
  assert.deepEqual(r.entries.map((e) => e.owner), ["alice@laptop", "carol@ci", "old@weak"]);
  assert.ok(r.entries.every((e) => e.source === "key" && e.hosts.length === 0));
});

test("options before the key (even with quoted spaces) and CRLF line ends are handled", () => {
  const r = parseExpectedFile(`command="echo a b",no-pty,from="10.0.0.0/8" ${ED}\r\n# a comment\r\n\r\n${ECDSA}\r\n`);
  assert.equal(r.ok, true);
  assert.deepEqual(r.entries.map((e) => e.fingerprint), [ED_FP, ECDSA_FP]);
  assert.equal(r.skipped, 3, "comment and blank lines (including the trailing one)");
});

test("one fingerprint per line, with an optional owner", () => {
  const r = parseExpectedFile(`${ED_FP} Alice Admin\n${BOB_FP}\n`);
  assert.equal(r.ok, true);
  assert.deepEqual(r.entries.map((e) => [e.fingerprint, e.owner, e.source]), [[ED_FP, "Alice Admin", "fingerprint"], [BOB_FP, "", "fingerprint"]]);
});

test("invalid lines are reported with a line number and a code, never dropped silently, and never echoed", () => {
  const secret = "hunter2-do-not-leak";
  const text = [
    ED, // 1 ok
    `ssh-ed25519 !!!notbase64!!! ${secret}`, // 2
    `ssh-rsa ${B64(ED)} x`, // 3: тип не збігається з blob
    "SHA256:tooshort", // 4
    "MD5:aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99", // 5
    `ssh-ed25519-cert-v01@openssh.com AAAA ${secret}`, // 6
    `random words ${secret}`, // 7
    `command="unclosed ${ED}`, // 8
    ED, // 9: дублікат
    "ssh-ed25519", // 10: без blob
    `ssh-ed25519 ${B64(ED).slice(0, 30)}`, // 11: обрізаний
    `ssh-foo AAAA ${secret}`, // 12: невідомий тип
  ].join("\n");
  const r = parseExpectedFile(text);
  assert.equal(r.ok, false);
  assert.equal(r.entries.length, 1);
  const code = (line) => r.errors.find((e) => e.line === line)?.code;
  assert.equal(code(2), "bad-base64");
  assert.equal(code(3), "type-mismatch");
  assert.equal(code(4), "bad-fingerprint");
  assert.equal(code(5), "unsupported-fingerprint-format");
  assert.equal(code(6), "unsupported-certificate");
  assert.equal(code(7), "unrecognised");
  assert.equal(code(8), "unbalanced-quotes");
  assert.equal(code(9), "duplicate");
  assert.equal(code(10), "bad-key");
  assert.ok(["bad-key", "type-mismatch", "bad-base64"].includes(code(11)));
  assert.equal(code(12), "unknown-key-type");
  assert.equal(r.errorCount, 11);
  assert.equal(JSON.stringify(r).includes(secret), false, "the text of a bad line must not appear in the result");
});

test("private keys are rejected as a whole: nothing is parsed, nothing is stored", () => {
  for (const block of [
    "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----",
    "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----",
    "-----BEGIN ENCRYPTED PRIVATE KEY-----\nMIIFH\n-----END ENCRYPTED PRIVATE KEY-----",
    "-----BEGIN PRIVATE KEY-----\nMIIEv\n-----END PRIVATE KEY-----",
    "PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none\nPrivate-Lines: 1\nPrivate-MAC: x",
  ]) {
    const r = parseExpectedFile(`${ED}\n${block}\n`);
    assert.equal(r.rejected, "private-key");
    assert.deepEqual(r.entries, [], "even the valid public key in the same file is not accepted");
  }
  // Приватний ключ посеред великого файлу теж знаходиться
  assert.equal(parseExpectedFile(`${ED}\n`.repeat(50) + "  -----BEGIN OPENSSH PRIVATE KEY-----\n").rejected, "private-key");
});

test("limits: size, line count, line length, key size, key count", () => {
  assert.equal(parseExpectedFile("#".repeat(MAX_BYTES + 1)).rejected, "too-large");
  assert.equal(parseExpectedFile("\n".repeat(MAX_LINES + 1)).rejected, "too-many-lines");
  assert.equal(parseExpectedFile("a\u0000b").rejected, "binary");
  assert.equal(parseExpectedFile(null).rejected, "not-text");
  assert.equal(parseExpectedFile(`ssh-rsa ${"A".repeat(9000)}`).errors[0].code, "line-too-long");
  assert.equal(parseExpectedFile(`ssh-rsa ${"A".repeat(6000)}`).errors[0].code, "key-too-large");
  // понад MAX_KEYS відбитків: зайві не губляться мовчки
  const fp = (i) => "SHA256:" + Buffer.from(String(i).padStart(32, "0")).toString("base64").replace(/=+$/, "");
  const many = parseExpectedFile(Array.from({ length: MAX_KEYS + 5 }, (_, i) => fp(i)).join("\n"));
  assert.equal(many.entries.length, MAX_KEYS);
  assert.equal(many.errors.filter((e) => e.code === "too-many-keys").length, 5);
});

test("garbage never throws", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const alphabet = ' \t"\\=@#:+/AaZz09-ssh-ed25519 SHA256:,';
  for (let i = 0; i < 400; i++) {
    const line = Array.from({ length: Math.floor(rnd() * 120) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    const r = parseExpectedFile(`${line}\n${ED}\n`);
    assert.ok(Array.isArray(r.entries) && Array.isArray(r.errors));
  }
});

test("merge keeps existing records, replace keeps their metadata, and the limit is enforced", () => {
  const have = [{ fingerprint: ED_FP, owner: "Alice", purpose: "admin", hosts: ["a"] }];
  const imp = parseExpectedFile(`${ED_FP} Someone Else\n${BOB_FP} Bob\n`).entries;
  const m = mergeExpected(have, imp, "merge");
  assert.deepEqual([m.added, m.kept, m.removed], [1, 1, 0]);
  assert.deepEqual(m.list[0], have[0], "an existing record is untouched by merge");
  const r = mergeExpected([...have, { fingerprint: ECDSA_FP, owner: "C", purpose: "", hosts: [] }], imp, "replace");
  assert.deepEqual([r.added, r.kept, r.removed], [1, 1, 1]);
  assert.deepEqual(r.list[0], have[0], "replace keeps the metadata of a key that stays");
  assert.deepEqual(r.list.map((e) => e.fingerprint), [ED_FP, BOB_FP]);
  const full = Array.from({ length: MAX_KEYS }, (_, i) => ({ fingerprint: `x${i}`, owner: "", purpose: "", hosts: [] }));
  assert.throws(() => mergeExpected(full, imp, "merge"), /Забагато/);
});

/* ---- HTTP-маршрут ---- */

function harness() {
  saveHygiene({});
  const routes = {};
  const app = { get: (p, h) => (routes[`GET ${p}`] = h), post: (p, h) => (routes[`POST ${p}`] = h), put: (p, h) => (routes[`PUT ${p}`] = h) };
  const audit = [];
  mountHygiene(app, { hosts: () => [{ id: "a", name: "web-01" }], conns: new Map(), audit: (action, target, meta) => audit.push({ action, target, meta }), version: "t", addIncident() {}, incidents: () => [] });
  const call = async (method, p, body = {}) => {
    const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await routes[`${method} ${p}`]({ body, query: {} }, res);
    return res;
  };
  return { audit, call };
}

test("route: without apply it only previews and stores nothing", async () => {
  const h = harness();
  const r = await h.call("POST", "/api/hygiene/expected/import", { text: `${ED}\n${ECDSA}\n` });
  assert.equal(r.code, 200);
  assert.deepEqual([r.body.applied, r.body.added, r.body.entries], [false, 2, 2]);
  assert.deepEqual(loadHygiene().expected ?? [], []);
  assert.equal(h.audit.length, 0);
});

test("route: apply merges, audits counts only, and the stored list is valid", async () => {
  const h = harness();
  const r = await h.call("POST", "/api/hygiene/expected/import", { text: `${ED}\nbroken line here\n`, apply: true, mode: "merge" });
  assert.equal(r.code, 200);
  assert.equal(r.body.applied, true);
  assert.equal(r.body.errorCount, 1);
  assert.deepEqual(r.body.errors, [{ line: 2, code: "unrecognised" }]);
  assert.deepEqual(loadHygiene().expected.map((e) => e.fingerprint), [ED_FP]);
  assert.equal(r.body.view.expected.length, 1);
  const a = h.audit.at(-1);
  assert.equal(a.action, "hygiene.expected.import");
  assert.equal(JSON.stringify(a).includes(ED_FP), false, "fingerprints are not copied into the audit log");
  // повторний імпорт нічого не дублює
  const again = await h.call("POST", "/api/hygiene/expected/import", { text: `${ED}\n`, apply: true });
  assert.deepEqual([again.body.added, again.body.kept], [0, 1]);
});

test("route: replace with errors in the file is refused; a private key is refused in every mode", async () => {
  const h = harness();
  await h.call("POST", "/api/hygiene/expected/import", { text: `${ED}\n`, apply: true });
  const bad = await h.call("POST", "/api/hygiene/expected/import", { text: `${ECDSA}\nnot a key\n`, apply: true, mode: "replace" });
  assert.equal(bad.code, 400);
  assert.deepEqual(loadHygiene().expected.map((e) => e.fingerprint), [ED_FP], "the list is unchanged");
  const ok = await h.call("POST", "/api/hygiene/expected/import", { text: `${ECDSA}\n`, apply: true, mode: "replace" });
  assert.equal(ok.code, 200);
  assert.deepEqual(loadHygiene().expected.map((e) => e.fingerprint), [ECDSA_FP]);
  for (const apply of [false, true]) {
    const pk = await h.call("POST", "/api/hygiene/expected/import", { text: "-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----\n", apply });
    assert.equal(pk.code, 400);
    assert.equal(pk.body.rejected, "private-key");
  }
  assert.deepEqual(loadHygiene().expected.map((e) => e.fingerprint), [ECDSA_FP]);
  const nt = await h.call("POST", "/api/hygiene/expected/import", { apply: true });
  assert.equal(nt.code, 400);
});
