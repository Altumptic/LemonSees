// ~/.ssh/config: Include (лише всередині ~/.ssh, з межами) і зіставлення ProxyJump з бастіоном.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseSshConfig, readSshConfig, expandIncludes, probeSshConfig, MAX_INCLUDE_DEPTH, MAX_INCLUDE_FILES } from "../server/sshconfig.js";

/** Тимчасовий «домашній каталог» із ~/.ssh. */
function home(files = {}) {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "ls-sshinc-"));
  fs.mkdirSync(path.join(h, ".ssh"), { recursive: true });
  const write = (rel, text) => {
    const p = path.join(h, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
    return p;
  };
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  return { h, write };
}
const KEY = "dummy-not-a-key";
const read = (h, extra = {}) => readSshConfig({ home: h, user: "alice", ...extra });
const by = (r, alias) => r.entries.find((e) => e.alias === alias);
/** Символічне посилання: на Windows без прав створити не вдасться, тоді тест пропускається. */
function trySymlink(target, link, type) {
  try {
    fs.symlinkSync(target, link, type);
    return true;
  } catch {
    return false;
  }
}

test("Include of a relative file and a glob in ~/.ssh is read, in sorted order, with the OpenSSH first-value rule", () => {
  const { h } = home({
    ".ssh/id_ed25519": KEY,
    ".ssh/config": "Include conf.d/*.conf\nHost web\n  HostName 203.0.113.7\n",
    ".ssh/conf.d/20-b.conf": "Host b\n  HostName b.example\n  User second\n",
    ".ssh/conf.d/10-a.conf": "Host a\n  HostName a.example\n  User first\n",
    ".ssh/conf.d/skip.txt": "Host nope\n",
  });
  const r = read(h);
  assert.deepEqual(r.entries.map((e) => e.alias), ["a", "b", "web"], "included hosts come where the Include stood, files sorted by name");
  assert.equal(r.includedFiles, 2);
  assert.equal(by(r, "a").user, "first");
  assert.equal(r.warnings.some((w) => /Include is not followed/.test(w)), false);
});

test("an Include inside a Host block continues that block (same as OpenSSH inlining)", () => {
  const { h } = home({
    ".ssh/config": "Host web\n  HostName w\n  Include extra\n",
    ".ssh/extra": "  User fromextra\n",
  });
  assert.equal(by(read(h), "web").user, "fromextra");
});

test("an absolute Include inside ~/.ssh and ~/ paths work; outside ~/.ssh is refused", () => {
  const { h, write } = home();
  const inside = write(".ssh/in.conf", "Host inside\n  HostName i\n");
  const outside = write("elsewhere/out.conf", "Host outside\n  HostName o\n");
  write(".ssh/config", `Include ${inside}\nInclude ~/.ssh/in.conf\nInclude ${outside}\nInclude ../elsewhere/out.conf\nInclude ~/elsewhere/*.conf\n`);
  const r = read(h);
  assert.deepEqual(r.entries.map((e) => e.alias), ["inside"], "the host is listed once even if included twice");
  assert.ok(r.warnings.includes("An Include points outside ~/.ssh and was not read."));
  assert.equal(r.includedFiles, 2);
});

test("a symlink that escapes ~/.ssh is not followed (file and directory)", (t) => {
  const { h, write } = home();
  const out = write("secret/evil.conf", "Host evil\n  HostName e\n");
  const outDir = path.dirname(out);
  const okFile = trySymlink(out, path.join(h, ".ssh", "link.conf"), "file");
  const okDir = trySymlink(outDir, path.join(h, ".ssh", "linkdir"), "junction");
  if (!okFile && !okDir) return t.skip("symlinks cannot be created here");
  write(".ssh/config", "Include link.conf\nInclude linkdir/*.conf\nInclude linkdir/evil.conf\nHost fine\n  HostName f\n");
  const r = read(h);
  assert.deepEqual(r.entries.map((e) => e.alias), ["fine"], "nothing from outside ~/.ssh is imported");
  assert.ok(r.warnings.includes("An Include points outside ~/.ssh and was not read."));
  assert.equal(r.includedFiles, 0);
});

