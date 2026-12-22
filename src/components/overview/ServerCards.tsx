// «Сервери»: картка на кожен хост зі станом простими словами (під атакою / розслідуємо / усе добре) і навантаженням CPU.
import { ProgressBar, StatusDot, TextLink, Widget, fmtPct, type Tone } from "@/components/kit";
import { setHostSelection } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { cpuLevel, fill, type HostPosture } from "@/lib/overviewCore";
import type { ServerRow } from "./model";

const POSTURE: Record<HostPosture, { tone: Tone; text: string; color: string }> = {
  attack: { tone: "bad", text: "Під атакою", color: "var(--danger)" },
  investigating: { tone: "warn", text: "Розслідуємо", color: "var(--warning)" },
  attention: { tone: "warn", text: "Потрібна увага", color: "var(--warning)" },
  ok: { tone: "ok", text: "Усе добре", color: "var(--success)" },
  offline: { tone: "bad", text: "Немає зв'язку", color: "var(--danger)" },
  connecting: { tone: "idle", text: "Підключення", color: "var(--muted-foreground)" },
  unknown: { tone: "idle", text: "Стан невідомий", color: "var(--muted-foreground)" },
};

const CPU_COLOR = { low: "var(--chart-good-soft)", mid: "var(--chart-suspicious)", high: "var(--chart-blocked)" } as const;
const MAX_CARDS = 12;

export default function ServerCards({ rows, go }: { rows: ServerRow[]; go: (p: string) => void }) {
  const { t } = useI18n();
  const shown = rows.slice(0, MAX_CARDS);
  const more = rows.length - shown.length;
  return (
    <Widget title="Сервери" caption="Стан кожного сервера: чи його атакують, чи він на зв'язку і яке навантаження процесора" more={{ label: "Керувати", to: "infra/hosts" }}>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {shown.map(({ host, posture }) => {
          const p = POSTURE[posture];
          // Стара цифра офлайн-хоста не показується: невідомо
          const cpu = host.status === "online" && typeof host.metrics?.cpu === "number" ? Math.round(host.metrics.cpu) : null;
          const lvl = cpuLevel(cpu);
          return (
            <li key={host.id}>
              <button
                type="button"
                aria-label={`${host.name}: ${t(p.text)}, CPU ${cpu == null ? t("невідомо") : fmtPct(cpu)}`}
                onClick={() => {
                  setHostSelection(host.id);
                  go("edr/endpoints");
                }}
                className="block w-full rounded-[10px] border border-[var(--hairline)] bg-[var(--surface)] p-3 text-left transition-colors hover:bg-[var(--surface-raised)]"
              >
                <span className="flex items-center gap-2">
                  <StatusDot tone={p.tone} />
                  <span className="truncate font-mono text-[13px] font-medium text-[var(--fg-display)]">{host.name}</span>
                </span>
                <span className="mt-1.5 block text-[13px] font-medium" style={{ color: p.color }}>
                  {t(p.text)}
                </span>
                <span className="mt-2 flex items-center justify-between text-[12.5px] text-muted-foreground">
                  <span>CPU</span>
                  <span className="tabular-nums">{cpu == null ? "—" : fmtPct(cpu)}</span>
                </span>
                <ProgressBar value={cpu} color={lvl ? CPU_COLOR[lvl] : undefined} className="mt-1" label={`CPU ${host.name}`} />
              </button>
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <div className="mt-3">
          <TextLink to="infra/hosts">{fill(t("ще серверів: {n}"), { n: more })}</TextLink>
        </div>
      )}
    </Widget>
  );
}
