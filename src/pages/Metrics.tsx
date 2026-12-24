import { useEffect, useState } from "react";
import { Cpu, MemoryStick, HardDrive, ArrowDownToLine, ArrowUpFromLine, Cable } from "lucide-react";
import { api, useAppState , useHostSelection } from "@/lib/api";
import { useLive } from "@/lib/period";
import { useI18n } from "@/lib/i18n";
import { fmtBps, fmtGb, type HistoryRange, type MetricSample } from "@/lib/types";
import { PageHeader, Panel, GhostButton, Kpi, AreaChart, SectionHeader, EmptyState, StatusDot, Track } from "@/components/ui";

const RANGES: [HistoryRange, string][] = [["15m", "15 хв"], ["1h", "1 год"], ["6h", "6 год"], ["24h", "24 год"], ["7d", "7 днів"], ["30d", "30 днів"], ["90d", "90 днів"]];
const REFRESH_MS: Record<HistoryRange, number> = { "15m": 5000, "1h": 15000, "6h": 30000, "24h": 60000, "7d": 300000, "30d": 300000, "90d": 300000 };

// Невідоме значення показується прочерком, а не нулем
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 10) / 10}%`);
const rate = (v: number | null | undefined) => (v === null || v === undefined ? "—" : fmtBps(v));

export default function MetricsPage() {
  const { hosts } = useAppState();
  const { t } = useI18n();
  const [hostId, setHostId] = useHostSelection();
  const [hist, setHist] = useState<MetricSample[]>([]);
  const [range, setRange] = useState<HistoryRange>("15m");

  const active = hostId ?? hosts.find((h) => h.status === "online")?.id ?? hosts[0]?.id ?? null;
  const host = hosts.find((h) => h.id === active) ?? null;
  const m = host?.metrics ?? null;

  const live = useLive(); // «Наживо» вимкнено: дані завантажуються один раз, без автооновлення
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const load = () => api.history(active, range).then((r) => alive && setHist(r.history)).catch(() => {});
    setHist([]);
    load();
    const t = live ? setInterval(load, REFRESH_MS[range]) : undefined;
    return () => {
      alive = false;
      if (t) clearInterval(t);
    };
  }, [active, range, live]);

  if (hosts.length === 0) {
    return (
      <>
        <PageHeader eyebrow={t("Ресурси")} title={t("Метрики")} lede={t("Історія CPU, памʼяті, диска й мережі.")} />
        <EmptyState icon={Cpu} title={t("Немає хостів")} hint={t("Додай сервер, щоб бачити графіки ресурсів.")} />
      </>
    );
  }

  // Невідомі значення (null) пропускаються, а не малюються нулем
  const series = (k: "cpu" | "memPct" | "diskPct" | "rx" | "tx" | "conn") => {
    const known = hist.filter((x) => x[k] !== null);
    const peak = known.map((x) => x[`${k}Max`]);
    return { data: known.map((x) => x[k] as number), peak: peak.every((v) => typeof v === "number") ? (peak as number[]) : undefined };
  };
  const span = hist.length > 1 ? `${new Date(hist[0].at).toLocaleString()} – ${new Date(hist[hist.length - 1].at).toLocaleString()}` : "";

  return (
    <>
      <PageHeader
        eyebrow={t("Ресурси · Наживо")}
        title={t("Метрики")}
        lede={t("Навантаження хоста від останніх хвилин до трьох місяців. Тонка лінія показує найвище значення в інтервалі, щоб короткий пік не загубився в середньому.")}
        action={
          <select aria-label={t("Хост")} value={active ?? ""} onChange={(e) => setHostId(e.target.value)} className="mono rounded-md border border-[var(--hairline)] bg-transparent px-3 py-2 text-[13px] outline-none focus:border-[var(--hairline-strong)]">
            {hosts.map((h) => <option key={h.id} value={h.id} className="bg-[var(--surface)]">{h.name}</option>)}
          </select>
        }
      />

      {host && host.status !== "online" && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--warning)]/40 px-4 py-2.5 text-[12.5px] text-[var(--warning)] font-medium">
          <StatusDot status={host.status} /> {t("Хост не онлайн — дані можуть бути недоступні")}
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-[var(--gap)] md:grid-cols-3 2xl:grid-cols-6">
        <Kpi label="CPU" value={pct(m?.cpu)} icon={Cpu} tone={(m?.cpu ?? 0) >= 85 ? "warning" : "neutral"} />
        <Kpi label={t("Памʼять")} value={pct(m?.memPct)} icon={MemoryStick} tone={(m?.memPct ?? 0) >= 85 ? "warning" : "neutral"} />
        <Kpi label={t("Диск")} value={pct(m?.diskPct)} icon={HardDrive} tone={(m?.diskPct ?? 0) >= 85 ? "warning" : "neutral"} />
        <Kpi label={t("Вхідний")} value={rate(m?.netRxBps)} icon={ArrowDownToLine} tone="info" />
        <Kpi label={t("Вихідний")} value={rate(m?.netTxBps)} icon={ArrowUpFromLine} tone="ok" />
        <Kpi label={t("Зʼєднання")} value={m?.connections ?? "—"} icon={Cable} tone="neutral" />
      </div>

      {m?.disks && m.disks.length > 0 && (
        <Panel className="mb-6">
          <SectionHeader icon={HardDrive} title={t("Диски")} sub={[m.osName, m.inodePct !== null && m.inodePct !== undefined ? `inode ${m.inodePct}%` : "", m.swapTotalMb ? `swap ${Math.round(((m.swapUsedMb ?? 0) / m.swapTotalMb) * 100)}%` : ""].filter(Boolean).join(" · ")} />
          <div className="grid gap-x-8 gap-y-4 md:grid-cols-2 xl:grid-cols-3">
            {m.disks.map((d) => (
              <div key={d.mount}>
                <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13.5px]">
                  <span className="mono truncate" title={d.fs}>{d.mount}</span>
                  <span className="num shrink-0 text-muted-foreground">{fmtGb(d.usedKb)} / {fmtGb(d.totalKb)} · {d.pct}%</span>
                </div>
                <Track value={d.pct} tone={d.pct >= 90 ? "critical" : d.pct >= 80 ? "warning" : "ok"} />
              </div>
            ))}
          </div>
        </Panel>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label={t("Період")}>
        {RANGES.map(([r, label]) => (
          <GhostButton key={r} active={range === r} onClick={() => setRange(r)}>{t(label)}</GhostButton>
        ))}
        <span className="num ml-auto text-[12.5px] text-muted-foreground">{span}</span>
      </div>

      {hist.length < 2 ? (
        <Panel><div className="py-16 text-center text-[14.5px] text-muted-foreground">{t("Збираю історію… графіки зʼявляться за кілька циклів опитування.")}</div></Panel>
      ) : (
        <div className="grid grid-cols-1 gap-[var(--gap)] xl:grid-cols-2">
          <ChartCard icon={Cpu} title="CPU %" {...series("cpu")} color="var(--primary)" unit="%" />
          <ChartCard icon={MemoryStick} title={t("Памʼять %")} {...series("memPct")} color="var(--interactive)" unit="%" />
          <ChartCard icon={HardDrive} title={t("Диск %")} {...series("diskPct")} color="var(--warning)" unit="%" />
          <ChartCard icon={Cable} title={t("Зʼєднання")} {...series("conn")} color="var(--muted-foreground)" />
          <ChartCard icon={ArrowDownToLine} title={t("Вхідний трафік")} {...series("rx")} color="var(--interactive)" fmt={fmtBps} />
          <ChartCard icon={ArrowUpFromLine} title={t("Вихідний трафік")} {...series("tx")} color="var(--success)" fmt={fmtBps} />
        </div>
      )}
    </>
  );
}

function ChartCard({ icon, title, data, peak, color, unit, fmt }: { icon: typeof Cpu; title: string; data: number[]; peak?: number[]; color: string; unit?: string; fmt?: (v: number) => string }) {
  return (
    <Panel>
      <SectionHeader icon={icon} title={title} />
      <AreaChart data={data} peak={peak} label={title} color={color} unit={unit} fmt={fmt} height={90} />
    </Panel>
  );
}