test("a symlink that stays inside ~/.ssh is fine", (t) => {
  const { h, write } = home();
  const target = write(".ssh/real/inner.conf", "Host inner\n  HostName i\n");
  if (!trySymlink(target, path.join(h, ".ssh", "alias.conf"), "file")) return t.skip("symlinks cannot be created here");
  write(".ssh/config", "Include alias.conf\n");
  assert.deepEqual(read(h).entries.map((e) => e.alias), ["inner"]);
});

test("wildcards are supported only in the file name; variables and tokens are refused with a warning", () => {
  const { h } = home({ ".ssh/config": "Include */x.conf\nInclude ${HOME}/y.conf\nInclude %d/z.conf\nInclude conf[0-9].d\n" });
  const r = read(h);
  assert.deepEqual(r.entries, []);
  assert.ok(r.warnings.includes("Include supports wildcards (* and ?) only in the file name, not in directories."));
  assert.ok(r.warnings.includes("Include uses a variable or token that LemonSees does not expand."));
});

test("cycles and self-includes are skipped, depth and file count are bounded", () => {
  const cyc = home({ ".ssh/config": "Include a\nHost m\n  HostName m\n", ".ssh/a": "Include b\nHost a\n  HostName a\n", ".ssh/b": "Include a\nInclude config\nHost b\n  HostName b\n" });
  const r = read(cyc.h);
  assert.deepEqual(r.entries.map((e) => e.alias).sort(), ["a", "b", "m"]);
  assert.ok(r.warnings.includes("An Include cycle was skipped."));

  // цепочка глибшої за межу
  const files = { ".ssh/config": "Include l1\n" };
  for (let i = 1; i <= MAX_INCLUDE_DEPTH + 3; i++) files[`.ssh/l${i}`] = `Host h${i}\n  HostName h${i}\nInclude l${i + 1}\n`;
  const deep = read(home(files).h);
  assert.ok(deep.entries.length <= MAX_INCLUDE_DEPTH, `read ${deep.entries.length} levels`);
  assert.ok(deep.warnings.some((w) => /limits/.test(w)));

  // багато файлів
  const many = { ".ssh/config": "Include many/*.conf\n" };
  for (let i = 0; i < MAX_INCLUDE_FILES + 10; i++) many[`.ssh/many/${String(i).padStart(3, "0")}.conf`] = `Host m${i}\n  HostName m${i}\n`;
  const m = read(home(many).h);
  assert.equal(m.includedFiles, MAX_INCLUDE_FILES);
  assert.equal(m.entries.length, MAX_INCLUDE_FILES);
  assert.ok(m.warnings.some((w) => /limits/.test(w)));
});

test("a missing include target is silent (as in OpenSSH) and an Include in a comment is ignored", () => {
  const { h } = home({ ".ssh/config": "# Include secret.conf\nInclude nothing-here\nHost x\n  HostName x\n" });
  const r = read(h);
  assert.deepEqual(r.entries.map((e) => e.alias), ["x"]);
  assert.deepEqual(r.warnings, []);
});

test("expandIncludes never throws, even without ~/.ssh", () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "ls-sshinc-empty-"));
  const r = expandIncludes("Include whatever\nHost a\n", h);
  assert.equal(r.files, 0);
  assert.ok(r.text.includes("Host a"));
});

test("probeSshConfig only stats the file", () => {
  assert.deepEqual(probeSshConfig({ home: fs.mkdtempSync(path.join(os.tmpdir(), "ls-sshinc-p-")) }), { found: false, bytes: 0 });
  const { h } = home({ ".ssh/config": "Host a\n" });
  assert.deepEqual(probeSshConfig({ home: h }), { found: true, bytes: 7 });
});

/* ---------------- ProxyJump -> бастіон ---------------- */

const HOME = path.resolve("/home/alice");
const parse = (text, knownHosts = []) => parseSshConfig(text, { home: HOME, user: "alice", exists: () => true, knownHosts });
const KEYLINE = `  IdentityFile ${path.join(HOME, ".ssh", "id")}\n`;
const E = (r, a) => r.entries.find((e) => e.alias === a);

