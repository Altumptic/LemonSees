// CSP (PSB §5.1): жодного 'unsafe-inline' ні для скриптів, ні для стилів; nonce для стилів випадковий на кожну відповідь.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCsp } from "../server/guard.js";

const dist = fs.mkdtempSync(path.join(os.tmpdir(), "ls-csp-dist-"));
fs.writeFileSync(path.join(dist, "index.html"), '<html><head><meta name="ls-style-nonce" content="__LS_NONCE__"><script>var a=1;</script><script type="module" src="/a.js"></script></head></html>');
const csp = buildCsp(dist);
const req = { headers: { host: "127.0.0.1:5199" } };
const directive = (policy, name) => policy.split(";").map((s) => s.trim()).find((s) => s.startsWith(name + " "));

test("style-src has no 'unsafe-inline' and only allows the nonce of this response", () => {
  const p = csp(req, "abc123==");
  assert.equal(directive(p, "style-src"), "style-src 'self' 'nonce-abc123=='");
  assert.ok(!p.includes("unsafe-inline"), p);
  assert.ok(!p.includes("unsafe-eval"), p);
});

test("without a nonce the policy is still strict (nothing inline is allowed)", () => {
  assert.equal(directive(csp(req), "style-src"), "style-src 'self'");
});

test("script-src allows only 'self' and the hash of the single inline script", () => {
  const s = directive(csp(req, "x"), "script-src");
  assert.match(s, /^script-src 'self' 'sha256-[A-Za-z0-9+/]+=*'$/);
});

test("a page built on Windows (CRLF) gets the same script hash as the browser computes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ls-csp-crlf-"));
  const body = "\nvar a = 1;\nvar b = 2;\n";
  const hash = (text) => {
    fs.writeFileSync(path.join(dir, "index.html"), `<html><script>${text}</script></html>`);
    return directive(buildCsp(dir)(req), "script-src");
  };
  assert.equal(hash(body.replaceAll("\n", "\r\n")), hash(body));
});

test("the rest of the policy stays locked down", () => {
  const p = csp(req, "x");
  for (const d of ["default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'", "require-trusted-types-for 'script'", "trusted-types 'none'"]) assert.ok(p.includes(d), d);
  assert.match(p, /connect-src 'self' ws:\/\/127\.0\.0\.1:5199 wss:\/\/127\.0\.0\.1:5199/);
});

test("the served page carries the same nonce as its header, and a different one every time", async () => {
  // реальний двигун: окремий процес на вільному порту з порожнім каталогом конфігурації
  const { spawn } = await import("node:child_process");
  const net = await import("node:net");
  const port = await new Promise((res) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), ".."),
    env: { ...process.env, LEMONSEES_PORT: String(port), LEMONSEES_HOST: "127.0.0.1", SHOK_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "ls-csp-cfg-")), NODE_TEST_CONTEXT: undefined },
    stdio: "ignore",
  });
  try {
    let ok = false;
    for (let i = 0; i < 200 && !ok; i++) {
      await new Promise((r) => setTimeout(r, 200));
      ok = await fetch(`http://127.0.0.1:${port}/api/info`).then((r) => r.status > 0, () => false);
    }
    assert.ok(ok, "engine started");
    if (!fs.existsSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.html"))) return; // фронт не зібрано: перевіряти нічого
    const get = async () => {
      const r = await fetch(`http://127.0.0.1:${port}/`);
      const html = await r.text();
      return { header: r.headers.get("content-security-policy"), html, cache: r.headers.get("cache-control") };
    };
    const a = await get();
    const b = await get();
    const nonceOf = (x) => /nonce-([A-Za-z0-9+/=]+)/.exec(x.header)[1];
    assert.equal(/ls-style-nonce" content="([^"]+)"/.exec(a.html)[1], nonceOf(a), "meta matches header");
    assert.notEqual(nonceOf(a), nonceOf(b), "a fresh nonce per response");
    assert.ok(!a.html.includes("__LS_NONCE__"), "placeholder replaced");
    assert.equal(a.cache, "no-store", "a page with a nonce is never cached");
    assert.ok(!a.header.includes("unsafe-inline"));
  } finally {
    child.kill();
  }
});
