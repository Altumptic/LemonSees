// Дані й налаштування Glinko у каталозі конфігурації: усі файли зашифровані й записуються атомарно (server/store.js).
import { normalizeFingerprint } from "./hostkeys.js";
import { cleanList as cleanAllowList } from "./allowlist.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { ENGINES } from "./engines.js";
import { initVault, seal, open, sealBlob, openBlob, isSealedBlob, needsReseal } from "./vault.js";
import { readStore, writeStore, writeAtomic, noteStorage, storageEvents } from "./store.js";
import { cleanFimPaths } from "./fim.js";
import { cleanHealth, HEALTH_DEFAULTS } from "./health.js";
import { ALERT_LANGS, setAlertLang } from "./alertlang.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = path.resolve(__dirname, "..");
// В Electron конфіг живе у профілі користувача (SHOK_CONFIG_DIR),
// при запуску через node — у папці програми.
const CONFIG_DIR = process.env.SHOK_CONFIG_DIR || path.join(APP_ROOT, "config");
const CONFIG_FILE = path.join(CONFIG_DIR, "hosts.json");
const DBS_FILE = path.join(CONFIG_DIR, "dbs.json");
const INCIDENTS_FILE = path.join(CONFIG_DIR, "incidents.json");
const ATTEST_FILE = path.join(CONFIG_DIR, "attestations.json");
const AUDIT_FILE = path.join(CONFIG_DIR, "audit.jsonl");
const SOC_FILE = path.join(CONFIG_DIR, "soc.json");
const MONITORS_FILE = path.join(CONFIG_DIR, "monitors.json");
const FIM_FILE = path.join(CONFIG_DIR, "fim-baseline.json");
const HYGIENE_FILE = path.join(CONFIG_DIR, "ssh-hygiene.json");
const NETWORK_FILE = path.join(CONFIG_DIR, "network.json");
const INTEGRATIONS_FILE = path.join(CONFIG_DIR, "integrations.json");
const RULES_FILE = path.join(CONFIG_DIR, "rules.json");
const AGENTS_FILE = path.join(CONFIG_DIR, "agents.json");
const HISTORY_FILE = path.join(CONFIG_DIR, "metrics-history.json");

const DATA_FILES = [CONFIG_FILE, DBS_FILE, INCIDENTS_FILE, ATTEST_FILE, SOC_FILE, MONITORS_FILE, FIM_FILE, HYGIENE_FILE, NETWORK_FILE, INTEGRATIONS_FILE, RULES_FILE, AGENTS_FILE];

export { CONFIG_DIR };
initVault(CONFIG_DIR);

const base = (file) => path.basename(file);
const readJson = readStore;
const writeJson = (file, data) => writeStore(file, data);

const openProxy = (p) => (p ? { ...p, pass: open(p.pass) } : p);
const sealProxy = (p) => (p ? { ...p, pass: seal(p.pass) } : p);

export function loadHosts() {
  const data = readJson(CONFIG_FILE, {});
  const list = Array.isArray(data.hosts) ? data.hosts : [];
  const hosts = list.map((h) => ({ ...h, password: open(h.password), passphrase: open(h.passphrase), proxy: openProxy(h.proxy) }));
  // Міграція: старі відкриті паролі одразу перезаписуємо зашифрованими
  if (list.some((h) => (h.password && !String(h.password).startsWith("enc:")) || (h.passphrase && !String(h.passphrase).startsWith("enc:")))) saveHosts(hosts);
  return hosts;
}

export function saveHosts(hosts) {
  writeJson(CONFIG_FILE, { hosts: hosts.map((h) => ({ ...h, password: seal(h.password), passphrase: seal(h.passphrase), proxy: sealProxy(h.proxy) })) });
}

export function newHostId() {
  return "h_" + crypto.randomBytes(4).toString("hex");
}

