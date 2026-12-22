// Чиста логіка екрана «Атаки й загрози» і матриці MITRE: злиття звітів кількох серверів, підсумки по країнах,
// стан атакуючого, ритм доби, теплові рівні матриці. Без React і без імпортів (type-only), щоб її можна було
// перевірити в test/threats-ui.test.js. Невідоме — null, ніколи не 0 (інваріант 7).

export type GeoIn = { country: string; countryCode: string; city: string; isp: string; lat?: number; lon?: number };
export type AttackerIn = { ip: string; count: number; geo: GeoIn | null; firstMs?: number | null; lastMs?: number | null; users?: number; private?: boolean };
export type SuspectIn = { ip: string; user: string; method: string; accepted_ms: number | null; failures_before: number };
export type AcceptedIn = { ip: string; count: number; user?: string; method?: string; private?: boolean };
export type ReportIn = {
  attackers: AttackerIn[];
  users: { user: string; count: number }[];
  accepted: AcceptedIn[];
  countries: { cc: string; country: string; count: number }[];
  total: number;
  uniqueIps: number;
  at: number;
  suspects?: SuspectIn[];
  hourly?: number[];
  source?: "ok" | "partial" | "denied";
  truncated?: boolean;
};
export type HostReport = { hostId: string; hostName: string; report: ReportIn };

export type HostShare = { id: string; name: string; count: number };
export type MergedAttacker = AttackerIn & { hosts: HostShare[] };
export type CountryTotal = { cc: string; country: string; count: number; ips: number };
export type MergedSuspect = SuspectIn & { hostName: string };
export type MergedAccepted = AcceptedIn & { hosts: string[] };
export type Merged = {
  attackers: MergedAttacker[];
  users: { user: string; count: number }[];
  accepted: MergedAccepted[];
  countries: CountryTotal[];
  total: number;
  uniqueIps: number;
  at: number;
  suspects: MergedSuspect[];
  hourly: number[];
  /** Спроби по серверах (лише ті, з яких дані отримано). */
  targets: HostShare[];
  source: "ok" | "partial" | "denied";
  truncated: boolean;
};

const SOURCE_RANK = { ok: 0, partial: 1, denied: 2 } as const;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

/** Зливає звіти кількох серверів: одна адреса, що бʼє по двох серверах, рахується один раз (сума спроб). */
export function mergeReports(parts: HostReport[]): Merged {
  const byIp = new Map<string, MergedAttacker>();
  const users = new Map<string, number>();
  const accepted = new Map<string, MergedAccepted>();
  const countries = new Map<string, { cc: string; country: string; count: number }>();
  const targets: HostShare[] = [];
  const suspects: MergedSuspect[] = [];
  let hourly: number[] = [];
  let at = 0;
  let source: Merged["source"] = "ok";
  let truncated = false;
  let uniqueMax = 0;
  let total = 0;

  for (const { hostId, hostName, report: r } of parts) {
    const hostTotal = num(r.total);
    total += hostTotal;
    targets.push({ id: hostId, name: hostName, count: hostTotal });
    at = Math.max(at, num(r.at));
    uniqueMax = Math.max(uniqueMax, num(r.uniqueIps));
    truncated = truncated || !!r.truncated;
    const src = r.source ?? "ok";
    if (SOURCE_RANK[src] > SOURCE_RANK[source]) source = src;

    for (const a of r.attackers ?? []) {
      const cur = byIp.get(a.ip);
      const c = num(a.count);
      if (!cur) {
        byIp.set(a.ip, { ...a, count: c, hosts: [{ id: hostId, name: hostName, count: c }] });
      } else {
        cur.count += c;
        cur.hosts.push({ id: hostId, name: hostName, count: c });
        if (!cur.geo && a.geo) cur.geo = a.geo;
        if (a.firstMs) cur.firstMs = cur.firstMs ? Math.min(cur.firstMs, a.firstMs) : a.firstMs;
        if (a.lastMs) cur.lastMs = cur.lastMs ? Math.max(cur.lastMs, a.lastMs) : a.lastMs;
        // скільки різних імен пробували: на різних серверах набори можуть перетинатись, беремо більше (нижня межа)
        if (a.users != null) cur.users = Math.max(cur.users ?? 0, a.users);
      }
    }
    for (const u of r.users ?? []) users.set(u.user, (users.get(u.user) ?? 0) + num(u.count));
    for (const a of r.accepted ?? []) {
      const k = `${a.ip}|${a.user ?? ""}|${a.method ?? ""}`;
      const cur = accepted.get(k);
      if (cur) {
        cur.count += num(a.count);
        if (!cur.hosts.includes(hostName)) cur.hosts.push(hostName);
      } else accepted.set(k, { ...a, count: num(a.count), hosts: [hostName] });
    }
    for (const c of r.countries ?? []) {
      if (c.cc === "??") continue; // адреси без країни: «невідомо», а не ще одна країна
      const cc = (c.cc || "").toUpperCase();
      const cur = countries.get(cc) ?? { cc, country: c.country || cc, count: 0 };
      cur.count += num(c.count);
      countries.set(cc, cur);
    }
    for (const s of r.suspects ?? []) suspects.push({ ...s, hostName });
    const h = (r.hourly ?? []).map(num);
    if (h.length) {
      // вирівнюємо за «зараз» (правий край)
      if (h.length > hourly.length) hourly = Array<number>(h.length - hourly.length).fill(0).concat(hourly);
      const off = hourly.length - h.length;
      h.forEach((v, i) => (hourly[off + i] += v));
    }
  }

  const attackers = [...byIp.values()].sort((a, b) => b.count - a.count);
  const ipsByCc = new Map<string, number>();
  for (const a of attackers) {
    const cc = (a.geo?.countryCode || "").toUpperCase();
    if (cc) ipsByCc.set(cc, (ipsByCc.get(cc) ?? 0) + 1);
  }
  const countryList: CountryTotal[] = [...countries.values()]
    .filter((c) => c.cc)
    .map((c) => ({ ...c, ips: ipsByCc.get(c.cc) ?? 0 }))
    .sort((a, b) => b.count - a.count);

  return {
    attackers,
    users: [...users.entries()].map(([user, count]) => ({ user, count })).sort((a, b) => b.count - a.count),
    accepted: [...accepted.values()].sort((a, b) => b.count - a.count),
    countries: countryList,
    total,
    uniqueIps: Math.max(attackers.length, uniqueMax),
    at,
    suspects: suspects.sort((a, b) => (b.accepted_ms ?? 0) - (a.accepted_ms ?? 0)),
    hourly,
    targets: targets.sort((a, b) => b.count - a.count),
    source,
    truncated,
  };
}

