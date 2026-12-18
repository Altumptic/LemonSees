// Сповіщення про стан хоста: процесор, памʼять, диск, inode, swap і втрата звʼязку. Чиста логіка без вводу-виводу (test/health.test.js).
// Проти хибних тривог: значення має ТРИМАТИСЬ вище порога заданий час, а знімається тривога лише коли впаде на HYST нижче порога
// й пробуде там половину цього часу. Короткий пік під час резервного копіювання чи коливання біля порога інцидентів не створює.

import { say } from "./alertlang.js";

export const HEALTH_DEFAULTS = { enabled: true, cpu: 95, mem: 95, swap: 0, disk: 90, inode: 90, forMin: 10, offlineMin: 3 };
const LIMITS = { cpu: [0, 100], mem: [0, 100], swap: [0, 100], disk: [0, 100], inode: [0, 100], forMin: [1, 240], offlineMin: [0, 1440] };
const HYST = 5;
const FULL_HOLD = 60_000;

/** 0 — перевірку вимкнено. partial — власні пороги хоста: лишаються тільки явно задані поля. */
export function cleanHealth(input, { partial = false } = {}) {
  const out = {};
  const src = input && typeof input === "object" ? input : {};
  if (src.enabled !== undefined || !partial) out.enabled = src.enabled !== false;
  for (const [k, [min, max]] of Object.entries(LIMITS)) {
    const v = src[k] === "" || src[k] === null ? NaN : Number(src[k]);
    if (Number.isFinite(v)) out[k] = Math.round(Math.max(min, Math.min(max, v)));
    else if (!partial) out[k] = HEALTH_DEFAULTS[k];
  }
  return out;
}

export const effective = (global, host) => ({ ...cleanHealth(global), ...cleanHealth(host, { partial: true }) });

/** Виміри: [ключ, порогове поле, значення %, що саме]. Невідоме значення (null) не перевіряється і не знімає тривогу. */
function readings(m) {
  const out = [["cpu", "cpu", m.cpu, ""], ["mem", "mem", m.memPct, ""]];
  if (m.swapTotalMb > 0) out.push(["swap", "swap", (m.swapUsedMb / m.swapTotalMb) * 100, ""]);
  const disks = m.disks?.length ? m.disks : typeof m.diskPct === "number" ? [{ mount: "/", pct: m.diskPct }] : [];
  for (const d of disks) out.push([`disk:${d.mount}`, "disk", d.pct, d.mount]);
  if (typeof m.inodePct === "number") out.push(["inode", "inode", m.inodePct, ""]);
  return out;
}

export class HealthTracker {
  constructor() {
    this.hosts = new Map(); // id -> { checks: Map(key -> {since, below, active}), offlineSince, offline }
  }

  #host(id) {
    let h = this.hosts.get(id);
    if (!h) this.hosts.set(id, (h = { checks: new Map(), offlineSince: null, offline: false }));
    return h;
  }

  forget(id) {
    this.hosts.delete(id);
  }

  /** Після перезапуску: тривога, чий інцидент ще відкритий, лишається активною, щоб одужання хоста його закрило. */
  seed(id, key) {
    const h = this.#host(id);
    if (key === "offline") h.offline = true;
    else h.checks.set(key, { since: null, below: null, active: true });
  }

  /** Нові виміри хоста. Повертає події [{ type: raise|clear, key, field, value, limit, what }]. */
  metrics(id, m, cfg, now) {
    if (!m) return [];
    const { checks } = this.#host(id);
    const events = [];
    const seen = new Set();
    for (const [key, field, value, what] of readings(m)) {
      seen.add(key);
      const limit = cfg.enabled ? cfg[field] : 0;
      const c = checks.get(key) ?? { since: null, below: null, active: false };
      checks.set(key, c);
      if (!limit) {
        if (c.active) events.push({ type: "clear", key, field, value: null, limit: 0, what });
        checks.delete(key);
        continue;
      }
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      // Заповнення диска не «коливається»: чекати 10 хвилин немає сенсу, досить хвилини
      const hold = field === "disk" || field === "inode" ? FULL_HOLD : cfg.forMin * 60_000;
      if (value >= limit) {
        c.below = null;
        c.since ??= now;
        if (!c.active && now - c.since >= hold) {
          c.active = true;
          events.push({ type: "raise", key, field, value: Math.round(value), limit, what });
        }
      } else {
        c.since = null;
        if (c.active && value < limit - HYST) {
          c.below ??= now;
          if (now - c.below >= hold / 2) {
            c.active = false;
            c.below = null;
            events.push({ type: "clear", key, field, value: Math.round(value), limit, what });
          }
        } else c.below = null;
      }
    }
    // Диск відмонтували: тривога про нього більше не має сенсу
    for (const [key, c] of checks) {
      if (seen.has(key)) continue;
      if (c.active) events.push({ type: "clear", key, field: key.split(":")[0], value: null, limit: 0, what: key.slice(key.indexOf(":") + 1) });
      checks.delete(key);
    }
    return events;
  }

  /** Стан звʼязку. Обрив, коротший за offlineMin, подій не дає. */
  link(id, online, cfg, now) {
    const h = this.#host(id);
    if (online) {
      h.offlineSince = null;
      if (!h.offline) return [];
      h.offline = false;
      return [{ type: "clear", key: "offline", field: "offline", value: null, limit: 0, what: "" }];
    }
    h.offlineSince ??= now;
    // Поки звʼязку немає, відлік «тримається вище порога» неправдивий: починаємо його заново
    for (const c of h.checks.values()) c.since = c.below = null;
    if (h.offline || !cfg.enabled || !cfg.offlineMin || now - h.offlineSince < cfg.offlineMin * 60_000) return [];
    h.offline = true;
    return [{ type: "raise", key: "offline", field: "offline", value: Math.round((now - h.offlineSince) / 60_000), limit: cfg.offlineMin, what: "" }];
  }

  /** Активні тривоги хоста (для списку хостів). */
  active(id) {
    const h = this.hosts.get(id);
    if (!h) return [];
    return [...(h.offline ? ["offline"] : []), ...[...h.checks].filter(([, c]) => c.active).map(([k]) => k)];
  }
}

const NAME = { cpu: ["Процесор", "Processor"], mem: ["Памʼять", "Memory"], swap: ["Swap", "Swap"], disk: ["Диск", "Disk"], inode: ["Inode", "Inodes"] };

/** Поля інциденту для події raise. */
export function describe(ev, host, cfg) {
  if (ev.field === "offline")
    return { title: say(`Немає звʼязку з ${host.name}`, `No connection to ${host.name}`), severity: "high", category: "availability", detail: say(`LemonSees не може зʼєднатися з хостом уже ${ev.value} хв. Поки звʼязку немає, моніторинг цього хоста не працює.`, `LemonSees has not been able to reach this host for ${ev.value} min. While there is no connection, this host is not monitored.`) };
  const name = say(...NAME[ev.field]);
  const what = ev.what ? ` ${ev.what}` : "";
  const full = ev.field === "disk" || ev.field === "inode";
  return {
    title: `${name}${what}: ${ev.value}% ${say("на", "on")} ${host.name}`,
    severity: full ? (ev.value >= 97 ? "critical" : "high") : "medium",
    category: "resources",
    detail: `${name}${what}: ${ev.value}% (${say("поріг", "threshold")} ${ev.limit}%${full ? "" : say(`, довше ніж ${cfg.forMin} хв`, `, for more than ${cfg.forMin} min`)}).`,
  };
}
