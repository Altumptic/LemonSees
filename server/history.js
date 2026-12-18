// Історія метрик: останні виміри як є, далі хвилинні й 15-хвилинні інтервали. Для інтервалу зберігаються середнє і МАКСИМУМ:
// на графіку за місяць короткий пік не має зникнути в середньому. Довгі рівні переживають перезапуск (зашифрований файл).

export const FIELDS = ["cpu", "memPct", "diskPct", "rx", "tx", "conn"];
const RAW = 360;
const MIN = 60_000;
const LEVELS = [
  { step: MIN, keep: () => 2 * 1440 },
  { step: 15 * MIN, keep: (days) => days * 96 },
];
const MAX_POINTS = 480;
const r1 = (v) => (v === null ? null : Math.round(v * 10) / 10);

export const RANGES = { "15m": 15, "1h": 60, "6h": 360, "24h": 1440, "7d": 10080, "30d": 43200, "90d": 129600 };

export class MetricHistory {
  /** saved: { [id]: [рівень1, рівень2] }, точка: [час, середні ×6, максимуми ×6]. Непридатні точки відкидаються. */
  constructor(saved = {}, days = 30) {
    this.days = days;
    this.raw = new Map();
    this.open = new Map();
    this.levels = new Map();
    this.dirty = false;
    const ok = (p) => Array.isArray(p) && p.length === 1 + FIELDS.length * 2 && Number.isFinite(p[0]);
    for (const [id, lv] of Object.entries(saved ?? {}))
      if (Array.isArray(lv) && lv.length === LEVELS.length) this.levels.set(id, lv.map((a) => (Array.isArray(a) ? a.filter(ok) : [])));
  }

  push(id, at, m) {
    const p = { at, cpu: m.cpu ?? null, memPct: m.memPct ?? null, diskPct: m.diskPct ?? null, rx: m.netRxBps ?? null, tx: m.netTxBps ?? null, conn: m.connections ?? null };
    const raw = this.raw.get(id) ?? [];
    raw.push(p);
    if (raw.length > RAW) raw.shift();
    this.raw.set(id, raw);
    if (!this.levels.has(id)) this.levels.set(id, LEVELS.map(() => []));
    const open = this.open.get(id) ?? LEVELS.map(() => null);
    this.open.set(id, open);
    LEVELS.forEach((lv, i) => {
      const slot = Math.floor(at / lv.step) * lv.step;
      if (open[i] && open[i].slot !== slot) this.#close(id, i);
      open[i] ??= { slot, sum: FIELDS.map(() => 0), n: FIELDS.map(() => 0), max: FIELDS.map(() => null) };
      FIELDS.forEach((f, k) => {
        const v = p[f];
        if (typeof v !== "number" || !Number.isFinite(v)) return;
        open[i].sum[k] += v;
        open[i].n[k]++;
        open[i].max[k] = open[i].max[k] === null ? v : Math.max(open[i].max[k], v);
      });
    });
  }

  #point(o) {
    return [o.slot, ...o.sum.map((s, k) => r1(o.n[k] ? s / o.n[k] : null)), ...o.max.map(r1)];
  }

  #close(id, i) {
    const open = this.open.get(id);
    const list = this.levels.get(id)[i];
    list.push(this.#point(open[i]));
    const extra = list.length - LEVELS[i].keep(this.days);
    if (extra > 0) list.splice(0, extra);
    open[i] = null;
    this.dirty = true;
  }

  forget(id) {
    for (const m of [this.raw, this.open, this.levels]) m.delete(id);
    this.dirty = true;
  }

  /** Точки за останні `minutes` хвилин, не більше MAX_POINTS. */
  query(id, minutes, now = Date.now()) {
    const from = now - minutes * MIN;
    if (minutes <= 15) return { step: 0, points: (this.raw.get(id) ?? []).filter((p) => p.at >= from) };
    const i = minutes <= 1440 ? 0 : 1;
    const list = (this.levels.get(id)?.[i] ?? []).filter((p) => p[0] >= from);
    const open = this.open.get(id)?.[i];
    if (open) list.push(this.#point(open));
    const group = Math.max(1, Math.ceil(list.length / MAX_POINTS));
    const points = [];
    for (let k = 0; k < list.length; k += group) {
      const part = list.slice(k, k + group);
      const o = { at: part[0][0] };
      FIELDS.forEach((f, n) => {
        const avg = part.map((p) => p[1 + n]).filter((v) => v !== null);
        const max = part.map((p) => p[1 + FIELDS.length + n]).filter((v) => v !== null);
        o[f] = avg.length ? r1(avg.reduce((a, b) => a + b, 0) / avg.length) : null;
        o[`${f}Max`] = max.length ? Math.max(...max) : null;
      });
      points.push(o);
    }
    return { step: LEVELS[i].step * group, points };
  }

  /** Стан для збереження; відкриті інтервали не входять, щоб після перезапуску не було двох точок на один час. */
  toJSON() {
    return Object.fromEntries(this.levels);
  }
}