// Нормалізація запису хоста з форми
export function sanitizeHost(input, existing = null) {
  const h = {
    id: existing?.id ?? newHostId(),
    name: String(input.name ?? "").trim() || String(input.host ?? "").trim(),
    host: String(input.host ?? "").trim(),
    port: Math.max(1, Math.min(65535, parseInt(input.port, 10) || 22)),
    user: String(input.user ?? "root").trim() || "root",
    authType: input.authType === "password" ? "password" : "key",
    keyPath: String(input.keyPath ?? "").trim(),
    passphrase: input.passphrase ? String(input.passphrase) : "",
    password: input.password ? String(input.password) : "",
    interval: Math.max(2, Math.min(120, parseInt(input.interval, 10) || 5)),
    jumpHostId: String(input.jumpHostId ?? "").trim(),
    proxy: sanitizeProxy(input.proxy, existing?.proxy),
    // Очікуваний відбиток, який аналітик ввів сам, має перевагу; скидання стирає закріплення (наступне підключення: known_hosts або TOFU)
    hostKey: normalizeFingerprint(input.expectedHostKey) || (input.resetHostKey ? "" : existing?.hostKey ?? ""),
    tags: Array.isArray(input.tags) ? input.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12) : existing?.tags ?? [],
    // Власні пороги сповіщень хоста; порожнє поле — діє загальне налаштування
    health: cleanHealth(input.health === undefined ? existing?.health : input.health, { partial: true }),
  };
  if (!h.host) throw new Error("Не вказано адресу хоста");
  if (h.authType === "key" && !h.keyPath) throw new Error("Не вказано шлях до SSH-ключа");
  if (h.authType === "password" && !h.password && existing) h.password = existing.password;
  if (h.authType === "password" && !h.password) throw new Error("Не вказано пароль");
  return h;
}

// Версія хоста без секретів — для віддачі у UI
export function publicHost(h) {
  const { password, passphrase, proxy, ...rest } = h;
  return { ...rest, proxy: publicProxy(proxy), hasPassword: !!password, hasPassphrase: !!passphrase };
}

export function sanitizeProxy(input, existing) {
  const type = ["socks5", "http"].includes(input?.type) ? input.type : "none";
  if (type === "none") return { type: "none", host: "", port: 0, user: "", pass: "" };
  const p = {
    type,
    host: String(input.host ?? "").trim(),
    port: Math.max(1, Math.min(65535, parseInt(input.port, 10) || (type === "socks5" ? 1080 : 8080))),
    user: String(input.user ?? "").trim(),
    pass: input.pass ? String(input.pass) : existing?.pass ?? "",
  };
  if (!p.host) throw new Error("Не вказано адресу проксі");
  return p;
}
export const publicProxy = (p) => (p ? { type: p.type, host: p.host, port: p.port, user: p.user, hasPass: !!p.pass } : { type: "none", host: "", port: 0, user: "", hasPass: false });

/* ---------------- Мережа / приватність ---------------- */

const NET_DEFAULTS = {
  proxy: { type: "none", host: "", port: 0, user: "", pass: "" },
  applySsh: true,
  applyOutbound: true,
  killSwitch: true,
  requireProxy: false,
  isolateStreams: true,
  hardenedCrypto: true,
  strictHostKeys: true,
};
export function loadNetwork() {
  const d = readJson(NETWORK_FILE, {});
  const n = { ...NET_DEFAULTS, ...d, proxy: openProxy({ ...NET_DEFAULTS.proxy, ...(d.proxy || {}) }) };
  // Файл був пошкоджений або зник: попередня копія чи типові значення могли б не мати проксі. Тому напряму не йде нічого, доки аналітик не вирішить.
  if (storageEvents().some((e) => e.file === path.basename(NETWORK_FILE) && ["recovered", "locked"].includes(e.kind))) return saveNetwork({ ...n, requireProxy: true }, n);
  return n;
}
export function saveNetwork(input, existing) {
  const n = {
    proxy: sanitizeProxy(input.proxy, existing?.proxy),
    applySsh: input.applySsh !== false,
    applyOutbound: input.applyOutbound !== false,
    killSwitch: input.killSwitch !== false,
    requireProxy: input.requireProxy === true,
    isolateStreams: input.isolateStreams !== false,
    hardenedCrypto: input.hardenedCrypto !== false,
    strictHostKeys: input.strictHostKeys !== false,
  };
  writeJson(NETWORK_FILE, { ...n, proxy: sealProxy(n.proxy) });
  return n;
}
export const publicNetwork = (n) => ({ ...n, proxy: publicProxy(n.proxy) });

/* ---------------- Інтеграції / правила / агенти ---------------- */

