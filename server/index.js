// Glinko by Altumptic — двигун SOC-платформи.
// За замовчуванням слухає лише 127.0.0.1. Веб-режим (GLINKO_HOST=0.0.0.0) вимагає GLINKO_TOKEN (старі LEMONSEES_* теж діють).
// На віддалені сервери нічого не встановлюється.
// Має бути першим імпортом: `--version` відповідає й виходить до запуску двигуна
import { BUILD } from "./buildinfo.js";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { exec as cpExec } from "node:child_process";
import express from "express";
import { WebSocketServer } from "ws";

import {
  APP_ROOT,
  loadHosts,
  saveHosts,
  sanitizeHost,
  publicHost,
  loadDbs,
  saveDbs,
  sanitizeDb,
  publicDb,
  loadIncidents,
  saveIncidents,
  sanitizeIncident,
  loadAttest,
  saveAttest,
  appendAudit,
  verifyAudit,
  loadAudit,
  loadSoc,
  saveSoc,
  loadMonitors,
  saveMonitors,
  sanitizeMonitor,
  pruneAudit,
  expireIncidents,
  eraseAllData,
  loadFimBaselines,
  saveFimBaselines,
} from "./config.js";
import { scanFim, changedFiles, diffFim } from "./fim.js";
import { mountAuth, isAuthed, authEnabled } from "./auth.js";
import { checkForUpdates } from "./updates.js";
import https from "node:https";
import { mountExtensions } from "./extensions.js";
import { createGuard, buildCsp, securityHeaders } from "./guard.js";
import { loadTls } from "./tls.js";
import { setSshHooks } from "./ssh.js";
import { knownHostsVerdict, loadKnownHosts } from "./hostkeys.js";
import { CONFIG_DIR, loadMetricHistory, saveMetricHistory, auditFailures, dumpStores, restoreStores } from "./config.js";
import { Uptime } from "./uptime.js";
import { HostConnection } from "./ssh.js";
let ext = null; // розширення 3.1 (інтеграції, правила, агенти) — підключаються після створення app
import { Poller } from "./collector.js";
import * as dbmod from "./db.js";
import { engineFamily } from "./engines.js";
import { collectSecurity } from "./security.js";
import { runAuto, AUTO_CONTROLS, MANUAL_CONTROLS } from "./compliance.js";
import { collectThreats, countRecentFailed, scanSuspects } from "./threats.js";
import { newIncidents } from "./suspects.js";
import { core } from "./core/index.js";
import { mountHygiene } from "./hygiene.js";
import { handleTerminal } from "./terminal.js";
import { readSshConfig } from "./sshconfig.js";
import { scanVulns } from "./vulns.js";
import { geoLookup } from "./geoip.js";
import { collectProcesses, collectPersistence } from "./edr.js";
import { collectConnections, collectPeers, runTool, investigateIp } from "./netops.js";
import { detectOs, OS_LABEL } from "./platform.js";
import { tailLog } from "./logs.js";
import { HealthTracker, effective, describe } from "./health.js";
import { MetricHistory, RANGES } from "./history.js";
import { storageEvents } from "./store.js";
import { say } from "./alertlang.js";
import { envVar } from "./env.js";

const PORT = parseInt(envVar("PORT") || process.env.SHOK_PORT || "5199", 10);
const LOOPBACK = ["127.0.0.1", "::1", "localhost"];
let HOST = envVar("HOST") || "127.0.0.1";
if (!LOOPBACK.includes(HOST) && !authEnabled()) {
  console.error(`\n  ✖ GLINKO_HOST=${HOST} без GLINKO_TOKEN небезпечно (SSH-доступ і термінал були б відкриті в мережу).\n    Задай GLINKO_TOKEN (або LEMONSEES_TOKEN) або слухай лише 127.0.0.1. Переходжу на 127.0.0.1.\n`);
  HOST = "127.0.0.1";
}
const VERSION = BUILD.version;
const NO_OPEN = process.argv.includes("--no-open") || process.env.SHOK_NO_OPEN === "1";

let hosts = loadHosts();
let dbs = loadDbs();
let incidents = loadIncidents();
const conns = new Map(); // id -> HostConnection

// Фоновий запис інцидентів: повний диск чи зайнятий файл не має зупиняти двигун. Невдалий запис повториться за 15 с
let incidentsDirty = false;
function persistIncidents() {
  try {
    saveIncidents(incidents);
    incidentsDirty = false;
  } catch {
    incidentsDirty = true; // подію вже записано у storageEvents()
  }
}

const hostName = (id) => hosts.find((h) => h.id === id)?.name || id;
function audit(action, target, meta) {
  appendAudit({ actor: "analyst", action, target: target || "", meta: meta || {} });
}

/* ---------------- Монітор автоінцидентів (SSH brute-force) ---------------- */

async function threatSweep() {
  const soc = loadSoc();
  if (!soc.autoIncidents) return;
  for (const h of hosts) {
    const conn = conns.get(h.id);
    if (!conn || !conn.ready) continue;
    try {
      const failed = await countRecentFailed(conn);
      evaluateBruteforce(h, failed, soc.bruteThreshold);
    } catch {
      /* хост недоступний — пропускаємо */
    }
    // Підозрілий вхід (успіх після серії невдалих з тієї ж адреси): власний try, щоб збій однієї перевірки не пропускав іншу.
    // Потрібне Rust-ядро: без нього scanSuspects повертає null і сповіщень про такі входи немає.
    try {
      const r = await scanSuspects(conn);
      if (r) for (const spec of newIncidents(h, r.suspects, incidents)) addIncident(spec);
    } catch {
      /* хост недоступний — пропускаємо */
    }
  }
}

