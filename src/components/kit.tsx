/* ============================================================================
   Glinko UI kit — спільні будівельні блоки нових екранів (clay-тема Altumptic).

   Імпорт:  import { Widget, StatTile, SeverityTag, … } from "@/components/kit";

   ПРАВИЛА
   - Кольори лише з токенів styles.css (var(--…)); жодних власних hex.
   - Рядки-пропси, що йдуть у інтерфейс (title, caption, label…), можна передавати українською КЛЮЧЕМ i18n:
     kit сам пропускає їх через t(). Уже перекладений рядок теж безпечний. ReactNode (не рядок) не чіпається.
   - Клікабельне ≥ 34px заввишки, видиме фокусне кільце (глобальне :focus-visible), aria-імена на всіх контролах.
   - Невідоме — «—» (див. Unknown / fmtNumber): ніколи не 0 і не «ок» (інваріант 7 з AGENTS.md).
   - Колір ніколи не єдиний носій змісту: Delta додає прихований текст «краще/гірше», SeverityTag — текстову мітку.
   - Назви SeverityTag, Sparkline, StatusDot збігаються з тими, що є у ui.tsx (старі сторінки). На нових екранах
     імпортуйте їх із kit; ui.tsx лишається для старих сторінок.

   ЕКСПОРТИ (коротко)
     Каркас:      PageTitle, Widget, Button, TextLink
     Показники:   StatTile, Delta, Sparkline, MiniBars, BarRow, ProgressBar
     Статуси:     SeverityTag, SeverityStripe, StatusDot, StatusLabel, AlertStrip, Unknown
     Люди/сутн.:  Avatar, Assignee, EntityTag
     Навігація:   CountTabs (вкладки з лічильниками), Segmented (період), FilterButton, FilterSelect
     Вміст:       CodeBlock, Checklist
     Таблиці:     tableCls, thCls, tdCls, trCls (класи для <table>)
     Хелпери:     fmtNumber, fmtCompact, fmtPct, toSeverity, SEVERITIES, sevLabel, initialsOf
   ============================================================================ */
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Plus, TriangleAlert, type LucideIcon } from "lucide-react";
import { go } from "@/nav";
import { useI18n } from "@/lib/i18n";
import SectionNav from "@/components/SectionNav";
import { compactNumber } from "@/lib/numfmt";

/* ---------------- Допоміжне ---------------- */

/** Переклад, що пропускає не-рядки. */
function useT() {
  const { t } = useI18n();
  return (v: ReactNode): ReactNode => (typeof v === "string" ? t(v) : v);
}

const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

const NF0 = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });

/** 8824 → «8 824»; невідоме (null/undefined/NaN) → «—». */
export function fmtNumber(n: number | null | undefined, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return (digits ? new Intl.NumberFormat("uk-UA", { maximumFractionDigits: digits }) : NF0).format(n);
}

/** Компактно мовою інтерфейсу: 1 240 000 → «1,2 млн» / «1.2M», 21 400 → «21 тис.» / «21K», 840 → «840»; невідоме → «—». */
export function fmtCompact(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return compactNumber(n);
}

