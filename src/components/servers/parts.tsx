// Дрібні спільні частини екранів «Сервери й агенти».
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { ProgressBar, StatusLabel, fmtPct, type Tone } from "@/components/kit";
import { loadTone } from "@/components/servers/logic.js";
import { HOST_STATUS_TONE, type HostStatusId } from "@/lib/hostStatus.js";

const TONE_FILL: Record<"ok" | "warn" | "bad", string> = {
  ok: "var(--chart-good)",
  warn: "var(--chart-suspicious)",
  bad: "var(--chart-blocked)",
};

/** Підпис + число + смужка. Невідоме значення: «—» і порожня смужка (не 0 %). */
export function LoadBar({ label, kind, value, wide = false }: { label: string; kind: "cpu" | "mem" | "disk"; value: number | null; wide?: boolean }) {
  const tone = loadTone(kind, value);
  return (
    <div className={wide ? "min-w-0" : "min-w-[52px] flex-1"}>
      <div className="flex items-baseline justify-between gap-1 text-[12px] leading-none">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-semibold tabular-nums text-[var(--foreground)]">{value == null ? "—" : fmtPct(value)}</span>
      </div>
      <ProgressBar value={value} color={tone ? TONE_FILL[tone] : "var(--chart-normal)"} className="mt-1.5" label={label} height={5} />
    </div>
  );
}

/** «Під атакою» / «Розслідуємо» / «Усе добре» / «Немає зв'язку» кольором і словом. */
export function HostStatusLabel({ id, label }: { id: HostStatusId; label: string }) {
  const tone = HOST_STATUS_TONE[id] as Tone;
  return <StatusLabel tone={tone}>{label}</StatusLabel>;
}

export function Dl({ rows }: { rows: { k: string; v: ReactNode }[] }) {
  const { t } = useI18n();
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
      {rows.map((r) => (
        <div key={r.k} className="contents">
          <dt className="text-muted-foreground">{t(r.k)}</dt>
          <dd className="min-w-0 break-words text-right text-[var(--foreground)]">{r.v}</dd>
        </div>
      ))}
    </dl>
  );
}
