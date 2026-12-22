// П'ять показників угорі «Огляду»: число, зміна проти попереднього періоду, міні-графік і пояснення людською мовою.
import type { ReactNode } from "react";
import { Delta, MiniBars, StatTile, Unknown, fmtCompact, fmtNumber } from "@/components/kit";
import { useI18n } from "@/lib/i18n";
import { fill, minutesDisplay } from "@/lib/overviewCore";
import type { Model } from "./model";

const GOOD = "var(--chart-good-soft)";

export default function MetricRow({ m, prevLabel }: { m: Model; prevLabel: string }) {
  const { t } = useI18n();
  const ev = m.events;
  const at = m.attempts;
  const inc = m.incidents;
  const rc = m.reaction;
  const sv = m.servers;

  /* Подій */
  const evNote = ev.value == null ? t("Журнал входів недоступний") : ev.delta == null ? t("попереднього періоду для порівняння немає") : Math.abs(ev.delta) <= 25 ? t("на рівні попереднього періоду") : ev.delta > 0 ? t("більше, ніж у попередньому періоді") : t("менше, ніж у попередньому періоді");

  /* Спроб зламу */
  const windowNote = at.partial ? t("лише за останні 48 год: стільки зберігає журнал входів") : at.rounded ? t("за останню годину (точніше немає)") : null;
  const geoNote = at.ips == null ? null : at.countries == null ? fill(t("IP: {ips}, країни невідомі"), { ips: fmtNumber(at.ips) }) : fill(t("IP: {ips} · країн: {n}"), { ips: fmtNumber(at.ips), n: fmtNumber(at.countries) });
  const hostsNote = at.hostsKnown < at.hostsTotal ? fill(t("дані з {a} із {b} серверів"), { a: at.hostsKnown, b: at.hostsTotal }) : null;

  /* Час реакції */
  const disp = minutesDisplay(rc.minutes);
  const unitLabel = (u: "min" | "h") => (u === "min" ? t("хв") : t("год"));
  const rcDelta = rc.delta == null || !disp ? null : disp.unit === "min" ? rc.delta : rc.delta / 60;
  const target = fill(t("ціль: до {n} год"), { n: rc.targetMin / 60 });

  /* Відкриті інциденти */
  const bs = inc.bySeverity;
  const incNote = inc.open == null ? null : bs.critical + bs.high === 0 ? t("критичних і високих немає") : fill(t("критичні: {c} · високі: {h}"), { c: bs.critical, h: bs.high });

  /* Сервери */
  const agentsNote = sv.agents && sv.agents.count > 0 ? fill(t("агентів: {n} · v{v}"), { n: sv.agents.count, v: sv.agents.version }) : t("по SSH, без агентів");

  const last24 = at.series.slice(-24);
  const peakRel = at.peakIndex == null ? -1 : at.peakIndex - (at.series.length - last24.length);

  const dTitle = (node: ReactNode) => <span title={prevLabel}>{node}</span>;

  return (
    <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <StatTile
        to="siem/events"
        label="Подій"
        value={fmtCompact(ev.value)}
        delta={dTitle(<Delta value={ev.delta} good="none" />)}
        chart={<MiniBars data={ev.series} color="var(--chart-normal)" height={28} />}
        caption={<>{ev.partial ? `${t("неповні дані")} · ` : ""}{evNote}</>}
      />
      <StatTile
        to="cti/threats"
        label="Спроб зламу"
        value={fmtNumber(at.value)}
        delta={dTitle(<Delta value={at.delta} good="down" />)}
        chart={<MiniBars data={last24} color={(_, i) => (i === peakRel ? "var(--chart-blocked)" : "var(--chart-suspicious)")} height={28} />}
        caption={
          at.value == null ? (
            t("журнал входів недоступний")
          ) : (
            <>
              {windowNote && <span className="block">{windowNote}</span>}
              {geoNote && <span className="block">{geoNote}</span>}
              {hostsNote && <span className="block">{hostsNote}</span>}
            </>
          )
        }
      />
      <StatTile
        to="soar/incidents"
        label="Відкриті інциденти"
        value={inc.open == null ? <Unknown /> : fmtNumber(inc.open)}
        delta={dTitle(<Delta value={inc.delta} unit="" good="down" />)}
        chart={<MiniBars data={inc.series} color="var(--chart-suspicious)" height={28} />}
        caption={incNote ?? <Unknown />}
      />
      <StatTile
        to="soar/incidents"
        label="Час реакції"
        value={disp ? fmtNumber(disp.num, disp.unit === "h" ? 1 : 0) : <Unknown />}
        unit={disp ? unitLabel(disp.unit) : undefined}
        delta={dTitle(<Delta value={rcDelta} unit={` ${disp ? unitLabel(disp.unit) : ""}`} good="down" digits={disp?.unit === "h" ? 1 : 0} />)}
        chart={<MiniBars data={rc.series} color={(v) => (v <= rc.targetMin ? GOOD : "var(--chart-suspicious)")} height={28} />}
        caption={rc.n === 0 ? t("реакцій за період ще не було") : target}
      />
      <StatTile
        to="edr/endpoints"
        label="Сервери на зв'язку"
        value={sv.total ? `${sv.online} / ${sv.total}` : <Unknown />}
        delta={sv.pct == null ? undefined : <Delta value={sv.pct} text={`${sv.pct}%`} tone={sv.pct === 100 ? "good" : "bad"} />}
        chart={<MiniBars data={sv.rows.map(() => 1)} color={sv.rows.map((r) => (r.host.status === "online" ? "var(--chart-good-soft)" : r.host.status === "connecting" ? "var(--chart-suspicious)" : "var(--chart-blocked)"))} height={28} gap={3} />}
        caption={agentsNote}
      />
    </div>
  );
}
