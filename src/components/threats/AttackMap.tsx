// Карта джерел атак: крапковий світ (src/lib/worldDots.ts), одна кружка на країну, клік обирає країну.
// Кольори — лише токени діаграм. Розмір і колір кружка кодують частку від найбільшого джерела; легенда пояснює обидва.
import { useMemo } from "react";
import { WORLD, WORLD_ROWS } from "@/lib/worldDots";
import { useI18n } from "@/lib/i18n";
import { fmtNumber } from "@/components/kit";
import { mapBubbles, regionName, type AttackerIn, type MapBubble } from "@/lib/threatsUi";

const CELL = 6;
const W = WORLD.cols * CELL;
const H = WORLD.rows * CELL;

const LAND: [number, number][] = (() => {
  const pts: [number, number][] = [];
  WORLD_ROWS.forEach((hex, r) => {
    const bits = BigInt("0x" + hex).toString(2).padStart(WORLD.cols, "0");
    for (let c = 0; c < WORLD.cols; c++) if (bits[c] === "1") pts.push([c, r]);
  });
  return pts;
})();

const toX = (lon: number) => ((lon + 180) / 360) * W;
const toY = (lat: number) => ((WORLD.latTop - Math.max(-56, Math.min(84, lat))) / WORLD.latSpan) * H;

const LEVEL_FILL: Record<MapBubble["level"], string> = {
  1: "var(--chart-suspicious)",
  2: "var(--sev-high)",
  3: "var(--chart-blocked)",
};

export const LEGEND: { level: MapBubble["level"]; label: string }[] = [
  { level: 1, label: "менше 15% від найбільшого" },
  { level: 2, label: "15–50%" },
  { level: 3, label: "понад 50%" },
];

export function MapLegend() {
  const { t } = useI18n();
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground" aria-label={t("Умовні позначки карти")}>
      {LEGEND.map((l) => (
        <li key={l.level} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block rounded-full" style={{ width: 6 + l.level * 3, height: 6 + l.level * 3, background: LEVEL_FILL[l.level] }} />
          {t(l.label)}
        </li>
      ))}
    </ul>
  );
}

export default function AttackMap({ attackers, selected, onSelect }: { attackers: AttackerIn[]; selected: string | null; onSelect: (cc: string | null) => void }) {
  const { t, lang } = useI18n();
  const bubbles = useMemo(() => mapBubbles(attackers), [attackers]);
  const max = Math.max(1, ...bubbles.map((b) => b.count));
  return (
    <div className="overflow-hidden rounded-[var(--r-btn)] border border-[var(--hairline-soft)] bg-[var(--surface-raised)]">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="group" aria-label={t("Карта: звідки атакують")}>
        {LAND.map(([c, r]) => (
          <circle key={`${c}-${r}`} cx={c * CELL + CELL / 2} cy={r * CELL + CELL / 2} r={1.55} fill="var(--hairline-strong)" />
        ))}
        {bubbles.map((b) => {
          const r = 5 + Math.sqrt(b.count / max) * 15;
          const x = toX(b.lon);
          const y = toY(b.lat);
          const on = selected === b.cc;
          const name = regionName(b.cc, lang, b.country);
          const label = `${name}: ${fmtNumber(b.count)} ${t("спроб")}, ${b.ips} IP`;
          return (
            <g
              key={b.cc}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              aria-label={label}
              className="cursor-pointer outline-none focus-visible:[&>circle:last-of-type]:stroke-[var(--ring)]"
              onClick={() => onSelect(on ? null : b.cc)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(on ? null : b.cc);
                }
              }}
            >
              <title>{label}</title>
              <circle cx={x} cy={y} r={r * 1.8} fill={LEVEL_FILL[b.level]} opacity="0.12" />
              <circle cx={x} cy={y} r={r} fill={LEVEL_FILL[b.level]} opacity="0.35" />
              <circle cx={x} cy={y} r={Math.max(3.5, r * 0.45)} fill={LEVEL_FILL[b.level]} />
              {/* кільце вибору / фокусу (завжди остання circle у групі) */}
              <circle cx={x} cy={y} r={r + 3} fill="none" stroke={on ? "var(--fg-display)" : "transparent"} strokeWidth="2.5" />
              {(on || b.level === 3) && (
                <text x={x} y={y - r - 8} textAnchor="middle" fontSize="15" fontWeight="600" fill="var(--fg-display)" className="font-mono" style={{ paintOrder: "stroke", stroke: "var(--surface-raised)", strokeWidth: 4 }}>
                  {b.cc}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