/* ---------------- Країни й карта ---------------- */

export function filterByCountry<T extends { geo: GeoIn | null }>(list: T[], cc: string | null): T[] {
  if (!cc) return list;
  const c = cc.toUpperCase();
  return list.filter((a) => (a.geo?.countryCode || "").toUpperCase() === c);
}

export type MapBubble = { cc: string; country: string; lat: number; lon: number; count: number; ips: number; level: 1 | 2 | 3 };

/** Рівень кружка за часткою від найбільшого: 1 — звичайний, 2 — помітний, 3 — найбільший. */
export function bubbleLevel(count: number, max: number): 1 | 2 | 3 {
  if (max <= 0) return 1;
  const r = count / max;
  return r >= 0.5 ? 3 : r >= 0.15 ? 2 : 1;
}

/**
 * Одна точка на країну: зважений за спробами центр координат її адрес. Адреси без координат у карту не потрапляють
 * (їх видно в таблиці), країни без жодної координати теж.
 */
export function mapBubbles(attackers: AttackerIn[]): MapBubble[] {
  const m = new Map<string, { country: string; lat: number; lon: number; w: number; count: number; ips: number }>();
  for (const a of attackers) {
    const g = a.geo;
    const cc = (g?.countryCode || "").toUpperCase();
    if (!g || !cc) continue;
    const cur = m.get(cc) ?? { country: g.country || cc, lat: 0, lon: 0, w: 0, count: 0, ips: 0 };
    cur.count += num(a.count);
    cur.ips += 1;
    if (typeof g.lat === "number" && typeof g.lon === "number" && (g.lat || g.lon)) {
      const w = Math.max(1, num(a.count));
      cur.lat += g.lat * w;
      cur.lon += g.lon * w;
      cur.w += w;
    }
    m.set(cc, cur);
  }
  const rows = [...m.entries()].filter(([, v]) => v.w > 0);
  const max = Math.max(0, ...rows.map(([, v]) => v.count));
  return rows
    .map(([cc, v]) => ({ cc, country: v.country, lat: v.lat / v.w, lon: v.lon / v.w, count: v.count, ips: v.ips, level: bubbleLevel(v.count, max) }))
    .sort((a, b) => a.count - b.count);
}

/** Назва країни мовою інтерфейсу («CN» → «Китай»); якщо середовище не знає — назва зі звіту. */
export function regionName(cc: string, lang: string, fallback = ""): string {
  try {
    const n = new Intl.DisplayNames([lang === "zh" ? "zh-CN" : lang], { type: "region" }).of(cc.toUpperCase());
    if (n && n.toUpperCase() !== cc.toUpperCase()) return n;
  } catch {
    /* невідомий код або мова */
  }
  return fallback || cc;
}

