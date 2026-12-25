// Чиста логіка екранів «Сервери й агенти» (без React): фільтри, лічильники, навантаження, події, агенти.
// Перевіряється в test/servers-ui.test.js. Типи — у logic.d.ts. Невідоме — null, ніколи не 0 (інваріант 7).

import { HOST_STATUS_ORDER } from "../../lib/hostStatus.js";

const MIN = 60_000;
const HOUR = 3_600_000;

/* ---------------- Вкладки-фільтри ---------------- */

export const FILTER_IDS = ["all", "attack", "investigating", "ok", "offline"];

/** «Не на зв'язку» включає й хости, що ще підключаються. */
export function filterMatches(filter, statusId) {
  if (filter === "all") return true;
  if (filter === "offline") return statusId === "offline" || statusId === "connecting";
  return filter === statusId;
}

export function countByFilter(statusIds) {
  const c = { all: statusIds.length, attack: 0, investigating: 0, ok: 0, offline: 0 };
  for (const s of statusIds) {
    if (s === "attack") c.attack++;
    else if (s === "investigating") c.investigating++;
    else if (s === "ok") c.ok++;
    else if (s === "offline" || s === "connecting") c.offline++;
  }
  return c;
}

/* ---------------- ОС ---------------- */

/** linux | windows | macos | bsd | unknown (за metrics.os, інакше за назвою ОС). */
export function osFamily(host) {
  const os = host?.metrics?.os;
  if (os === "linux") return "linux";
  if (os === "windows") return "windows";
  if (os === "darwin") return "macos";
  if (os === "freebsd" || os === "openbsd" || os === "netbsd") return "bsd";
  const n = (host?.metrics?.osName ?? "").toLowerCase();
  if (!n) return "unknown";
  if (n.includes("windows")) return "windows";
  if (n.includes("mac")) return "macos";
  if (n.includes("bsd")) return "bsd";
  return "linux";
}

const OS_NAMES = { linux: "Linux", windows: "Windows", macos: "macOS", bsd: "BSD" };

/** Людська назва ОС або null, якщо невідомо. */
export function osLabel(host) {
  const n = host?.metrics?.osName;
  if (n && n.trim()) return n.trim();
  const f = osFamily(host);
  return f === "unknown" ? null : OS_NAMES[f];
}

/* ---------------- Навантаження ---------------- */

const LIMITS = { cpu: [75, 90], mem: [80, 90], disk: [75, 90] };

/** "ok" | "warn" | "bad" або null, якщо значення невідоме. */
export function loadTone(kind, pct) {
  if (pct == null || !Number.isFinite(pct)) return null;
  const [w, b] = LIMITS[kind];
  return pct >= b ? "bad" : pct >= w ? "warn" : "ok";
}

/**
 * CPU / RAM / диск хоста. Для хоста без звʼязку або без метрик — усе null: застарілі цифри не видаємо за поточні.
 * Диск — найповніший розділ, якщо є список, інакше загальний.
 */
export function loadValues(host) {
  const m = host?.metrics;
  if (!m || host.status !== "online") return { cpu: null, mem: null, disk: null };
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const disks = Array.isArray(m.disks) ? m.disks.map((d) => num(d.pct)).filter((v) => v != null) : [];
  return { cpu: num(m.cpu), mem: num(m.memPct), disk: disks.length ? Math.max(...disks) : num(m.diskPct) };
}

/* ---------------- Пошук і сортування ---------------- */

export function searchMatches(host, q) {
  const s = (q ?? "").trim().toLowerCase();
  if (!s) return true;
  return [host.name, host.host, host.user, ...(host.tags ?? [])].some((v) => String(v ?? "").toLowerCase().includes(s));
}

/** «Що горить першим», далі за назвою. statuses: Map<hostId, {id}>. */
export function sortByUrgency(hosts, statuses) {
  const rank = (h) => {
    const i = HOST_STATUS_ORDER.indexOf(statuses.get(h.id)?.id ?? "unknown");
    return i < 0 ? HOST_STATUS_ORDER.length : i;
  };
  return [...hosts].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "uk"));
}

