// Білий список адрес: розбір CIDR, суворість (погані записи ніколи не «пропускають все») і зв'язок із сповіщеннями.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEntry, cleanList, isAllowed, toBig, MAX_ENTRIES } from "../server/allowlist.js";

process.env.SHOK_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ls-allow-cfg-"));
const { saveSoc, loadSoc } = await import("../server/config.js");

test("IPv4: exact address and networks", () => {
  assert.ok(isAllowed("203.0.113.7", ["203.0.113.7"]));
  assert.ok(!isAllowed("203.0.113.8", ["203.0.113.7"]));
  assert.ok(isAllowed("10.20.30.40", ["10.0.0.0/8"]));
  assert.ok(!isAllowed("11.0.0.1", ["10.0.0.0/8"]));
  assert.ok(isAllowed("192.168.1.255", ["192.168.1.0/24"]));
  assert.ok(!isAllowed("192.168.2.0", ["192.168.1.0/24"]));
  assert.ok(isAllowed("192.168.1.1", ["192.168.1.0/31", "192.168.1.1/32"]), "any entry matches");
});

test("an entry is applied by its prefix, not by the host bits written in it", () => {
  assert.ok(isAllowed("10.1.2.3", ["10.9.9.9/8"]), "10.9.9.9/8 is the network 10.0.0.0/8");
  assert.ok(!isAllowed("11.1.2.3", ["10.9.9.9/8"]));
});

test("IPv6 and IPv4-mapped IPv6", () => {
  assert.ok(isAllowed("2001:db8::1", ["2001:db8::/32"]));
  assert.ok(!isAllowed("2001:db9::1", ["2001:db8::/32"]));
  assert.ok(isAllowed("2001:0db8:0000:0000:0000:0000:0000:0001", ["2001:db8::1"]));
  assert.ok(isAllowed("::1", ["::1"]));
  assert.ok(isAllowed("::ffff:10.1.2.3", ["10.0.0.0/8"]), "a mapped address is the IPv4 address");
  assert.ok(isAllowed("10.1.2.3", ["::ffff:10.0.0.0/104"]));
  assert.ok(!isAllowed("2001:db8::1", ["10.0.0.0/8"]), "versions never cross");
  assert.ok(!isAllowed("10.0.0.1", ["2001:db8::/32"]));
});

test("STRICT: unparsable entries never match, and 'everything' is rejected", () => {
  for (const bad of ["", "   ", "abc", "1.2.3", "1.2.3.4.5", "256.1.1.1", "1.2.3.4/33", "1.2.3.4/-1", "1.2.3.4/8/8", "::1/129", "1.2.3.4/x", "*", "0.0.0.0/0", "::/0", "x".repeat(100)]) {
    assert.equal(parseEntry(bad), null, JSON.stringify(bad));
    assert.ok(!isAllowed("1.2.3.4", [bad]), `${JSON.stringify(bad)} must not allow anything`);
  }
  assert.ok(!isAllowed("1.2.3.4", [null, undefined, 5, {}, []]));
});

test("a value that is not an address is never allowed", () => {
  for (const ip of ["", null, undefined, "not-an-ip", "1.2.3", "1.2.3.4/8", "10.0.0.1; rm -rf /"]) assert.ok(!isAllowed(ip, ["10.0.0.0/8", "0.0.0.0/1"]), String(ip));
  assert.equal(toBig("999.1.1.1"), null);
});

test("cleanList drops bad entries and duplicates, normalizes, and is capped", () => {
  assert.deepEqual(cleanList(["10.0.0.0/8", " 10.0.0.0/8 ", "bad", "1.2.3.4", "0.0.0.0/0"]), ["10.0.0.0/8", "1.2.3.4"]);
  assert.deepEqual(cleanList("10.0.0.0/8"), [], "not an array");
  assert.deepEqual(cleanList(undefined), []);
  const many = Array.from({ length: 200 }, (_, i) => `10.0.${i}.1`);
  assert.equal(cleanList(many).length, MAX_ENTRIES);
});

test("the setting is validated when it is saved and survives a reload", () => {
  const saved = saveSoc({ ...loadSoc(), suspectAllow: ["10.0.0.0/8", "garbage", "::/0", "203.0.113.7"] });
  assert.deepEqual(saved.suspectAllow, ["10.0.0.0/8", "203.0.113.7"]);
  assert.deepEqual(loadSoc().suspectAllow, ["10.0.0.0/8", "203.0.113.7"]);
  assert.deepEqual(saveSoc({ ...loadSoc(), suspectAllow: undefined }).suspectAllow, [], "absent means empty, never 'allow all'");
});

const NOW = 1_793_780_101;
const stamp = (i) => `2026-11-04T10:${String(i).padStart(2, "0")}:00+0200`;
const failed = (ip, n) => Array.from({ length: n }, (_, i) => `${stamp(i)} srv sshd[${i}]: Failed password for root from ${ip} port 4000${i} ssh2`);
const accepted = (ip) => `${stamp(30)} srv sshd[9]: Accepted password for root from ${ip} port 40010 ssh2`;
const fakeConn = (logLines) => ({ exec: async () => ({ code: 0, stderr: "", truncated: false, stdout: `@@NOW@@ ${NOW} +0200\n${logLines.join("\n")}\n` }) });

test("scanSuspects hides allow-listed addresses from incidents; others are still reported", async () => {
  const { scanSuspects } = await import("../server/threats.js");
  const log = [...failed("10.1.1.1", 12), accepted("10.1.1.1"), ...failed("198.51.100.9", 12), accepted("198.51.100.9")];
  saveSoc({ ...loadSoc(), suspectThreshold: 5, suspectAllow: [] });
  assert.equal((await scanSuspects(fakeConn(log))).suspects.length, 2, "control: both reported without a list");
  saveSoc({ ...loadSoc(), suspectThreshold: 5, suspectAllow: ["10.0.0.0/8"] });
  const r = await scanSuspects(fakeConn(log));
  assert.deepEqual(r.suspects.map((s) => s.ip), ["198.51.100.9"]);
  saveSoc({ ...loadSoc(), suspectAllow: ["198.51.100.9", "10.1.1.1"] });
  assert.deepEqual((await scanSuspects(fakeConn(log))).suspects, []);
});
