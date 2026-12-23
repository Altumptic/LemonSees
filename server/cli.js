#!/usr/bin/env node
// Командний рядок: `lemonsees <команда>` і `lemonsees-check <host|all>` (те саме, що `lemonsees check`) для cron, CI та термінала.
// Лише клієнт уже запущеного двигуна (HTTP API). На хости нічого не пише: скан гігієни лише читає (docs/features/ssh-hygiene.md).
// Код виходу: 0 — гаразд · 1 — є знахідки не нижче порога (check), відкриті інциденти (incidents --fail), порушений журнал (audit) · 2 — помилка.
// Токен — лише зі змінної середовища GLINKO_TOKEN (старе LEMONSEES_TOKEN теж діє) (не з аргументів: аргументи видно в `ps`).
// Підкоманда `health` — перевірка живості для Docker HEALTHCHECK (в образі немає curl): GET /api/info на loopback, нічого не пише.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { envVar } from "./env.js";

const SEV = ["critical", "high", "medium", "low", "info"];
const CHECK = "check <host-name-or-id|all> [--fail-on critical|high|medium|low|info|never]";
const COMMON = `Options: --json, --url http://127.0.0.1:5199
Env: GLINKO_TOKEN (needed when the engine requires it), GLINKO_URL (old LEMONSEES_TOKEN / LEMONSEES_URL still work)`;
const USAGE_CHECK = `Usage: glinko-${CHECK}   (old name: lemonsees-check)
${COMMON}
Exit: 0 clean at the threshold, 1 findings at or above it, 2 error`;
const USAGE = `Usage: glinko <command>   (old name: lemonsees)

  status                          engine, hosts and open incidents
  hosts                           list hosts and their state
  incidents [--all] [--fail]      open incidents (--all: closed too; --fail: exit 1 if any is open)
  ${CHECK}
                                  scan SSH keys and sshd settings (read-only)
  rules list
  rules export [file]             detection rules as YAML (standard output without a file)
  rules import <file> [--apply]   show what a YAML or Sigma file would add; --apply adds it
  audit                           verify the hash chain of the audit log
  health [--url URL]              is the engine alive? exit 0 yes, 1 no (no token needed; Docker HEALTHCHECK)

${COMMON}
Exit: 0 fine, 1 findings, 2 error`;

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Адреса перевірки живості за середовищем контейнера: завжди loopback, схема — за налаштуванням TLS двигуна. */
export function healthUrl(env = process.env) {
  const port = Number(envVar("PORT", env) || env.SHOK_PORT || 5199);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid GLINKO_PORT (LEMONSEES_PORT)");
  const tls = envVar("TLS", env) === "self" || (envVar("TLS_CERT", env) && envVar("TLS_KEY", env));
  return `${tls ? "https" : "http"}://127.0.0.1:${port}`;
}

/**
 * Живість двигуна: GET /api/info має дати 200 і JSON з полем auth (ендпоїнт публічний, токен не надсилається).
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
          // до входу двигун свідомо не називає версію, лише чи потрібен вхід
          resolve(typeof j.auth === "boolean" ? { ok: true, detail: j.version ? `Glinko ${j.version}` : "Glinko" } : { ok: false, detail: "not a Glinko engine" });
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
  const o = { target: null, json: false, failOn: "high", url: envVar("URL") || "http://127.0.0.1:5199" };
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

/** Текст із двигуна (імена хостів, заголовки) не повинен керувати терміналом. */
const plain = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");

async function call(base, path, init, cookie) {
  const r = await fetch(base + path, { ...init, signal: AbortSignal.timeout(300_000), headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) } });
  const text = await r.text();
  let body = text;
  if (/json/.test(r.headers.get("content-type") ?? "")) {
    try {
      body = JSON.parse(text);
    } catch {
      body = {};
    }
  }
  if (!r.ok) throw new Error(body?.error || `HTTP ${r.status}`);
  return { body, setCookie: r.headers.get("set-cookie") };
}

/** Входить у двигун і повертає функцію запитів. */
async function connect(url) {
  const base = new URL(url).origin;
  const login = await call(base, "/api/auth/login", { method: "POST", body: JSON.stringify({ token: envVar("TOKEN") || "" }) });
  const cookie = (login.setCookie || "").split(";")[0] || "";
  return async (path, method = "GET", body) => (await call(base, path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, cookie)).body;
}

/** `lemonsees-check`: скан гігієни. */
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
    out.log(USAGE_CHECK);
    return 0;
  }
  const api = await connect(o.url);
  let body = {};
  if (o.target !== "all") {
    const h = (await api("/api/hosts")).find((x) => x.id === o.target || x.name === o.target);
    if (!h) throw new Error(`Host "${o.target}" not found`);
    body = { hostIds: [h.id] };
  }
  const view = await api("/api/hygiene/scan", "POST", body);
  const code = exitCodeFor(view.report, o.failOn);
  if (o.json) out.log(JSON.stringify({ scannedAt: view.scannedAt, engine: view.engine, report: view.report, exit: code }));
  else {
    const r = view.report;
    out.log(`Glinko check: ${r?.hosts_scanned ?? 0}/${r?.hosts_total ?? 0} hosts, ${r?.keys_total ?? 0} keys. ${SEV.map((s) => `${s}:${r?.by_severity?.[s] ?? 0}`).join(" ")}`);
    for (const f of (r?.findings ?? []).slice(0, 200)) out.log(plain(`[${f.severity}] ${f.host_name ?? ""} ${f.code}: ${f.title}`));
  }
  return code;
}