function evaluateBruteforce(h, failed, threshold) {
  if (failed === null || failed < threshold) return; // null — журнал недоступний: про це каже сторінка «Загрози»
  const rule = "ssh-bruteforce";
  const open = incidents.find((i) => i.rule === rule && i.hostId === h.id && i.status !== "closed");
  if (open) {
    // оновлюємо лічильник у таймлайні не частіше разу на годину
    const last = open.timeline[open.timeline.length - 1];
    if (!last || Date.now() - (open.updatedAt || 0) > 3600000) {
      open.timeline.push({ at: Date.now(), text: say(`Оновлення: ${failed} невдалих логінів за 24 год`, `Update: ${failed} failed sign-ins in 24 h`) });
      open.updatedAt = Date.now();
      persistIncidents();
    }
    return;
  }
  const severity = failed >= 5000 ? "critical" : failed >= 1500 ? "high" : "medium";
  const inc = sanitizeIncident({
    title: say(`Брутфорс SSH на ${h.name}`, `SSH brute force on ${h.name}`),
    severity,
    status: "open",
    hostId: h.id,
    category: "brute-force",
    detail: say(`Автоматично виявлено: ${failed} невдалих входів за 24 год (поріг ${threshold}). Рекомендація: увімкнути захист від перебору (fail2ban, блокування облікових записів) і вимкнути вхід паролем.`, `Detected automatically: ${failed} failed sign-ins in 24 h (threshold ${threshold}). Recommendation: turn on brute-force protection (fail2ban, account lockout) and turn off password sign-in.`),
    auto: true,
    rule,
  });
  inc.timeline = [{ at: Date.now(), text: say(`Автостворено: ${failed} невдалих логінів (поріг ${threshold})`, `Created automatically: ${failed} failed sign-ins (threshold ${threshold})`) }];
  incidents.unshift(inc);
  persistIncidents();
  audit("incident.auto", inc.id, { rule, failed, host: h.name });
  ext?.notifyIncident(inc);
}

// Перша перевірка через 45с після старту, далі — з інтервалом із налаштувань SOC.
function scheduleSweep(delay) {
  setTimeout(async () => {
    await threatSweep().catch(() => {});
    await ext?.runRules().catch(() => {});
    await fimSweep().catch(() => {});
    // Плановий скан SSH-гігієни (за інтервалом із налаштувань) і сповіщення про зміни: новий ключ, гірші налаштування
    await hygiene.scheduled().catch(() => {});
    scheduleSweep((loadSoc().sweepMinutes || 5) * 60 * 1000);
  }, delay);
}
scheduleSweep(45000);

// Ретеншн журналу аудиту — раз на 6 год
setInterval(() => pruneAudit(loadSoc().retentionDays || 90), 6 * 3600 * 1000);
setTimeout(() => pruneAudit(loadSoc().retentionDays || 90), 60000);

// Ретеншн закритих інцидентів (Налаштування → SOC; 0 — не видаляти) — раз на 6 год
function expireOldIncidents() {
  const days = loadSoc().incidentRetentionDays;
  const kept = expireIncidents(incidents, days);
  if (kept.length === incidents.length) return;
  const n = incidents.length - kept.length;
  incidents = kept;
  saveIncidents(incidents);
  audit("incidents.expire", "closed", { removed: n, days });
}
setInterval(expireOldIncidents, 6 * 3600 * 1000);
setTimeout(expireOldIncidents, 90000);
const pollers = new Map(); // id -> Poller
const hostStates = new Map(); // id -> state

/* ---------------- стан і роздача ---------------- */

const stateClients = new Set();

function snapshot() {
  return {
    type: "state",
    hosts: hosts.map((h) => ({
      ...publicHost(h),
      ...(hostStates.get(h.id) || { status: "connecting", error: "", metrics: null, containers: [], networks: [], volumes: [], dockerVersion: "-", updatedAt: 0 }),
      alerts: health.active(h.id),
      id: h.id,
    })),
  };
}

function broadcast() {
  const msg = JSON.stringify(snapshot());
  for (const ws of stateClients) {
    if (ws.readyState === 1) ws.send(msg);
  }
}

function onStatus(id, status, error) {
  const st = hostStates.get(id) || { metrics: null, containers: [], networks: [], volumes: [], dockerVersion: "-", updatedAt: 0 };
  st.status = status;
  // Під час повторної спроби лишаємо текст останньої помилки, щоб було видно причину
  st.error = error || (status === "connecting" ? st.error : "");
  st.updatedAt = Date.now();
  hostStates.set(id, st);
  broadcast();
}

/* ---------------- Історія метрик і сповіщення про стан ---------------- */

const history = new MetricHistory(loadMetricHistory(), loadSoc().historyDays);
let erased = false;
function persistHistory() {
  if (erased || !history.dirty) return;
  history.days = loadSoc().historyDays;
  try {
    saveMetricHistory(history);
    history.dirty = false;
  } catch {
    /* графіки не варті зупинки двигуна; подію записано у storageEvents() */
  }
}
setInterval(persistHistory, 10 * 60_000).unref();
process.on("exit", persistHistory);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit(0));

const health = new HealthTracker();
for (const i of incidents) if (i.status !== "closed" && i.rule?.startsWith("health:") && i.hostId) health.seed(i.hostId, i.rule.slice(7));
const OFFLINE_ALL = "health:offline-all";

function applyHealth(h, events) {
  for (const ev of events) {
    const rule = `health:${ev.key}`;
    if (ev.type === "raise") {
      if (loadSoc().autoIncidents) addIncident({ ...describe(ev, h, effective(loadSoc().health, h.health)), hostId: h.id, rule });
    } else resolveIncident(rule, h.id, `${say("Стан відновився", "Back to normal")}${ev.value === null ? "" : `: ${ev.value}%`}`);
  }
}

/** Закриває автоматичний інцидент, коли причина зникла. Якщо аналітик уже взяв його в роботу — лише запис у таймлайн. */
function resolveIncident(rule, hostId, text) {
  const inc = incidents.find((i) => i.rule === rule && i.hostId === hostId && i.status !== "closed");
  if (!inc) return;
  const now = Date.now();
  inc.timeline.push({ at: now, text });
  inc.updatedAt = now;
  if (inc.status === "open" && !inc.assignee) {
    inc.status = "closed";
    inc.timeline.push({ at: now, text: say("Закрито автоматично", "Closed automatically") });
    ext?.notifyResolved(inc, text);
  }
  persistIncidents();
  audit("incident.resolved", inc.id, { rule });
}

