import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs, exitCodeFor, run, main } from "../server/cli.js";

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

// ---- lemonsees <command> ----

/** Заглушка двигуна: { "METHOD /path": відповідь }. Рядок — не JSON. */
async function stub(routes, fn) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      seen.push([`${req.method} ${req.url}`, b && JSON.parse(b)]);
      const r = req.url === "/api/auth/login" ? { ok: true } : routes[`${req.method} ${req.url}`];
      if (r === undefined) return res.writeHead(404, { "content-type": "application/json" }).end('{"error":"nope"}');
      res.setHeader("content-type", typeof r === "string" ? "text/yaml" : "application/json");
      res.end(typeof r === "string" ? r : JSON.stringify(r));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const cli = async (...argv) => {
    const lines = [];
    const code = await main([...argv, "--url", `http://127.0.0.1:${srv.address().port}`], { log: (s) => lines.push(s) });
    return { code, text: lines.join("\n") };
  };
  try {
    await fn(cli, seen);
  } finally {
    srv.close();
  }
}

test("lemonsees status, hosts, incidents, audit", async () => {
  const hosts = [{ id: "h1", name: "web\u001b[31m", host: "10.0.0.1", status: "online", alerts: ["cpu"] }, { id: "h2", name: "db", host: "10.0.0.2", status: "error", error: "timeout" }];
  const incidents = [{ severity: "high", status: "open", hostId: "h1", title: "SSH brute force" }, { severity: "critical", status: "closed", hostId: "h2", title: "old" }];
  await stub({ "GET /api/info": { version: "9.9.9", core: { backend: "wasm" } }, "GET /api/state": { hosts }, "GET /api/hosts": hosts, "GET /api/incidents": incidents, "GET /api/audit/verify": { ok: false, entries: 4, brokenAt: 3 } }, async (cli) => {
    assert.deepEqual(JSON.parse((await cli("status", "--json")).text), { version: "9.9.9", core: "wasm", hosts: 2, online: 1, openIncidents: 1, urgent: 1 });
    const h = await cli("hosts");
    assert.match(h.text, /online .*alerts: cpu/);
    assert.ok(!h.text.includes("\u001b"), "a host name cannot send terminal commands");
    assert.deepEqual((await cli("incidents")).text.split("\n").length, 1);
    assert.equal((await cli("incidents", "--all")).text.split("\n").length, 2);
    assert.equal((await cli("incidents")).code, 0);
    assert.equal((await cli("incidents", "--fail")).code, 1);
    const a = await cli("audit");
    assert.deepEqual([a.code, /entry 3/.test(a.text)], [1, true]);
  });
});

test("lemonsees rules: import only shows unless --apply; export does not overwrite a file", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-cli-"));
  const file = path.join(dir, "r.yml");
  fs.writeFileSync(file, "x: 1");
  const added = [{ name: "A", severity: "high" }];
  await stub({ "GET /api/rules/export": "lemonsees_rules: 1\n", "POST /api/rules/import": { applied: false, added, duplicates: 2, skipped: [{ name: "B", reason: "no" }] } }, async (cli, seen) => {
    const r = await cli("rules", "import", file);
    assert.match(r.text, /would add \[high\] A\nskipped   B: no\n1 to add .*2 already present/);
    assert.deepEqual(seen.at(-1)[1], { text: "x: 1", apply: false });
    await cli("rules", "import", file, "--apply");
    assert.equal(seen.at(-1)[1].apply, true);
    assert.equal((await cli("rules", "export")).text, "lemonsees_rules: 1\n");
    await assert.rejects(cli("rules", "export", file), /EEXIST/);
    assert.equal(fs.readFileSync(file, "utf8"), "x: 1");
  });
  fs.rmSync(dir, { recursive: true });
});

test("lemonsees: wrong input is refused before any connection", async () => {
  const bad = [["bogus"], ["status", "--token", "x"], ["rules"], ["rules", "import"], ["status", "extra"], ["hosts", "--apply"], ["rules", "import", "/no/such/file"]];
  for (const argv of bad) await assert.rejects(main([...argv, "--url", "http://127.0.0.1:1"], { log() {} }), (e) => !/fetch failed/.test(e.message), argv.join(" "));
  const r = spawnSync(process.execPath, ["server/lemonsees.js", "bogus"], { encoding: "utf8" });
  assert.deepEqual([r.status, /^lemonsees: Unknown command/.test(r.stderr)], [2, true]);
});