const FLAGS = { incidents: ["--all", "--fail"], rules: ["--apply"] };
const OPEN = (i) => i.status !== "closed";

/** `lemonsees <команда>`. */
export async function main(argv, out = console) {
  const [cmd, ...rest] = argv;
  if (!cmd || ["-h", "--help", "help"].includes(cmd) || rest.includes("--help")) {
    out.log(USAGE);
    return cmd ? 0 : 2;
  }
  if (cmd === "check") return run(rest, out);
  if (cmd === "health") return run(argv, out);
  if (!["status", "hosts", "incidents", "rules", "audit"].includes(cmd)) throw new Error(`Unknown command "${plain(cmd).slice(0, 40)}"`);

  const on = new Set();
  const args = [];
  let url = envVar("URL") || "http://127.0.0.1:5199";
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--url") url = rest[++i];
    else if (!rest[i].startsWith("--")) args.push(rest[i]);
    else if (rest[i] === "--json" || FLAGS[cmd]?.includes(rest[i])) on.add(rest[i]);
    else throw new Error(`Unknown option ${rest[i]}`);
  }
  const json = on.has("--json");
  const show = (data, lines) => (json ? out.log(JSON.stringify(data)) : lines.forEach((l) => out.log(plain(l))));
  // Усе, що можна відхилити без двигуна, — до підключення
  const sub = args[0];
  if (cmd === "rules" && !["list", "export", "import"].includes(sub)) throw new Error("rules needs list, export or import");
  if (sub === "import" && !args[1]) throw new Error("rules import needs a file");
  const text = cmd === "rules" && sub === "import" ? fs.readFileSync(args[1], "utf8") : "";
  if (args.length > (cmd === "rules" && sub !== "list" ? 2 : cmd === "rules" ? 1 : 0)) throw new Error("Too many arguments");

  const api = await connect(url);
  if (cmd === "status") {
    const [info, state, inc] = await Promise.all([api("/api/info"), api("/api/state"), api("/api/incidents")]);
    const count = (s) => state.hosts.filter((h) => h.status === s).length;
    const open = inc.filter(OPEN);
    const data = { version: info.version, core: info.core?.backend ?? null, hosts: state.hosts.length, online: count("online"), openIncidents: open.length, urgent: open.filter((i) => ["critical", "high"].includes(i.severity)).length };
    show(data, [`Glinko ${data.version} (core: ${data.core ?? "off"})`, `Hosts: ${data.online}/${data.hosts} online`, `Open incidents: ${data.openIncidents}, critical or high: ${data.urgent}`]);
    return 0;
  }
  if (cmd === "hosts") {
    const list = (await api("/api/state")).hosts.map((h) => ({ id: h.id, name: h.name, host: h.host, status: h.status, error: h.error || "", alerts: h.alerts ?? [] }));
    show(list, list.length ? list.map((h) => `${h.status.padEnd(10)} ${h.name} (${h.host})${h.alerts.length ? `  alerts: ${h.alerts.join(", ")}` : ""}${h.error ? `  ${h.error}` : ""}`) : ["No hosts"]);
    return 0;
  }
  if (cmd === "incidents") {
    const [all, hosts] = await Promise.all([api("/api/incidents"), api("/api/hosts")]);
    const names = new Map(hosts.map((h) => [h.id, h.name]));
    const list = on.has("--all") ? all : all.filter(OPEN);
    show(list, list.length ? list.slice(0, 200).map((i) => `[${i.severity}] ${i.status} ${names.get(i.hostId) ?? "-"}: ${i.title}`) : ["No open incidents"]);
    return on.has("--fail") && all.some(OPEN) ? 1 : 0;
  }
  if (cmd === "audit") {
    const r = await api("/api/audit/verify");
    show(r, [r.ok ? `Audit log is intact: ${r.entries} entries` : `Audit log is BROKEN at entry ${r.brokenAt}`]);
    return r.ok ? 0 : 1;
  }
  // rules
  if (sub === "list") {
    const { rules } = await api("/api/rules");
    show(rules, rules.length ? rules.map((r) => `${r.enabled ? "on " : "off"} [${r.severity}] ${r.name}  ${r.source}${r.path ? `:${r.path}` : ""}  /${r.pattern}/`) : ["No rules"]);
  } else if (sub === "export") {
    const yaml = await api("/api/rules/export");
    if (args[1]) {
      fs.writeFileSync(args[1], yaml, { flag: "wx" }); // наявний файл не перезаписуємо
      out.log(`Saved to ${args[1]}`);
    } else out.log(yaml);
  } else {
    const r = await api("/api/rules/import", "POST", { text, apply: on.has("--apply") });
    show(r, [
      ...r.added.map((x) => `${r.applied ? "added    " : "would add"} [${x.severity}] ${x.name}`),
      ...r.skipped.map((x) => `skipped   ${x.name}: ${x.reason}`),
      `${r.added.length} ${r.applied ? "added" : "to add (repeat with --apply)"}, ${r.duplicates} already present, ${r.skipped.length} skipped`,
    ]);
  }
  return 0;
}

/** Запускає команду й перетворює помилку на код 2 без стека. */
export function launch(fn, name, hint) {
  fn(process.argv.slice(2)).then((c) => (process.exitCode = c), (e) => {
    console.error(`${name}: ${plain(e.message)}\n${hint}`);
    process.exitCode = 2;
  });
}

if (import.meta.url === new URL(process.argv[1] ?? "", "file:").href || /(^|[\\/])(cli\.js|lemonsees-check)$/.test(process.argv[1] ?? "")) launch(run, "lemonsees-check", USAGE_CHECK);
