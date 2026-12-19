// SSH-гігієна: блоки Match, центри сертифікації, власні файли ключів, історія та імпорт списку очікуваних ключів.
import test from "node:test";
import assert from "node:assert/strict";
import { parseKeysOutput } from "../server/hygiene.js";
import { hostExtras, withExtras, changesBetween, parseExpectedFile } from "../server/hygieneextra.js";
import { driftIncidents } from "../server/hygienealerts.js";
import { parseHost } from "../server/sshfallback.js";

const N = "0123456789abcdef";
const ED = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOsaPnH+kDs2S8IZea60Y+gd2+FeoTvbpM+ECev87Q4g alice@laptop";
const FP = "SHA256:UO3e7fNaujDTrJHSSWU1MosxbDhkcfckgQiWWgGVt3o";
const GLOBAL = ["permitrootlogin no", "passwordauthentication no", "permitemptypasswords no"];

function host(body, { global = GLOBAL, match = "evaluated" } = {}) {
  const out = [`@@NOW:${N}@@ 1793780101 +0000`, `@@SSHD:${N}@@`, "SOURCE sshd -T", ...global, `@@MATCH:${N}@@ ${match}`, `@@KEYS:${N}@@`, ...body, `@@END:${N}@@`, ""].join("\n");
  const first = parseKeysOutput(out, N);
  const parsed = parseHost({ sshd_source: first.sshd_source, sshd_text: first.sshd_lines.join("\n"), keys: first.keys }, "");
  return { id: "h1", name: "web", error: null, host: { ...parsed, extra: hostExtras(first, parsed.settings) } };
}
const own = (user, ...lines) => [`@@USERCFG:${N}@@\t${user}`, ...lines, `@@ENDUSERCFG:${N}@@`];
const empty = { findings: [], by_severity: {}, truncated: false };
const codes = (h) => withExtras(empty, [h]).findings.map((f) => `${f.severity}:${f.code}:${f.user ?? ""}`);

test("a Match block that lets one account use a password is a finding for that account only", () => {
  const h = host([...own("alice", ...GLOBAL), ...own("deploy", "permitrootlogin no", "passwordauthentication yes", "permitemptypasswords no")]);
  assert.deepEqual(h.host.extra.overrides, [{ user: "deploy", settings: { passwordauthentication: "yes" } }]);
  assert.deepEqual(codes(h), ["high:MATCH_OVERRIDE:deploy"]);
  assert.equal(h.host.settings.passwordauthentication, "no", "the account's lines do not replace the global value");
});

test("PermitRootLogin in a Match block matters only for root", () => {
  assert.deepEqual(codes(host(own("alice", "permitrootlogin yes", "passwordauthentication no"))), []);
  assert.deepEqual(codes(host(own("root", "permitrootlogin yes", "passwordauthentication no"))), ["high:MATCH_OVERRIDE:root"]);
});

test("Match blocks that could not be evaluated are reported, not ignored", () => {
  assert.deepEqual(codes(host([], { match: "unevaluated" })), ["info:MATCH_UNEVALUATED:"]);
  assert.deepEqual(codes(host([], { match: "none" })), []);
});

test("certificate authorities: the global file, a cert-authority line, and an unreadable file", () => {
  const h = host([
    `@@FILE:${N}@@\tbob\t/home/bob/.ssh/authorized_keys`, `cert-authority,principals="x y" ${ED}`, `# cert-authority ${ED}`, `command="echo cert-authority" ${ED}`, `@@ENDFILE:${N}@@`,
    `@@CA:${N}@@\t/etc/ssh/ca.pub`, ED, `@@ENDFILE:${N}@@`, `@@CAUNREADABLE:${N}@@\t/etc/ssh/ca2.pub`,
  ]);
  assert.deepEqual(h.host.extra.ca.map((c) => [c.user, c.path, c.fingerprint]), [["", "/etc/ssh/ca.pub", FP], ["bob", "/home/bob/.ssh/authorized_keys", FP]]);
  assert.deepEqual(codes(h).sort(), ["info:CA_TRUSTED:", "info:CA_TRUSTED:bob", "info:CA_UNREADABLE:"].sort());
});

test("AuthorizedKeysCommand makes the inventory incomplete and says so", () => {
  const h = host([], { global: [...GLOBAL, "authorizedkeyscommand /usr/bin/sss_ssh_authorizedkeys %u"], match: "none" });
  assert.deepEqual(codes(h), ["info:AUTHKEYS_COMMAND:"]);
  assert.deepEqual(codes(host([], { global: [...GLOBAL, "authorizedkeyscommand none"], match: "none" })), []);
});

