#!/usr/bin/env node
// Headless CLI: `lemonsees check <host|all>` для cron і CI. Лише клієнт вже запущеного двигуна (HTTP API), нічого не пише на хости.
// Скан SSH-гігієни (лише читання, див. docs/features/ssh-hygiene.md); вивід — текст або JSON; код виходу — за найгіршою знахідкою.
//   0 — немає знахідок не нижче порога · 1 — є знахідки · 2 — помилка (двигун недоступний, токен, хост не знайдено)
// Токен — лише зі змінної середовища LEMONSEES_TOKEN (не з аргументів: аргументи видно в `ps`).
// Підкоманда `health` — перевірка живості для Docker HEALTHCHECK (в образі немає curl): GET /api/info на loopback, нічого не пише.
import http from "node:http";
import https from "node:https";
const SEV = ["critical", "high", "medium", "low", "info"];
const USAGE = `Usage: lemonsees-check <host-name-or-id|all> [--json] [--fail-on critical|high|medium|low|info|never] [--url http://127.0.0.1:5199]
       lemonsees-check health [--url http://127.0.0.1:5199]   probe GET /api/info (Docker HEALTHCHECK); exit 0 healthy, 1 not
Env: LEMONSEES_TOKEN (needed when the engine requires it), LEMONSEES_URL
Exit: 0 clean at the threshold, 1 findings at or above it, 2 error`;

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Адреса перевірки живості за середовищем контейнера: завжди loopback, схема — за налаштуванням TLS двигуна. */
export function healthUrl(env = process.env) {
  const port = Number(env.LEMONSEES_PORT || env.SHOK_PORT || 5199);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid LEMONSEES_PORT");
  const tls = env.LEMONSEES_TLS === "self" || (env.LEMONSEES_TLS_CERT && env.LEMONSEES_TLS_KEY);
  return `${tls ? "https" : "http"}://127.0.0.1:${port}`;
}

/**
 * Живість двигуна: GET /api/info має дати 200 і JSON з рядком version (ендпоїнт публічний, токен не надсилається).
 * Самопідписаний сертифікат приймається лише для loopback; для інших адрес перевірка TLS звичайна.
 * @returns {Promise<{ok: boolean, detail: string}>}
 */
export function checkHealth(baseUrl, timeoutMs = 4000) {
  return new Promise((resolve) => {
    let u;
    try {
      u = new URL("/api/info", baseUrl);
    } catch {
      return resolve({ ok: false, detail: "bad url" });
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return resolve({ ok: false, detail: "bad url" });
    const opts = { timeout: timeoutMs, headers: { accept: "application/json" } };
    if (u.protocol === "https:" && LOOPBACK.has(u.hostname)) opts.rejectUnauthorized = false;
    const req = (u.protocol === "https:" ? https : http).get(u, opts, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => {
        if (body.length < 65536) body += c;
      });
      res.on("end", () => {
        if (res.statusCode !== 200) return resolve({ ok: false, detail: `HTTP ${res.statusCode}` });
        try {
          const j = JSON.parse(body);
          resolve(typeof j.version === "string" ? { ok: true, detail: `LemonSees ${j.version}` } : { ok: false, detail: "not a LemonSees engine" });
        } catch {
          resolve({ ok: false, detail: "not JSON" });
        }
      });
      res.on("error", (e) => resolve({ ok: false, detail: e.message }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (e) => resolve({ ok: false, detail: e.message || e.code || "error" }));
  });
}

export function parseArgs(argv) {
  const o = { target: null, json: false, failOn: "high", url: process.env.LEMONSEES_URL || "http://127.0.0.1:5199" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") o.json = true;
    else if (a === "--fail-on") o.failOn = argv[++i];
    else if (a === "--url") o.url = argv[++i];
    else if (a === "-h" || a === "--help") o.help = true;
    else if (a.startsWith("-")) throw new Error(`Unknown option ${a}`);
    else if (o.target === null) o.target = a;
    else throw new Error("Only one target is accepted");
  }
  if (o.failOn !== "never" && !SEV.includes(o.failOn)) throw new Error(`--fail-on must be one of ${SEV.join(", ")}, never`);
  if (!o.help && !o.target) throw new Error("A host or 'all' is required");
  return o;
}

/** Код виходу за звітом: 1, якщо є знахідка не нижче порога. */
export function exitCodeFor(report, failOn) {
  if (failOn === "never") return 0;
  const limit = SEV.indexOf(failOn);
  return SEV.slice(0, limit + 1).some((s) => (report?.by_severity?.[s] ?? 0) > 0) ? 1 : 0;
}

async function call(base, path, init, cookie) {
  const r = await fetch(base + path, { ...init, signal: AbortSignal.timeout(300_000), headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return { body, setCookie: r.headers.get("set-cookie") };
}

export async function run(argv, out = console) {
  if (argv[0] === "health") {
    const i = argv.indexOf("--url");
    let r;
    try {
      r = await checkHealth(i > 0 ? argv[i + 1] : healthUrl());
    } catch (e) {
      r = { ok: false, detail: e.message }; // Docker знає лише коди 0 і 1: помилка налаштування теж «unhealthy»
    }
    (r.ok ? out.log : out.error)(r.ok ? `healthy: ${r.detail}` : `unhealthy: ${r.detail}`);
    return r.ok ? 0 : 1;
  }
  const o = parseArgs(argv);
  if (o.help) {
    out.log(USAGE);
    return 0;
  }
  const base = new URL(o.url).origin;
  const login = await call(base, "/api/auth/login", { method: "POST", body: JSON.stringify({ token: process.env.LEMONSEES_TOKEN || "" }) });
  const cookie = (login.setCookie || "").split(";")[0] || "";
  let body = {};
  if (o.target !== "all") {
    const hosts = (await call(base, "/api/hosts", {}, cookie)).body;
    const h = hosts.find((x) => x.id === o.target || x.name === o.target);
    if (!h) throw new Error(`Host "${o.target}" not found`);
    body = { hostIds: [h.id] };
  }
  const view = (await call(base, "/api/hygiene/scan", { method: "POST", body: JSON.stringify(body) }, cookie)).body;
  const code = exitCodeFor(view.report, o.failOn);
  if (o.json) out.log(JSON.stringify({ scannedAt: view.scannedAt, engine: view.engine, report: view.report, exit: code }));
  else {
    const r = view.report;
    out.log(`LemonSees check: ${r?.hosts_scanned ?? 0}/${r?.hosts_total ?? 0} hosts, ${r?.keys_total ?? 0} keys. ${SEV.map((s) => `${s}:${r?.by_severity?.[s] ?? 0}`).join(" ")}`);
    for (const f of (r?.findings ?? []).slice(0, 200)) out.log(`[${f.severity}] ${f.host_name ?? ""} ${f.code}: ${f.title}`);
  }
  return code;
}

if (import.meta.url === new URL(process.argv[1] ?? "", "file:").href || process.argv[1]?.endsWith("cli.js")) {
  run(process.argv.slice(2)).then((c) => process.exit(c), (e) => {
    console.error(`lemonsees-check: ${e.message}\n${USAGE}`);
    process.exit(2);
  });
}
