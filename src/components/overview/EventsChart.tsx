// Великий графік «Події безпеки» по годинах: три шари (дії в системі, підозрілі входи, інциденти), позначка піку, підказка при наведенні й з клавіатури.
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { Widget, fmtNumber } from "@/components/kit";
import { useI18n } from "@/lib/i18n";
import { fill } from "@/lib/overviewCore";
import type { Bar, Model } from "./model";

const LAYERS = [
  { key: "normal", label: "дії в системі", color: "var(--chart-normal)" },
  { key: "suspicious", label: "підозрілі входи", color: "var(--chart-suspicious)" },
  { key: "incidents", label: "інциденти", color: "var(--chart-blocked)" },
] as const;

const PLOT_H = 300;

function niceMax(v: number): number {
  if (v <= 0) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

const total = (b: Bar) => (b.normal ?? 0) + (b.suspicious ?? 0) + b.incidents;

export default function EventsChart({ m, onMore }: { m: Model; onMore: () => void }) {
  const { t, lang } = useI18n();
  const [active, setActive] = useState<number | null>(null);
  const descId = useId();
  const bars = m.bars;
  const n = bars.length;

  const clock = useMemo(() => new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", hour12: false }), [lang]);
  const dayFmt = useMemo(() => new Intl.DateTimeFormat(lang, { day: "2-digit", month: "2-digit" }), [lang]);
  const startOfToday = new Date(m.now).setHours(0, 0, 0, 0);
  const label = (ms: number, withDay: boolean) => {
    const time = clock.format(ms);
    if (!withDay || ms >= startOfToday) return time;
    return ms >= startOfToday - 86_400_000 ? `${t("вчора")} ${time}` : `${dayFmt.format(ms)} ${time}`;
  };

  const yMax = niceMax(Math.max(0, ...bars.map(total)));
  const h = (v: number | null) => (v == null || v <= 0 ? 0 : Math.max(2, (v / yMax) * PLOT_H));

  // Підписи осі часу: початок, чверті, «зараз»
  const ticks = [0, 0.25, 0.5, 0.75].map((q) => Math.round(q * (n - 1)));
  const sums = LAYERS.map((l) => ({ ...l, sum: bars.some((b) => b[l.key] != null) ? bars.reduce((s, b) => s + (b[l.key] ?? 0), 0) : null }));

  const peak = m.peak;
  const peakX = peak ? ((peak.index + 0.5) / n) * 100 : 0;
  const act = active != null ? bars[active] : null;

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      setActive((a) => (a == null ? n - 1 : Math.max(0, Math.min(n - 1, a + (e.key === "ArrowLeft" ? -1 : 1)))));
    } else if (e.key === "Escape") setActive(null);
  };

  return (
    <Widget
      className="flex flex-col"
      bodyClassName="flex flex-1 flex-col"
      title="Події безпеки"
      caption="Дії в системі, підозрілі входи та інциденти, по годинах"
      more={{ label: "SOC-аналітика", onClick: onMore }}
    >
      <ul className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-muted-foreground" aria-label={t("Легенда графіка")}>
        {sums.map((l) => (
          <li key={l.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: l.color }} />
            {t(l.label)}
            <span className="tabular-nums text-[var(--foreground)]">{fmtNumber(l.sum)}</span>
          </li>
        ))}
      </ul>
      <div
        role="group"
        tabIndex={0}
        aria-label={t("Графік подій безпеки по годинах. Стрілки вліво і вправо перемикають години.")}
        aria-describedby={descId}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        className="relative flex-1 rounded-[var(--r-btn)] outline-offset-4"
        style={{ minHeight: PLOT_H + 34, paddingLeft: 40 }}
      >
        {/* Горизонтальні напрямні й підписи значень */}
        {[0, 1, 2, 3].map((k) => (
          <div key={k} aria-hidden className="absolute left-0 right-0" style={{ top: PLOT_H - (k / 3) * PLOT_H }}>
            <span className="absolute -top-2 left-0 w-9 text-right text-[11.5px] tabular-nums text-muted-foreground">{k === 0 ? "0" : fmtNumber((yMax * k) / 3)}</span>
            <div className="ml-10 border-t border-dashed border-[var(--hairline)]" />
          </div>
        ))}

        {/* Стовпчики */}
        <div className="relative flex items-end gap-[3px]" style={{ height: PLOT_H }}>
          {bars.map((b, i) => (
            <div key={i} aria-hidden className="flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setActive(i)}>
              <div className="flex flex-col-reverse overflow-hidden rounded-t-[3px]" style={{ opacity: active != null && active !== i ? 0.55 : 1 }}>
                <span style={{ height: h(b.normal), background: LAYERS[0].color }} />
                <span style={{ height: h(b.suspicious), background: LAYERS[1].color }} />
                <span style={{ height: h(b.incidents), background: LAYERS[2].color }} />
              </div>
            </div>
          ))}

          {/* Позначка піку */}
          {peak && (
            <>
              <div aria-hidden className="pointer-events-none absolute top-0 w-px bg-[var(--foreground)]" style={{ left: `${peakX}%`, height: PLOT_H }} />
              <div
                aria-hidden
                className="pointer-events-none absolute top-0 z-10 max-w-[200px] rounded-[var(--r-btn)] bg-[var(--dark-action)] px-3 py-1.5 text-[12.5px] font-semibold leading-snug text-[var(--dark-action-foreground)]"
                style={peak.index / n > 0.65 ? { right: `${100 - peakX + 0.8}%` } : { left: `${peakX + 0.8}%` }}
              >
                {fill(t("{time} · спалах підбору входу"), { time: label(peak.at, false) })}
              </div>
            </>
          )}

          {/* Підказка для вибраної години */}
          {act && active != null && (
            <div
              aria-hidden
              className="pointer-events-none absolute z-20 min-w-[170px] rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--modal-bg)] px-3 py-2 text-[12.5px] shadow-[var(--shadow-raised)]"
              style={{ top: 28, ...(active / n > 0.6 ? { right: `${100 - ((active + 0.5) / n) * 100 + 1}%` } : { left: `${((active + 0.5) / n) * 100 + 1}%` }) }}
            >
              <div className="mb-1 font-semibold text-[var(--fg-display)]">{label(act.start, true)}</div>
              {LAYERS.map((l) => (
                <div key={l.key} className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: l.color }} />
                    {t(l.label)}
                  </span>
                  <span className="tabular-nums text-[var(--foreground)]">{act[l.key] == null ? "—" : fmtNumber(act[l.key])}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Вісь часу */}
        <div aria-hidden className="relative mt-2 h-5 text-[12.5px] text-muted-foreground">
          {ticks.map((i, k) => (
            <span key={i} className="absolute whitespace-nowrap" style={k === 0 ? { left: 0 } : { left: `${((i + 0.5) / n) * 100}%`, transform: "translateX(-50%)" }}>
              {label(bars[i].start, k === 0)}
            </span>
          ))}
          <span className="absolute right-0 whitespace-nowrap">{t("зараз")}</span>
        </div>

        {/* Те саме для читача екрана */}
        <p id={descId} className="sr-only" aria-live="polite" aria-atomic="true">
          {active != null && act
            ? `${label(act.start, true)}: ${LAYERS.map((l) => `${t(l.label)} ${act[l.key] == null ? t("невідомо") : fmtNumber(act[l.key])}`).join(", ")}`
            : [...sums.map((l) => `${t(l.label)}: ${l.sum == null ? t("невідомо") : fmtNumber(l.sum)}`), ...(peak ? [fill(t("{time} · спалах підбору входу"), { time: label(peak.at, true) })] : [])].join("; ")}
        </p>
      </div>

      {!m.attemptsKnown && <p className="mt-3 text-[12.5px] text-muted-foreground">{t("Журнал входів недоступний: підозрілі входи на графіку не показано.")}</p>}
      {n > 24 && m.attemptsKnown && <p className="mt-3 text-[12.5px] text-muted-foreground">{t("Журнал входів тримає лише останні 48 годин, тому довший період показано за них.")}</p>}
    </Widget>
  );
}
