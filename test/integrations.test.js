// Інтеграції: Wazuh (вхідна, лише читання), ntfy і Matrix (вихідні). Усе проти локального mock-сервера (node:http/https).
// Перевіряємо: автентифікацію, пагінацію, помилки, битий JSON, завелику відповідь, редиректи, TLS, витік секретів, kill switch.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import {
  CATALOG,
  sanitizeIntegration,
  dispatch,
  wazuhPull,
  wazuhSeverity,
  mapWazuhAlert,
  mapWazuhAgent,
  ntfyRequest,
  matrixRequest,
  clipBytes,
  redact,
  integrationDestinations,
  MAX_BODY_WAZUH,
} from "../server/integrations.js";
import { setNetConfig } from "../server/netproxy.js";
import { generateSelfSigned } from "../server/tls.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

setNetConfig({}); // без цього двигун нікуди не підключається (маршрут ще не прочитано)

// config.js (динамічний імпорт нижче) не повинен торкатися справжньої теки конфігурації
process.env.SHOK_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "lemonsees-int-"));

/** Піднімає сервер із довільним обробником; повертає {url, reqs, close}. reqs — усі запити (метод, шлях, заголовки, тіло). */
async function mock(handler, { tlsPems } = {}) {
  const reqs = [];
  const onReq = (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const r = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") };
      reqs.push(r);
      handler(r, res);
    });
  };
  const srv = tlsPems ? https.createServer({ key: tlsPems.private, cert: tlsPems.cert }, onReq) : http.createServer(onReq);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `${tlsPems ? "https" : "http"}://127.0.0.1:${srv.address().port}`;
  return { url, reqs, close: () => new Promise((r) => (srv.closeAllConnections?.(), srv.close(r))) };
}
const send = (res, code, body, type = "application/json") => {
  res.writeHead(code, { "content-type": type });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const JWT = "eyJhbGciOiJFUzUxMiJ9.eyJpc3MiOiJ3YXp1aCJ9.c2lnbmF0dXJl";
const cfg = (url, extra = {}) => ({ apiUrl: url, user: "lemon", password: "S3cret-pass!", ...extra });

/** Wazuh API: authenticate + /agents з offset/limit над масивом total агентів. */
function wazuhApi(total, { jsonToken = false } = {}) {
  return (r, res) => {
    const u = new URL(r.url, "http://x");
    if (u.pathname === "/security/user/authenticate") {
      assert.equal(r.method, "POST");
      assert.equal(r.headers.authorization, "Basic " + Buffer.from("lemon:S3cret-pass!").toString("base64"));
      return jsonToken ? send(res, 200, { data: { token: JWT }, error: 0 }) : send(res, 200, JWT, "text/plain");
    }
    if (u.pathname === "/agents") {
      assert.equal(r.method, "GET");
      assert.equal(r.headers.authorization, `Bearer ${JWT}`);
      const limit = Number(u.searchParams.get("limit"));
      const offset = Number(u.searchParams.get("offset"));
      const items = [];
      for (let i = offset; i < Math.min(total, offset + limit); i++) items.push({ id: String(i).padStart(3, "0"), name: `host-${i}`, ip: "10.0.0.1", status: "active", os: { name: "Ubuntu", version: "22.04" }, version: "Wazuh v4.9.0", lastKeepAlive: "2026-01-01T00:00:00+00:00", group: ["default", "web"] });
      return send(res, 200, { data: { affected_items: items, total_affected_items: total, total_failed_items: 0, failed_items: [] }, message: "ok", error: 0 });
    }
    send(res, 404, { title: "Not found" });
  };
}

test("wazuhSeverity follows the 0–15 rule-level scale (our own mapping, boundaries pinned)", () => {
  const m = [[0, "info"], [3, "info"], [4, "low"], [6, "low"], [7, "medium"], [9, "medium"], [10, "high"], [12, "high"], [13, "critical"], [15, "critical"], [NaN, "info"], [undefined, "info"]];
  for (const [l, s] of m) assert.equal(wazuhSeverity(l), s, `level ${l}`);
});

test("wazuhPull: authenticates with Basic, uses the raw JWT as Bearer and pages through >500 agents", async () => {
  const m = await mock(wazuhApi(1203));
  try {
    const r = await wazuhPull(cfg(m.url));
    assert.equal(r.agents.length, 1203);
    assert.equal(r.truncated, false);
    assert.equal(r.agents[1202].id, "1202");
    assert.equal(r.agents[0].os, "Ubuntu 22.04");
    assert.equal(r.agents[0].group, "default, web");
    const auth = m.reqs[0];
    assert.equal(auth.url, "/security/user/authenticate?raw=true");
    const pages = m.reqs.slice(1).map((q) => new URL(q.url, "http://x").searchParams);
    assert.deepEqual(pages.map((p) => [p.get("limit"), p.get("offset")]), [["500", "0"], ["500", "500"], ["500", "1000"]]);
    assert.equal(pages[0].get("sort"), "id");
    assert.match(pages[0].get("select"), /^id,name,ip,status,os\.name,os\.version,version,lastKeepAlive,group$/);
    assert.equal(m.reqs.filter((q) => q.method !== "GET" && !q.url.startsWith("/security/user/authenticate")).length, 0, "no write calls to Wazuh");
  } finally {
    await m.close();
  }
});

test("wazuhPull: accepts the JSON token form (without raw) and a base path", async () => {
  const m = await mock((r, res) => wazuhApi(2, { jsonToken: true })({ ...r, url: r.url.replace(/^\/wz/, "") }, res));
  try {
    const r = await wazuhPull(cfg(m.url + "/wz/"));
    assert.equal(r.agents.length, 2);
    assert.ok(m.reqs.every((q) => q.url.startsWith("/wz/")), "base path preserved");
  } finally {
    await m.close();
  }
});

test("wazuhPull: stops at maxAgents and marks the result truncated (bounded)", async () => {
  const m = await mock(wazuhApi(1000));
  try {
    const r = await wazuhPull(cfg(m.url), { pageSize: 100, maxAgents: 250 });
    assert.equal(r.agents.length, 250);
    assert.equal(r.truncated, true);
    assert.equal(m.reqs.length, 1 + 3);
  } finally {
    await m.close();
  }
});

test("wazuhPull: empty agent list, a page that ends early and a missing total do not loop forever", async () => {
  let n = 0;
  const m = await mock((r, res) => {
    if (r.url.startsWith("/security")) return send(res, 200, JWT, "text/plain");
    n++;
    send(res, 200, { data: { affected_items: n === 1 ? [{ id: "000" }, {}] : [] } });
  });
  try {
    const r = await wazuhPull(cfg(m.url), { pageSize: 2 });
    assert.equal(r.agents.length, 2);
    assert.deepEqual(r.agents[1], { id: "", name: "", ip: "", status: "", os: "", version: "", lastKeepAlive: "", group: "" });
    assert.ok(n <= 2);
  } finally {
    await m.close();
  }
  const m2 = await mock((r, res) => (r.url.startsWith("/security") ? send(res, 200, JWT, "text/plain") : send(res, 200, { data: { affected_items: [], total_affected_items: 0 } })));
  try {
    assert.deepEqual((await wazuhPull(cfg(m2.url))).agents, []);
  } finally {
    await m2.close();
  }
});

test("wazuhPull: auth failure gives a clean error without the password", async () => {
  const m = await mock((r, res) => send(res, 401, { title: "Unauthorized", detail: "Invalid credentials" }));
  try {
    await assert.rejects(wazuhPull(cfg(m.url)), (e) => {
      assert.match(e.message, /HTTP 401/);
      assert.ok(!e.message.includes("S3cret-pass!"));
      return true;
    });
  } finally {
    await m.close();
  }
});

test("wazuhPull: a server that echoes credentials/token back never leaks them into the error", async () => {
  const b64 = Buffer.from("lemon:S3cret-pass!").toString("base64");
  const m = await mock((r, res) => {
    if (r.url.startsWith("/security")) return send(res, 200, JWT, "text/plain");
    send(res, 500, `debug: ${r.headers.authorization} pass=S3cret-pass! b64=${b64}`, "text/plain");
  });
  try {
    await assert.rejects(wazuhPull(cfg(m.url)), (e) => {
      assert.match(e.message, /HTTP 500/);
      for (const bad of [JWT, "S3cret-pass!", b64]) assert.ok(!e.message.includes(bad), `leaked ${bad}`);
      return true;
    });
  } finally {
    await m.close();
  }
});

test("wazuhPull: no token, malformed JSON, wrong shape and 429 are errors, not crashes", async () => {
  for (const [label, handler, re] of [
    ["empty token", (r, res) => send(res, 200, "", "text/plain"), /немає токена/],
    ["whitespace in token", (r, res) => send(res, 200, "a b", "text/plain"), /немає токена/],
    ["bad JSON", (r, res) => (r.url.startsWith("/security") ? send(res, 200, JWT, "text/plain") : send(res, 200, "{not json", "application/json")), /не є коректним JSON/],
    ["wrong shape", (r, res) => (r.url.startsWith("/security") ? send(res, 200, JWT, "text/plain") : send(res, 200, { data: { affected_items: "x" } })), /неочікувана відповідь/],
    ["rate limited", (r, res) => send(res, 429, { title: "Too Many Requests" }), /HTTP 429/],
  ]) {
    const m = await mock(handler);
    try {
      await assert.rejects(wazuhPull(cfg(m.url)), re, label);
    } finally {
      await m.close();
    }
  }
});

test("wazuhPull: redirects are not followed (Authorization must not travel to another host)", async () => {
  const target = await mock((r, res) => send(res, 200, JWT, "text/plain"));
  const m = await mock((r, res) => {
    res.writeHead(307, { location: target.url + "/steal" });
    res.end();
  });
  try {
    await assert.rejects(wazuhPull(cfg(m.url)), /перенаправлення заборонено/);
    assert.equal(target.reqs.length, 0);
  } finally {
    await m.close();
    await target.close();
  }
});

test("wazuhPull: an oversized response is cut off (content-length and streamed)", async () => {
  const big = MAX_BODY_WAZUH + 1024;
  const m = await mock((r, res) => {
    if (r.url.startsWith("/security")) return send(res, 200, JWT, "text/plain");
    res.writeHead(200, { "content-type": "application/json", "content-length": String(big) });
    res.end("x".repeat(big));
  });
  try {
    await assert.rejects(wazuhPull(cfg(m.url)), /завелика/);
  } finally {
    await m.close();
  }
  const m2 = await mock((r, res) => {
    if (r.url.startsWith("/security")) return send(res, 200, JWT, "text/plain");
    res.writeHead(200, { "content-type": "application/json" }); // chunked, без content-length
    const chunk = "y".repeat(1024 * 1024);
    let sent = 0;
    const pump = () => {
      while (sent < big) {
        sent += chunk.length;
        if (!res.write(chunk)) return res.once("drain", pump);
      }
      res.end();
    };
    pump();
  });
  try {
    await assert.rejects(wazuhPull(cfg(m2.url)), /завелика/);
  } finally {
    await m2.close();
  }
});

test("wazuhPull: requires something to pull and credentials; rejects non-http URLs and user:pass@ in URLs", async () => {
  await assert.rejects(wazuhPull({}), /не задано/);
  await assert.rejects(wazuhPull({ apiUrl: "http://127.0.0.1:1", user: "", password: "" }), /потрібні користувач і пароль/);
  await assert.rejects(wazuhPull({ apiUrl: "file:///etc/passwd", user: "a", password: "b" }), /лише http/);
  await assert.rejects(wazuhPull({ apiUrl: "https://u:p@wazuh.example:55000", user: "a", password: "b" }), /логін\/пароль у URL/);
  await assert.rejects(wazuhPull({ indexerUrl: "http://127.0.0.1:1" }), /потрібні користувач і пароль/);
});

test("wazuhPull indexer: query targets wazuh-alerts-*, clamps minLevel, uses Basic auth, maps documents", async () => {
  const hits = [
    { _id: "a1", _source: { timestamp: "2026-03-01T10:00:00.123+0000", rule: { level: 14, id: "100200", description: "Shellshock attack", mitre: { id: ["T1190"], tactic: ["Initial Access"] } }, agent: { id: "001", name: "web-1", ip: "10.0.0.5" }, data: { srcip: "203.0.113.9" }, full_log: "L".repeat(1000) } },
    { _id: "a2", _source: { rule: { level: "8" } } }, // майже порожній документ
    { _source: { timestamp: "garbage", rule: { id: 5710, mitre: { id: "T1110", tactic: "Credential Access" } }, data: { srcip: { nested: 1 } } } },
  ];
  const m = await mock((r, res) => send(res, 200, { took: 3, timed_out: false, hits: { hits } }));
  try {
    const r = await wazuhPull({ indexerUrl: m.url + "/", indexerUser: "idx", secret: "idx-pass-1", minLevel: "99" });
    const q = m.reqs[0];
    assert.equal(q.method, "POST");
    assert.equal(q.url, "/wazuh-alerts-*/_search");
    assert.equal(q.headers.authorization, "Basic " + Buffer.from("idx:idx-pass-1").toString("base64"));
    const body = JSON.parse(q.body);
    assert.equal(body.size, 200);
    assert.deepEqual(body.query.bool.filter[1], { range: { "rule.level": { gte: 15 } } });
    assert.equal(body.sort[0].timestamp.unmapped_type, "date");
    assert.equal(r.alerts.length, 3);
    const [a, b, c] = r.alerts;
    assert.equal(a.severity, "critical");
    assert.equal(a.at, Date.parse("2026-03-01T10:00:00.123Z"));
    assert.deepEqual([a.ruleId, a.mitre, a.tactic, a.agent, a.srcip], ["100200", ["T1190"], ["Initial Access"], "web-1", "203.0.113.9"]);
    assert.equal(a.log.length, 400);
    assert.deepEqual([b.level, b.severity, b.rule, b.agent, b.mitre], [8, "medium", "", "", []]);
    assert.equal(c.ruleId, "5710");
    assert.deepEqual([c.mitre, c.tactic, c.srcip], [["T1110"], ["Credential Access"], ""]);
    assert.ok(c.id && Number.isFinite(c.at), "synthetic id and fallback timestamp");
  } finally {
    await m.close();
  }
});

test("wazuhPull indexer: default level 7, falls back to API credentials, empty hits and HTTP errors", async () => {
  const m = await mock((r, res) => send(res, 200, { hits: { hits: [] } }));
  try {
    const r = await wazuhPull({ indexerUrl: m.url, user: "u", password: "pppp" });
    assert.deepEqual(r.alerts, []);
    assert.equal(JSON.parse(m.reqs[0].body).query.bool.filter[1]["range"]["rule.level"].gte, 7);
    assert.equal(m.reqs[0].headers.authorization, "Basic " + Buffer.from("u:pppp").toString("base64"));
  } finally {
    await m.close();
  }
  const bad = await mock((r, res) => send(res, 200, { error: { type: "search_phase_execution_exception" } }));
  try {
    await assert.rejects(wazuhPull({ indexerUrl: bad.url, user: "u", password: "pppp" }), /неочікувана відповідь _search/);
  } finally {
    await bad.close();
  }
  const err = await mock((r, res) => send(res, 503, "unavailable", "text/plain"));
  try {
    await assert.rejects(wazuhPull({ indexerUrl: err.url, user: "u", password: "pppp" }), /HTTP 503/);
  } finally {
    await err.close();
  }
});

test("mappers are defensive against garbage documents", () => {
  assert.equal(mapWazuhAgent(null).id, "");
  assert.equal(mapWazuhAgent({ id: 7, group: "default", os: { name: 5 } }).group, "default");
  const a = mapWazuhAlert({});
  assert.equal(a.level, 0);
  assert.equal(a.severity, "info");
  assert.deepEqual(a.mitre, []);
});

test("wazuhPull over HTTPS: self-signed is refused unless 'insecure' is set explicitly", async () => {
  const pems = await generateSelfSigned();
  const m = await mock(wazuhApi(3), { tlsPems: pems });
  try {
    await assert.rejects(wazuhPull(cfg(m.url)));
    assert.equal(m.reqs.length, 0, "handshake must fail before any request");
    const r = await wazuhPull(cfg(m.url, { insecure: true }));
    assert.equal(r.agents.length, 3);
  } finally {
    await m.close();
  }
});

/* ---------------- ntfy ---------------- */

const EV = { id: "e1", at: Date.now(), kind: "incident", severity: "high", title: "Брутфорс SSH 🔥", text: "203.0.113.9 → root", host: "web-1" };

test("ntfy: publishes JSON to the server root with topic, priority, tags and Bearer token", async () => {
  const m = await mock((r, res) => send(res, 200, { id: "x", topic: "lemon" }));
  try {
    const i = sanitizeIntegration({ type: "ntfy", config: { url: m.url + "/ops/lemon", token: "tk_abcdefgh12345" } });
    const [out] = await dispatch([i], EV, { force: true });
    assert.equal(out.ok, true);
    const q = m.reqs[0];
    assert.equal(q.method, "POST");
    assert.equal(q.url, "/ops/");
    assert.equal(q.headers.authorization, "Bearer tk_abcdefgh12345");
    const b = JSON.parse(q.body);
    assert.equal(b.topic, "lemon");
    assert.equal(b.priority, 4);
    assert.equal(b.title, "Брутфорс SSH 🔥");
    assert.deepEqual(b.tags, ["lemonsees", "high"]);
    assert.match(b.message, /Host: web-1/);
  } finally {
    await m.close();
  }
});

test("ntfy: no token → no Authorization header; message is clipped to ntfy's 4096-byte limit on a character boundary", () => {
  const { root, init } = ntfyRequest({ url: "https://ntfy.example.com/alerts" }, { ...EV, text: "я".repeat(5000) });
  assert.equal(root, "https://ntfy.example.com/");
  assert.equal(init.headers.Authorization, undefined);
  const msg = JSON.parse(init.body).message;
  assert.ok(Buffer.byteLength(msg) <= 3500 + 3);
  assert.ok(!msg.includes("�"));
  assert.equal(clipBytes("яяя", 3), "я…");
  assert.equal(clipBytes("abc", 10), "abc");
});

test("ntfy: validation (full topic URL, http(s) only, no credentials/query in URL)", () => {
  const mk = (url) => () => sanitizeIntegration({ type: "ntfy", config: { url } });
  assert.throws(mk("https://ntfy.example.com/"), /повний URL теми/);
  assert.throws(mk("https://ntfy.example.com"), /повний URL теми/);
  assert.throws(mk("ftp://ntfy.example.com/x"), /лише http/);
  assert.throws(mk("https://user:pw@ntfy.example.com/x"), /логін\/пароль/);
  assert.throws(mk("https://ntfy.example.com/x?auth=abc"), /без параметрів/);
  assert.equal(mk("https://ntfy.example.com/x")().config.url, "https://ntfy.example.com/x");
});

test("ntfy: error text never contains the token even if the server echoes it", async () => {
  const m = await mock((r, res) => send(res, 403, `forbidden for ${r.headers.authorization}`, "text/plain"));
  try {
    const i = sanitizeIntegration({ type: "ntfy", config: { url: m.url + "/t", token: "tk_supersecret99" } });
    const [out] = await dispatch([i], EV, { force: true });
    assert.equal(out.ok, false);
    assert.match(out.error, /HTTP 403/);
    assert.ok(!out.error.includes("tk_supersecret99"));
  } finally {
    await m.close();
  }
});

/* ---------------- Matrix ---------------- */

test("matrix: PUT m.room.message with Bearer token, unique txnId, URL-encoded room id", async () => {
  const m = await mock((r, res) => send(res, 200, { event_id: "$abc:example.org" }));
  try {
    const i = sanitizeIntegration({ type: "matrix", config: { homeserver: m.url + "/", roomId: "!Room123:example.org", token: "syt_matrixtoken_1" } });
    await dispatch([i], EV, { force: true });
    await dispatch([i], EV, { force: true });
    const [q1, q2] = m.reqs;
    assert.equal(q1.method, "PUT");
    assert.match(q1.url, /^\/_matrix\/client\/v3\/rooms\/!Room123%3Aexample\.org\/send\/m\.room\.message\/[0-9a-f-]{36}$/i);
    assert.equal(q1.headers.authorization, "Bearer syt_matrixtoken_1");
    const b = JSON.parse(q1.body);
    assert.equal(b.msgtype, "m.text");
    assert.match(b.body, /Брутфорс SSH/);
    assert.notEqual(q1.url, q2.url, "txnId must differ per event");
    assert.ok(!q1.url.includes("access_token"), "token only in the header, never in the URL");
  } finally {
    await m.close();
  }
});

test("matrix: validation and the error path do not leak the token", async () => {
  const mk = (config) => () => sanitizeIntegration({ type: "matrix", config });
  assert.throws(mk({ homeserver: "https://m.example.org", roomId: "#alias:example.org" }), /ID кімнати/);
  assert.throws(mk({ homeserver: "https://m.example.org", roomId: "room" }), /ID кімнати/);
  assert.throws(mk({ homeserver: "javascript:alert(1)", roomId: "!a:b" }), /лише http/);
  assert.throws(() => matrixRequest({ homeserver: "https://m.example.org", roomId: "!a:b" }, EV), /access token/);
  const m = await mock((r, res) => send(res, 401, { errcode: "M_UNKNOWN_TOKEN", error: `bad ${r.headers.authorization}` }));
  try {
    const i = sanitizeIntegration({ type: "matrix", config: { homeserver: m.url, roomId: "!a:b", token: "syt_leakme_123456" } });
    const [out] = await dispatch([i], EV, { force: true });
    assert.equal(out.ok, false);
    assert.match(out.error, /HTTP 401/);
    assert.ok(!out.error.includes("syt_leakme_123456"));
  } finally {
    await m.close();
  }
});

test("secrets of the new integrations are masked in the public view and kept on a masked update", async () => {
  const { publicIntegration } = await import("../server/config.js").catch(() => ({}));
  const first = sanitizeIntegration({ type: "ntfy", config: { url: "https://ntfy.example.com/t", token: "tk_1234567" } });
  const again = sanitizeIntegration({ type: "ntfy", config: { url: "https://ntfy.example.com/t", token: "••••••" } }, first);
  assert.equal(again.config.token, "tk_1234567");
  if (publicIntegration) assert.equal(publicIntegration(first).config.token, "••••••");
});

/* ---------------- Каталог / інвентар ---------------- */

test("catalog: new integrations are outbound with the documented fields", () => {
  assert.deepEqual(CATALOG.ntfy, { label: "ntfy", dir: "out", fields: ["url", "token", "insecure"] });
  assert.deepEqual(CATALOG.matrix, { label: "Matrix", dir: "out", fields: ["homeserver", "roomId", "token", "insecure"] });
  assert.equal(CATALOG.wazuh.dir, "in");
});

test("integrationDestinations lists hosts only (no paths, no secrets) for every catalog type", () => {
  const samples = {
    datadog: { site: "datadoghq.eu", apiKey: "k" },
    slack: { webhookUrl: "https://hooks.slack.com/services/T000/B000/SECRETPART" },
    teams: { webhookUrl: "https://example.webhook.office.com/webhookb2/SECRETPART" },
    telegram: { token: "123:SECRET", chatId: "1" },
    webhook: { url: "https://siem.example.com/in?key=SECRET" },
    splunk: { url: "https://splunk.example.com:8088", token: "t" },
    elastic: { url: "https://es.example.com:9200", apiKey: "k" },
    syslog: { host: "203.0.113.5", port: "6514", protocol: "tls" },
    pagerduty: { routingKey: "SECRET" },
    ntfy: { url: "https://ntfy.example.com/SECRETTOPIC", token: "tk_x" },
    matrix: { homeserver: "https://matrix.example.org/_x", roomId: "!a:b", token: "t" },
    wazuh: { apiUrl: "https://wz.example:55000", indexerUrl: "https://idx.example:9200", password: "SECRET" },
  };
  assert.deepEqual(Object.keys(samples).sort(), Object.keys(CATALOG).sort(), "every catalog type needs an inventory entry");
  for (const [type, config] of Object.entries(samples)) {
    const d = integrationDestinations({ type, config });
    assert.ok(d.length >= 1, type);
    assert.ok(!/SECRET/.test(d.join(" ")), `${type} leaks a secret: ${d}`);
  }
  assert.deepEqual(integrationDestinations({ type: "ntfy", config: samples.ntfy }), ["ntfy.example.com"]);
  assert.deepEqual(integrationDestinations({ type: "wazuh", config: samples.wazuh }), ["wz.example:55000", "idx.example:9200"]);
});

test("redact removes secrets and ignores very short values", () => {
  assert.equal(redact("a SECRETVAL b SECRETVAL", ["SECRETVAL"]), "a •••• b ••••");
  assert.equal(redact("abc", ["a"]), "abc");
});

/* ---------------- kill switch (має бути останнім: змінює глобальну мережеву конфігурацію) ---------------- */

test("kill switch: with an unreachable proxy, Wazuh pulls and ntfy/Matrix sends never go direct", async () => {
  const m = await mock((r, res) => send(res, 200, JWT, "text/plain"));
  setNetConfig({ proxy: { type: "socks5", host: "127.0.0.1", port: 1, user: "", pass: "" }, killSwitch: true, applyOutbound: true });
  try {
    await assert.rejects(wazuhPull(cfg(m.url)));
    const i = sanitizeIntegration({ type: "ntfy", config: { url: m.url + "/t" } });
    const [out] = await dispatch([i], EV, { force: true });
    assert.equal(out.ok, false);
    const j = sanitizeIntegration({ type: "matrix", config: { homeserver: m.url, roomId: "!a:b", token: "tokentoken" } });
    assert.equal((await dispatch([j], EV, { force: true }))[0].ok, false);
    assert.equal(m.reqs.length, 0, "nothing may reach the target directly");
  } finally {
    setNetConfig({ proxy: { type: "none", host: "", port: 0, user: "", pass: "" } });
    await m.close();
  }
});

test("ntfy and Matrix: a redirect is refused and the token never reaches the redirect target", async () => {
  const target = await mock((r, res) => send(res, 200, {}));
  const m = await mock((r, res) => {
    res.writeHead(307, { location: target.url + "/steal" });
    res.end();
  });
  try {
    const n = sanitizeIntegration({ type: "ntfy", config: { url: m.url + "/t", token: "tk_redirect_secret" } });
    const x = sanitizeIntegration({ type: "matrix", config: { homeserver: m.url, roomId: "!a:b", token: "syt_redirect_secret" } });
    const out = await dispatch([n, x], EV, { force: true });
    for (const o of out) {
      assert.equal(o.ok, false);
      assert.match(o.error, /перенаправлення заборонено/);
    }
    assert.equal(target.reqs.length, 0);
  } finally {
    await m.close();
    await target.close();
  }
});

test("syslog CEF: DeviceProduct defaults to LemonSees, is configurable and validated", async () => {
  const { cefProductName } = await import("../server/integrations.js");
  assert.ok(CATALOG.syslog.fields.includes("cefProduct"));
  assert.equal(cefProductName(undefined), "LemonSees");
  assert.equal(cefProductName(""), "LemonSees");
  assert.equal(cefProductName(" Glinko.SOC-1 _x "), "Glinko.SOC-1 _x");
  for (const bad of ["a|b", "x=y", "a\nb", "é", "x".repeat(41), 5, null]) assert.equal(cefProductName(bad), "LemonSees", String(bad));
  const dgram = (await import("node:dgram")).default;
  const srv = dgram.createSocket("udp4");
  await new Promise((r) => srv.bind(0, "127.0.0.1", r));
  const got = () => new Promise((r) => srv.once("message", (m) => r(m.toString())));
  for (const [cefProduct, want] of [[undefined, "|Altumptic|LemonSees|3|"], ["Glinko", "|Altumptic|Glinko|3|"], ["bad|name", "|Altumptic|LemonSees|3|"]]) {
    const p = got();
    const i = { type: "syslog", enabled: true, events: ["incident"], minSeverity: "info", config: { host: "127.0.0.1", port: srv.address().port, protocol: "udp", cefProduct } };
    await dispatch([i], { kind: "incident", title: "t", severity: "high" }, { force: true });
    assert.ok((await p).includes(want), String(cefProduct));
  }
  srv.close();
});