test("ProxyJump to a host that LemonSees already knows resolves to its id", () => {
  const known = [{ id: "h_bast", name: "Bastion", host: "bastion.example.org", user: "ops", port: 2222 }];
  const r = parse(`Host bastion\n  HostName bastion.example.org\n  User ops\n  Port 2222\n${KEYLINE}Host db\n  HostName 10.0.0.5\n  ProxyJump bastion\n${KEYLINE}`, known);
  assert.deepEqual(E(r, "db").jump, { state: "known", spec: "bastion", hostId: "h_bast", via: "Bastion" });
  assert.equal(E(r, "bastion").jump.state, "none");
});

test("ProxyJump to another entry of the same file is 'batch' and names its alias", () => {
  const r = parse(`Host bastion\n  HostName 203.0.113.1\n  User ops\n${KEYLINE}Host db\n  HostName 10.0.0.5\n  ProxyJump bastion\n${KEYLINE}`);
  assert.deepEqual(E(r, "db").jump, { state: "batch", spec: "bastion", via: "bastion" });
});

test("user@host:port forms are matched by address, user and port, not by name", () => {
  const known = [{ id: "k1", name: "jump", host: "jump.example", user: "root", port: 2200 }];
  const r = parse(`Host a\n  HostName a\n  ProxyJump root@jump.example:2200\n${KEYLINE}Host b\n  HostName b\n  ProxyJump jump.example:2200\n${KEYLINE}Host c\n  HostName c\n  ProxyJump ssh://root@jump.example:2200\n${KEYLINE}`, known);
  assert.equal(E(r, "a").jump.state, "known");
  assert.equal(E(r, "b").jump.state, "unresolved", "the user differs (local user alice, not root): no match, nothing invented");
  assert.equal(E(r, "c").jump.state, "known");
});

test("an unknown jump host stays unresolved; multi-hop and malformed specs are unsupported; 'none' means none", () => {
  const r = parse(`Host a\n  HostName a\n  ProxyJump nowhere.example\n${KEYLINE}Host b\n  HostName b\n  ProxyJump x,y\n${KEYLINE}Host c\n  HostName c\n  ProxyJump bad host!\n${KEYLINE}Host d\n  HostName d\n  ProxyJump none\n${KEYLINE}`);
  assert.equal(E(r, "a").jump.state, "unresolved");
  assert.equal(E(r, "b").jump.state, "unsupported");
  assert.equal(E(r, "c").jump.state, "unsupported");
  assert.deepEqual([E(r, "d").jump.state, E(r, "d").proxyJump], ["none", ""]);
});

test("a jump host that cannot be imported itself is not offered as 'batch'", () => {
  const r = parse(`Host bast\n  HostName 203.0.113.1\n  User ops\n  ProxyCommand foo\n${KEYLINE}Host db\n  HostName 10.0.0.5\n  ProxyJump bast\n${KEYLINE}`);
  assert.equal(E(r, "bast").ready, false);
  assert.equal(E(r, "db").jump.state, "unresolved");
});

test("dependency cycles and self-jumps leave the entries without a bastion", () => {
  const r = parse(`Host a\n  HostName a.x\n  ProxyJump b\n${KEYLINE}Host b\n  HostName b.x\n  ProxyJump a\n${KEYLINE}Host s\n  HostName s.x\n  ProxyJump s\n${KEYLINE}`);
  assert.deepEqual([E(r, "a").jump.state, E(r, "b").jump.state, E(r, "s").jump.state], ["unresolved", "unresolved", "unresolved"]);
  assert.equal(E(r, "a").jump.reason, "cycle");
});

test("Host patterns apply to the jump host's own settings (as ssh does)", () => {
  const known = [{ id: "k", name: "k", host: "gw.example", user: "corp", port: 22 }];
  const r = parse(`Host *.example\n  User corp\nHost db\n  HostName 10.0.0.5\n  ProxyJump gw.example\n${KEYLINE}`, known);
  assert.equal(E(r, "db").jump.state, "known", "User from `Host *.example` applies to the hop gw.example");
});
