// Інтеграції Glinko — повністю опційні: без них продукт працює автономно.
// Вихідні (події → зовнішні системи): Datadog, Slack, Teams, Telegram, вебхук (HMAC), Splunk HEC,
// Elastic/OpenSearch, Syslog CEF (UDP/TCP/TLS), PagerDuty, ntfy (можна self-host), Matrix.
// Вхідні: Wazuh (агенти з API менеджера, тривоги з індексера) — щоб працювати поруч із наявним Wazuh.
// Усі HTTP-запити йдуть через netFetch → поважають проксі/Tor і kill switch.
import crypto from "node:crypto";
import dgram from "node:dgram";
import net from "node:net";
import os from "node:os";
import { Agent, fetch as ufetch } from "undici";
import { netFetch, assertDirectAllowed, getNetConfig, proxyEnabled, outboundViaProxy, connectOutbound } from "./netproxy.js";

const SEV_RANK = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };

export const CATALOG = {
  datadog: { label: "Datadog", dir: "out", fields: ["site", "apiKey", "tags"] },
  slack: { label: "Slack", dir: "out", fields: ["webhookUrl"] },
  teams: { label: "Microsoft Teams", dir: "out", fields: ["webhookUrl"] },
  telegram: { label: "Telegram", dir: "out", fields: ["token", "chatId"] },
  webhook: { label: "Webhook (HMAC)", dir: "out", fields: ["url", "secret"] },
  splunk: { label: "Splunk HEC", dir: "out", fields: ["url", "token", "index", "insecure"] },
  elastic: { label: "Elastic / OpenSearch", dir: "out", fields: ["url", "index", "apiKey", "insecure"] },
  syslog: { label: "Syslog (CEF)", dir: "out", fields: ["host", "port", "protocol", "cefProduct"] },
  pagerduty: { label: "PagerDuty", dir: "out", fields: ["routingKey"] },
  ntfy: { label: "ntfy", dir: "out", fields: ["url", "token", "insecure"] },
  matrix: { label: "Matrix", dir: "out", fields: ["homeserver", "roomId", "token", "insecure"] },
  wazuh: { label: "Wazuh", dir: "in", fields: ["apiUrl", "user", "password", "indexerUrl", "indexerUser", "secret", "minLevel", "insecure"] },
};

/** Поля-URL, які перевіряємо суворо (схема http/https, без user:pass@ у рядку). */
const URL_FIELDS = { ntfy: ["url"], matrix: ["homeserver"], wazuh: ["apiUrl", "indexerUrl"] };

