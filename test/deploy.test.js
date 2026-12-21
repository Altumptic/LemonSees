// Web deployment: invariants of the Dockerfile, docker-compose.yml, the release workflow and docs/deploy/WEB.md,
// plus the `health` subcommand that the image's HEALTHCHECK runs. The files are read as text (no YAML dependency).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { spawnSync } from "node:child_process";
import { checkHealth, healthUrl, run } from "../server/cli.js";
import { generateSelfSigned } from "../server/tls.js";

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"); // Windows checkouts
const dockerfile = read("Dockerfile");
const compose = read("docker-compose.yml");
const workflow = read(".github/workflows/release.yml");
const web = read("docs/deploy/WEB.md");
const instr = (text) => text.split("\n").filter((l) => !/^\s*#/.test(l));
const finalStage = dockerfile.slice(dockerfile.lastIndexOf("\nFROM "));
// the lemonsees service only: from "  lemonsees:" to the next two-space-indented key
const svc = compose.match(/^ {2}lemonsees:\n((?: {4}.*\n|\s*\n|\s*#.*\n)*)/m)[1];

/* ---------------- Dockerfile ---------------- */

test("Dockerfile: final stage runs as a numeric non-root user", () => {
  const users = instr(finalStage).filter((l) => /^USER\s/.test(l));
  assert.equal(users.length, 1);
  const u = users[0].replace(/^USER\s+/, "").trim();
  assert.match(u, /^[1-9]\d*(:[1-9]\d*)?$/, `USER must be a non-zero uid, got ${u}`);
});

test("Dockerfile: base images are pinned by digest and nothing uses latest", () => {
  const from = instr(dockerfile).filter((l) => /^FROM\s/.test(l) && !/^FROM (scratch|core-\$\{CORE\}) /.test(l));
  assert.equal(from.length, 3);
  for (const l of from) assert.match(l, /@sha256:[0-9a-f]{64}/, l);
  assert.ok(!/:latest\b/.test(instr(dockerfile).join("\n")));
  assert.equal(dockerfile.match(/rust:([\d.]+)-alpine/)[1], read("core/rust-toolchain.toml").match(/channel = "([\d.]+)"/)[1]);
});

test("Dockerfile: no secrets baked in, no root-only tricks", () => {
  const code = instr(dockerfile).join("\n");
  for (const m of code.matchAll(/^\s*(?:ENV|ARG)\s+([A-Z0-9_]+)(?:=|\s)(.*)$/gm)) {
    if (/TOKEN|KEY|SECRET|PASSWORD|PASSPHRASE/i.test(m[1])) assert.fail(`${m[1]} must not be set in the image`);
  }
  assert.ok(!/\bADD\s+https?:/i.test(code), "no remote ADD");
  assert.ok(!/apk add[^\n]*(curl|wget)/.test(code), "no curl/wget installed");
  assert.ok(!/chmod\s+(-R\s+)?[0-7]?777/.test(code), "no world-writable files");
});

test("Dockerfile: HEALTHCHECK uses the engine CLI, not curl", () => {
  const h = finalStage.match(/^HEALTHCHECK .*$/m)?.[0] ?? "";
  assert.match(h, /CMD \["node", "server\/cli\.js", "health"\]/);
  assert.ok(!/curl|wget/.test(h));
});

test("Dockerfile: labels, port and data directory", () => {
  for (const k of ["title", "vendor", "source", "licenses"]) assert.match(finalStage, new RegExp(`org\\.opencontainers\\.image\\.${k}=`), k);
  assert.match(finalStage, /^EXPOSE 5199$/m);
  assert.match(finalStage, /SHOK_CONFIG_DIR=\/data/);
});

test("Dockerfile: the image always contains the Rust core", () => {
  assert.match(dockerfile, /cargo build --release --locked --target wasm32-unknown-unknown -p lemonsees-wasm/);
  assert.match(finalStage, /COPY --from=core .*lemonsees_core\.wasm/);
});

test(".dockerignore keeps secrets, history and build output out of the context", () => {
  const lines = read(".dockerignore").split("\n").map((l) => l.trim());
  for (const x of [".git", "node_modules", ".env", ".env.*", "config"]) assert.ok(lines.includes(x), x);
});

/* ---------------- docker-compose.yml ---------------- */

test("compose: lemonsees service is loopback-only, read-only, capability-free", () => {
  assert.match(svc, /^ {4}ports:\n {6}- "127\.0\.0\.1:5199:5199"$/m);
  assert.ok(!/- "?(0\.0\.0\.0:)?5199:5199/.test(svc.replace(/127\.0\.0\.1:5199:5199/, "")), "no port published on all interfaces");
  assert.match(svc, /^ {4}read_only: true$/m);
  assert.match(svc, /^ {4}cap_drop: \[ALL\]$/m);
  assert.match(svc, /no-new-privileges:true/);
  assert.match(svc, /^ {4}init: true( #.*)?$/m);
  assert.ok(!/privileged|network_mode: *host|cap_add|pid: *host|docker\.sock/.test(svc));
});

test("compose: the token is required and no secret is written in the file", () => {
  assert.match(svc, /GLINKO_TOKEN: \$\{GLINKO_TOKEN:-\$\{LEMONSEES_TOKEN:\?[^}]+\}\}/);
  for (const m of svc.matchAll(/^\s+((?:GLINKO|LEMONSEES)_[A-Z_]*(?:TOKEN|KEY)):\s*(.*)$/gm)) {
    assert.match(m[2].trim(), /^\$\{[A-Z_]+(:\?[^}]*|:-)/, `${m[1]} must come from the environment, not a literal`);
  }
  assert.match(svc, /lemonsees-data:\/data/);
});

/* ---------------- release.yml ---------------- */

test("release image: built from the released core, smoke-tested before the push, never latest for a pre-release", () => {
  const job = workflow.slice(workflow.indexOf("\n  image:"));
  assert.match(job, /--build-arg CORE=prebuilt/);
  assert.ok(job.indexOf("smoke-docker.sh") < job.indexOf("docker push"));
  assert.match(job, /case "\$VERSION" in \*-\*\) ;;/);
  assert.match(job, /attest-build-provenance@[0-9a-f]{40}/);
});

/* ---------------- docs/deploy/WEB.md ---------------- */

test("WEB.md is linked from README and docs/README, and every GLINKO_ / LEMONSEES_ variable it names exists", () => {
  assert.match(read("README.md"), /docs\/deploy\/WEB\.md/);
  assert.match(read("docs/README.md"), /deploy\/WEB\.md/);
  const code = ["server/auth.js", "server/guard.js", "server/index.js", "server/tls.js", "server/vault.js", "server/cli.js", "server/core/index.js", "server/netproxy.js", "Dockerfile", "docker-compose.yml", "docker-compose.tor.yml"].map(read).join("\n");
  const names = new Set(web.match(/\b(?:GLINKO|LEMONSEES)_[A-Z_]+\b/g));
  assert.ok(names.size >= 8);
  for (const n of names) {
    if (n === "LEMONSEES_" || n === "GLINKO_") continue;
    assert.ok(code.includes(n) || code.includes(`envVar("${n.replace(/^(GLINKO|LEMONSEES)_/, "")}"`), `${n} is documented but not used anywhere in the code`);
  }
});

/* ---------------- `health` subcommand ---------------- */

const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", r));
const engine = (status, body) =>
  http.createServer((req, res) => {
    res.statusCode = req.url === "/api/info" ? status : 404;
    res.setHeader("content-type", "application/json");
    res.end(body);
  });

test("health: a Glinko engine is healthy; errors, other servers and junk are not", async () => {
  const cases = [
    [200, '{"auth":true,"authed":false}', true],
    [200, '{"version":"3.7.0","auth":false}', true],
    [200, '{"vendor":"x"}', false],
    [200, "<html>", false],
    [500, '{"version":"3.7.0"}', false],
    [421, '{"error":"Host not allowed"}', false],
  ];
  for (const [status, body, ok] of cases) {
    const srv = engine(status, body);
    await listen(srv);
    const r = await checkHealth(`http://127.0.0.1:${srv.address().port}`);
    srv.close();
    assert.equal(r.ok, ok, `${status} ${body}`);
  }
  assert.equal((await checkHealth("http://127.0.0.1:1")).ok, false);
  assert.equal((await checkHealth("ftp://127.0.0.1")).ok, false);
  assert.equal((await checkHealth("not a url")).ok, false);
});

test("health: a hung engine times out instead of blocking the probe", async () => {
  const srv = http.createServer(() => {}); // accepts and never answers
  await listen(srv);
  const t0 = Date.now();
  const r = await checkHealth(`http://127.0.0.1:${srv.address().port}`, 300);
  srv.closeAllConnections();
  srv.close();
  assert.equal(r.ok, false);
  assert.ok(Date.now() - t0 < 3000);
});

test("health: self-signed HTTPS on loopback is accepted (LEMONSEES_TLS=self in the container)", async () => {
  const pems = await generateSelfSigned();
  const srv = https.createServer({ cert: pems.cert, key: pems.private }, (req, res) => res.end('{"auth":true}'));
  await listen(srv);
  const r = await checkHealth(`https://127.0.0.1:${srv.address().port}`);
  srv.close();
  assert.equal(r.ok, true);
});

test("healthUrl: loopback only, scheme follows the TLS settings, bad port is rejected", () => {
  assert.equal(healthUrl({}), "http://127.0.0.1:5199");
  assert.equal(healthUrl({ LEMONSEES_PORT: "8443", LEMONSEES_TLS: "self" }), "https://127.0.0.1:8443");
  assert.equal(healthUrl({ LEMONSEES_TLS_CERT: "/c", LEMONSEES_TLS_KEY: "/k" }), "https://127.0.0.1:5199");
  assert.equal(healthUrl({ LEMONSEES_HOST: "0.0.0.0", LEMONSEES_PORT: "6000" }), "http://127.0.0.1:6000");
  for (const p of ["0", "70000", "abc", "-1", "1.5"]) assert.throws(() => healthUrl({ LEMONSEES_PORT: p }), /LEMONSEES_PORT/, p);
});

test("health: exit codes are 0 or 1 only (Docker rejects others), also on bad configuration", async () => {
  const srv = engine(200, '{"version":"3.7.0","auth":false}');
  await listen(srv);
  const lines = [];
  const out = { log: (s) => lines.push(s), error: (s) => lines.push(s) };
  assert.equal(await run(["health", "--url", `http://127.0.0.1:${srv.address().port}`], out), 0);
  srv.close();
  assert.match(lines[0], /^healthy: Glinko 3\.7\.0$/);
  assert.equal(await run(["health", "--url", "http://127.0.0.1:1"], out), 1);
  const bad = spawnSync(process.execPath, ["server/cli.js", "health"], { encoding: "utf8", timeout: 15_000, env: { ...process.env, LEMONSEES_PORT: "nope" } });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /unhealthy/);
  const none = spawnSync(process.execPath, ["server/cli.js", "health"], { encoding: "utf8", timeout: 15_000, env: { ...process.env, LEMONSEES_PORT: "1" } });
  assert.equal(none.status, 1);
});

test("health: does not send a token or cookie to the engine", async () => {
  let seen = null;
  const srv = http.createServer((req, res) => {
    seen = req.headers;
    res.end('{"version":"1"}');
  });
  await listen(srv);
  await checkHealth(`http://127.0.0.1:${srv.address().port}`);
  srv.close();
  assert.ok(!seen.cookie && !seen.authorization);
});

/* ---------------- consistency checks ---------------- */

test("docs do not claim Dependabot covers Docker unless it is configured", () => {
  const configured = /package-ecosystem:\s*docker\b/.test(read(".github/dependabot.yml"));
  if (!configured) assert.ok(!/by Dependabot|Dependabot \(docker/i.test(web + dockerfile), "Dependabot is not configured for docker");
});

test("compose passes every variable the guide tells a Docker user to set", () => {
  for (const v of ["GLINKO_TOKEN", "GLINKO_ALLOWED_HOSTS", "GLINKO_SECURE_COOKIE", "GLINKO_MASTER_KEY"]) assert.match(svc, new RegExp(`^ {6}${v}:`, "m"), v);
});

test("README Docker example publishes on loopback, never on all interfaces", () => {
  const block = read("README.md").match(/### Docker\n([\s\S]*?)\n\| Variable/)[1];
  assert.match(block, /docker run [^\n]*-p 127\.0\.0\.1:5199:5199/);
  assert.ok(!/-p 5199:5199/.test(block));
});