const SECRET_KEYS = ["apiKey", "token", "password", "secret", "webhookUrl", "routingKey", "appKey"];
export function loadIntegrations() {
  const list = readJson(INTEGRATIONS_FILE, { integrations: [] }).integrations || [];
  return list.map((i) => ({ ...i, config: Object.fromEntries(Object.entries(i.config || {}).map(([k, v]) => [k, SECRET_KEYS.includes(k) ? open(v) : v])) }));
}
export function saveIntegrations(list) {
  writeJson(INTEGRATIONS_FILE, {
    integrations: list.map((i) => ({ ...i, config: Object.fromEntries(Object.entries(i.config || {}).map(([k, v]) => [k, SECRET_KEYS.includes(k) ? seal(v) : v])) })),
  });
}
export const publicIntegration = (i) => ({
  ...i,
  config: Object.fromEntries(Object.entries(i.config || {}).map(([k, v]) => [k, SECRET_KEYS.includes(k) ? (v ? "••••••" : "") : v])),
});

export const loadRules = () => readJson(RULES_FILE, { rules: [] }).rules || [];
export const saveRules = (rules) => writeJson(RULES_FILE, { rules });

export const loadAgents = () => readJson(AGENTS_FILE, { agents: {} }).agents || {};
export const saveAgents = (agents) => writeJson(AGENTS_FILE, { agents });

/* ---------------- Бази даних ---------------- */

export function loadDbs() {
  const data = readJson(DBS_FILE, {});
  const list = Array.isArray(data.dbs) ? data.dbs : [];
  const dbs = list.map((d) => ({ ...d, password: open(d.password) }));
  if (list.some((d) => d.password && !String(d.password).startsWith("enc:"))) saveDbs(dbs);
  return dbs;
}

export function saveDbs(dbs) {
  writeJson(DBS_FILE, { dbs: dbs.map((d) => ({ ...d, password: seal(d.password) })) });
}

export function newDbId() {
  return "db_" + crypto.randomBytes(4).toString("hex");
}

export function sanitizeDb(input, existing = null) {
  const meta = ENGINES[input.type];
  if (!meta) throw new Error("Невідомий тип бази даних");
  const type = input.type;
  const d = {
    id: existing?.id ?? newDbId(),
    hostId: String(input.hostId ?? "").trim(),
    name: String(input.name ?? "").trim(),
    type,
    dbHost: String(input.dbHost ?? "127.0.0.1").trim() || "127.0.0.1",
    dbPort: Math.max(0, Math.min(65535, parseInt(input.dbPort, 10) || meta.port)),
    user: String(input.user ?? "").trim(),
    database: String(input.database ?? "").trim(),
    dbFile: String(input.dbFile ?? "").trim(),
    password: input.password ? String(input.password) : "",
  };
  if (!d.hostId) throw new Error("Не вибрано хост (SSH)");
  if (meta.file && !d.dbFile) throw new Error("Не вказано шлях до файлу .db");
  if (!d.name) d.name = meta.file ? `${meta.label}: ${d.dbFile}` : `${meta.label} @ ${d.dbHost}:${d.dbPort}`;
  if (!input.password && existing) d.password = existing.password;
  return d;
}

export function publicDb(d) {
  const { password, ...rest } = d;
  return { ...rest, hasPassword: !!password };
}

/* ---------------- Інциденти (SOC) ---------------- */

const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const STATUSES = ["open", "investigating", "mitigated", "closed"];

export function loadIncidents() {
  const data = readJson(INCIDENTS_FILE, {});
  return Array.isArray(data.incidents) ? data.incidents : [];
}

export function saveIncidents(incidents) {
  writeJson(INCIDENTS_FILE, { incidents });
}