// Звʼязок із хостами перевіряється окремо від метрик: коли хост мовчить, метрик якраз і немає
setInterval(() => {
  if (incidentsDirty) persistIncidents();
  const now = Date.now();
  const raises = [];
  let offline = 0;
  for (const h of hosts) {
    const online = hostStates.get(h.id)?.status === "online";
    if (!online) offline++;
    for (const ev of health.link(h.id, online, effective(loadSoc().health, h.health), now)) ev.type === "raise" ? raises.push([h, ev]) : applyHealth(h, [ev]);
  }
  // Зникли всі хости одразу — найімовірніше, немає мережі в самого Glinko: один інцидент, а не десятки
  if (raises.length >= 3 && offline === hosts.length) {
    if (loadSoc().autoIncidents) addIncident({ title: say("Немає звʼязку з жодним хостом", "No connection to any host"), severity: "high", category: "availability", detail: say(`Усі хости (${hosts.length}) стали недоступними одночасно. Перевір мережу, VPN або проксі компʼютера, де працює Glinko.`, `All hosts (${hosts.length}) became unreachable at the same time. Check the network, VPN or proxy of the computer that runs Glinko.`), rule: OFFLINE_ALL });
  } else for (const [h, ev] of raises) applyHealth(h, [ev]);
  if (offline < hosts.length) resolveIncident(OFFLINE_ALL, "", say("Звʼязок відновився", "Connection restored"));
}, 15_000).unref();

function onUpdate(id, state) {
  hostStates.set(id, { ...state });
  const h = hosts.find((x) => x.id === id);
  if (h && state.metrics && state.status === "online") {
    const at = state.updatedAt || Date.now();
    history.push(id, at, state.metrics);
    applyHealth(h, health.metrics(id, state.metrics, effective(loadSoc().health, h.health), at));
  }
  broadcast();
}

function startHost(cfg) {
  const conn = new HostConnection(cfg, onStatus);
  const poller = new Poller(conn, cfg, onUpdate);
  conns.set(cfg.id, conn);
  pollers.set(cfg.id, poller);
  hostStates.set(cfg.id, { status: "connecting", error: "", metrics: null, containers: [], networks: [], volumes: [], dockerVersion: "-", updatedAt: Date.now() });
  poller.start();
}

function stopHost(id) {
  pollers.get(id)?.stop();
  conns.get(id)?.dispose();
  pollers.delete(id);
  conns.delete(id);
  hostStates.delete(id);
}

const hostKeyEvents = new Map();
// Бастіон (jump host), known_hosts аналітика і закріплення ключів хостів — до першого підключення
setSshHooks({
  jump: (id) => conns.get(id) || null,
  knownHosts: (c, key) => knownHostsVerdict(loadKnownHosts(), c.host, c.port || 22, key),
  onHostKey: (id, fp, source) => {
    const h = hosts.find((x) => x.id === id);
    if (h && !h.hostKey) {
      h.hostKey = fp;
      try {
        saveHosts(hosts);
      } catch {
        /* ключ діє в памʼяті; подію записано у storageEvents() */
      }
      audit("hostkey.pin", h.name, { fingerprint: fp, source: source || "tofu" });
    }
  },
  // Змінений або відкликаний ключ: завжди в аудит; інцидент — і коли зʼєднання заблоковано, і коли несуворий режим його пропустив
  onHostKeyChange: (id, ch) => {
    // Повторні спроби підключення бачать той самий ключ: одна подія на кожен новий відбиток, без засмічення аудиту
    const seen = `${ch.got}|${ch.expected}|${ch.blocked}`;
    if (hostKeyEvents.get(id) === seen) return;
    hostKeyEvents.set(id, seen);
    const h = hosts.find((x) => x.id === id);
    const name = h?.name ?? id;
    audit("hostkey.mismatch", name, ch);
    if (!loadSoc().autoIncidents) return;
    const detail = ch.blocked
      ? say(`Сервер показав ключ ${ch.got}, очікувався ${ch.expected || "інший"} (${ch.source}). Зʼєднання заблоковано. Перевір ключ на сервері (ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub) перш ніж скидати закріплення.`, `The server presented key ${ch.got}, expected ${ch.expected || "a different one"} (${ch.source}). The connection was blocked. Check the key on the server (ssh-keygen -lf /etc/ssh/ssh_host_*_key.pub) before you reset the pin.`)
      : say(`Сервер показав ключ ${ch.got}, очікувався ${ch.expected} (${ch.source}). Суворі ключі хостів вимкнено, тож зʼєднання НЕ заблоковано. Якщо зміну не планували, вимкни хост і перевір мережу.`, `The server presented key ${ch.got}, expected ${ch.expected} (${ch.source}). Strict host keys are off, so the connection was NOT blocked. If the change was not planned, disable the host and check the network.`);
    addIncident({ title: say(`Змінився ключ SSH-хоста ${name}`, `SSH host key changed on ${name}`), severity: ch.blocked ? "high" : "critical", hostId: id, category: "network", detail, rule: "hostkey-changed" });
  },
});

/** Створити інцидент із дедуплікацією за правилом (поки попередній не закрито). */
function addIncident(input) {
  if (input.rule && incidents.some((i) => i.rule === input.rule && i.hostId === (input.hostId ?? "") && i.status !== "closed")) return null;
  const inc = sanitizeIncident({ status: "open", auto: true, ...input });
  inc.timeline = [{ at: Date.now(), text: `${say("Автостворено", "Created automatically")}: ${input.rule || "rule"}` }];
  incidents.unshift(inc);
  persistIncidents();
  audit("incident.auto", inc.id, { rule: input.rule || "" });
  ext?.notifyIncident(inc);
  broadcast();
  return inc;
}