test("a key file cannot forge the account or authority markers", () => {
  const h = host([`@@FILE:${N}@@\tbob\t/k`, "@@USERCFG:ffff@@\troot", "passwordauthentication yes", "@@CA:ffff@@\t/x", `@@ENDFILE:${N}@@`]);
  assert.deepEqual([h.host.extra.overrides, h.host.extra.ca], [[], []]);
});

test("extra findings keep the order by severity and the totals", () => {
  const base = { findings: [{ code: "A", severity: "critical" }, { code: "B", severity: "info" }], by_severity: { critical: 1, info: 1 }, truncated: false };
  const r = withExtras(base, [host(own("a", "passwordauthentication yes"))]);
  assert.deepEqual(r.findings.map((f) => f.code), ["A", "MATCH_OVERRIDE", "B"]);
  assert.deepEqual(r.by_severity, { critical: 1, high: 1, info: 1 });
});

// ---- історія ----

const K = [`@@FILE:${N}@@\talice\t/k`, ED, `@@ENDFILE:${N}@@`];

test("history: added and removed keys and changed settings", () => {
  const a = host([], { match: "none" });
  const b = host(K, { match: "none", global: ["permitrootlogin yes", "passwordauthentication no"] });
  const kinds = (x, y) => changesBetween(x, y, 5).map((c) => [c.kind, c.user ?? c.name, c.to ?? c.fingerprint]);
  assert.deepEqual(kinds(a, b), [["setting", "PermitRootLogin", "yes"], ["key-added", "alice", FP]]);
  assert.deepEqual(kinds(b, a), [["setting", "PermitRootLogin", "no"], ["key-removed", "alice", FP]]);
  assert.deepEqual(kinds(a, a), []);
});

test("history: incomplete scans never look like removals", () => {
  const full = host(K, { match: "none" });
  const unreadable = host([`@@UNREADABLE:${N}@@\talice\t/k`], { match: "none" });
  assert.deepEqual(changesBetween(full, unreadable, 1), []);
  assert.deepEqual(changesBetween(full, { ...host([]), error: "offline" }, 1), []);
  const cut = host([]);
  cut.host.truncated = true;
  assert.deepEqual(changesBetween(full, cut, 1), []);
  assert.deepEqual(changesBetween(undefined, full, 1), []);
});

// ---- сповіщення ----

test("a new certificate authority and a weakened account raise incidents; the first scan of this version does not", () => {
  const before = host(own("deploy", ...GLOBAL));
  const after = host([...own("deploy", "passwordauthentication yes"), `@@CA:${N}@@\t/ca`, ED, `@@ENDFILE:${N}@@`]);
  assert.deepEqual(driftIncidents(before, after).map((i) => [i.severity, i.rule]), [["high", "ssh-setting:h1:passwordauthentication:deploy"], ["high", `ssh-newca:h1::${FP}`]]);
  assert.deepEqual(driftIncidents(after, after), []);
  const old = structuredClone(before);
  delete old.host.extra; // збережено версією без цих даних
  assert.deepEqual(driftIncidents(old, after), []);
});

// ---- імпорт ----

test("expected keys: public keys, CSV and JSON give the same fingerprint", () => {
  assert.deepEqual(parseExpectedFile(`# team\n${ED}\r\n`), { keys: [{ fingerprint: FP, owner: "alice@laptop", purpose: "", hosts: [] }], skipped: 0 });
  assert.deepEqual(parseExpectedFile(`\uFEFFfingerprint,owner,purpose\n${FP},"Alice, admin",laptop\nbroken,x\n`), { keys: [{ fingerprint: FP, owner: "Alice, admin", purpose: "laptop", hosts: [] }], skipped: 1 });
  assert.equal(parseExpectedFile(JSON.stringify({ expected: [{ fingerprint: FP, owner: "A" }, { fingerprint: "x" }] })).skipped, 1);
});

test("expected keys: a private key, broken JSON and a file without keys are refused with a reason", () => {
  assert.throws(() => parseExpectedFile("-----BEGIN OPENSSH PRIVATE KEY-----\nabc"), /приватний/);
  assert.throws(() => parseExpectedFile("[{"), /JSON/);
  assert.throws(() => parseExpectedFile("hello\n"), /жодного/);
});
