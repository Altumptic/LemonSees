// Огляд безпеки: чиста логіка (без DOM і React), щоб її можна було перевірити в Node (test/overview.test.js).
// Усе, що екран показує числом, рахується тут із даних двигуна. Невідоме — null, ніколи не 0 (інваріант 7 з AGENTS.md).

import { isSecurityIncident } from "./hostStatus.js";

export const HOUR = 3_600_000;
export const MIN = 60_000;
/** Цільовий час першої реакції на інцидент за замовчуванням, хв. Налаштування для цього в двигуні немає. */
export const RESPONSE_TARGET_MIN = 60;

const sum = (a) => a.reduce((s, x) => s + x, 0);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/* ---------------- Текст ---------------- */

/** Підставляє {назва} у шаблон; невідомі плейсхолдери лишає як є. */
export function fill(tpl, vars) {
  return String(tpl).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/**
 * Індекс форми множини: 0 — «1 інцидент», 1 — «2 інциденти», 2 — «5 інцидентів».
 * uk — 1/2-4/5+ з винятками 11-14; pl — так само, але «1» тільки рівно 1; решта мов — «1» і «багато» (форми 1 і 2 однакові).
 */
export function pluralForm(lang, n) {
  const a = Math.abs(Math.trunc(n));
  const m10 = a % 10;
  const m100 = a % 100;
  if (lang === "uk" || lang === "ru") {
    if (m10 === 1 && m100 !== 11) return 0;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
    return 2;
  }
  if (lang === "pl") {
    if (a === 1) return 0;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
    return 2;
  }
  return a === 1 ? 0 : 2;
}

/** Тривалість словами: 14 хв / 2 год 5 хв / 3 д 4 год. Невідома — null. `u` — підписи одиниць. */
export function formatDuration(ms, u = { d: "д", h: "год", m: "хв" }) {
  if (!isNum(ms) || ms < 0) return null;
  const totalMin = Math.max(0, Math.round(ms / MIN));
  if (totalMin < 1) return `<1 ${u.m}`;
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return h > 0 ? `${d} ${u.d} ${h} ${u.h}` : `${d} ${u.d}`;
  if (h > 0) return m > 0 ? `${h} ${u.h} ${m} ${u.m}` : `${h} ${u.h}`;
  return `${m} ${u.m}`;
}

/* ---------------- Відсотки й порівняння ---------------- */

/** Зміна у відсотках; null, якщо порівняти нема з чим (немає попереднього, або він 0 — відсоток тоді не визначений). */
export function pctChange(cur, prev) {
  if (!isNum(cur) || !isNum(prev) || prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

/** Різниця або null. */
export function diff(cur, prev) {
  return isNum(cur) && isNum(prev) ? cur - prev : null;
}

/* ---------------- Погодинні ряди ---------------- */

/** Рахує події (мітки часу, мс) по годинних кошиках, що закінчуються в `anchor`; найновіший — останній. Старіші за вікно ігноруються, новіші за `anchor` потрапляють в останній. */
export function bucketCounts(times, anchor, n) {
  const out = new Array(n).fill(0);
  const from = anchor - n * HOUR;
  for (const t of times) {
    if (!isNum(t) || t < from) continue;
    out[Math.min(n - 1, Math.floor((t - from) / HOUR))]++;
  }
  return out;
}

/** Початок кошика i (мс) для ряду з n кошиків, що закінчується в anchor. */
export function binStart(anchor, n, i) {
  return anchor - (n - i) * HOUR;
}

/**
 * Сума погодинного ряду за період і за такий самий попередній.
 *  - `series` — найстаріший перший; null — дані невідомі → усе null.
 *  - вікно коротше за годину округлюється до години (`rounded`); довше за ряд — це `partial` (рахуємо, що є; попереднього немає).
 */
export function windowCompare(series, ms) {
  if (!Array.isArray(series) || series.length === 0) return { value: null, prev: null, bins: 0, partial: false, rounded: false };
  const want = Math.max(1, Math.ceil(ms / HOUR));
  const L = series.length;
  const bins = Math.min(want, L);
  const partial = want > L;
  return {
    value: sum(series.slice(L - bins)),
    prev: !partial && 2 * bins <= L ? sum(series.slice(L - 2 * bins, L - bins)) : null,
    bins,
    partial,
    rounded: ms < HOUR,
  };
}

/**
 * Кількість міток часу у вікні [now-ms, now] і в попередньому [now-2ms, now-ms].
 * `coveredFrom` — найраніший момент, за який джерело має повні дані (напр., журнал обрізано за ліміт): вікно, що починається раніше, — partial, попереднє тоді невідоме.
 */
export function countWindow(times, ms, now, coveredFrom = 0) {
  if (!Array.isArray(times)) return { value: null, prev: null, partial: false };
  const from = now - ms;
  const prevFrom = now - 2 * ms;
  let cur = 0;
  let prev = 0;
  for (const t of times) {
    if (!isNum(t)) continue;
    if (t >= from) cur++;
    else if (t >= prevFrom) prev++;
  }
  const partial = from < coveredFrom;
  return { value: cur, prev: prevFrom < coveredFrom ? null : prev, partial };
}

/** Пік у ряді: індекс найбільшого значення, якщо воно помітно вирізняється (≥ minAbs і ≥ factor × медіана решти). Інакше null. */
export function findPeak(values, { minAbs = 20, factor = 2 } = {}) {
  const v = (values ?? []).map((x) => (isNum(x) ? x : 0));
  if (v.length < 3) return null;
  let idx = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[idx]) idx = i;
  const max = v[idx];
  if (max < minAbs) return null;
  const rest = v.filter((_, i) => i !== idx).sort((a, b) => a - b);
  const median = rest[Math.floor(rest.length / 2)] ?? 0;
  if (max < factor * Math.max(median, 1)) return null;
  return { index: idx, value: max };
}

/* ---------------- Інциденти ---------------- */

/** «Відкритий» скрізь однаково: будь-який, крім закритого (разом зі «Стримано»), як на екрані «Інциденти». */
const isOpen = (i) => i.status !== "closed";
/** Чекає на реакцію: нове або в роботі (стримані вже не чекають). */
const isWaiting = (i) => i.status === "open" || i.status === "investigating";
const isCrit = (i) => i.severity === "critical";

/** Момент закриття з таймлайну (останній запис «Статус → closed» або «Закрито…»); null, якщо такого запису немає. */
export function closedAt(i) {
  const tl = i.timeline ?? [];
  for (let k = tl.length - 1; k >= 0; k--) {
    if (/^(Статус|Status) → closed|^(Закрито|Closed)/.test(String(tl[k].text ?? "")) && isNum(tl[k].at)) return tl[k].at;
  }
  return null;
}

/** Чи був інцидент відкритий у момент t. Закритий вважається відкритим до запису про закриття в таймлайні (немає запису — до updatedAt, це наближення). */
export function openAt(incidents, t) {
  return incidents.filter((i) => i.createdAt <= t && (isOpen(i) || !((closedAt(i) ?? i.updatedAt) <= t))).length;
}

/** Чи можна довіряти відновленню минулого стану на момент t: кожен закритий інцидент, що міг закритися після t, має час закриття в таймлайні. */
export function openAtReliable(incidents, t) {
  return incidents.every((i) => isOpen(i) || closedAt(i) != null || !(i.updatedAt >= t));
}

/** Кількість відкритих у n рівновіддалених точках вікна [now-ms, now] (для міні-графіка). */
export function openSeries(incidents, ms, now, points = 24) {
  return Array.from({ length: points }, (_, k) => openAt(incidents, now - ms + ((k + 1) / points) * ms));
}

/** Скільки відкритих інцидентів кожної важливості. */
export function openBySeverity(incidents) {
  const out = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const i of incidents) if (isOpen(i) && i.severity in out) out[i.severity]++;
  return out;
}

/** Критичні, що чекають на рішення (нові й у роботі), найстаріші першими. */
export function criticalOpen(incidents) {
  return incidents.filter((i) => isWaiting(i) && isCrit(i)).sort((a, b) => a.createdAt - b.createdAt);
}

/** Запис таймлайну, зроблений людиною: зміна статусу або «взято в роботу». Тексти двигуна («Оновлення: …», «Закрито автоматично», «Стан відновився», зміни FIM) сюди не потрапляють. */
const HUMAN_ENTRY = /^(Статус|Status) → |^(Взято в роботу|Picked up)/;

/**
 * Середній час до першої реакції (хв) для інцидентів, створених у [from, to):
 * реакція = перший запис ПІСЛЯ створення, який зробила людина (зміна статусу, «взято в роботу»). Записи, які пише сам двигун
 * (оновлення лічильника, автозакриття, відновлення стану, нові зміни FIM), реакцією не вважаються.
 * Інциденти без реакції не враховуються (їхній час невідомий, а не нульовий).
 */
export function avgReaction(incidents, from, to) {
  const xs = [];
  for (const i of incidents) {
    if (i.createdAt < from || i.createdAt >= to) continue;
    const first = (i.timeline ?? []).find((e, k) => k > 0 && e.at >= i.createdAt && HUMAN_ENTRY.test(String(e.text ?? "")));
    if (first) xs.push((first.at - i.createdAt) / MIN);
  }
  return { value: xs.length ? sum(xs) / xs.length : null, n: xs.length };
}

/** Середній час реакції по n рівних відрізках вікна [from, to) (для міні-графіка); null там, де реакцій не було. */
export function reactionSeries(incidents, from, to, points = 24) {
  const step = (to - from) / points;
  return Array.from({ length: points }, (_, k) => avgReaction(incidents, from + k * step, from + (k + 1) * step).value);
}

/** Хв → «48» + одиниця: до 2 годин у хвилинах, далі в годинах з десятковою. */
export function minutesDisplay(min) {
  if (!isNum(min)) return null;
  if (min < 120) return { num: Math.round(min), unit: "min" };
  return { num: Math.round(min / 6) / 10, unit: "h" };
}

/* ---------------- Сервери ---------------- */

/**
 * Стан картки сервера.
 *   offline — немає зв'язку; connecting — підключається; unknown — інциденти ще не завантажені;
 *   attack — є необроблений (open) критичний/високий інцидент БЕЗПЕКИ (службові «немає звʼязку»/«диск» — ні); investigating — є інші відкриті інциденти;
 *   attention — інцидентів немає, але двигун бачить тривогу про стан (CPU, диск…); ok — нічого з перелічного.
 * «ok» ніколи не означає «не знаємо»: без завантажених даних буде unknown.
 */
export function hostPosture(host, incidents, loaded = true) {
  if (host.status === "offline" || host.status === "error") return "offline";
  if (host.status === "connecting") return "connecting";
  if (!loaded) return "unknown";
  const mine = incidents.filter((i) => i.hostId === host.id && isWaiting(i));
  if (mine.some((i) => (i.severity === "critical" || i.severity === "high") && i.status === "open" && isSecurityIncident(i))) return "attack";
  if (mine.length) return "investigating";
  if ((host.alerts ?? []).length) return "attention";
  return "ok";
}

const POSTURE_ORDER = { attack: 0, investigating: 1, attention: 2, offline: 3, connecting: 4, unknown: 5, ok: 6 };
export const postureRank = (p) => POSTURE_ORDER[p] ?? 9;

/** Сервери: спочатку ті, де щось горить. Стабільно за назвою. */
export function sortHosts(hosts, incidents, loaded = true) {
  return hosts
    .map((h) => ({ h, p: hostPosture(h, incidents, loaded) }))
    .sort((a, b) => postureRank(a.p) - postureRank(b.p) || String(a.h.name).localeCompare(String(b.h.name)));
}

/** Рівень CPU для кольору смужки: low / mid / high; невідомо — null. */
export function cpuLevel(cpu) {
  if (!isNum(cpu)) return null;
  return cpu >= 85 ? "high" : cpu >= 45 ? "mid" : "low";
}

/* ---------------- Загрози: зведення по серверах ---------------- */

/**
 * Зводить звіти про загрози кількох хостів.
 *   items: [{ hostId, hostName, report: ThreatReport | null }]
 * Звіт без доступу до журналу (source "denied") або відсутній — невідомий, а не «0 атак»: рахується в `unknown`.
 * Повертає null, якщо жоден хост не дав даних.
 */
export function mergeThreats(items) {
  const known = items.filter((x) => x.report && x.report.source !== "denied");
  if (known.length === 0) return null;
  const att = new Map();
  const users = new Map();
  const cc = new Map();
  const suspects = [];
  const acceptedIps = new Set();
  let total = 0;
  let anchor = 0;
  let hourly = null;
  const allHaveHourly = known.every((x) => Array.isArray(x.report.hourly) && x.report.hourly.length > 0);
  if (allHaveHourly) {
    const len = Math.min(...known.map((x) => x.report.hourly.length));
    hourly = new Array(len).fill(0);
    for (const x of known) {
      const h = x.report.hourly;
      for (let i = 0; i < len; i++) hourly[len - 1 - i] += h[h.length - 1 - i] || 0; // вирівнюємо по найновішому
    }
  }
  for (const { hostId, hostName, report: r } of known) {
    total += isNum(r.total) ? r.total : 0;
    anchor = Math.max(anchor, isNum(r.at) ? r.at : 0);
    for (const a of r.attackers ?? []) {
      const e = att.get(a.ip) ?? { ip: a.ip, count: 0, geo: null, firstMs: null, lastMs: null, hosts: [], private: !!a.private };
      e.count += a.count;
      e.geo = e.geo ?? a.geo ?? null;
      if (isNum(a.firstMs)) e.firstMs = e.firstMs == null ? a.firstMs : Math.min(e.firstMs, a.firstMs);
      if (isNum(a.lastMs)) e.lastMs = e.lastMs == null ? a.lastMs : Math.max(e.lastMs, a.lastMs);
      if (!e.hosts.includes(hostName)) e.hosts.push(hostName);
      att.set(a.ip, e);
    }
    for (const u of r.users ?? []) users.set(u.user, (users.get(u.user) ?? 0) + u.count);
    for (const c of r.countries ?? []) {
      if (c.cc === "??") continue; // двигун так позначає адреси без країни: це «невідомо», а не ще одна країна
      const e = cc.get(c.cc) ?? { cc: c.cc, country: c.country, count: 0 };
      e.count += c.count;
      cc.set(c.cc, e);
    }
    for (const s of r.suspects ?? []) suspects.push({ ...s, hostId, hostName });
    for (const a of r.accepted ?? []) acceptedIps.add(a.ip);
  }
  const attackers = [...att.values()].sort((a, b) => b.count - a.count);
  return {
    total,
    hourly,
    anchor: anchor || null,
    attackers,
    users: [...users].map(([user, count]) => ({ user, count })).sort((a, b) => b.count - a.count),
    countries: [...cc.values()].sort((a, b) => b.count - a.count),
    suspects,
    suspectIps: new Set(suspects.map((s) => s.ip)),
    acceptedIps,
    hostsKnown: known.length,
    hostsTotal: items.length,
  };
}

/**
 * Атакуючі за вікно: якщо в усіх є час останньої спроби — лише ті, що були активні після `from`; інакше всі
 * (журнал входів тримає 48 годин, а точніше вікно визначити не можна). `filtered` каже, що саме сталося.
 */
export function attackersInWindow(attackers, from) {
  if (attackers.length && attackers.every((a) => isNum(a.lastMs))) return { list: attackers.filter((a) => a.lastMs >= from), filtered: true };
  return { list: attackers, filtered: false };
}

/** Країни із країн атакуючих (за гео-IP); порожньо, якщо гео вимкнено або недоступне. */
export function countriesOf(attackers) {
  const m = new Map();
  for (const a of attackers) {
    const code = a.geo?.countryCode;
    if (!code) continue;
    const e = m.get(code) ?? { cc: code, country: a.geo.country, count: 0 };
    e.count += a.count;
    m.set(code, e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

/**
 * Стан IP у списку «Найактивніші IP»: «logged-in» — з цієї адреси був успішний вхід після серії невдалих (суспект) або вона є серед успішних;
 * «watching» — спостерігаємо. Стану «заблоковано» двигун не знає (Glinko не блокує адреси сам), тому його немає.
 */
export function ipState(ip, merged) {
  if (merged?.suspectIps?.has(ip)) return "logged-in";
  return "watching";
}

/* ---------------- Стрічка подій ---------------- */

/**
 * Збирає стрічку з уже готових записів {id, at, severity, title, host}; найновіші першими, без повторів за id, не більше `limit`.
 * Записи без часу відкидаються (стрічка не вигадує «щойно»).
 */
export function buildFeed(entries, limit = 7) {
  const seen = new Set();
  return entries
    .filter((e) => isNum(e.at) && !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}