export function fmtPct(n: number | null | undefined, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${fmtNumber(n, digits)}%`;
}

/** Явне «невідомо»: «—» з підказкою. Використовуйте замість 0/«ок», коли даних немає. */
export function Unknown({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  return (
    <span className={cx("text-muted-foreground", className)} title={t("невідомо")} aria-label={t("невідомо")}>
      —
    </span>
  );
}

export function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return "";
  const first = [...parts[0]][0] ?? "";
  const second = parts.length > 1 ? ([...parts[parts.length - 1]][0] ?? "") : "";
  return (first + second).toUpperCase();
}

/* ---------------- Важливість ---------------- */

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export const SEVERITIES: readonly Severity[] = ["critical", "high", "medium", "low", "info"];

const SEV_LABEL: Record<Severity, string> = {
  critical: "Критичний",
  high: "Високий",
  medium: "Середній",
  low: "Низький",
  info: "Інфо",
};

/** Ключ i18n (укр.) для підпису рівня. */
export const sevLabel = (s: Severity) => SEV_LABEL[s];

/** Приводить рядок двигуна («warning», «CRITICAL»…) до Severity; невідоме → "info". */
export function toSeverity(v: string | null | undefined): Severity {
  const s = (v ?? "").toLowerCase();
  if (s === "critical" || s === "crit") return "critical";
  if (s === "high") return "high";
  if (s === "medium" || s === "warning" || s === "warn") return "medium";
  if (s === "low") return "low";
  return "info";
}

/** Однакові на всіх екранах: фон і текст тегу важливості. */
function sevColors(s: Severity): { bg: string; fg: string } {
  switch (s) {
    case "critical":
      return { bg: "var(--sev-critical)", fg: "var(--sev-critical-fg)" };
    case "high":
      return { bg: "var(--sev-high-bg)", fg: "var(--sev-high-fg)" };
    case "medium":
      return { bg: "var(--sev-med-bg)", fg: "var(--sev-med-fg)" };
    case "low":
      return { bg: "var(--sev-low-bg)", fg: "var(--sev-low-fg)" };
    default:
      return { bg: "var(--sev-info-bg)", fg: "var(--sev-info-fg)" };
  }
}

/** Колір вертикальної смужки в стрічках (не для тексту). */
const SEV_STRIPE: Record<Severity, string> = {
  critical: "var(--sev-critical)",
  high: "var(--chart-suspicious)",
  medium: "var(--chart-normal)",
  low: "var(--chart-good-soft)",
  info: "var(--hairline-strong)",
};

/** Тег важливості: Критичний / Високий / Середній / Низький / Інфо. `label` перекриває текст (вже перекладений). */
export function SeverityTag({ level, label, className = "" }: { level: Severity | string; label?: ReactNode; className?: string }) {
  const { t } = useI18n();
  const s = toSeverity(level);
  const { bg, fg } = sevColors(s);
  return (
    <span
      className={cx("inline-flex min-h-[26px] items-center whitespace-nowrap rounded-[var(--r-tag)] px-2.5 text-[12.5px] font-semibold leading-none", className)}
      style={{ background: bg, color: fg }}
    >
      {label ?? t(SEV_LABEL[s])}
    </span>
  );
}

/** Вертикальна кольорова смужка зліва від рядка стрічки. Декоративна (важливість є в тексті). */
export function SeverityStripe({ level, className = "" }: { level: Severity | string; className?: string }) {
  return <span aria-hidden className={cx("block w-[3px] shrink-0 self-stretch rounded-full", className)} style={{ background: SEV_STRIPE[toSeverity(level)] }} />;
}

/* ---------------- Кнопки й посилання ---------------- */

type BtnVariant = "primary" | "dark" | "ghost";
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant;
  size?: "md" | "lg";
  icon?: LucideIcon;
  block?: boolean;
};

/**
 * Кнопка. `primary` (теракота, біла жирна) — ОДНА на екран; `dark` — важлива друга дія; `ghost` — решта.
 * Висота 36px (md) / 44px (lg), радіус 9px.
 */
export function Button({ variant = "ghost", size = "md", icon: Icon, block, className = "", children, type = "button", ...rest }: BtnProps) {
  const base = "inline-flex items-center justify-center gap-2 rounded-[var(--r-btn)] font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 active:translate-y-px";
  const sz = size === "lg" ? "min-h-[44px] px-5 text-[14px]" : "min-h-[36px] px-3.5 text-[13.5px]";
  const v =
    variant === "primary"
      ? "bg-[var(--cta)] text-[var(--cta-foreground)] shadow-[var(--shadow-card)] hover:bg-[var(--cta-hover)]"
      : variant === "dark"
        ? "bg-[var(--dark-action)] text-[var(--dark-action-foreground)] hover:bg-[var(--dark-action-hover)]"
        : "border border-[var(--control-border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-raised)]";
  return (
    <button type={type} className={cx(base, sz, v, block && "w-full", className)} {...rest}>
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
      {children}
    </button>
  );
}

/** Посилання-кнопка («детальніше», «Усі 26»). Колір --link (≥ 4.5:1 на всіх поверхнях). */
export function TextLink({ children, onClick, to, className = "", "aria-label": aria }: { children: ReactNode; onClick?: () => void; to?: string; className?: string; "aria-label"?: string }) {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={aria}
      onClick={() => (onClick ? onClick() : to ? go(to) : undefined)}
      className={cx("inline-flex min-h-[34px] items-center whitespace-nowrap text-[13px] font-medium text-[var(--link)] underline-offset-4 hover:underline", className)}
    >
      {t(children)}
    </button>
  );
}

/* ---------------- Заголовок сторінки ---------------- */

/** Серифний заголовок (Source Serif 4, 600), підзаголовок-висновок і слот дій праворуч. На сторінці має бути один. */
export function PageTitle({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  const t = useT();
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.01em] text-[var(--fg-display)]">{t(title)}</h1>
        {subtitle && <p className="mt-1.5 text-[14px] leading-snug text-muted-foreground">{t(subtitle)}</p>}
        <SectionNav />
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ---------------- Віджет ---------------- */

export type WidgetMore = { label?: string; onClick?: () => void; to?: string };

/**
 * Картка з заголовком, одним рядком «що це» і посиланням «детальніше».
 *   <Widget title="Звідки атакують" caption="Країни за кількістю спроб" more={{ label: "Мапа", to: "cti/threats" }}>…</Widget>
 * - `more`: посилання праворуч у заголовку. `label` за замовчуванням «детальніше». `to` = "секція/вкладка".
 * - `right`: довільний слот у заголовку (легенда, перемикач) ліворуч від `more`.
 * - `flush`: без внутрішніх відступів (таблиці, списки на всю ширину).
 */
export function Widget({
  title,
  caption,
  more,
  right,
  children,
  flush = false,
  className = "",
  bodyClassName = "",
  id,
}: {
  title: ReactNode;
  caption?: ReactNode;
  more?: WidgetMore;
  right?: ReactNode;
  children?: ReactNode;
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  const t = useT();
  const uid = useId();
  const hid = `${id ?? "w"}-${uid.replace(/:/g, "")}`;
  return (
    <section aria-labelledby={hid} className={cx("min-w-0 rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--surface)] shadow-[var(--shadow-card)]", className)}>
      <header className="flex items-start justify-between gap-4 px-5 pt-4">
        <div className="min-w-0">
          <h2 id={hid} className="text-[15px] font-semibold leading-snug text-[var(--fg-display)]">
            {t(title)}
          </h2>
          {caption && <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{t(caption)}</p>}
        </div>
        {(right || more) && (
          <div className="-mt-1 flex shrink-0 items-center gap-3">
            {right}
            {more && <TextLink onClick={more.onClick} to={more.to}>{more.label ?? "детальніше"}</TextLink>}
          </div>
        )}
      </header>
      <div className={cx(flush ? "pt-3" : "px-5 pb-5 pt-3", bodyClassName)}>{children}</div>
    </section>
  );
}

/* ---------------- Зміна проти попереднього періоду ---------------- */

/**
 * Зміна проти попереднього періоду: «+8%», «−12 хв».
 *   <Delta value={212} unit="%" good="down" />      // зросло → погано (червоний)
 *   <Delta value={-12} unit={" хв"} good="down" />    // зменшилось → добре (зелений)
 *   <Delta value={8} unit="%" good="none" />         // нейтрально (сірий)
 *   <Delta value={null} />                           // «—», якщо порівняти нема з чим
 * `good`: у який бік зміна ХОРОША. `tone` примусово задає good/bad/neutral. `text` — власний підпис замість числа.
 */
export function Delta({
  value,
  unit = "%",
  good = "none",
  tone,
  text,
  digits = 0,
  className = "",
}: {
  value: number | null | undefined;
  unit?: string;
  good?: "up" | "down" | "none";
  tone?: "good" | "bad" | "neutral";
  text?: ReactNode;
  digits?: number;
  className?: string;
}) {
  const { t } = useI18n();
  if (value == null || !Number.isFinite(value)) return text ? <span className={cx("text-[12.5px] font-semibold text-muted-foreground", className)}>{text}</span> : <Unknown className={cx("text-[12.5px]", className)} />;
  const dir = value > 0 ? 1 : value < 0 ? -1 : 0;
  const tn = tone ?? (dir === 0 || good === "none" ? "neutral" : (good === "up") === (dir > 0) ? "good" : "bad");
  const color = tn === "good" ? "var(--success)" : tn === "bad" ? "var(--danger)" : "var(--muted-foreground)";
  const num = fmtNumber(Math.abs(value), digits);
  const shown = text ?? `${dir > 0 ? "+" : dir < 0 ? "−" : ""}${num}${unit}`;
  return (
    <span className={cx("text-[12.5px] font-semibold tabular-nums", className)} style={{ color }}>
      {shown}
      {tn !== "neutral" && <span className="sr-only"> ({tn === "good" ? t("краще") : t("гірше")})</span>}
    </span>
  );
}

/* ---------------- Міні-графіки (SVG/CSS, без бібліотек) ---------------- */

/** Лінія тренду. Невідомі значення (NaN/null) розривають лінію. Декоративна, якщо немає `label`. */
export function Sparkline({
  data,
  height = 32,
  color = "var(--chart-suspicious)",
  fill = false,
  label,
  className = "",
}: {
  data: (number | null | undefined)[];
  height?: number;
  color?: string;
  fill?: boolean;
  label?: string;
  className?: string;
}) {
  const pts = data.map((v) => (v == null || !Number.isFinite(v) ? null : v));
  const nums = pts.filter((v): v is number => v != null);
  if (nums.length < 2) return <div aria-hidden className={cx("w-full", className)} style={{ height }} />;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const W = 100;
  const pad = 2;
  const x = (i: number) => (pts.length === 1 ? 0 : (i / (pts.length - 1)) * W);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
  let d = "";
  let area = "";
  let run: number[] = [];
  const flush = () => {
    if (run.length > 1 && fill) {
      const i0 = run[0];
      const i1 = run[run.length - 1];
      area += `M${x(i0)},${height} ` + run.map((i) => `L${x(i)},${y(pts[i]!)}`).join(" ") + ` L${x(i1)},${height}Z`;
    }
    run = [];
  };
  pts.forEach((v, i) => {
    if (v == null) {
      flush();
      return;
    }
    d += `${run.length === 0 ? "M" : "L"}${x(i)},${y(v)} `;
    run.push(i);
  });
  flush();
  return (
    <svg
      viewBox={`0 0 ${W} ${height}`}
      preserveAspectRatio="none"
      className={cx("block w-full", className)}
      style={{ height }}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {fill && area && <path d={area} fill={color} opacity="0.14" />}
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/**
 * Стовпчики (CSS). `color`: один колір, масив по стовпчиках або функція (значення, індекс) → колір.
 * Невідоме значення (null) малюється порожнім контуром, нуль — тонкою рискою.
 */
export function MiniBars({
  data,
  height = 28,
  color = "var(--chart-normal)",
  gap = 2,
  label,
  className = "",
}: {
  data: (number | null | undefined)[];
  height?: number;
  color?: string | string[] | ((v: number, i: number) => string);
  gap?: number;
  label?: string;
  className?: string;
}) {
  const nums = data.filter((v): v is number => v != null && Number.isFinite(v));
  const max = Math.max(1, ...nums);
  const pick = (v: number, i: number) => (typeof color === "function" ? color(v, i) : Array.isArray(color) ? (color[i] ?? color[color.length - 1]) : color);
  return (
    <div
      className={cx("flex w-full items-end", className)}
      style={{ height, gap }}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {data.map((v, i) =>
        v == null || !Number.isFinite(v) ? (
          <span key={i} className="flex-1 rounded-[2px] border border-dashed border-[var(--hairline-strong)]" style={{ height: 3 }} />
        ) : (
          <span key={i} className="flex-1 rounded-[2px]" style={{ height: Math.max(3, (v / max) * height), background: pick(v, i) }} />
        ),
      )}
    </div>
  );
}

/** Тонка смужка прогресу з підписом для читача екрана. */
export function ProgressBar({ value, max = 100, color = "var(--chart-suspicious)", label, height = 5, className = "" }: { value: number | null | undefined; max?: number; color?: string; label?: string; height?: number; className?: string }) {
  const known = value != null && Number.isFinite(value);
  const pct = known ? Math.max(0, Math.min(100, (value! / (max || 1)) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      {...(known ? { "aria-valuenow": value! } : {})}
      className={cx("w-full overflow-hidden rounded-full bg-[var(--hairline-soft)]", className)}
      style={{ height }}
    >
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

/**
 * Рядок топ-списку з рискою: ліворуч назва (+ дрібний префікс/підпис), праворуч число, внизу смужка.
 *   <BarRow label="Китай" prefix="CN" value={3412} max={3412} />
 */
export function BarRow({
  label,
  prefix,
  sub,
  value,
  max,
  color = "var(--chart-suspicious)",
  right,
  mono = false,
}: {
  label: ReactNode;
  prefix?: string;
  sub?: ReactNode;
  value: number | null | undefined;
  max: number;
  color?: string;
  right?: ReactNode;
  mono?: boolean;
}) {
  const t = useT();
  return (
    <div className="py-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <div className={cx("flex min-w-0 items-baseline gap-2 text-[13.5px]", mono && "font-mono text-[13px]")}>
          {prefix && <span className="font-mono text-[11.5px] text-muted-foreground">{prefix}</span>}
          <span className="truncate text-[var(--foreground)]">{t(label)}</span>
          {sub && <span className="truncate text-[12px] text-muted-foreground">{t(sub)}</span>}
        </div>
        <div className="shrink-0 text-[13.5px] font-semibold tabular-nums text-[var(--foreground)]">{right ?? fmtNumber(value)}</div>
      </div>
      <ProgressBar value={value} max={max} color={color} className="mt-1" label={typeof label === "string" ? label : undefined} />
    </div>
  );
}

/* ---------------- Плитка показника ---------------- */

/**
 * Плитка: назва, велике число, зміна, міні-графік і пояснення.
 *   <StatTile label="Подій" value="1,24 млн" delta={<Delta value={8} good="none" />}
 *             chart={<MiniBars data={…} />} caption="звичайний рівень" />
 * Невідоме значення передавайте як `value={<Unknown />}` (або `fmtCompact(null)` = «—»), не нулем.
 * `onClick`/`to` роблять усю плитку кнопкою.
 */
export function StatTile({
  label,
  value,
  unit,
  delta,
  chart,
  caption,
  onClick,
  to,
  className = "",
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  delta?: ReactNode;
  chart?: ReactNode;
  caption?: ReactNode;
  onClick?: () => void;
  to?: string;
  className?: string;
}) {
  const t = useT();
  const body = (
    <>
      <div className="text-[13px] text-muted-foreground">{t(label)}</div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[28px] font-semibold leading-none tracking-[-0.015em] tabular-nums text-[var(--fg-display)]">{value}</span>
        {unit && <span className="text-[15px] font-semibold text-[var(--fg-display)]">{t(unit)}</span>}
        {delta}
      </div>
      {chart && <div className="mt-3">{chart}</div>}
      {caption && <div className="mt-2 text-[12.5px] leading-snug text-muted-foreground">{t(caption)}</div>}
    </>
  );
  const cls = cx("block min-w-0 rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--surface)] p-4 text-left shadow-[var(--shadow-card)]", className);
  if (onClick || to)
    return (
      <button type="button" onClick={() => (onClick ? onClick() : to && go(to))} className={cx(cls, "w-full transition-colors hover:bg-[var(--surface-raised)]")}>
        {body}
      </button>
    );
  return <div className={cls}>{body}</div>;
}

/* ---------------- Тривожна смуга ---------------- */

/**
 * Показуйте ТІЛЬКИ коли щось горить. Заголовок + одне речення + кнопка дії справа.
 *   <AlertStrip title="2 критичні інциденти чекають на рішення" action={<Button variant="dark">Розібрати</Button>}>
 *     Підбір пароля SSH на web-prod-01 і невідомий процес на db-02. Перший триває 14 хв.
 *   </AlertStrip>
 */
export function AlertStrip({ title, children, action, tone = "critical" }: { title: ReactNode; children?: ReactNode; action?: ReactNode; tone?: "critical" | "warning" }) {
  const t = useT();
  const crit = tone === "critical";
  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center gap-4 rounded-[var(--r-card)] border px-4 py-3"
      style={{ background: crit ? "var(--alert-crit-bg)" : "var(--alert-warn-bg)", borderColor: crit ? "var(--alert-crit-border)" : "var(--alert-warn-border)" }}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[var(--r-btn)]" style={{ background: crit ? "var(--sev-critical)" : "var(--warning)", color: crit ? "var(--sev-critical-fg)" : "var(--on-warning)" }}>
        <TriangleAlert className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold text-[var(--fg-display)]">{t(title)}</div>
        {children && <div className="mt-0.5 text-[13.5px] text-[var(--foreground)]">{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ---------------- Люди й сутності ---------------- */

const AVATAR_FILL = ["var(--primary)", "var(--info)", "var(--success)", "var(--warning)", "var(--c5)"];

/** Кружок з ініціалами; колір стабільно береться з імені. Текст — --primary-foreground (≥ 4.5:1 на всіх заливках в обох темах). */
export function Avatar({ name, size = 28, title }: { name: string | null | undefined; size?: number; title?: string }) {
  const n = (name ?? "").trim();
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return (
    <span
      title={title ?? n}
      aria-label={n || undefined}
      role={n ? "img" : undefined}
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42), background: AVATAR_FILL[h % AVATAR_FILL.length], color: "var(--primary-foreground)" }}
    >
      <span aria-hidden>{initialsOf(n) || "·"}</span>
    </span>
  );
}

/** Виконавець: аватар (+ імʼя), або сірий «ніхто», якщо не призначено. */
export function Assignee({ name, showName = false }: { name: string | null | undefined; showName?: boolean }) {
  const { t } = useI18n();
  if (!name || !name.trim()) return <span className="text-muted-foreground">{t("ніхто")}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <Avatar name={name} />
      {showName && <span>{name}</span>}
    </span>
  );
}

/** Моноширинна «фішка» для хоста, IP, техніки MITRE, користувача, ID. Клікабельна (onClick) — 34px заввишки. */
export function EntityTag({ children, kind, onClick, title }: { children: ReactNode; kind?: "host" | "ip" | "technique" | "user" | "id"; onClick?: () => void; title?: string }) {
  const cls = "inline-flex items-center whitespace-nowrap rounded-[var(--r-tag)] bg-[var(--code-bg)] px-2.5 font-mono text-[12.5px] text-[var(--foreground)]";
  const kt = kind ? { host: "host", ip: "IP", technique: "MITRE", user: "user", id: "ID" }[kind] : undefined;
  if (onClick)
    return (
      <button type="button" onClick={onClick} title={title ?? kt} className={cx(cls, "min-h-[34px] hover:bg-[var(--hairline)]")}>
        {children}
      </button>
    );
  return (
    <span title={title ?? kt} className={cx(cls, "min-h-[28px]")}>
      {children}
    </span>
  );
}

/* ---------------- Статуси ---------------- */

export type Tone = "ok" | "warn" | "bad" | "info" | "idle";
const TONE_COLOR: Record<Tone, string> = {
  ok: "var(--chart-good)",
  warn: "var(--chart-suspicious)",
  bad: "var(--chart-blocked)",
  info: "var(--info)",
  idle: "var(--hairline-strong)",
};
/** Колір тексту для тону (контраст ≥ 4.5:1). */
const TONE_TEXT: Record<Tone, string> = {
  ok: "var(--success)",
  warn: "var(--warning)",
  bad: "var(--danger)",
  info: "var(--info)",
  idle: "var(--muted-foreground)",
};

/** Крапка стану. Декоративна: стан завжди має бути й текстом поруч (або `label`). */
export function StatusDot({ tone = "ok", pulse = false, label, size = 8 }: { tone?: Tone; pulse?: boolean; label?: string; size?: number }) {
  return (
    <span
      className={cx("inline-block shrink-0 rounded-full", pulse && "live-dot")}
      style={{ width: size, height: size, background: TONE_COLOR[tone] }}
      {...(label ? { role: "img", "aria-label": label, title: label } : { "aria-hidden": true })}
    />
  );
}

/** Крапка + текст стану кольором тону: «Усе добре», «Під атакою». */
export function StatusLabel({ tone, children, dot = true }: { tone: Tone; children: ReactNode; dot?: boolean }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium" style={{ color: TONE_TEXT[tone] }}>
      {dot && <StatusDot tone={tone} />}
      {t(children)}
    </span>
  );
}

/* ---------------- Вкладки з лічильниками, сегменти, фільтри ---------------- */

function arrowNav(e: KeyboardEvent<HTMLElement>, ids: string[], cur: string, pick: (id: string) => void) {
  const i = ids.indexOf(cur);
  let n = -1;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % ids.length;
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i - 1 + ids.length) % ids.length;
  else if (e.key === "Home") n = 0;
  else if (e.key === "End") n = ids.length - 1;
  if (n < 0) return;
  e.preventDefault();
  pick(ids[n]);
  const root = e.currentTarget.closest("[data-roving]");
  requestAnimationFrame(() => root?.querySelector<HTMLElement>(`[data-id="${CSS.escape(ids[n])}"]`)?.focus());
}

const groupCls = "inline-flex items-center gap-0.5 rounded-[var(--r-btn)] border border-[var(--hairline)] bg-[var(--surface)] p-[3px] shadow-[var(--shadow-card)]";
const segBtn = (on: boolean) =>
  cx(
    "inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-[7px] px-3 text-[13.5px] transition-colors",
    on ? "bg-[var(--code-bg)] font-semibold text-[var(--fg-display)]" : "text-muted-foreground hover:bg-[var(--hover)] hover:text-[var(--foreground)]",
  );

/** Вкладки з лічильниками («Відкриті 10 · Мої 3»). Лічильник `null` не показується (невідомо ≠ 0). */
export function CountTabs({ items, active, onChange, ariaLabel }: { items: { id: string; label: string; count?: number | null }[]; active: string; onChange: (id: string) => void; ariaLabel: string }) {
  const { t } = useI18n();
  const ids = items.map((i) => i.id);
  return (
    <div role="tablist" aria-label={t(ariaLabel)} data-roving className={groupCls}>
      {items.map((it) => {
        const on = it.id === active;
        return (
          <button
            key={it.id}
            role="tab"
            data-id={it.id}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(it.id)}
            onKeyDown={(e) => arrowNav(e, ids, active, onChange)}
            className={segBtn(on)}
          >
            {t(it.label)}
            {it.count != null && <span className={cx("tabular-nums", on ? "font-semibold" : "font-medium")}>{fmtNumber(it.count)}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Сегментований перемикач (період, режим). Радіо-група з навігацією стрілками. */
export function Segmented({ items, value, onChange, ariaLabel }: { items: { id: string; label: string }[]; value: string; onChange: (id: string) => void; ariaLabel: string }) {
  const { t } = useI18n();
  const ids = items.map((i) => i.id);
  return (
    <div role="radiogroup" aria-label={t(ariaLabel)} data-roving className={groupCls}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button
            key={it.id}
            role="radio"
            data-id={it.id}
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(it.id)}
            onKeyDown={(e) => arrowNav(e, ids, value, onChange)}
            className={segBtn(on)}
          >
            {t(it.label)}
          </button>
        );
      })}
    </div>
  );
}

/** Кнопка-фільтр: «Важливість: усі». `dashed` — «+ Фільтр». */
export function FilterButton({ label, value, onClick, active, dashed, icon: Icon, ...aria }: { label: string; value?: string; onClick?: () => void; active?: boolean; dashed?: boolean; icon?: LucideIcon } & Pick<ButtonHTMLAttributes<HTMLButtonElement>, "aria-haspopup" | "aria-expanded">) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      {...aria}
      className={cx(
        "inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-[var(--r-btn)] border px-3.5 text-[13.5px] transition-colors hover:bg-[var(--surface-raised)]",
        dashed ? "border-dashed border-[var(--hairline-strong)] bg-transparent text-muted-foreground" : "border-[var(--control-border)] bg-[var(--surface)] text-[var(--foreground)]",
        active && "border-[var(--primary)] text-[var(--primary)]",
      )}
    >
      {dashed && <Plus className="h-3.5 w-3.5" aria-hidden />}
      {Icon && !dashed && <Icon className="h-4 w-4" aria-hidden />}
      <span>
        {t(label)}
        {value != null && <>: <span className="font-medium">{t(value)}</span></>}
      </span>
      {!dashed && <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden />}
    </button>
  );
}

/**
 * Фільтр-випадайка: кнопка «Важливість: усі» + список варіантів.
 *   <FilterSelect label="Важливість" value={sev} options={[{id:"all",label:"усі"},{id:"critical",label:"Критичний"}]} onChange={setSev} />
 * Значення `allId` (за замовчуванням "all") вважається «не фільтрує».
 */
export function FilterSelect({ label, value, options, onChange, allId = "all" }: { label: string; value: string; options: { id: string; label: string }[]; onChange: (id: string) => void; allId?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const cur = options.find((o) => o.id === value);
  return (
    <div ref={ref} className="relative">
      <FilterButton label={label} value={cur?.label ?? "усі"} active={value !== allId} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} />
      {open && (
        <div role="menu" aria-label={t(label)} className="pop-in absolute left-0 top-[calc(100%+6px)] z-30 min-w-[190px] rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--modal-bg)] p-1.5 shadow-[var(--shadow-raised)]">
          {options.map((o) => (
            <button
              key={o.id}
              role="menuitemradio"
              aria-checked={o.id === value}
              onClick={() => {
                onChange(o.id);
                setOpen(false);
              }}
              className="flex min-h-[34px] w-full items-center gap-2 rounded-[var(--r-btn)] px-3 text-left text-[13.5px] hover:bg-[var(--hover)]"
            >
              <span className="min-w-0 flex-1 truncate">{t(o.label)}</span>
              {o.id === value && <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Вміст ---------------- */

/**
 * Темний блок з моноширинним текстом («Доказ із журналу»). Рядки показуються як є (без HTML).
 *   <CodeBlock lines={["18:52:07 sshd[2211]: Failed password for root"]} ariaLabel="Доказ із журналу" />
 * Фокусований з клавіатури, щоб довгий вміст можна було прокрутити.
 */
export function CodeBlock({ lines, children, maxHeight = 220, ariaLabel }: { lines?: string[]; children?: string; maxHeight?: number; ariaLabel: string }) {
  const { t } = useI18n();
  const text = children ?? (lines ?? []).join("\n");
  return (
    <pre
      tabIndex={0}
      role="region"
      aria-label={t(ariaLabel)}
      className="overflow-auto whitespace-pre-wrap break-words rounded-[var(--r-card)] bg-[var(--log-bg)] px-4 py-3 font-mono text-[12.5px] leading-[1.65] text-[var(--log-fg)]"
      style={{ maxHeight }}
    >
      {text}
    </pre>
  );
}

/**
 * Чекліст («План дій · 2 з 4»). Керований: `onToggle(id)`. Без onToggle — лише для читання.
 */
export function Checklist({ items, onToggle, title, ariaLabel }: { items: { id: string; label: ReactNode; done: boolean }[]; onToggle?: (id: string) => void; title?: ReactNode; ariaLabel?: string }) {
  const { t } = useI18n();
  const gid = useId();
  const done = items.filter((i) => i.done).length;
  return (
    <div role="group" aria-label={ariaLabel ? t(ariaLabel) : typeof title === "string" ? t(title) : undefined}>
      {title && (
        <div className="mb-1.5 text-[13px] text-muted-foreground">
          {typeof title === "string" ? t(title) : title} · <span className="tabular-nums">{done}</span> {t("з")} <span className="tabular-nums">{items.length}</span>
        </div>
      )}
      <ul>
        {items.map((it) => {
          const id = `${gid}-${it.id}`;
          return (
            <li key={it.id}>
              <label htmlFor={id} className={cx("flex min-h-[34px] items-center gap-3 rounded-[var(--r-btn)] py-1", onToggle && "cursor-pointer hover:bg-[var(--hover)]")}>
                <input id={id} type="checkbox" checked={it.done} disabled={!onToggle} onChange={() => onToggle?.(it.id)} className="peer sr-only" />
                <span
                  aria-hidden
                  className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] border border-[var(--control-border)] bg-[var(--surface)] peer-checked:border-[var(--success)] peer-checked:bg-[var(--success)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ring)]"
                >
                  {it.done && <Check className="h-3 w-3 text-[var(--primary-foreground)]" strokeWidth={3} />}
                </span>
                <span className="text-[13.5px] text-[var(--foreground)]">{typeof it.label === "string" ? t(it.label) : it.label}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ---------------- Таблиці ---------------- */

/** Класи для звичайних <table>: `<table className={tableCls}><thead><tr><th className={thCls}>…` */
export const tableCls = "w-full border-collapse text-left text-[13.5px]";
export const thCls = "whitespace-nowrap border-b border-[var(--hairline-soft)] px-4 py-3 text-[12.5px] font-normal text-muted-foreground";
export const tdCls = "border-b border-[var(--hairline-soft)] px-4 py-3 align-middle";
/** Рядок: `selected` підсвічує (як вибраний інцидент). */
export const trCls = (selected = false, clickable = true) =>
  cx("transition-colors", clickable && "cursor-pointer hover:bg-[var(--hover)]", selected && "bg-[var(--row-selected)] hover:bg-[var(--row-selected)]");
