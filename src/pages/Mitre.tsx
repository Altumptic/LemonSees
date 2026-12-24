// «Матриця атак» (MITRE ATT&CK): інциденти зіставлені з техніками за ключовими словами (src/lib/analytics.ts).
// Клітинка — техніка, число — кількість інцидентів. Клік відкриває картку: які сервери, які IP з опису, які інциденти.
import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { api, useAppState } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useLivePoll } from "@/lib/period";
import { fmtWhen, type Incident } from "@/lib/types";
import { mitreCoverage, techniqueOf } from "@/lib/analytics";
import { go } from "@/nav";
import {
  BarRow,
  EntityTag,
  PageTitle,
  Segmented,
  SeverityTag,
  StatTile,
  StatusLabel,
  TextLink,
  Unknown,
  Widget,
  fmtNumber,
  type Tone,
} from "@/components/kit";
import MitreMatrix, { HeatLegend } from "@/components/threats/MitreMatrix";
import { extractIps, plainTactic, plainTech, pluralIdxFor } from "@/lib/threatsUi";

const DAY = 86_400_000;
const WINDOWS = [
  { id: "7d", label: "7 днів", ms: 7 * DAY },
  { id: "30d", label: "30 днів", ms: 30 * DAY },
  { id: "all", label: "Увесь час", ms: 0 },
];

const STATUS_TEXT: Record<Incident["status"], string> = { open: "Відкрито", investigating: "Розбираємо", mitigated: "Стримано", closed: "Закрито" };
const STATUS_TONE: Record<Incident["status"], Tone> = { open: "bad", investigating: "warn", mitigated: "info", closed: "ok" };

