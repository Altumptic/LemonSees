// Модель екрана «Огляд безпеки»: з сирих даних двигуна (хости, інциденти, журнал дій, звіти про загрози)
// робить усе, що показують плитки, графік, стрічка й списки. Чиста функція; логіка чисел — у src/lib/overviewCore.js.
// Невідоме лишається null і показується як «—».
import type { AuditEvent, HostState, Incident, MonitorEvent } from "@/lib/types";
import { techniqueOf } from "@/lib/analytics";
import {
  HOUR,
  RESPONSE_TARGET_MIN,
  attackersInWindow,
  avgReaction,
  binStart,
  buildFeed,
  bucketCounts,
  countWindow,
  countriesOf,
  diff,
  findPeak,
  ipState,
  openAt,
  openAtReliable,
  openBySeverity,
  openSeries,
  pctChange,
  reactionSeries,
  sortHosts,
  windowCompare,
  type HostPosture,
  type MergedThreats,
} from "@/lib/overviewCore";

export type OverviewInput = {
  hosts: HostState[];
  incidents: Incident[];
  incidentsLoaded: boolean;
  audit: AuditEvent[] | null;
  /** Ліміт, з яким запитано журнал дій: якщо список сягнув його, раніші події відсутні. */
  auditLimit: number;
  merged: MergedThreats | null;
  down: MonitorEvent[];
  agents: { version: string; count: number } | null;
  hostNameOf: (id: string) => string;
};

export type Bar = { start: number; normal: number | null; suspicious: number | null; incidents: number };

export type FeedItem = {
  id: string;
  at: number;
  severity: string;
  host?: string;
  kind: "incident" | "suspect" | "bruteforce" | "down" | "audit";
  /** incident: готовий заголовок; решта — параметри для шаблону в компоненті. */
  title: string;
  params?: Record<string, string | number>;
};

export type TechRow = { id: string; count: number; unit: "attempts" | "incidents" };

export type ServerRow = { host: HostState; posture: HostPosture };

export type Model = {
  now: number;
  bars: Bar[];
  peak: { index: number; value: number; at: number } | null;
  /** Чи відомі підозрілі входи (журнал входів прочитано хоча б з одного сервера). */
  attemptsKnown: boolean;
  auditKnown: boolean;
  events: { value: number | null; delta: number | null; partial: boolean; rounded: boolean; series: (number | null)[] };
  attempts: { value: number | null; delta: number | null; partial: boolean; rounded: boolean; bins: number; ips: number | null; countries: number | null; peakIndex: number | null; series: (number | null)[]; hostsKnown: number; hostsTotal: number };
  incidents: { open: number | null; delta: number | null; series: number[]; bySeverity: Record<string, number> };
  reaction: { minutes: number | null; delta: number | null; n: number; series: (number | null)[]; targetMin: number };
  servers: { online: number; total: number; pct: number | null; rows: ServerRow[]; agents: OverviewInput["agents"] };
  feed: FeedItem[];
  countries: { cc: string; country: string; count: number }[];
  ips: { ip: string; count: number; state: "logged-in" | "watching" }[];
  ipsTotal: number | null;
  techniques: TechRow[];
  geoKnown: boolean;
};

const AUDIT_FEED: Record<string, { text: string; severity: string }> = {
  "incident.create": { text: "Створено інцидент", severity: "info" },
  "incident.update": { text: "Оновлено інцидент", severity: "info" },
  "incident.resolved": { text: "Інцидент закрито", severity: "info" },
  "fim.baseline": { text: "Оновлено еталон цілісності файлів", severity: "info" },
  "rules.update": { text: "Змінено правила виявлення", severity: "info" },
  "host.add": { text: "Додано сервер", severity: "info" },
  "host.remove": { text: "Видалено сервер", severity: "medium" },
  "hostkey.reset": { text: "Скинуто ключ сервера", severity: "medium" },
  "agent.deploy": { text: "Встановлено агент", severity: "info" },
  "agent.remove": { text: "Видалено агент", severity: "info" },
  "auth.fail": { text: "Невдала спроба входу в Glinko", severity: "medium" },
};
/** Ключі i18n для дій журналу (щоб компонент міг їх перекласти). */
export const AUDIT_TEXT = AUDIT_FEED;