/* ---------------- HTTP API ---------------- */

const app = express();
app.disable("x-powered-by");
const guard = createGuard({ bindHost: HOST });
const csp = buildCsp(path.join(APP_ROOT, "dist"));
app.use((req, res, next) => {
  securityHeaders(res);
  res.locals.cspNonce = crypto.randomBytes(16).toString("base64");
  res.setHeader("Content-Security-Policy", csp(req, res.locals.cspNonce));
  if (TLS) res.setHeader("Strict-Transport-Security", "max-age=31536000");
  // Відповіді API містять дані інфраструктури — не кешуємо ні браузером, ні проксі
  if (req.url.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
  next();
});
// DNS rebinding + cross-origin захист — до будь-якого API
app.use(guard.middleware);
// Загальний ліміт запитів на IP (фіксоване вікно 60 с): захист від флуду й перебору; UI з опитуванням вкладається з великим запасом
const rate = new Map();
setInterval(() => rate.clear(), 60000).unref();
app.use("/api", (req, res, next) => {
  const ip = req.socket.remoteAddress || "?";
  const limit = req.path === "/agent/ingest" ? 240 : 3000;
  const key = ip + (req.path === "/agent/ingest" ? "|ingest" : "");
  const n = (rate.get(key) || 0) + 1;
  rate.set(key, n);
  if (n > limit) return res.status(429).set("Retry-After", "60").json({ error: "Too many requests" });
  next();
});
app.use(express.json({ limit: "1mb" }));

// Відбиток: до входу відповідь не містить версії, коміту, платформи чи стану ядра (лише те, що потрібно екрану входу).
app.get("/api/info", (req, res) =>
  isAuthed(req)
    ? res.json({ version: VERSION, commit: BUILD.commit, builtAt: BUILD.builtAt, channel: BUILD.channel, auth: authEnabled(), authed: true, platform: process.platform, web: !process.versions.electron, vendor: "Altumptic", core: core.info() })
    : res.json({ auth: authEnabled(), authed: false }),
);
const TLS = await loadTls(CONFIG_DIR);
mountAuth(app, { secure: !!TLS || envVar("SECURE_COOKIE") === "1", audit });
app.get("/api/audit/verify", (req, res) => res.json(verifyAudit()));

// Ручна перевірка оновлень: лише за запитом аналітика, через мережеву політику (проксі, kill switch)
app.post("/api/updates/check", async (req, res) => {
  try {
    const r = await checkForUpdates();
    audit("updates.check", r.latest?.version ?? "none", { newer: r.newer });
    res.json(r);
  } catch (e) {
    res.status(502).json({ error: "Не вдалося перевірити оновлення", detail: String(e.message || e).slice(0, 200) });
  }
});

// Стерти всі дані й налаштування (CRA Annex I 2(m), GDPR ст. 17). Потрібна точна фраза підтвердження в тілі запиту.
export const ERASE_PHRASE = "ERASE ALL DATA";
app.post("/api/data/erase", (req, res) => {
  if (req.body?.confirm !== ERASE_PHRASE) return res.status(400).json({ error: `Потрібне підтвердження: ${ERASE_PHRASE}` });
  for (const id of [...conns.keys()]) {
    try {
      stopHost(id);
    } catch {
      /* ignore */
    }
  }
  erased = true;
  const result = eraseAllData();
  res.on("finish", () => {
    // Electron перезапускає застосунок (ключ ОС-сховища створиться заново); вебрежим зупиняє двигун
    if (typeof globalThis.__lemonseesRelaunch === "function") globalThis.__lemonseesRelaunch();
    else setTimeout(() => process.exit(0), 100);
  });
  res.json({ ok: result.left.length === 0, removed: result.removed.length, left: result.left, restarting: typeof globalThis.__lemonseesRelaunch === "function" });
});
// Імпорт хостів з ~/.ssh/config цієї машини: лише читання фіксованого файлу (див. server/sshconfig.js), лише з сесією
app.get("/api/ssh-config", (req, res) => res.json(readSshConfig()));
// SSH-гігієна парку: після mountAuth, тож усі маршрути /api/hygiene/* лише з сесією
const hygiene = mountHygiene(app, { hosts: () => hosts, conns, audit, version: VERSION, addIncident, incidents: () => incidents });
ext = mountExtensions(app, {
  hosts: () => hosts,
  conns,
  addIncident,
  audit,
  saveHosts: () => saveHosts(hosts),
  restartHost: (id) => {
    const h = hosts.find((x) => x.id === id);
    if (h) {
      stopHost(id);
      startHost(h);
    }
  },
  reconnectAll: () => {
    for (const h of hosts) {
      stopHost(h.id);
      startHost(h);
    }
    broadcast();
  },
  tls: !!TLS,
  backupData: () => dumpStores({ hosts, dbs, incidents, monitors, fimBaselines }),
  restoreBackup: (data, opts) => {
    for (const id of [...conns.keys()]) stopHost(id);
    dbmod.closeAllTunnels();
    const r = restoreStores(data, opts);
    hosts = loadHosts();
    dbs = loadDbs();
    incidents = loadIncidents();
    monitors = loadMonitors();
    fimBaselines = loadFimBaselines();
    uptime.setMonitors(monitors);
    for (const h of hosts) startHost(h);
    broadcast();
    return r;
  },
  storage: () => ({ events: storageEvents(), auditFailures: auditFailures() }),
  monitorCount: () => monitors.length,
});

// Лише тепер, коли mountExtensions прочитав проксі й kill switch: раніше перше підключення кожного запуску йшло напряму
for (const h of hosts) startHost(h);


app.get("/api/state", (req, res) => res.json(snapshot()));

app.get("/api/hosts/:id/history", (req, res) => {
  const range = Object.hasOwn(RANGES, String(req.query.range)) ? String(req.query.range) : "15m";
  const { step, points } = history.query(req.params.id, RANGES[range]);
  res.json({ range, step, history: points });
});

/* ---------------- Uptime-монітори ---------------- */

let monitors = loadMonitors();
const uptime = new Uptime();
uptime.onEvent = (evt) => {
  audit(evt.ok ? "monitor.up" : "monitor.down", evt.name, { url: evt.url, status: evt.status });
  ext?.notifyDowntime(evt);
  if (loadSoc().notifyDowntime === false) return;
  try {
    globalThis.__lemonNotify?.(
      evt.ok ? `✅ ${evt.name}` : `🔴 ${evt.name}`,
      evt.ok ? `Відновився · HTTP ${evt.status} · ${evt.ms} ms` : `Недоступний · ${evt.error || "HTTP " + evt.status}`,
    );
  } catch {
    /* ignore */
  }
};
uptime.setMonitors(monitors);

app.get("/api/monitors", (req, res) =>
  res.json(monitors.map((m) => ({ ...m, stats: uptime.stats(m.id) }))),
);

app.get("/api/monitors/events", (req, res) => res.json({ events: uptime.events }));

app.post("/api/monitors", (req, res) => {
  try {
    const m = sanitizeMonitor(req.body);
    monitors.push(m);
    saveMonitors(monitors);
    uptime.setMonitors(monitors);
    audit("monitor.add", m.name, { url: m.url });
    res.json({ ...m, stats: uptime.stats(m.id) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put("/api/monitors/:id", (req, res) => {
  const idx = monitors.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Монітор не знайдено" });
  try {
    monitors[idx] = sanitizeMonitor(req.body, monitors[idx]);
    saveMonitors(monitors);
    uptime.setMonitors(monitors);
    res.json({ ...monitors[idx], stats: uptime.stats(monitors[idx].id) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete("/api/monitors/:id", (req, res) => {
  const idx = monitors.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Монітор не знайдено" });
  audit("monitor.delete", monitors[idx].name, {});
  uptime.remove(req.params.id);
  monitors.splice(idx, 1);
  saveMonitors(monitors);
  uptime.setMonitors(monitors);
  res.json({ ok: true });
});

app.get("/api/monitors/:id/history", (req, res) =>
  res.json({ history: uptime.getHistory(req.params.id), stats: uptime.stats(req.params.id) }),
);

app.post("/api/monitors/:id/check", async (req, res) => {
  const m = monitors.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: "Монітор не знайдено" });
  res.json(await uptime.check(m));
});

app.get("/api/hosts", (req, res) => res.json(hosts.map(publicHost)));

app.post("/api/hosts", (req, res) => {
  try {
    const h = sanitizeHost(req.body);
    hosts.push(h);
    saveHosts(hosts);
    startHost(h);
    broadcast();
    audit("host.add", h.id, { name: h.name, addr: `${h.user}@${h.host}:${h.port}` });
    if (h.hostKey) audit("hostkey.pin", h.name, { fingerprint: h.hostKey, source: "manual" });
    res.json(publicHost(h));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put("/api/hosts/:id", (req, res) => {
  const idx = hosts.findIndex((h) => h.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Хост не знайдено" });
  try {
    const h = sanitizeHost(req.body, hosts[idx]);
    if (h.hostKey !== hosts[idx].hostKey) {
      audit(h.hostKey ? "hostkey.pin" : "hostkey.reset", h.name, h.hostKey ? { fingerprint: h.hostKey, source: "manual" } : { previous: hosts[idx].hostKey });
      hostKeyEvents.delete(h.id);
    }
    hosts[idx] = h;
    saveHosts(hosts);
    stopHost(h.id);
    startHost(h);
    broadcast();
    res.json(publicHost(h));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete("/api/hosts/:id", (req, res) => {
  const idx = hosts.findIndex((h) => h.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Хост не знайдено" });
  dbmod.closeTunnelsForHost(req.params.id, dbs);
  audit("host.remove", req.params.id, { name: hostName(req.params.id) });
  stopHost(req.params.id);
  history.forget(req.params.id);
  health.forget(req.params.id);
  if (fimBaselines[req.params.id]) {
    delete fimBaselines[req.params.id];
    saveFimBaselines(fimBaselines);
  }
  hosts.splice(idx, 1);
  saveHosts(hosts);
  broadcast();
  res.json({ ok: true });
});

// Перевірка з'єднання без збереження
app.post("/api/hosts/test", async (req, res) => {
  let conn;
  try {
    const cfg = sanitizeHost(req.body);
    conn = new HostConnection(cfg, () => {});
    const os = await detectOs(conn);
    res.json({ ok: true, os, output: OS_LABEL[os] });
  } catch (e) {
    res.status(400).json({ error: e.message });
  } finally {
    conn?.dispose();
  }
});

// Дії з контейнерами
const ACTIONS = { start: "start", stop: "stop", restart: "restart", pause: "pause", unpause: "unpause", remove: "rm -f" };
app.post("/api/containers/:hostId/:action", async (req, res) => {
  const conn = conns.get(req.params.hostId);
  const verb = ACTIONS[req.params.action];
  const name = String(req.body?.name || "").replace(/[^a-zA-Z0-9_.-]/g, "");
  // Імʼя контейнера не може починатися з «-» (інакше стане опцією docker)
  if (!conn) return res.status(404).json({ error: "Хост не знайдено" });
  if (!verb) return res.status(400).json({ error: "Невідома дія" });
  if (!name || !/^[a-zA-Z0-9]/.test(name)) return res.status(400).json({ error: "Не вказано контейнер" });
  try {
    const r = await conn.exec(`docker ${verb} -- ${name}`, { timeout: 30000 });
    if (r.code !== 0) return res.status(500).json({ error: r.stderr.trim() || "Помилка docker" });
    audit(`container.${req.params.action}`, name, { host: hostName(req.params.hostId) });
    pollers.get(req.params.hostId)?.tick();
    res.json({ ok: true, output: r.stdout.trim() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Логи контейнера
app.get("/api/containers/:hostId/logs", async (req, res) => {
  const conn = conns.get(req.params.hostId);
  const name = String(req.query.name || "").replace(/[^a-zA-Z0-9_.-]/g, "");
  const tail = Math.max(10, Math.min(2000, parseInt(req.query.tail, 10) || 300));
  if (!conn) return res.status(404).json({ error: "Хост не знайдено" });
  if (!name || !/^[a-zA-Z0-9]/.test(name)) return res.status(400).json({ error: "Не вказано контейнер" });
  try {
    const r = await conn.exec(`docker logs --tail ${tail} ${name} 2>&1`, { timeout: 30000 });
    res.json({ logs: r.stdout });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/* ---------------- Бази даних ---------------- */

app.get("/api/dbs", (req, res) => res.json(dbs.map(publicDb)));

// Автопошук баз на підключеному хості
app.post("/api/hosts/:id/detect-dbs", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    res.json({ found: await dbmod.detectDatabases(conn) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/dbs", (req, res) => {
  try {
    const d = sanitizeDb(req.body);
    if (!hosts.some((h) => h.id === d.hostId)) return res.status(400).json({ error: "Хост не знайдено" });
    dbs.push(d);
    saveDbs(dbs);
    audit("db.add", d.id, { name: d.name, type: d.type });
    res.json(publicDb(d));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put("/api/dbs/:id", (req, res) => {
  const idx = dbs.findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Базу не знайдено" });
  try {
    const d = sanitizeDb(req.body, dbs[idx]);
    dbs[idx] = d;
    saveDbs(dbs);
    dbmod.closeTunnel(d.id);
    res.json(publicDb(d));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete("/api/dbs/:id", (req, res) => {
  const idx = dbs.findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Базу не знайдено" });
  dbmod.closeTunnel(req.params.id);
  dbs.splice(idx, 1);
  saveDbs(dbs);
  res.json({ ok: true });
});

function dbAndConn(id) {
  const d = dbs.find((x) => x.id === id);
  if (!d) return { error: "Базу не знайдено", code: 404 };
  const conn = conns.get(d.hostId);
  if (!conn) return { error: "Хост цієї бази не підключено", code: 400 };
  return { d, conn };
}

app.post("/api/dbs/:id/test", async (req, res) => {
  // Дозволяємо тест непорядкованого (ще не збереженого) з'єднання
  let d, conn;
  try {
    if (req.body && req.body.hostId) {
      d = sanitizeDb(req.body);
      conn = conns.get(d.hostId);
      if (!conn) return res.status(400).json({ error: "Хост не підключено" });
    } else {
      const r = dbAndConn(req.params.id);
      if (r.error) return res.status(r.code).json({ error: r.error });
      ({ d, conn } = r);
    }
    const fam = engineFamily(d.type);
    const probe =
      fam === "redis"
        ? "PING"
        : fam === "mongo"
          ? '{ "command": { "ping": 1 } }'
          : fam === "http"
            ? "GET /"
            : "SELECT 1";
    const out = await dbmod.runQuery(d, conn, probe);
    res.json({ ok: true, rowCount: out.rowCount });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/dbs/:id/schema", async (req, res) => {
  const r = dbAndConn(req.params.id);
  if (r.error) return res.status(r.code).json({ error: r.error });
  try {
    res.json(await dbmod.getSchema(r.d, r.conn));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/dbs/:id/query", async (req, res) => {
  const r = dbAndConn(req.params.id);
  if (r.error) return res.status(r.code).json({ error: r.error });
  const sql = String(req.body?.sql || "");
  if (!sql.trim()) return res.status(400).json({ error: "Порожній запит" });
  try {
    res.json(await dbmod.runQuery(r.d, r.conn, sql));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/dbs/:id/table", async (req, res) => {
  const r = dbAndConn(req.params.id);
  if (r.error) return res.status(r.code).json({ error: r.error });
  try {
    res.json(await dbmod.browseTable(r.d, r.conn, req.body || {}));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/dbs/:id/update", async (req, res) => {
  const r = dbAndConn(req.params.id);
  if (r.error) return res.status(r.code).json({ error: r.error });
  try {
    res.json(await dbmod.updateRow(r.d, r.conn, req.body || {}));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/* ---------------- Безпека (SOC) ---------------- */

app.post("/api/hosts/:id/security", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    res.json(await collectSecurity(conn));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Threat intelligence: топ атакуючих IP + гео
app.post("/api/hosts/:id/threats", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  const geo = req.query.geo !== "0";
  try {
    res.json(await collectThreats(conn, { geo }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Аналіз вразливостей (кібераналіз)
app.post("/api/hosts/:id/vulns", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    res.json(await scanVulns(conn));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Топ мережевих пірів (established) + гео
app.post("/api/hosts/:id/peers", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  const geo = req.query.geo !== "0";
  try {
    const peers = await collectPeers(conn);
    if (geo && peers.length) {
      try {
        const g = await geoLookup(peers.map((p) => p.ip));
        for (const p of peers) p.geo = g[p.ip] || null;
      } catch {
        /* без гео */
      }
    }
    res.json({ peers });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// EDR — процеси
app.post("/api/hosts/:id/processes", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    res.json(await collectProcesses(conn));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// EDR — персистентність (cron, служби, таймери)
app.post("/api/hosts/:id/persistence", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    res.json(await collectPersistence(conn));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// NDR — активні зʼєднання
app.post("/api/hosts/:id/connections", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    res.json(await collectConnections(conn));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Утиліти — мережеві інструменти (виконуються на хості)
app.post("/api/hosts/:id/tool", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    const r = await runTool(conn, req.body?.tool, req.body?.target, req.body?.port);
    audit("tool.run", `${req.body?.tool} ${req.body?.target || ""}`.trim(), { host: hostName(req.params.id) });
    res.json(r);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// CTI — розвідка по IP
app.post("/api/hosts/:id/investigate", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  const geo = req.query.geo !== "0";
  try {
    const attackers = Array.isArray(req.body?.attackers) ? req.body.attackers : [];
    res.json(await investigateIp(conn, req.body?.ip, geo, attackers));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// SIEM — тейл лог-файлу (allowlist /var/log)
app.get("/api/hosts/:id/logtail", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    res.json(await tailLog(conn, String(req.query.path || "journal"), req.query.lines));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// SOC-конфіг (пороги, автоінциденти)
app.get("/api/soc", (req, res) => res.json(loadSoc()));
app.put("/api/soc", (req, res) => {
  const cfg = saveSoc(req.body || {});
  audit("soc.config", "", cfg);
  res.json(cfg);
});

/* ---------------- Комплаєнс (GRC) ---------------- */

app.get("/api/compliance/controls", (req, res) => {
  res.json({
    auto: AUTO_CONTROLS.map((c) => ({ id: c.id, title: c.title, framework: c.framework, severity: c.severity })),
    manual: MANUAL_CONTROLS,
    attest: loadAttest(),
  });
});

app.post("/api/hosts/:id/compliance", async (req, res) => {
  const conn = conns.get(req.params.id);
  if (!conn) return res.status(400).json({ error: "Хост не підключено" });
  try {
    res.json({ controls: await runAuto(conn) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put("/api/compliance/attest/:controlId", (req, res) => {
  const map = loadAttest();
  const status = ["attested", "na", "failed"].includes(req.body?.status) ? req.body.status : "attested";
  map[req.params.controlId] = { status, note: String(req.body?.note ?? "").trim(), at: Date.now() };
  saveAttest(map);
  audit("compliance.attest", req.params.controlId, { status });
  res.json({ ok: true, attest: map });
});

/* ---------------- Інциденти (SOC) ---------------- */

app.get("/api/incidents", (req, res) => res.json(incidents));

app.post("/api/incidents", (req, res) => {
  try {
    const inc = sanitizeIncident(req.body);
    inc.timeline = [{ at: Date.now(), text: say("Інцидент створено", "Incident created") }];
    incidents.unshift(inc);
    saveIncidents(incidents);
    audit("incident.create", inc.id, { title: inc.title, severity: inc.severity });
    ext?.notifyIncident(inc);
    res.json(inc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put("/api/incidents/:id", (req, res) => {
  const idx = incidents.findIndex((i) => i.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Інцидент не знайдено" });
  try {
    const prev = incidents[idx];
    const inc = sanitizeIncident(req.body, prev);
    inc.timeline = prev.timeline.slice();
    if (req.body.note) inc.timeline.push({ at: Date.now(), text: String(req.body.note).trim() });
    if (prev.status !== inc.status)
      inc.timeline.push({ at: Date.now(), text: `${say("Статус", "Status")} → ${inc.status}` });
    incidents[idx] = inc;
    saveIncidents(incidents);
    audit("incident.update", inc.id, { status: inc.status });
    res.json(inc);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete("/api/incidents/:id", (req, res) => {
  const idx = incidents.findIndex((i) => i.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Інцидент не знайдено" });
  audit("incident.delete", req.params.id, {});
  incidents.splice(idx, 1);
  saveIncidents(incidents);
  res.json({ ok: true });
});

/* ---------------- FIM — цілісність файлів ---------------- */

let fimBaselines = loadFimBaselines();

/** Планова перевірка FIM для хостів із базовою лінією (разом зі скануванням загроз). */
async function fimSweep() {
  for (const h of hosts) {
    const conn = conns.get(h.id);
    if (!conn || !conn.ready || !fimBaselines[h.id]) continue;
    try {
      fimIncident(h, diffFim(await scanFim(conn, loadSoc().fimPaths), fimBaselines[h.id]));
    } catch {
      /* хост недоступний */
    }
  }
}

function fimIncident(h, report) {
  const soc = loadSoc();
  if (!soc.autoIncidents || !report.changed) return;
  const rule = "fim-change";
  const hit = changedFiles(report, fimBaselines[h.id]);
  const severity = hit.some((f) => f.critical) ? "high" : "medium";
  // Підпис зміни — шлях і новий вміст: повторна зміна того самого файлу теж нова подія
  const sign = (f) => `${f.path} [${f.status === "missing" ? "missing" : `${String(f.sha256).slice(0, 12)} ${f.mode}`.trim()}]`;
  const open = incidents.find((i) => i.rule === rule && i.hostId === h.id && i.status !== "closed");
  if (!open) {
    const paths = hit.map((f) => f.path).join(", ");
    const inc = addIncident({ title: say(`FIM: змінено файлів: ${hit.length} на ${h.name}`, `FIM: files changed on ${h.name}: ${hit.length}`), severity, hostId: h.id, category: "integrity", detail: say(`Змінені файли: ${paths}. Перевір, чи це плановані зміни; якщо ні — ізолюй хост і проаналізуй.`, `Changed files: ${paths}. Check whether the changes were planned; if not, isolate the host and investigate.`), rule });
    if (inc) {
      inc.timeline.push({ at: Date.now(), text: hit.map(sign).join(", ") });
      persistIncidents();
    }
    return;
  }
  // Відкритий інцидент не має ховати НОВІ зміни: дописуємо їх і сповіщаємо знову
  const known = open.timeline.map((t) => t.text).join("\n");
  const news = hit.filter((f) => !known.includes(sign(f)));
  if (!news.length) return;
  open.timeline.push({ at: Date.now(), text: news.map(sign).join(", ") });
  open.updatedAt = Date.now();
  if (severity === "high" && ["medium", "low", "info"].includes(open.severity)) open.severity = "high";
  persistIncidents();
  audit("incident.update", open.id, { rule, host: h.name, files: news.length });
  ext?.notifyIncident({ ...open, detail: `${say("Змінені файли", "Changed files")}: ${news.map((f) => f.path).join(", ")}` });
}

app.post("/api/hosts/:id/fim", async (req, res) => {
  const conn = conns.get(req.params.id);
  const h = hosts.find((x) => x.id === req.params.id);
  if (!conn || !h) return res.status(400).json({ error: "Хост не підключено" });
  try {
    const files = await scanFim(conn, loadSoc().fimPaths);
    // Перше сканування автоматично стає базовою лінією
    if (!fimBaselines[h.id]) {
      fimBaselines[h.id] = { at: Date.now(), files };
      saveFimBaselines(fimBaselines);
      audit("fim.baseline", h.name, { files: files.length, auto: true });
    }
    const report = diffFim(files, fimBaselines[h.id]);
    fimIncident(h, report);
    res.json(report);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/hosts/:id/fim-baseline", async (req, res) => {
  const conn = conns.get(req.params.id);
  const h = hosts.find((x) => x.id === req.params.id);
  if (!conn || !h) return res.status(400).json({ error: "Хост не підключено" });
  try {
    const files = await scanFim(conn, loadSoc().fimPaths);
    fimBaselines[h.id] = { at: Date.now(), files };
    saveFimBaselines(fimBaselines);
    audit("fim.baseline", h.name, { files: files.length });
    res.json(diffFim(files, fimBaselines[h.id]));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/* ---------------- Аудит (GRC) ---------------- */

app.get("/api/audit", (req, res) => {
  const limit = Math.max(1, Math.min(2000, parseInt(req.query.limit, 10) || 500));
  res.json({ events: loadAudit(limit) });
});

/* ---------------- статика (зібраний фронт) ---------------- */

const DIST = path.join(APP_ROOT, "dist");
// security.txt / PGP-ключ Altumptic (RFC 9116)
const WELL_KNOWN = fs.existsSync(path.join(DIST, ".well-known")) ? path.join(DIST, ".well-known") : path.join(APP_ROOT, "public", ".well-known");
app.use("/.well-known", express.static(WELL_KNOWN, { setHeaders: (res) => res.setHeader("Content-Type", "text/plain; charset=utf-8") }));

if (fs.existsSync(DIST)) {
  // index.html віддаємо самі: у нього підставляється nonce цієї відповіді, тож кешувати його не можна
  let indexHtml = null;
  const serveIndex = (req, res) => {
    indexHtml ??= fs.readFileSync(path.join(DIST, "index.html"), "utf8");
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(indexHtml.replaceAll("__LS_NONCE__", res.locals.cspNonce));
  };
  app.get("/", serveIndex);
  app.get("/index.html", serveIndex);
  app.use(express.static(DIST, { index: false, maxAge: "1h", setHeaders: (res, p) => /[\\/]assets[\\/]/.test(p) && res.setHeader("Cache-Control", "public, max-age=31536000, immutable") }));
  app.get("*path", (req, res, next) => {
    if (req.path.startsWith("/api") || req.path.startsWith("/ws") || /\.[A-Za-z0-9]{1,8}$/.test(req.path)) return next(); // відсутній файл — 404, а не сторінка застосунку
    serveIndex(req, res);
  });
}

/* ---------------- відбиток: однакові короткі відповіді ---------------- */

// Невідомий шлях/метод і помилки розбору — без «Cannot GET …», без імені фреймворку, стеку чи шляхів файлів
app.use((req, res) => res.status(404).type("application/json").send(`{"error":"Not found"}`));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err?.status === 413 || err?.type === "entity.too.large" ? 413 : err?.status >= 400 && err?.status < 500 ? err.status : 500;
  res.status(status).type("application/json").send(JSON.stringify({ error: status === 413 ? "Payload too large" : status < 500 ? "Bad request" : "Internal error" }));
});

/* ---------------- WebSocket ---------------- */

const server = TLS ? https.createServer({ ...TLS, minVersion: "TLSv1.2" }, app) : http.createServer(app);
const wssState = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
const wssTerm = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
const MAX_TERMINALS = 8;
// Явні HTTP-таймаути проти slowloris
server.headersTimeout = 20000;
server.requestTimeout = 60000;
server.keepAliveTimeout = 5000;

server.on("upgrade", (req, socket, head) => {
  // WebSocket не підпадає під CORS: без перевірки Origin будь-який сайт міг би відкрити термінал
  if (!guard.upgradeOk(req)) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }
  if (!isAuthed(req)) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === "/ws/state") {
    wssState.handleUpgrade(req, socket, head, (ws) => wssState.emit("connection", ws, req));
  } else if (url.pathname === "/ws/term") {
    wssTerm.handleUpgrade(req, socket, head, (ws) => wssTerm.emit("connection", ws, req));
  } else {
    socket.destroy();
  }
});

wssState.on("connection", (ws) => {
  stateClients.add(ws);
  ws.send(JSON.stringify(snapshot()));
  ws.on("close", () => stateClients.delete(ws));
  ws.on("error", () => stateClients.delete(ws));
});

// Термінал: \x01 + data — ввід; \x02 + JSON — керування (resize)
wssTerm.on("connection", async (ws, req) => {
  // Обробник помилок — першим і синхронно: завеликий кадр не повинен зупиняти двигун (див. server/terminal.js)
  ws.on("error", () => {});
  if (wssTerm.clients.size > MAX_TERMINALS) {
    ws.close(1013, "too many terminals");
    return;
  }
  const url = new URL(req.url, `http://${req.headers.host}`);
  const conn = conns.get(url.searchParams.get("host"));
  if (!conn) {
    ws.send("\r\n[Glinko] Хост не знайдено.\r\n");
    ws.close();
    return;
  }
  await handleTerminal(ws, conn);
});

/* ---------------- старт ---------------- */

server.listen(PORT, HOST, () => {
  const url = `${TLS ? "https" : "http"}://${HOST}:${PORT}`;
  console.log(`\n  Glinko ${VERSION} by Altumptic → ${url}\n  Hosts: ${hosts.length}. Access: ${authEnabled() ? "token (GLINKO_TOKEN)" : "this computer only"}. Ctrl+C to stop.\n`);
  if (!NO_OPEN && process.platform === "win32" && fs.existsSync(DIST) && LOOPBACK.includes(HOST)) {
    cpExec(`start "" "${url}"`, { shell: "cmd.exe" });
  }
});
