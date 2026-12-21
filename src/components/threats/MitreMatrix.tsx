// Матриця MITRE ATT&CK: тактики — стовпці, техніки — клітинки. Назва простими словами першою, код — дрібний моноширинний.
// Нагрітість клітинки — кількість інцидентів (теплова шкала з токенів діаграм), число завжди написано поруч.
import { useI18n } from "@/lib/i18n";
import { fmtNumber } from "@/components/kit";
import { heatBackground, heatLevel, plainTactic, plainTech } from "@/lib/threatsUi";

export type MatrixTactic = { id: string; name: string; count: number };
export type MatrixTech = { id: string; name: string; tactic: string };

const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function HeatLegend() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground" aria-label={t("Шкала: від менше до більше інцидентів")} role="img">
      <span>{t("менше")}</span>
      <span aria-hidden className="inline-flex overflow-hidden rounded-[4px] border border-[var(--hairline)]">
        {([0, 1, 2, 3, 4] as const).map((l) => (
          <span key={l} className="block h-3.5 w-6" style={{ background: heatBackground(l) }} />
        ))}
      </span>
      <span>{t("більше")}</span>
    </div>
  );
}

export default function MitreMatrix({
  tactics,
  catalog,
  counts,
  selected,
  onSelect,
}: {
  tactics: MatrixTactic[];
  catalog: MatrixTech[];
  counts: Record<string, number>;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const { t } = useI18n();
  const max = Math.max(0, ...Object.values(counts));
  return (
    <div className="overflow-x-auto pb-1" tabIndex={0} role="region" aria-label={t("Матриця MITRE ATT&CK")}>
      <div className="grid min-w-[1560px] gap-2" style={{ gridTemplateColumns: `repeat(${tactics.length}, minmax(0, 1fr))` }}>
        {tactics.map((tac) => (
          <div key={tac.id} className="flex flex-col gap-2">
            <div className="border-b border-[var(--hairline)] px-1 pb-2">
              <div className="text-[13px] font-semibold leading-tight text-[var(--fg-display)]">{t(plainTactic(tac.id, tac.name))}</div>
              <div className="mt-1 flex items-center justify-between text-[12px] text-muted-foreground">
                <span className="font-mono">{tac.id}</span>
                <span className="tabular-nums">{tac.count > 0 ? `×${fmtNumber(tac.count)}` : "—"}</span>
              </div>
            </div>
            {catalog
              .filter((tech) => tech.tactic === tac.id)
              .map((tech) => {
                const n = counts[tech.id] ?? 0;
                const lvl = heatLevel(n, max);
                const on = selected === tech.id;
                const name = t(plainTech(tech.id, tech.name));
                return (
                  <button
                    key={tech.id}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${name}, ${tech.id}: ${n > 0 ? `${fmtNumber(n)} ${t("інцидентів")}` : t("інцидентів немає")}`}
                    onClick={() => onSelect(on ? null : tech.id)}
                    className={cx(
                      "min-h-[58px] rounded-[var(--r-btn)] border px-2.5 py-2 text-left transition-shadow hover:shadow-[var(--shadow-card)]",
                      lvl === 0 ? "border-dashed border-[var(--hairline-strong)] text-muted-foreground" : "border-transparent text-[var(--foreground)]",
                      on && "ring-2 ring-[var(--fg-display)] ring-offset-1 ring-offset-[var(--surface)]",
                    )}
                    style={{ background: heatBackground(lvl) }}
                  >
                    <span className={cx("block text-[13px] leading-snug", lvl > 0 && "font-medium")}>{name}</span>
                    <span className="mt-1 flex items-center justify-between font-mono text-[12px]">
                      <span>{tech.id}</span>
                      {n > 0 && <span className="font-sans text-[13px] font-semibold tabular-nums">×{fmtNumber(n)}</span>}
                    </span>
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}