export function assertHttpUrl(value, label) {
  let u;
  try {
    u = new URL(String(value));
  } catch {
    throw new Error(`${label}: некоректний URL`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`${label}: дозволено лише http(s)`);
  if (u.username || u.password) throw new Error(`${label}: не вказуй логін/пароль у URL — є окремі поля`);
  return u;
}

/** DeviceProduct у CEF: типово "LemonSees" (SIEM-парсери можуть на нього спиратися); власне імʼя — 1-40 символів [A-Za-z0-9 ._-], інакше типове. */
export const CEF_PRODUCT_DEFAULT = "LemonSees";
export function cefProductName(v) {
  const s = typeof v === "string" ? v.trim() : "";
  return /^[A-Za-z0-9 ._-]{1,40}$/.test(s) ? s : CEF_PRODUCT_DEFAULT;
}

export function sanitizeIntegration(input, existing) {
  const type = String(input.type || existing?.type || "");
  const meta = CATALOG[type];
  if (!meta) throw new Error("Невідомий тип інтеграції");
  const config = {};
  for (const f of meta.fields) {
    const v = input.config?.[f];
    // порожнє поле секрету = не змінювати
    config[f] = v === undefined || v === "" || v === "••••••" ? existing?.config?.[f] ?? "" : typeof v === "string" ? v.trim() : v;
  }
  for (const f of URL_FIELDS[type] || []) if (config[f]) assertHttpUrl(config[f], f);
  if (type === "ntfy" && config.url) {
    const u = new URL(config.url);
    if (!u.pathname.replace(/\/+$/, "").split("/").pop()) throw new Error("url: вкажи повний URL теми, напр. https://ntfy.example.com/lemonsees");
    if (u.search || u.hash) throw new Error("url: без параметрів запиту");
  }
  if (type === "matrix" && config.roomId && !/^![^\s:]+:\S+$/.test(config.roomId)) throw new Error("roomId: потрібен ID кімнати виду !abc:server (не аліас #…)");
  return {
    id: existing?.id ?? "int_" + crypto.randomBytes(4).toString("hex"),
    type,
    name: String(input.name || existing?.name || meta.label).trim(),
    enabled: input.enabled !== false,
    minSeverity: SEV_RANK[input.minSeverity] !== undefined ? input.minSeverity : existing?.minSeverity ?? "high",
    events: Array.isArray(input.events) ? input.events.filter((e) => ["incident", "downtime", "fim"].includes(e)) : existing?.events ?? ["incident", "downtime"],
    config,
    lastStatus: existing?.lastStatus ?? null,
  };
}

/* ---------------- HTTP ---------------- */

const insecureAgent = new Agent({ connect: { rejectUnauthorized: false } });

/** Максимальний розмір відповіді, яку ми читаємо в памʼять (захист від «гігантської» відповіді). */
export const MAX_BODY = 1024 * 1024;
export const MAX_BODY_WAZUH = 8 * 1024 * 1024;

/** Прибирає значення секретів із тексту помилки (сервер може відлунити заголовок/тіло запиту). */
export function redact(text, secrets = []) {
  let out = String(text ?? "");
  for (const s of secrets) if (typeof s === "string" && s.length >= 4) out = out.split(s).join("••••");
  return out;
}

async function readCapped(r, max) {
  const len = Number(r.headers.get("content-length"));
  if (Number.isFinite(len) && len > max) {
    r.body?.cancel().catch(() => {});
    throw new Error(`Відповідь завелика (> ${max} байт)`);
  }
  if (!r.body) return "";
  const chunks = [];
  let total = 0;
  for await (const c of r.body) {
    total += c.length;
    if (total > max) {
      r.body.cancel().catch(() => {});
      throw new Error(`Відповідь завелика (> ${max} байт)`);
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * HTTP через netFetch. opts: maxBytes, noRedirect, expectJson, secrets (значення, що вирізаються з помилок), timeout (мс).
 * insecure = самопідписаний TLS (лише без проксі). Тіло помилки обрізається до 160 символів і чиститься від secrets.
 */
async function http(url, init, insecure, opts = {}) {
  const secrets = opts.secrets || [];
  const o = { ...init, signal: AbortSignal.timeout(opts.timeout || 15000), ...(opts.noRedirect ? { redirect: "manual" } : {}) };
  try {
    // Самопідписані сертифікати (типово для Wazuh/Elastic у LAN) — лише якщо явно дозволено і без проксі
    if (insecure && !proxyEnabled()) assertDirectAllowed();
    const r = insecure && !proxyEnabled() ? await ufetch(url, { ...o, dispatcher: insecureAgent }) : await netFetch(url, o);
    if (opts.noRedirect && r.status >= 300 && r.status < 400) {
      r.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${r.status}: перенаправлення заборонено`);
    }
    const text = await readCapped(r, opts.maxBytes || MAX_BODY);
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 160)}`);
    try {
      return JSON.parse(text);
    } catch {
      if (opts.expectJson) throw new Error("Відповідь не є коректним JSON");
      return text;
    }
  } catch (e) {
    let msg = e.cause?.message && /^fetch failed$/i.test(e.message) ? e.cause.message : e.message;
    if (e.name === "TimeoutError" || e.name === "AbortError") msg = "Таймаут запиту";
    throw new Error(redact(msg, secrets));
  }
}
const json = (body) => ({ "content-type": "application/json", body: JSON.stringify(body) });
const post = (url, body, headers = {}, insecure = false) => {
  const j = json(body);
  return http(url, { method: "POST", headers: { "content-type": j["content-type"], ...headers }, body: j.body }, insecure);
};

/* ---------------- Відправники ---------------- */

const icon = (s) => ({ critical: "🔴", high: "🟠", medium: "🟡", low: "🔵", info: "⚪" })[s] || "⚪";

const SENDERS = {
  async datadog(c, e) {
    const site = c.site || "datadoghq.com";
    const tags = ["source:lemonsees", `severity:${e.severity}`, `kind:${e.kind}`, ...(e.host ? [`host:${e.host}`] : []), ...String(c.tags || "").split(",").map((t) => t.trim()).filter(Boolean)];
    await post(`https://api.${site}/api/v1/events`, {
      title: e.title,
      text: e.text,
      alert_type: e.severity === "critical" || e.severity === "high" ? "error" : e.severity === "medium" ? "warning" : "info",
      source_type_name: "lemonsees",
      host: e.host || undefined,
      tags,
    }, { "DD-API-KEY": c.apiKey });
    await post(`https://http-intake.logs.${site}/api/v2/logs`, [{ ddsource: "lemonsees", service: "lemonsees-soc", hostname: e.host || os.hostname(), status: e.severity, message: `${e.title} — ${e.text}`, ddtags: tags.join(",") }], { "DD-API-KEY": c.apiKey }).catch(() => {});
  },
  slack: (c, e) => post(c.webhookUrl, { text: `${icon(e.severity)} *${e.title}*\n${e.text}${e.host ? `\nHost: \`${e.host}\`` : ""}` }),
  teams: (c, e) => post(c.webhookUrl, { "@type": "MessageCard", "@context": "https://schema.org/extensions", summary: e.title, themeColor: e.severity === "critical" ? "B4322A" : "C15F3C", title: `${icon(e.severity)} ${e.title}`, text: e.text }),
  telegram: (c, e) => post(`https://api.telegram.org/bot${c.token}/sendMessage`, { chat_id: c.chatId, text: `${icon(e.severity)} ${e.title}\n${e.text}${e.host ? `\nHost: ${e.host}` : ""}`, disable_web_page_preview: true }),
  webhook(c, e) {
    const body = JSON.stringify({ source: "lemonsees", ...e });
    const sig = c.secret ? crypto.createHmac("sha256", c.secret).update(body).digest("hex") : "";
    return http(c.url, { method: "POST", headers: { "content-type": "application/json", ...(sig ? { "X-LemonSees-Signature": `sha256=${sig}` } : {}) }, body });
  },
  splunk: (c, e) => post(c.url.replace(/\/$/, "") + (c.url.includes("/services/collector") ? "" : "/services/collector/event"), { time: Math.floor(e.at / 1000), host: e.host || os.hostname(), source: "lemonsees", sourcetype: "lemonsees:alert", index: c.index || undefined, event: e }, { Authorization: `Splunk ${c.token}` }, !!c.insecure),
  elastic: (c, e) => post(`${c.url.replace(/\/$/, "")}/${c.index || "lemonsees-alerts"}/_doc`, { "@timestamp": new Date(e.at).toISOString(), ...e, "event.module": "lemonsees" }, c.apiKey ? { Authorization: `ApiKey ${c.apiKey}` } : {}, !!c.insecure),
  ntfy: (c, e) => ntfySend(c, e),
  matrix: (c, e) => matrixSend(c, e),
  pagerduty: (c, e) => post("https://events.pagerduty.com/v2/enqueue", { routing_key: c.routingKey, event_action: "trigger", dedup_key: e.id, payload: { summary: e.title, source: e.host || "lemonsees", severity: e.severity === "critical" ? "critical" : e.severity === "high" ? "error" : e.severity === "medium" ? "warning" : "info", custom_details: { text: e.text, kind: e.kind } } }),
  syslog(c, e) {
    // CEF: в заголовку екрануються \ і |; в розширенні — \ і =; переноси рядків прибираються в обох
    const cefHeader = (v) => String(v ?? "").replace(/[\\|]/g, (ch) => "\\" + ch).replace(/[\r\n]/g, " ");
    const cefExt = (v) => String(v ?? "").replace(/[\\=]/g, (ch) => "\\" + ch).replace(/[\r\n]/g, " ");
    const sev = { info: 1, low: 3, medium: 5, high: 8, critical: 10 }[e.severity] ?? 5;
    const msg = `<${sev >= 8 ? 10 : 13}>${new Date(e.at).toISOString()} ${os.hostname()} CEF:0|Altumptic|${cefHeader(cefProductName(c.cefProduct))}|3|${cefHeader(e.kind)}|${cefHeader(e.title)}|${sev}|msg=${cefExt(e.text)} dhost=${cefExt(e.host)} rt=${e.at}`;
    const port = parseInt(c.port, 10) || 514;
    const protocol = c.protocol || "udp";
    if (protocol === "udp") {
      // UDP не проходить через SOCKS5/HTTP-проксі й Tor: з активним проксі він був би прямим витоком (і локальним DNS-запитом)
      if (outboundViaProxy()) return Promise.reject(new Error("UDP syslog не можна провести через проксі/Tor: обери TCP або TLS"));
      assertDirectAllowed();
      return new Promise((resolve, reject) => {
        const s = dgram.createSocket(net.isIPv6(c.host) ? "udp6" : "udp4");
        s.send(Buffer.from(msg), port, c.host, (err) => (s.close(), err ? reject(err) : resolve()));
      });
    }
    // TCP/TLS: через connectOutbound (проксі, якщо активний; імʼя резолвить проксі; без запасного прямого шляху)
    return connectOutbound(c.host, port, { tls: protocol === "tls" }).then(
      (sock) =>
        new Promise((resolve, reject) => {
          sock.setTimeout(10000, () => (sock.destroy(), reject(new Error("syslog timeout"))));
          sock.once("error", reject);
          sock.end(msg + "\n", resolve);
        }),
    );
  },
};

/** Значення полів-секретів конфігурації (ключ, токен, пароль, webhook-URL) — для редагування помилок. */
const secretValues = (c = {}) => Object.entries(c).filter(([k, v]) => /key|token|secret|password|webhook/i.test(k) && typeof v === "string" && v.length >= 4).map(([, v]) => v);

/** Обрізає рядок до n байт UTF-8 (по межі символу). */
export function clipBytes(str, n) {
  const s = String(str ?? "");
  const buf = Buffer.from(s, "utf8");
  if (buf.length <= n) return s;
  let end = n;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
  return buf.subarray(0, end).toString("utf8") + "…";
}

const NTFY_PRIORITY = { critical: 5, high: 4, medium: 3, low: 2, info: 1 };

/**
 * ntfy: JSON-публікація в КОРІНЬ сервера (docs.ntfy.sh/publish, «Publish as JSON»): POST / {topic,message,title,priority,tags}.
 * JSON, а не заголовки X-Title/X-Tags, щоб кирилиця й емодзі не ламали HTTP-заголовки. Токен доступу — Authorization: Bearer.
 * Ліміт повідомлення ntfy — 4096 байт (довше стає вкладенням), тому ріжемо до 3500.
 */
export function ntfyRequest(c, e) {
  const u = assertHttpUrl(c.url, "ntfy url");
  const parts = u.pathname.replace(/\/+$/, "").split("/");
  const topic = decodeURIComponent(parts.pop() || "");
  if (!topic) throw new Error("ntfy: у URL немає теми");
  const root = `${u.origin}${parts.join("/")}/`;
  const body = {
    topic,
    title: clipBytes(e.title, 250),
    message: clipBytes(`${e.text}${e.host ? `\nHost: ${e.host}` : ""}`, 3500) || "—",
    priority: NTFY_PRIORITY[e.severity] ?? 3,
    tags: ["lemonsees", String(e.severity || "info")],
  };
  return { root, init: { method: "POST", headers: { "content-type": "application/json", ...(c.token ? { Authorization: `Bearer ${c.token}` } : {}) }, body: JSON.stringify(body) } };
}
async function ntfySend(c, e) {
  const { root, init } = ntfyRequest(c, e);
  await http(root, init, !!c.insecure, { secrets: secretValues(c), noRedirect: true });
}

/**
 * Matrix: PUT /_matrix/client/v3/rooms/{roomId}/send/m.room.message/{txnId}, Authorization: Bearer <access token>
 * (spec.matrix.org, Client-Server API). txnId унікальний на подію (ідемпотентність повторів). Потрібен ID кімнати (!id:server).
 */
export function matrixRequest(c, e, txn = crypto.randomUUID()) {
  const u = assertHttpUrl(c.homeserver, "homeserver");
  if (!c.token) throw new Error("Matrix: потрібен access token");
  if (!/^![^\s:]+:\S+$/.test(c.roomId || "")) throw new Error("Matrix: потрібен ID кімнати (!abc:server)");
  const base = `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  const body = `${icon(e.severity)} ${e.title}\n${e.text}${e.host ? `\nHost: ${e.host}` : ""}`;
  return {
    url: `${base}/_matrix/client/v3/rooms/${encodeURIComponent(c.roomId)}/send/m.room.message/${encodeURIComponent(txn)}`,
    init: { method: "PUT", headers: { "content-type": "application/json", Authorization: `Bearer ${c.token}` }, body: JSON.stringify({ msgtype: "m.text", body: clipBytes(body, 8000) }) },
  };
}
async function matrixSend(c, e) {
  const { url, init } = matrixRequest(c, e);
  await http(url, init, !!c.insecure, { secrets: secretValues(c), noRedirect: true });
}

/**
 * Куди саме йде трафік інтеграції — лише хости (без шляху/ключів: у URL вебхуків є секрет). Для інвентаря вихідних зʼєднань.
 * Дзеркало docs/features/integrations.md (тест test/integrations.test.js звіряє каталог).
 */
export function integrationDestinations(i) {
  const c = i.config || {};
  const host = (v) => {
    try {
      return new URL(String(v)).host;
    } catch {
      return "";
    }
  };
  let out;
  switch (i.type) {
    case "datadog": out = [`api.${c.site || "datadoghq.com"}`, `http-intake.logs.${c.site || "datadoghq.com"}`]; break;
    case "slack": case "teams": out = [host(c.webhookUrl)]; break;
    case "telegram": out = ["api.telegram.org"]; break;
    case "webhook": case "splunk": case "elastic": case "ntfy": out = [host(c.url)]; break;
    case "matrix": out = [host(c.homeserver)]; break;
    case "syslog": out = [c.host ? `${c.host}:${parseInt(c.port, 10) || 514}/${c.protocol || "udp"}` : ""]; break;
    case "pagerduty": out = ["events.pagerduty.com"]; break;
    case "wazuh": out = [host(c.apiUrl), host(c.indexerUrl)]; break;
    default: out = [];
  }
  return out.filter(Boolean);
}

/** Відправити подію в усі підходящі інтеграції. Повертає статуси. */
export async function dispatch(list, event, { force = false, onStatus } = {}) {
  const e = { id: event.id || crypto.randomBytes(6).toString("hex"), at: Date.now(), severity: "info", text: "", ...event };
  const out = [];
  for (const i of list) {
    const meta = CATALOG[i.type];
    if (!meta || meta.dir !== "out" || (!force && (!i.enabled || !i.events.includes(e.kind) || SEV_RANK[e.severity] < SEV_RANK[i.minSeverity]))) continue;
    const started = Date.now();
    try {
      await SENDERS[i.type](i.config, e);
      out.push({ id: i.id, ok: true, ms: Date.now() - started });
    } catch (err) {
      out.push({ id: i.id, ok: false, error: redact(err.cause?.message || err.message, secretValues(i.config)) });
    }
    onStatus?.(i.id, out[out.length - 1]);
  }
  return out;
}

/* ---------------- Wazuh (вхідна, лише читання) ---------------- */
// Wazuh ми ТІЛЬКИ читаємо: POST /security/user/authenticate (це логін, не зміна даних), GET /agents, POST <indexer>/wazuh-alerts-*/_search
// (POST лише тому, що тіло пошуку OpenSearch — JSON). Нічого не створюємо, не змінюємо й не видаляємо у Wazuh.
// Джерела (перевірено): Wazuh server API spec (v4.9, api/api/spec/spec.yaml): токен JWT, термін дії auth_token_exp_timeout, типово 900 с;
// GET /agents: limit типово 500 (макс. 100000, рекомендовано ≤ 500), offset, select, sort, status; шкала рівнів правил 0–15 —
// documentation.wazuh.com → Ruleset → Rules classification. Назви полів індексу — шаблон wazuh-template.json.

/** Рівень правила Wazuh (0–15) → наша серйозність. Wazuh сам назв серйозності не має — це наше відображення шкали рівнів. */
export function wazuhSeverity(level) {
  const l = Number(level);
  if (!Number.isFinite(l)) return "info";
  return l >= 13 ? "critical" : l >= 10 ? "high" : l >= 7 ? "medium" : l >= 4 ? "low" : "info";
}

const WZ_PAGE = 500; // рекомендований Wazuh розмір сторінки
const WZ_MAX_AGENTS = 20000; // верхня межа на один імпорт (обмежуємо памʼять і кількість запитів: ≤ 40 сторінок)
const WZ_AGENT_FIELDS = "id,name,ip,status,os.name,os.version,version,lastKeepAlive,group";

const txt = (v, n) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, n) : "");
const list = (v, n = 20) => [].concat(v ?? []).filter((x) => typeof x === "string" || typeof x === "number").map((x) => String(x).slice(0, 64)).slice(0, n);

export function mapWazuhAgent(a) {
  const o = a && typeof a === "object" ? a : {};
  return {
    id: txt(o.id, 32),
    name: txt(o.name, 128),
    ip: txt(o.ip, 64),
    status: txt(o.status, 32),
    os: [txt(o.os?.name, 64), txt(o.os?.version, 64)].filter(Boolean).join(" "),
    version: txt(o.version, 64),
    lastKeepAlive: txt(o.lastKeepAlive, 40),
    group: list(o.group).join(", "),
  };
}

export function mapWazuhAlert(h) {
  const s = h?._source && typeof h._source === "object" ? h._source : {};
  const lvl = Number(s.rule?.level);
  const level = Number.isFinite(lvl) ? lvl : 0;
  const at = Date.parse(s.timestamp);
  return {
    id: txt(h?._id, 128) || crypto.createHash("sha1").update(JSON.stringify([s.timestamp, s.rule?.id, s.agent?.id, s.full_log])).digest("hex"),
    at: Number.isFinite(at) ? at : Date.now(),
    level,
    severity: wazuhSeverity(level),
    rule: txt(s.rule?.description, 300),
    ruleId: txt(s.rule?.id, 32),
    mitre: list(s.rule?.mitre?.id),
    tactic: list(s.rule?.mitre?.tactic),
    agent: txt(s.agent?.name, 128),
    srcip: txt(s.data?.srcip, 64),
    log: txt(s.full_log, 400),
  };
}

const basicAuth = (u, p) => "Basic " + Buffer.from(`${u}:${p}`).toString("base64");

/** Опитує Wazuh: агенти (manager API) і/або тривоги (indexer). Кидає помилку з чистим (без секретів) текстом. */
export async function wazuhPull(c, { pageSize = WZ_PAGE, maxAgents = WZ_MAX_AGENTS } = {}) {
  const insecure = !!c.insecure;
  const result = { agents: [], alerts: [], at: Date.now(), truncated: false };
  if (!c.apiUrl && !c.indexerUrl) throw new Error("Wazuh: не задано ні API менеджера, ні індексера");
  const secrets = [c.password, c.secret, c.token, c.user && c.password ? Buffer.from(`${c.user}:${c.password}`).toString("base64") : "", c.indexerUser && (c.secret || c.password) ? Buffer.from(`${c.indexerUser}:${c.secret || c.password}`).toString("base64") : ""].filter(Boolean);
  const opts = { secrets, noRedirect: true, maxBytes: MAX_BODY_WAZUH, expectJson: true };

  if (c.apiUrl) {
    const u = assertHttpUrl(c.apiUrl, "apiUrl");
    if (!c.user || !c.password) throw new Error("Wazuh API: потрібні користувач і пароль");
    const base = `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
    // raw=true → тіло відповіді і є JWT (text/plain); без raw токен у JSON data.token. Обробляємо обидва.
    const auth = await http(`${base}/security/user/authenticate?raw=true`, { method: "POST", headers: { Authorization: basicAuth(c.user, c.password) } }, insecure, { ...opts, expectJson: false });
    const token = (typeof auth === "string" ? auth : auth?.data?.token || "").trim();
    if (!token || token.length > 8192 || /\s/.test(token)) throw new Error("Wazuh API: у відповіді автентифікації немає токена");
    secrets.push(token);
    const hdr = { Authorization: `Bearer ${token}` };
    // Токен живе auth_token_exp_timeout (900 с); один імпорт займає секунди, тож на кожен імпорт беремо свіжий токен.
    for (let offset = 0; result.agents.length < maxAgents; ) {
      const qs = new URLSearchParams({ limit: String(pageSize), offset: String(offset), sort: "id", select: WZ_AGENT_FIELDS });
      const page = await http(`${base}/agents?${qs}`, { headers: hdr }, insecure, opts);
      const items = page?.data?.affected_items;
      if (!Array.isArray(items)) throw new Error("Wazuh API: неочікувана відповідь /agents");
      for (const a of items) if (result.agents.length < maxAgents) result.agents.push(mapWazuhAgent(a));
      offset += items.length;
      const total = Number(page.data.total_affected_items);
      if (!items.length || (Number.isFinite(total) && offset >= total)) break;
      if (!Number.isFinite(total) && items.length < pageSize) break;
      if (result.agents.length >= maxAgents) result.truncated = true;
    }
  }

  if (c.indexerUrl) {
    const u = assertHttpUrl(c.indexerUrl, "indexerUrl");
    const base = `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
    const minLevel = Math.min(15, Math.max(1, parseInt(c.minLevel, 10) || 7));
    const iu = c.indexerUser || c.user;
    const ip = c.secret || c.password;
    if (!iu || !ip) throw new Error("Wazuh indexer: потрібні користувач і пароль");
    const body = {
      size: 200,
      timeout: "10s",
      track_total_hits: false,
      sort: [{ timestamp: { order: "desc", unmapped_type: "date" } }],
      query: { bool: { filter: [{ range: { timestamp: { gte: "now-24h" } } }, { range: { "rule.level": { gte: minLevel } } }] } },
      _source: ["timestamp", "rule.level", "rule.description", "rule.id", "rule.mitre.id", "rule.mitre.tactic", "agent.id", "agent.name", "agent.ip", "data.srcip", "full_log"],
    };
    const r = await http(`${base}/wazuh-alerts-*/_search`, { method: "POST", headers: { "content-type": "application/json", Authorization: basicAuth(iu, ip) }, body: JSON.stringify(body) }, insecure, opts);
    if (!Array.isArray(r?.hits?.hits)) throw new Error("Wazuh indexer: неочікувана відповідь _search");
    result.alerts = r.hits.hits.map(mapWazuhAlert);
  }
  return result;
}

export const netSummary = () => {
  const n = getNetConfig();
  return { proxy: proxyEnabled() ? `${n.proxy.type}://${n.proxy.host}:${n.proxy.port}` : "direct", killSwitch: n.killSwitch };
};
