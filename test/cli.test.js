import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { parseArgs, exitCodeFor, run } from "../server/cli.js";

test("parseArgs: defaults, flags and rejections", () => {
  const o = parseArgs(["web-1", "--json", "--fail-on", "medium"]);
  assert.deepEqual([o.target, o.json, o.failOn], ["web-1", true, "medium"]);
  assert.equal(parseArgs(["all"]).failOn, "high");
  assert.throws(() => parseArgs([]), /required/);
  assert.throws(() => parseArgs(["a", "b"]), /one target/);
  assert.throws(() => parseArgs(["a", "--fail-on", "bogus"]), /fail-on/);
  assert.throws(() => parseArgs(["a", "--token", "x"]), /Unknown option/); // no token on the command line (visible in ps)
});

test("exitCodeFor: threshold semantics", () => {
  const r = { by_severity: { critical: 0, high: 0, medium: 2, low: 1 } };
  assert.equal(exitCodeFor(r, "high"), 0);
  assert.equal(exitCodeFor(r, "medium"), 1);
  assert.equal(exitCodeFor(r, "never"), 0);
  assert.equal(exitCodeFor(null, "info"), 0);
});

test("run against a stub engine: login, scan, JSON, exit code", async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      seen.push([req.method, req.url, req.headers.cookie || "", b]);
      res.setHeader("content-type", "application/json");
      if (req.url === "/api/auth/login") res.setHeader("set-cookie", "sid=abc; HttpOnly"), res.end('{"ok":true}');
      else if (req.url === "/api/hosts") res.end('[{"id":"h1","name":"web-1"}]');
      else res.end(JSON.stringify({ engine: "js", scannedAt: 1, report: { hosts_scanned: 1, hosts_total: 1, keys_total: 2, by_severity: { high: 1 }, findings: [{ severity: "high", host_name: "web-1", code: "X", title: "t" }] } }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const lines = [];
  const code = await run(["web-1", "--json", "--url", `http://127.0.0.1:${srv.address().port}`], { log: (s) => lines.push(s) });
  srv.close();
  assert.equal(code, 1);
  assert.equal(JSON.parse(lines[0]).exit, 1);
  const scan = seen.find((s) => s[1] === "/api/hygiene/scan");
  assert.equal(scan[2], "sid=abc");
  assert.deepEqual(JSON.parse(scan[3]), { hostIds: ["h1"] });
});

test("unreachable engine exits 2 without a stack trace", () => {
  const r = spawnSync(process.execPath, ["server/cli.js", "all", "--url", "http://127.0.0.1:1"], { encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /lemonsees-check:/);
});

test("check-version script agrees with the repository and rejects a wrong tag", () => {
  assert.equal(spawnSync(process.execPath, ["scripts/check-version.mjs"], { encoding: "utf8" }).status, 0);
  assert.equal(spawnSync(process.execPath, ["scripts/check-version.mjs", "v0.0.0"], { encoding: "utf8" }).status, 1);
});