/* ---------------- Стан атакуючого ---------------- */

export type AttackerState = "suspect" | "trusted" | "watching";

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
function v4(s: string): number | null {
  const m = IPV4.exec(s.trim());
  if (!m) return null;
  let n = 0;
  for (let i = 1; i <= 4; i++) {
    const o = Number(m[i]);
    if (o > 255) return null;
    n = n * 256 + o;
  }
  return n;
}

/** Адреса в списку «не сповіщати»: точний збіг або IPv4 CIDR. Некоректний запис не збігається ніколи, /0 відкидається. */
export function ipInList(ip: string, list: readonly string[] | undefined): boolean {
  if (!list?.length) return false;
  const x = v4(ip);
  for (const raw of list) {
    const e = String(raw).trim();
    if (!e) continue;
    const slash = e.indexOf("/");
    if (slash < 0) {
      if (e.toLowerCase() === ip.trim().toLowerCase()) return true;
      continue;
    }
    const base = v4(e.slice(0, slash));
    const bits = /^\d{1,2}$/.test(e.slice(slash + 1)) ? Number(e.slice(slash + 1)) : -1;
    if (x == null || base == null || bits < 1 || bits > 32) continue;
    const size = 2 ** (32 - bits);
    if (Math.floor(x / size) === Math.floor(base / size)) return true;
  }
  return false;
}

/**
 * Стан адреси за тим, що справді відомо: «підозрілий вхід» — з неї був успіх після серії невдалих;
 * «довірений» — у списку «не сповіщати»; інакше «спостерігаємо». Блокування Glinko не виконує, тому такого стану немає.
 */
export function attackerState(ip: string, suspectIps: ReadonlySet<string>, allow: readonly string[] | undefined): AttackerState {
  if (suspectIps.has(ip)) return "suspect";
  if (ipInList(ip, allow)) return "trusted";
  return "watching";
}

/* ---------------- Час ---------------- */

/** Зміна «останні 24 год проти попередніх 24 год», %. null, якщо даних менше ніж на добу з гаком або база нульова. */
export function trend24(hourly: number[]): number | null {
  if (hourly.length < 48) return null;
  const last = hourly.slice(-24).reduce((s, v) => s + v, 0);
  const prev = hourly.slice(-48, -24).reduce((s, v) => s + v, 0);
  if (prev <= 0) return null;
  return ((last - prev) / prev) * 100;
}

/** Година піку за ряд: індекс, кількість і початок тієї години (мс). `at` — момент звіту (правий край = поточна година). */
export function peakHour(hourly: number[], at: number): { index: number; count: number; startMs: number } | null {
  if (!hourly.length) return null;
  let index = 0;
  for (let i = 1; i < hourly.length; i++) if (hourly[i] > hourly[index]) index = i;
  if (hourly[index] <= 0) return null;
  const HOUR = 3_600_000;
  const cur = Math.floor(at / HOUR) * HOUR;
  return { index, count: hourly[index], startMs: cur - (hourly.length - 1 - index) * HOUR };
}

/** Ряд за 48 год, згорнутий у 24 години доби (за локальним часом). */
export function hourOfDay(hourly: number[], at: number): number[] {
  const out = Array<number>(24).fill(0);
  const HOUR = 3_600_000;
  const cur = Math.floor(at / HOUR) * HOUR;
  hourly.forEach((v, i) => {
    const h = new Date(cur - (hourly.length - 1 - i) * HOUR).getHours();
    out[h] += num(v);
  });
  return out;
}

export function busiestHourOfDay(byHour: number[]): number | null {
  let best = -1;
  let idx = -1;
  byHour.forEach((v, h) => {
    if (v > best) {
      best = v;
      idx = h;
    }
  });
  return best > 0 ? idx : null;
}

/* ---------------- Підсумок і форми множини ---------------- */

/** 0 — «1 країна», 1 — «2 країни», 2 — «5 країн» (uk). */
export function pluralUk(n: number): 0 | 1 | 2 {
  const a = Math.abs(Math.trunc(n));
  const m10 = a % 10;
  const m100 = a % 100;
  if (m10 === 1 && m100 !== 11) return 0;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
  return 2;
}

/**
 * Індекс форми іменника для мови: 0 — «1 країна», 1 — «2 країни», 2 — «5 країн». Українська й російська — три форми;
 * польська — 1 / 2–4 / решта; німецька, англійська, французька й китайська — однина лише для 1 (форма 2 = множина).
 */