const isOpen = (i: Incident) => i.status !== "closed"; // як на екрані «Інциденти»: разом зі «Стримано»

export function buildModel(d: OverviewInput, periodMs: number, now: number): Model {
  const anchor = d.merged?.anchor ?? now;
  const nBars = periodMs > 24 * HOUR ? 48 : 24;
  const hourly = d.merged?.hourly ?? null;
  const attSeries = hourly ? hourly.slice(-nBars) : null;
  const auditTimes = d.audit ? d.audit.map((e) => e.at) : null;
  const auditSeries = auditTimes ? bucketCounts(auditTimes, anchor, nBars) : null;
  const incTimes = d.incidents.map((i) => i.createdAt);
  const incSeries = bucketCounts(incTimes, anchor, nBars);

  const bars: Bar[] = Array.from({ length: nBars }, (_, i) => ({
    start: binStart(anchor, nBars, i),
    normal: auditSeries ? auditSeries[i] : null,
    // ряд входів може бути коротшим за nBars лише якщо двигун віддав менше годин: тоді початок невідомий
    suspicious: attSeries ? (attSeries[i - (nBars - attSeries.length)] ?? null) : null,
    incidents: incSeries[i],
  }));

  const peakRaw = attSeries ? findPeak(attSeries) : null;
  const peak = peakRaw ? { ...peakRaw, at: bars[peakRaw.index + (nBars - attSeries!.length)].start } : null;

  /* ---- Плитка «Спроб зламу» ---- */
  const att = windowCompare(hourly, periodMs);
  const attFrom = now - att.bins * HOUR;
  const win = d.merged ? attackersInWindow(d.merged.attackers, attFrom) : null;
  const winCountries = win ? countriesOf(win.list) : [];

  /* ---- Плитка «Подій»: спроби + дії + інциденти, у тому самому вікні, що й спроби ---- */
  const evMs = att.value == null ? periodMs : att.partial ? att.bins * HOUR : Math.max(periodMs, HOUR);
  const auditCoveredFrom = d.audit && d.audit.length >= d.auditLimit ? Math.min(...d.audit.map((e) => e.at)) : 0;
  const audW = countWindow(auditTimes, evMs, now, auditCoveredFrom);
  const incW = countWindow(incTimes, evMs, now);
  const evKnown = att.value != null && audW.value != null;
  const evValue = evKnown ? att.value! + audW.value! + incW.value! : null;
  const evPrev = evKnown && att.prev != null && audW.prev != null && incW.prev != null ? att.prev + audW.prev + incW.prev : null;
  const evSeries: (number | null)[] = bars.slice(-24).map((b) => (b.suspicious == null || b.normal == null ? null : b.suspicious + b.normal + b.incidents));

  /* ---- Інциденти ---- */
  const openNow = d.incidentsLoaded ? d.incidents.filter(isOpen).length : null;
  const openStart = d.incidentsLoaded && openAtReliable(d.incidents, now - periodMs) ? openAt(d.incidents, now - periodMs) : null; // без часу закриття в таймлайні минулий стан невідомий: зміни не показуємо

  /* ---- Реакція ---- */
  const rc = avgReaction(d.incidents, now - periodMs, now + 1);
  const rp = avgReaction(d.incidents, now - 2 * periodMs, now - periodMs);

  /* ---- Сервери ---- */
  const online = d.hosts.filter((h) => h.status === "online").length;
  const sorted = sortHosts(d.hosts, d.incidents, d.incidentsLoaded);

  /* ---- Стрічка ---- */
  const feedEntries: FeedItem[] = [];
  const hostNames = new Set(d.hosts.map((h) => h.name));
  for (const i of d.incidents.slice(0, 40)) feedEntries.push({ id: `inc:${i.id}`, at: i.createdAt, severity: i.severity, host: d.hostNameOf(i.hostId) || undefined, kind: "incident", title: i.title });
  for (const s of d.merged?.suspects ?? []) {
    if (typeof s.accepted_ms === "number") feedEntries.push({ id: `sus:${s.hostId}:${s.ip}:${s.accepted_ms}`, at: s.accepted_ms, severity: "high", host: s.hostName, kind: "suspect", title: s.user, params: { user: s.user, ip: s.ip } });
  }
  for (const a of (d.merged?.attackers ?? []).filter((x) => typeof x.lastMs === "number").sort((x, y) => (y.lastMs ?? 0) - (x.lastMs ?? 0)).slice(0, 3)) {
    feedEntries.push({ id: `att:${a.ip}`, at: a.lastMs!, severity: a.count >= 1000 ? "high" : "medium", host: a.hosts[0], kind: "bruteforce", title: a.ip, params: { ip: a.ip } });
  }
  for (const e of d.down) feedEntries.push({ id: `down:${e.monitorId}:${e.at}`, at: e.at, severity: "high", host: e.name, kind: "down", title: e.name, params: { name: e.name } });
  for (const e of d.audit ?? []) {
    const m = AUDIT_FEED[e.action];
    if (m) feedEntries.push({ id: `aud:${e.at}:${e.action}:${e.target}`, at: e.at, severity: m.severity, host: hostNames.has(e.target) ? e.target : undefined, kind: "audit", title: e.action });
  }

  /* ---- Топ-списки (журнал входів тримає 48 годин) ---- */
  const countries = d.merged ? (d.merged.countries.length ? d.merged.countries : countriesOf(d.merged.attackers)) : [];
  const ips = (d.merged?.attackers ?? []).slice(0, 5).map((a) => ({ ip: a.ip, count: a.count, state: ipState(a.ip, d.merged) }));

  const techniques: TechRow[] = [];
  if (att.value != null && att.value > 0) techniques.push({ id: "T1110", count: att.value, unit: "attempts" });
  const tcount = new Map<string, number>();
  for (const i of d.incidents) {
    if (i.createdAt < now - periodMs) continue;
    const t = techniqueOf(i);
    if (!t || t.id === "T1110") continue; // підбір паролів уже пораховано за журналом входів
    tcount.set(t.id, (tcount.get(t.id) ?? 0) + 1);
  }
  for (const [id, count] of [...tcount].sort((a, b) => b[1] - a[1])) techniques.push({ id, count, unit: "incidents" });

  return {
    now,
    bars,
    peak,
    attemptsKnown: attSeries != null,
    auditKnown: auditSeries != null,
    events: { value: evValue, delta: pctChange(evValue, evPrev), partial: att.partial || audW.partial || incW.partial, rounded: att.rounded, series: evSeries },
    attempts: {
      value: att.value,
      delta: pctChange(att.value, att.prev),
      partial: att.partial,
      rounded: att.rounded,
      bins: att.bins,
      ips: win ? win.list.length : null,
      countries: win ? (winCountries.length ? winCountries.length : countries.length ? countries.length : null) : null,
      peakIndex: peakRaw && attSeries ? peakRaw.index + (nBars - attSeries.length) : null,
      series: bars.map((b) => b.suspicious),
      hostsKnown: d.merged?.hostsKnown ?? 0,
      hostsTotal: d.hosts.length,
    },
    incidents: { open: openNow, delta: diff(openNow, openStart), series: openSeries(d.incidents, periodMs, now, 24), bySeverity: openBySeverity(d.incidents) },
    reaction: { minutes: rc.value, delta: diff(rc.value, rp.value), n: rc.n, series: reactionSeries(d.incidents, now - periodMs, now + 1, 24), targetMin: RESPONSE_TARGET_MIN },
    servers: { online, total: d.hosts.length, pct: d.hosts.length ? Math.round((online / d.hosts.length) * 100) : null, rows: sorted.map(({ h, p }) => ({ host: h, posture: p })), agents: d.agents },
    feed: buildFeed(feedEntries, 7),
    countries,
    ips,
    ipsTotal: d.merged ? d.merged.attackers.length : null,
    techniques: techniques.slice(0, 5),
    geoKnown: countries.length > 0,
  };
}