export function sanitizeIncident(input, existing = null) {
  const now = Date.now();
  const inc = {
    id: existing?.id ?? "inc_" + crypto.randomBytes(4).toString("hex"),
    title: String(input.title ?? "").trim(),
    severity: SEVERITIES.includes(input.severity) ? input.severity : "medium",
    status: STATUSES.includes(input.status) ? input.status : "open",
    hostId: String(input.hostId ?? "").trim(),
    assignee: String(input.assignee ?? "").trim(),
    detail: String(input.detail ?? "").trim(),
    category: String(input.category ?? "").trim(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    timeline: Array.isArray(existing?.timeline) ? existing.timeline : [],
    auto: existing?.auto ?? !!input.auto,
    rule: existing?.rule ?? String(input.rule ?? ""),
  };
  if (!inc.title) throw new Error("Не вказано назву інциденту");
  return inc;
}

/* ---------------- SOC-конфіг (пороги, автоінциденти) ---------------- */

const SOC_DEFAULTS = { autoIncidents: true, bruteThreshold: 300, suspectThreshold: 10, suspectAllow: [], hygieneHours: 24, notifyDowntime: true, retentionDays: 90, incidentRetentionDays: 0, sweepMinutes: 5, historyDays: 30, fimPaths: [], health: HEALTH_DEFAULTS };
let socCache = null;

export function loadSoc() {
  // Налаштування читаються при кожному опитуванні хоста, тому розшифрований вміст тримаємо в памʼяті
  if (!socCache) {
    socCache = { ...SOC_DEFAULTS, ...readJson(SOC_FILE, {}) };
    setAlertLang(socCache.lang);
  }
  return { ...socCache, health: cleanHealth(socCache.health) };
}

/* ---------------- Uptime-монітори (сайти/ендпоінти) ---------------- */

export function loadMonitors() {
  const data = readJson(MONITORS_FILE, {});
  return Array.isArray(data.monitors) ? data.monitors : [];
}

export function saveMonitors(monitors) {
  writeJson(MONITORS_FILE, { monitors });
}

export function sanitizeMonitor(input, existing = null) {
  let url = String(input.url ?? "").trim();
  if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
  if (!/^https?:\/\/.+/i.test(url)) throw new Error("Некоректний URL (потрібен http/https)");
  const m = {
    id: existing?.id ?? "mon_" + crypto.randomBytes(4).toString("hex"),
    name: String(input.name ?? "").trim() || url.replace(/^https?:\/\//, "").split("/")[0],
    url,
    method: ["GET", "HEAD", "POST"].includes(input.method) ? input.method : "GET",
    expectStatus: parseInt(input.expectStatus, 10) || 0, // 0 = будь-який 2xx/3xx
    intervalSec: Math.max(10, Math.min(3600, parseInt(input.intervalSec, 10) || 60)),
    timeoutMs: Math.max(1000, Math.min(30000, parseInt(input.timeoutMs, 10) || 10000)),
    enabled: input.enabled === undefined ? true : !!input.enabled,
  };
  return m;
}

export function saveSoc(cfg) {
  const clean = {
    autoIncidents: !!cfg.autoIncidents,
    bruteThreshold: Math.max(10, Math.min(100000, parseInt(cfg.bruteThreshold, 10) || SOC_DEFAULTS.bruteThreshold)),
    suspectThreshold: Math.max(3, Math.min(100, parseInt(cfg.suspectThreshold, 10) || SOC_DEFAULTS.suspectThreshold)),
    suspectAllow: cleanAllowList(cfg.suspectAllow),
    // 0 — планове сканування SSH-гігієни вимкнено, тому `|| default` тут не підходить (0 хибне)
    hygieneHours: Number.isFinite(parseInt(cfg.hygieneHours, 10)) ? Math.max(0, Math.min(168, parseInt(cfg.hygieneHours, 10))) : SOC_DEFAULTS.hygieneHours,
    notifyDowntime: cfg.notifyDowntime !== false,
    retentionDays: Math.max(7, Math.min(3650, parseInt(cfg.retentionDays, 10) || SOC_DEFAULTS.retentionDays)),
    // 0 — закриті інциденти зберігаються без обмеження (за замовчуванням: оновлення не видаляє нічиїх даних саме собою)
    incidentRetentionDays: Number.isFinite(parseInt(cfg.incidentRetentionDays, 10)) ? Math.max(0, Math.min(3650, parseInt(cfg.incidentRetentionDays, 10))) : 0,
    sweepMinutes: Math.max(1, Math.min(120, parseInt(cfg.sweepMinutes, 10) || SOC_DEFAULTS.sweepMinutes)),
    historyDays: Math.max(1, Math.min(90, parseInt(cfg.historyDays, 10) || SOC_DEFAULTS.historyDays)),
    fimPaths: cleanFimPaths(cfg.fimPaths),
    health: cleanHealth(cfg.health),
    // Мова інцидентів і сповіщень; не задано — інтерфейс підставить свою при першому вході
    ...(ALERT_LANGS.includes(cfg.lang) ? { lang: cfg.lang } : {}),
  };
  writeJson(SOC_FILE, clean);
  socCache = clean;
  setAlertLang(clean.lang);
  return clean;
}

/* ---------------- Атестації (GRC ручні контролі) ---------------- */

export function loadAttest() {
  return readJson(ATTEST_FILE, {});
}

export function saveAttest(map) {
  writeJson(ATTEST_FILE, map);
}

/* ---------------- Аудит-журнал (JSONL) ---------------- */

// Tamper-evident: кожен запис містить h = sha256(prev + тіло). Зміна, видалення чи вставка запису посередині ламає ланцюжок.
// Це виявлення, а не запобігання: хто має запис у каталог конфігу, може переписати весь журнал — для сильнішої гарантії відправляйте аудит у зовнішній SIEM.
let auditPrev = null;
const chainHash = (prev, body) => crypto.createHash("sha256").update(prev + body).digest("hex");

/** Рядки журналу як є (зашифровані або старі відкриті). */
const auditRaw = () => fs.readFileSync(AUDIT_FILE, "utf8").split("\n").filter((l) => l.trim());

/** Відкритий текст одного рядка журналу або null, якщо його не розшифрувати (інший ключ чи зміна даних). Старі відкриті рядки приймаються. */
function auditText(raw) {
  if (!isSealedBlob(raw)) return raw;
  try {
    return openBlob(raw, base(AUDIT_FILE));
  } catch {
    return null;
  }
}

/** Хеш останнього ЧИТАБЕЛЬНОГО запису: рядок, обірваний збоєм живлення, не має рвати ланцюжок наступних. */
function lastAuditHash() {
  let lines;
  try {
    lines = auditRaw();
  } catch {
    return "";
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const h = JSON.parse(auditText(lines[i]) || "{}").h;
      if (h) return h;
    } catch {
      /* обірваний рядок */
    }
  }
  return "";
}

let auditFailed = 0;
/** Скільки записів аудиту не вдалося зберегти від запуску: мовчазна втрата журналу неприпустима. */
export const auditFailures = () => auditFailed;

export function appendAudit(entry) {
  try {
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
    if (auditPrev === null) auditPrev = lastAuditHash();
    const body = JSON.stringify({ at: Date.now(), ...entry });
    const h = chainHash(auditPrev, body);
    const line = sealBlob(JSON.stringify({ ...JSON.parse(body), h }), base(AUDIT_FILE)) + "\n";
    const fd = fs.openSync(AUDIT_FILE, "a+", 0o600);
    try {
      // Попередній запис міг обірватись на півслові: новий починаємо з власного рядка
      const size = fs.fstatSync(fd).size;
      const last = Buffer.alloc(1);
      const glued = size > 0 && fs.readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 10;
      fs.writeSync(fd, (glued ? "\n" : "") + line);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    auditPrev = h;
  } catch (e) {
    auditFailed++;
    noteStorage(AUDIT_FILE, "write-failed", e.code || e.message);
  }
}

/** Перевірка ланцюжка. Старі записи без h допускаються лише до першого записаного з h; обрізання (prune) зсуває початок — перший h береться як якір. */
export function verifyAudit() {
  let lines;
  try {
    lines = auditRaw();
  } catch {
    return { ok: true, entries: 0, chained: 0, brokenAt: null };
  }
  let prev = null;
  let chained = 0;
  for (let i = 0; i < lines.length; i++) {
    let o;
    try {
      const t = auditText(lines[i]);
      if (t === null) throw new Error("undecryptable");
      o = JSON.parse(t);
    } catch {
      return { ok: false, entries: lines.length, chained, brokenAt: i + 1 };
    }
    if (!o.h) {
      if (prev !== null) return { ok: false, entries: lines.length, chained, brokenAt: i + 1 };
      continue;
    }
    const { h, ...rest } = o;
    if (prev !== null && chainHash(prev, JSON.stringify(rest)) !== h) return { ok: false, entries: lines.length, chained, brokenAt: i + 1 };
    prev = h;
    chained++;
  }
  return { ok: true, entries: lines.length, chained, brokenAt: null };
}

/** Переписує журнал атомарно; відкриті рядки шифруються, вже зашифровані лишаються як є. */
function writeAuditLines(lines) {
  const body = lines
    .map((l) => {
      if (isSealedBlob(l) && !needsReseal(l, base(AUDIT_FILE))) return l;
      const t = auditText(l); // null — чужий ключ: рядок лишаємо недоторканим
      return t === null ? l : sealBlob(t, base(AUDIT_FILE));
    })
    .join("\n");
  writeAtomic(AUDIT_FILE, body + (lines.length ? "\n" : ""), { keepBackup: false });
}

/** Обрізає журнал аудиту до retentionDays. */
export function pruneAudit(days) {
  try {
    const cutoff = Date.now() - days * 86400000;
    const lines = auditRaw();
    // Рядок, який не вдалося розшифрувати, ЗБЕРІГАЄМО: з іншим ключем він ще відновиться, а видалення знищило б доказ.
    const keep = lines.filter((l) => {
      const t = auditText(l);
      if (t === null) return true;
      try {
        return JSON.parse(t).at >= cutoff;
      } catch {
        return false;
      }
    });
    if (keep.length !== lines.length) writeAuditLines(keep);
    return lines.length - keep.length;
  } catch {
    return 0;
  }
}

/* ---------------- FIM — базові лінії ---------------- */

export function loadFimBaselines() {
  return readJson(FIM_FILE, {});
}

export function saveFimBaselines(all) {
  writeJson(FIM_FILE, all);
}

/** SSH-гігієна: список очікуваних ключів, поріг застарілості та останнє сканування (розібрані дані, без сирого тексту). */
export function loadHygiene() {
  return readJson(HYGIENE_FILE, {});
}

export function saveHygiene(data) {
  writeJson(HYGIENE_FILE, data);
}

export function loadAudit(limit = 500) {
  try {
    const lines = auditRaw();
    const out = [];
    for (const l of lines.slice(-limit)) {
      try {
        const t = auditText(l);
        if (t !== null) out.push(JSON.parse(t));
      } catch {
        /* skip */
      }
    }
    return out.reverse();
  } catch {
    return [];
  }
}

/**
 * Міграція при запуску: старі відкриті файли даних переписуються зашифрованими. Нічого не втрачається (текст той самий),
 * повторний запуск нічого не змінює. Помилка одного файлу не зупиняє решту. Повертає, що було зашифровано.
 */
export function migrateAtRest() {
  const done = [];
  for (const f of DATA_FILES) {
    try {
      const raw = fs.readFileSync(f, "utf8");
      if (!raw.trim() || (isSealedBlob(raw.trimStart()) && !needsReseal(raw.trim(), base(f)))) continue;
      if (readStore(f, null) !== null) done.push(base(f)); // саме читання переписує файл зашифрованим
    } catch {
      /* файлу немає або недоступний: помилку покаже завантаження саме цього файлу */
    }
  }
  try {
    const lines = auditRaw();
    if (lines.some((l) => !isSealedBlob(l) || (needsReseal(l, base(AUDIT_FILE)) && auditText(l) !== null))) {
      writeAuditLines(lines);
      done.push(base(AUDIT_FILE));
    }
  } catch {
    /* журналу ще немає */
  }
  return done;
}

migrateAtRest();

/* ---------------- Повна копія та відновлення ---------------- */

/** Усе, що потрібно для перенесення на інший компʼютер (правила, інтеграції й мережу додає extensions.js). Містить секрети. */
export function dumpStores({ hosts, dbs, incidents, monitors, fimBaselines }) {
  const hy = loadHygiene();
  return { hosts, dbs, incidents, monitors, soc: loadSoc(), attest: loadAttest(), fim: fimBaselines, hygiene: { expected: hy.expected ?? [], staleDays: hy.staleDays } };
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Відновлення не змінює, яким шляхом цей компʼютер ходить на сервер. Власний проксі чи бастіон наявного сервера лишається
 * цілим. Коли загальний проксі тут веде SSH (`globalSsh`), проксі окремого сервера з копії не беремо: він обійшов би
 * цей маршрут. Той самий сервер упізнаємо за id, інакше за адресою й користувачем.
 */
export function keepHostRoutes(current, restored, globalSsh) {
  const alike = (a, b) => a.host === b.host && a.port === b.port && a.user === b.user;
  const ownRoute = (h) => (!!h.proxy && h.proxy.type !== "none") || !!h.jumpHostId;
  const bastion = (list, h) => list.find((x) => x.id === h.jumpHostId)?.host;
  const match = (h) => {
    const byId = current.find((c) => c.id === h.id);
    if (byId) return byId;
    // однакова внутрішня адреса за різними бастіонами — це різні машини
    const like = current.filter((c) => alike(c, h) && !(bastion(current, c) && bastion(restored, h) && bastion(current, c) !== bastion(restored, h)));
    return like.find(ownRoute) ?? like[0];
  };
  // адреси всіх кроків до сервера: записи з однаковим шляхом і проксі — це та сама машина
  const hops = (h) => {
    const seen = new Set();
    const out = [];
    for (let x = h; x?.jumpHostId && !seen.has(x); ) {
      seen.add(x);
      x = current.find((c) => c.id === x.jumpHostId);
      out.push(x ? `${x.user}@${x.host}:${x.port}` : "?");
    }
    return out.join(" ");
  };
  const twin = (a, b) => a === b || (alike(a, b) && hops(a) === hops(b) && JSON.stringify(a.proxy) === JSON.stringify(b.proxy));
  const mine = new Map(); // запис із копії → наявний сервер
  const keep = (h, cur) => Object.assign(h, { proxy: cur.proxy, jumpHostId: cur.jumpHostId ?? "" });
  for (const h of restored) {
    const cur = match(h);
    if (cur) mine.set(h, cur);
    // маршрут беремо цілим: бастіон із копії інакше обійшов би наявний проксі, і навпаки
    if (cur && ownRoute(cur)) keep(h, cur);
    else if (globalSsh) h.proxy = sanitizeProxy(null);
  }
  // бастіон із наявного маршруту в копії може мати інший id або бути відсутнім: шукаємо ту саму машину, інакше лишаємо запис
  const remap = () => {
    for (const h of restored) {
      if (!h.jumpHostId || restored.some((x) => x.id === h.jumpHostId)) continue;
      const jump = current.find((c) => c.id === h.jumpHostId);
      if (!jump) continue;
      const same = restored.find((x) => x !== h && mine.has(x) && twin(mine.get(x), jump));
      if (same) h.jumpHostId = same.id;
      else {
        const copy = { ...jump };
        mine.set(copy, jump);
        restored.push(copy);
      }
    }
  };
  const loops = (h) => {
    const seen = new Set();
    for (let x = h; x?.jumpHostId; x = restored.find((r) => r.id === x.jumpHostId)) {
      if (seen.has(x)) return true;
      seen.add(x);
    }
    return false;
  };
  remap();
  // бастіон з копії разом із наявним міг замкнути коло: тим серверам повертаємо їхній теперішній маршрут цілим
  for (const h of restored.filter(loops)) if (mine.has(h)) keep(h, mine.get(h));
  remap();
  return restored;
}

/**
 * Відновлює дані з розшифрованої копії. Кожен запис проходить ту саму перевірку, що й дані з форми; непридатні пропускаються
 * і рахуються. Розділи, яких у копії немає, лишаються як є.
 */
export function restoreStores(d, { globalSsh = false } = {}) {
  let skipped = 0;
  const each = (list, fn) =>
    list.flatMap((x) => {
      try {
        if (!ID.test(String(x?.id))) throw new Error("bad id");
        return [fn(x)];
      } catch {
        skipped++;
        return [];
      }
    });
  if (d.full === true && Array.isArray(d.hosts)) saveHosts(keepHostRoutes(loadHosts(), each(d.hosts, (h) => sanitizeHost(h, { id: h.id, hostKey: String(h.hostKey ?? "") })), globalSsh));
  if (d.full === true && Array.isArray(d.dbs)) saveDbs(each(d.dbs, (x) => sanitizeDb(x, { id: x.id, password: "" })));
  if (Array.isArray(d.monitors)) saveMonitors(each(d.monitors, (m) => sanitizeMonitor(m, { id: m.id })));
  if (Array.isArray(d.incidents))
    saveIncidents(
      each(d.incidents, (i) => {
        const timeline = (Array.isArray(i.timeline) ? i.timeline : []).map((t) => ({ at: Number(t?.at) || 0, text: String(t?.text ?? "") }));
        return { ...sanitizeIncident(i, { id: i.id, createdAt: Number(i.createdAt) || Date.now(), timeline, auto: !!i.auto, rule: String(i.rule ?? "") }), updatedAt: Number(i.updatedAt) || Date.now() };
      }),
    );
  if (d.soc && typeof d.soc === "object") saveSoc({ ...SOC_DEFAULTS, ...d.soc });
  if (d.full === true) {
    if (d.attest && typeof d.attest === "object") saveAttest(Object.fromEntries(Object.entries(d.attest).filter(([k]) => ID.test(k)).map(([k, v]) => [k, { status: ["attested", "na", "failed"].includes(v?.status) ? v.status : "failed", note: String(v?.note ?? ""), at: Number(v?.at) || 0 }])));
    if (d.fim && typeof d.fim === "object") saveFimBaselines(Object.fromEntries(Object.entries(d.fim).filter(([k, v]) => ID.test(k) && Array.isArray(v?.files)).map(([k, v]) => [k, { at: Number(v.at) || 0, files: v.files.filter((f) => typeof f?.path === "string") }])));
    if (Array.isArray(d.hygiene?.expected)) saveHygiene({ ...loadHygiene(), expected: d.hygiene.expected, staleDays: d.hygiene.staleDays });
  }
  return { skipped };
}

/** Довга історія метрик (server/history.js). Без `.bak`: файл великий і часто переписується, а втрата — лише графіки. */
export const loadMetricHistory = () => readJson(HISTORY_FILE, {});
export const saveMetricHistory = (data) => writeStore(HISTORY_FILE, data, { keepBackup: false });

/* ---------------- Видалення старих закритих інцидентів (GDPR ст. 5(1)(e)) ---------------- */

/** Повертає інциденти без закритих, що не оновлювались довше за `days` днів. Відкриті й у роботі не чіпає ніколи. */
export function expireIncidents(list, days, now = Date.now()) {
  if (!days || days <= 0) return list;
  const cutoff = now - days * 86_400_000;
  return list.filter((i) => i.status !== "closed" || (i.updatedAt ?? i.createdAt ?? now) >= cutoff);
}

/* ---------------- Стерти всі дані (CRA Annex I 2(m), GDPR ст. 17) ---------------- */

/** Файли й теки, які створює Glinko у каталозі конфігурації. Чужих файлів у теці не чіпаємо. */
const OWN_FILES = ["hosts.json", "dbs.json", "incidents.json", "attestations.json", "audit.jsonl", "soc.json", "monitors.json", "fim-baseline.json", "ssh-hygiene.json", "network.json", "integrations.json", "rules.json", "agents.json", "metrics-history.json"];
const OWN_PATTERN = /^(hosts|dbs|incidents|attestations|audit|soc|monitors|fim-baseline|ssh-hygiene|network|integrations|rules|agents|metrics-history)\.(json|jsonl)(\.bak)?(\.(locked|tmp)-[0-9]+)?$/;
const KEY_FILES = [".vault.key", ".vault.salt", "vault.key.os"];

/**
 * Видаляє всі дані й налаштування Glinko: файли даних, згенерований TLS-сертифікат і, ОСТАННІМ, ключ сховища.
 * Зашифровані файли, яких не вдалося видалити з диска фізично, без ключа не прочитати. Повертає імена видаленого.
 */
export function eraseAllData(dir = CONFIG_DIR) {
  const removed = [];
  const rm = (name) => {
    const p = path.join(dir, name);
    try {
      if (!fs.existsSync(p)) return;
      fs.rmSync(p, { recursive: true, force: true });
      removed.push(name);
    } catch {
      /* файл зайнятий: повідомимо через залишок нижче */
    }
  };
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return { removed, left: [] };
  }
  for (const f of OWN_FILES) rm(f);
  for (const f of entries) if (OWN_PATTERN.test(f)) rm(f);
  rm("tls");
  for (const f of KEY_FILES) rm(f);
  const ours = new Set([...OWN_FILES, ...KEY_FILES, "tls"]);
  const left = fs.readdirSync(dir).filter((f) => ours.has(f) || OWN_PATTERN.test(f));
  return { removed, left };
}