export function pluralIdxFor(lang: string, n: number): 0 | 1 | 2 {
  if (lang === "uk" || lang === "ru") return pluralUk(n);
  if (lang === "pl") return n === 1 ? 0 : pluralUk(n) === 1 ? 1 : 2;
  return n === 1 ? 0 : 2;
}

/** Частка першого в сумі (0–100); null, якщо суми немає. */
export function sharePct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/* ---------------- CSV ---------------- */

function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  // захист від «формул» у Excel/Calc: значення з журналів недовірене
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function attackersCsv(rows: MergedAttacker[], stateOf: (ip: string) => AttackerState): string {
  const head = ["ip", "country_code", "country", "city", "attempts", "usernames_tried", "servers", "first_seen", "last_seen", "state"];
  const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : "");
  const lines = rows.map((a) =>
    [a.ip, a.geo?.countryCode ?? "", a.geo?.country ?? "", a.geo?.city ?? "", a.count, a.users ?? "", a.hosts.map((h) => h.name).join(" "), iso(a.firstMs), iso(a.lastMs), stateOf(a.ip)].map(csvCell).join(","),
  );
  return [head.join(","), ...lines].join("\r\n") + "\r\n";
}

/* ---------------- MITRE ATT&CK ---------------- */

/** Назви тактик простими словами; код (TA…) лишається поруч дрібним сірим. */
export const TACTIC_UK: Record<string, string> = {
  TA0043: "Розвідка",
  TA0001: "Проникнення",
  TA0002: "Запуск коду",
  TA0003: "Закріплення",
  TA0004: "Підвищення прав",
  TA0005: "Обхід захисту",
  TA0006: "Крадіжка паролів",
  TA0007: "Вивчення мережі",
  TA0008: "Рух по мережі",
  TA0009: "Збір даних",
  TA0011: "Керування ззовні",
  TA0010: "Витік даних",
  TA0040: "Руйнівний вплив",
};

export const TECH_UK: Record<string, string> = {
  T1110: "Підбір пароля",
  T1098: "Новий ключ або права акаунта",
  T1003: "Викрадення облікових даних",
  T1595: "Сканування ззовні",
  T1190: "Злам відкритого сервісу",
  T1566: "Фішинг",
  T1204: "Запуск шкідливого файлу",
  T1059: "Виконання команд і скриптів",
  T1053: "Заплановані завдання",
  T1068: "Підвищення прав через вразливість",
  T1562: "Вимкнення захисту",
  T1565: "Підміна даних",
  T1021: "Віддалений доступ",
  T1046: "Сканування портів",
  T1560: "Архівація даних",
  T1071: "Звʼязок із зовнішнім сервером",
  T1048: "Витік даних іншим каналом",
  T1499: "Відмова в обслуговуванні",
  T1486: "Шифрування даних (вимагач)",
};

/** Ключ i18n для простої назви; якщо коду немає у словнику — англійська назва з MITRE як є. */
export const plainTactic = (id: string, fallback: string) => TACTIC_UK[id] ?? fallback;
export const plainTech = (id: string, fallback: string) => TECH_UK[id] ?? fallback;

/** Рівень «нагрітості» клітинки матриці: 0 — подій немає, 1–4 — від слабкої до найсильнішої. */
export function heatLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (!(count > 0) || !(max > 0)) return 0;
  const r = count / max;
  return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1;
}

/**
 * Частка кольору діаграми в суміші з поверхнею картки. Темний (світла тема) чи світлий (темна) текст `--foreground`
 * лишається читабельним на всіх рівнях (≥ 4.5:1): це перевіряє test/threats-ui.test.js.
 */
export const HEAT_MIX: Record<1 | 2 | 3 | 4, { token: string; pct: number }> = {
  1: { token: "--chart-normal", pct: 70 },
  2: { token: "--chart-suspicious", pct: 28 },
  3: { token: "--chart-suspicious", pct: 52 },
  4: { token: "--chart-blocked", pct: 52 },
};

export function heatBackground(level: 0 | 1 | 2 | 3 | 4): string {
  if (level === 0) return "var(--surface)";
  const { token, pct } = HEAT_MIX[level];
  return `color-mix(in oklab, var(${token}) ${pct}%, var(--surface))`;
}

/** Адреси IPv4 з довільного тексту (опис, таймлайн): без дублікатів, не більше `cap`. */
export function extractIps(text: string, cap = 12): string[] {
  const out: string[] = [];
  for (const m of text.slice(0, 20_000).matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.]*\d)/g)) {
    if (v4(m[1]) == null || out.includes(m[1])) continue;
    out.push(m[1]);
    if (out.length >= cap) break;
  }
  return out;
}