export default function MitrePage() {
  const { hosts } = useAppState();
  const { t, lang } = useI18n();
  const [incidents, setIncidents] = useState<Incident[] | null>(null);
  const [win, setWin] = useState("30d");
  const [focus, setFocus] = useState<string | null>(null);

  const [failed, setFailed] = useState(false);
  // Помилка запиту — це «невідомо», а не порожній список: попередні дані лишаються, а без них показуємо помилку
  useLivePoll(() => void api.listIncidents().then((l) => (setIncidents(l), setFailed(false))).catch(() => setFailed(true)), 30_000, [hosts.length]);

  const wdef = WINDOWS.find((w) => w.id === win) ?? WINDOWS[1];
  const scoped = useMemo(() => {
    const all = incidents ?? [];
    return wdef.ms ? all.filter((i) => i.createdAt >= Date.now() - wdef.ms) : all;
  }, [incidents, wdef.ms]);

  const cov = useMemo(() => mitreCoverage(scoped), [scoped]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const tac of cov.tactics) for (const x of tac.techniques) c[x.t.id] = x.count;
    return c;
  }, [cov]);
  const activeTactics = cov.tactics.filter((x) => x.count > 0);
  const techniqueList = cov.tactics.flatMap((x) => x.techniques.map((y) => ({ ...y, tactic: x.id, tacticName: x.name }))).sort((a, b) => b.count - a.count);
  const topTactic = [...activeTactics].sort((a, b) => b.count - a.count)[0];
  const maxTactic = Math.max(1, ...activeTactics.map((a) => a.count));

  const hostName = (id: string) => hosts.find((h) => h.id === id)?.name ?? id ?? "—";
  const related = useMemo(() => (focus ? scoped.filter((i) => techniqueOf(i)?.id === focus).sort((a, b) => b.createdAt - a.createdAt) : []), [focus, scoped]);
  const focusTech = cov.catalog.find((x) => x.id === focus);
  const focusHosts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of related) m.set(hostName(i.hostId), (m.get(hostName(i.hostId)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [related, hosts]);
  const focusIps = useMemo(() => {
    const ips: string[] = [];
    for (const i of related) for (const ip of extractIps(`${i.title}\n${i.detail}\n${i.timeline.map((x) => x.text).join("\n")}`)) if (!ips.includes(ip)) ips.push(ip);
    return ips.slice(0, 12);
  }, [related]);
  const timelineEvents = related.reduce((s, i) => s + i.timeline.length, 0);

  const pick = (id: string | null) => setFocus(id);

  const nInc = (n: number) => t(["інцидент", "інциденти", "інцидентів"][pluralIdxFor(lang, n)]);

  const loaded = incidents != null;
  const subtitle = !loaded
    ? failed
      ? t("Не вдалося отримати інциденти від двигуна.")
      : t("Завантажую інциденти…")
    : scoped.length === 0
      ? t("За цей час інцидентів немає")
      : `${fmtNumber(cov.mapped)} ${t("з")} ${fmtNumber(scoped.length)} ${nInc(scoped.length)} ${t("зіставлено з техніками")} · ${t("тактик у грі")}: ${activeTactics.length} ${t("з")} ${cov.tactics.length}`;

  return (
    <>
      <PageTitle
        title="Матриця атак"
        subtitle={<>{subtitle} <span className="font-mono text-[12.5px]">MITRE ATT&amp;CK</span></>}
        actions={<Segmented ariaLabel="Інциденти за період" items={WINDOWS.map((w) => ({ id: w.id, label: w.label }))} value={win} onChange={(v) => { setWin(v); setFocus(null); }} />}
      />

      {!loaded ? (
        failed ? (
          <Widget title="Не вдалося отримати інциденти від двигуна."><div className="h-2" /></Widget>
        ) : (
          <Widget title="Збираю інциденти"><div className="h-32" aria-busy="true" /></Widget>
        )
      ) : scoped.length === 0 ? (
        <Widget title="Немає інцидентів для зіставлення" caption="Щойно зʼявляться інциденти, матриця заповниться автоматично. Спробуйте довший період.">
          <div className="h-2" />
        </Widget>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-[var(--gap)] sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              label="Зіставлено інцидентів"
              value={`${fmtNumber(cov.mapped)} / ${fmtNumber(scoped.length)}`}
              caption={cov.mapped < scoped.length ? "решта не підпала під жодну відому техніку" : "усі підпали під відомі техніки"}
            />
            <StatTile label="Тактик у грі" value={`${activeTactics.length} / ${cov.tactics.length}`} caption="на скількох етапах атаки є активність" />
            <StatTile label="Технік" value={fmtNumber(techniqueList.length)} caption={`${t("відомих системі")}: ${cov.catalog.length}`} />
            <StatTile
              label="Найчастіший етап"
              value={topTactic ? <span className="text-[22px]">{t(plainTactic(topTactic.id, topTactic.name))}</span> : <Unknown />}
              caption={topTactic ? `${topTactic.id} · ${fmtNumber(topTactic.count)} ${nInc(topTactic.count)}` : undefined}
            />
          </div>

          <Widget
            title="Матриця технік"
            caption="Стовпці — етапи атаки, клітинки — способи. Темніша клітинка — більше інцидентів. Натисніть техніку, щоб побачити подробиці."
            right={<HeatLegend />}
          >
            <MitreMatrix tactics={cov.tactics.map((x) => ({ id: x.id, name: x.name, count: x.count }))} catalog={cov.catalog} counts={counts} selected={focus} onSelect={pick} />
          </Widget>

          <div className="grid grid-cols-1 gap-[var(--gap)] xl:grid-cols-3">
            <Widget
              title={focusTech ? t(plainTech(focusTech.id, focusTech.name)) : "Подробиці техніки"}
              caption={focusTech ? undefined : "Оберіть техніку в матриці, щоб побачити сервери, адреси й інциденти."}
              right={focusTech ? <span className="font-mono text-[12.5px] text-muted-foreground">{focusTech.id}</span> : undefined}
            >
              {focusTech ? (
                <div className="space-y-4">
                  <div className="text-[13px] text-muted-foreground">
                    {t(plainTactic(focusTech.tactic, ""))} · <span className="font-mono">{focusTech.tactic}</span> · {focusTech.name}
                  </div>
                  <p className="text-[13.5px]">
                    {fmtNumber(related.length)} {nInc(related.length)}
                    {timelineEvents > 0 && <>, {t("записів у таймлайнах")}: {fmtNumber(timelineEvents)}</>}
                  </p>
                  <div>
                    <div className="mb-1 text-[13px] text-muted-foreground">{t("Сервери")}</div>
                    {focusHosts.length === 0 ? <Unknown /> : <div className="flex flex-wrap gap-1.5">{focusHosts.map(([n, c]) => <EntityTag key={n} kind="host">{n} · {c}</EntityTag>)}</div>}
                  </div>
                  <div>
                    <div className="mb-1 text-[13px] text-muted-foreground">{t("Адреси з опису інцидентів")}</div>
                    {focusIps.length === 0 ? (
                      <span className="text-[13px] text-muted-foreground">{t("В описах адрес немає")}</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">{focusIps.map((ip) => <EntityTag key={ip} kind="ip" onClick={() => go(`cti/investigate?ip=${encodeURIComponent(ip)}`)}>{ip}</EntityTag>)}</div>
                    )}
                  </div>
                  <ul className="divide-y divide-[var(--hairline-soft)]">
                    {related.slice(0, 6).map((i) => (
                      <li key={i.id} className="py-2">
                        <div className="text-[13.5px] font-medium text-[var(--fg-display)]">{i.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted-foreground">
                          <SeverityTag level={i.severity} />
                          <StatusLabel tone={STATUS_TONE[i.status]}>{STATUS_TEXT[i.status]}</StatusLabel>
                          <span className="font-mono">{hostName(i.hostId)}</span>
                          <span>{fmtWhen(i.createdAt)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center gap-x-5">
                    <TextLink onClick={() => go("soar/incidents")}>{t("Відкрити інциденти")}</TextLink>
                    <a
                      href={`https://attack.mitre.org/techniques/${focusTech.id}/`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1.5 text-[13px] font-medium text-[var(--link)] underline-offset-4 hover:underline"
                    >
                      {t("Опис техніки на attack.mitre.org")} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </a>
                  </div>
                </div>
              ) : null}
            </Widget>

            <Widget title="Найчастіші техніки" caption="Що найчастіше трапляється серед інцидентів">
              {techniqueList.length === 0 ? (
                <Unknown />
              ) : (
                <ul>
                  {techniqueList.slice(0, 8).map((x) => (
                    <li key={x.t.id}>
                      <button type="button" aria-pressed={focus === x.t.id} onClick={() => pick(x.t.id)} className={`block w-full rounded-[var(--r-mid)] px-2 text-left hover:bg-[var(--hover)] ${focus === x.t.id ? "bg-[var(--row-selected)]" : ""}`}>
                        <BarRow label={plainTech(x.t.id, x.t.name)} prefix={x.t.id} value={x.count} max={techniqueList[0].count} color="var(--chart-suspicious)" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Widget>

            <Widget title="Профіль за етапами атаки" caption="На яких етапах атаки зосереджена активність">
              {activeTactics.length === 0 ? (
                <Unknown />
              ) : (
                <ul>
                  {[...activeTactics].sort((a, b) => b.count - a.count).map((x) => (
                    <li key={x.id}>
                      <BarRow label={plainTactic(x.id, x.name)} prefix={x.id} value={x.count} max={maxTactic} color="var(--chart-suspicious)" />
                    </li>
                  ))}
                </ul>
              )}
            </Widget>
          </div>
        </div>
      )}
    </>
  );
}