/* ---------------- Інциденти й події ---------------- */

/** Відкриті інциденти (open | investigating) на хост: Map<hostId, number>. */
export function openByHost(incidents) {
  const m = new Map();
  for (const i of incidents ?? []) if (i.status === "open" || i.status === "investigating") m.set(i.hostId, (m.get(i.hostId) ?? 0) + 1);
  return m;
}

/**
 * Останні події на сервері — записи таймлайнів його інцидентів (будь-яких), найновіші першими.
 * Це реальні записи двигуна; нічого не вигадується.
 */
export function hostEvents(hostId, incidents, limit = 5) {
  const out = [];
  for (const i of incidents ?? []) {
    if (i.hostId !== hostId) continue;
    for (const e of i.timeline ?? []) out.push({ at: e.at, text: e.text, incidentId: i.id, title: i.title, severity: i.severity });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, limit);
}

/* ---------------- Спроби входу за період ---------------- */

/**
 * `hourly` — спроб на годину за останні 48 год (найновіша — остання). Повертає суму за вікно `ms`,
 * але не більше, ніж є даних; `hours` — скільки годин реально покрито, `capped` — чи період довший за наявні дані.
 * null — даних про години немає.
 */
export function attemptsInWindow(hourly, ms) {
  if (!Array.isArray(hourly) || hourly.length === 0) return null;
  const want = Math.max(1, Math.ceil(ms / HOUR));
  const hours = Math.min(want, hourly.length);
  let count = 0;
  for (const v of hourly.slice(hourly.length - hours)) count += Number.isFinite(v) ? v : 0;
  return { count, hours, capped: want > hourly.length };
}

/* ---------------- Агенти ---------------- */

export const AGENT_FRESH_MS = 5 * MIN;

/** Агент «на звʼязку», якщо востаннє озвався менше ніж 5 хвилин тому. */
export function agentLive(agent, now = Date.now()) {
  return !!agent && agent.lastSeen != null && now - agent.lastSeen < AGENT_FRESH_MS;
}

/** Map<hostId, agent> або null, якщо список агентів невідомий (не завантажився). */
export function agentIndex(agents) {
  return Array.isArray(agents) ? new Map(agents.map((a) => [a.hostId, a])) : null;
}

/** Як збираються дані: ssh (без агента) | pull | push. `known` — чи знаємо ми список агентів. */
export function collection(hostId, index) {
  const a = index?.get(hostId);
  return { kind: a ? a.mode : "ssh", known: index != null, agent: a ?? null };
}

export function agentsSummary(agents, hostCount, now = Date.now()) {
  if (!Array.isArray(agents)) return null;
  return {
    installed: agents.length,
    total: hostCount,
    live: agents.filter((a) => agentLive(a, now)).length,
    push: agents.filter((a) => a.mode === "push").length,
    pull: agents.filter((a) => a.mode === "pull").length,
  };
}

/* ---------------- Підзаголовок-висновок ---------------- */

/**
 * Частини підзаголовка: { total, attack, investigating, offline, unknown }.
 * Компонент сам збирає речення з перекладами й відмінками.
 */
export function subtitleParts(statusIds) {
  const p = { total: statusIds.length, attack: 0, investigating: 0, offline: 0, unknown: 0 };
  for (const s of statusIds) {
    if (s === "attack") p.attack++;
    else if (s === "investigating") p.investigating++;
    else if (s === "offline" || s === "connecting") p.offline++;
    else if (s === "unknown") p.unknown++;
  }
  return p;
}

/* ---------------- Маршрут підключення ---------------- */

/** direct | bastion | proxy — як двигун доходить до хоста. */
export function routeKind(host, routeLocked = false) {
  if (host?.jumpHostId) return "bastion";
  // маршрут, заданий середовищем, власний проксі сервера не замінює
  if (!routeLocked && host?.proxy && host.proxy.type && host.proxy.type !== "none") return "proxy";
  return "direct";
}
