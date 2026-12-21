// Огляд безпеки: за 5 секунд зрозуміло, чи все гаразд, що горить і куди натиснути.
// Усі числа рахуються з даних двигуна (src/components/overview/model.ts); невідоме показується як «—».
import { useEffect, useMemo, useState } from "react";
import { FileKey2, FlaskConical, Plus, Server, SlidersHorizontal } from "lucide-react";
import { useAppState } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { fmtWhen } from "@/lib/types";
import { useLive, usePeriod } from "@/lib/period";
import { publishEventRate } from "@/lib/shell";
import { HOUR, criticalOpen, fill, formatDuration, pluralForm } from "@/lib/overviewCore";
import { AlertStrip, Button, PageTitle, Widget } from "@/components/kit";
import { Modal } from "@/components/ui";
import MetricRow from "@/components/overview/MetricRow";
import EventsChart from "@/components/overview/EventsChart";
import LiveFeed from "@/components/overview/LiveFeed";
import { GeoList, IpList, TechniqueList } from "@/components/overview/TopLists";
import ServerCards from "@/components/overview/ServerCards";
import { buildModel } from "@/components/overview/model";
import { AUDIT_LIMIT, useOverviewData } from "@/components/overview/useOverviewData";
import type { Nav } from "@/nav";

const WIDGETS: [string, string][] = [
  ["kpis", "Ключові показники"],
  ["chart", "Події безпеки"],
  ["feed", "Події наживо"],
  ["geo", "Звідки атакують"],
  ["ips", "Найактивніші IP"],
  ["tech", "Що намагаються зламати"],
  ["servers", "Сервери"],
];

/** Перерисовує екран раз на `ms`, щоб «оновлено 2 хв тому» і «триває 14 хв» не застигали. */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

export default function Dashboard({ go }: { go: Nav }) {
  const { t, lang } = useI18n();
  const { settings, set } = useSettings();
  const { hosts: allHosts } = useAppState();
  const period = usePeriod();
  const live = useLive();
  const data = useOverviewData();
  const now = useNow(15_000);
  const [customize, setCustomize] = useState(false);
  const hidden = settings.hiddenWidgets ?? [];
  const show = (id: string) => !hidden.includes(id);

  const hosts = data.hosts;
  const hostIds = useMemo(() => new Set(hosts.map((h) => h.id)), [hosts]);
  // Інциденти не мають тегів середовища: якщо середовище фільтрує хости, лишаємо інциденти цих хостів (і ті, що без хоста)
  const incidents = useMemo(() => (data.env.filtered ? data.incidents.filter((i) => !i.hostId || hostIds.has(i.hostId)) : data.incidents), [data.env.filtered, data.incidents, hostIds]);

  const hostNameOf = useMemo(() => {
    const map = new Map(allHosts.map((h) => [h.id, h.name]));
    return (id: string) => map.get(id) ?? "";
  }, [allHosts]);

  const model = useMemo(
    () =>
      buildModel(
        {
          hosts,
          incidents,
          incidentsLoaded: data.incidentsLoaded,
          audit: data.audit,
          auditLimit: AUDIT_LIMIT,
          merged: data.merged,
          down: data.down,
          agents: data.agents,
          hostNameOf,
        },
        period.ms,
        // «зараз» береться в мить, коли змінилися дані, період або минуло 15 с
        Math.floor(now / 1000) * 1000,
      ),
    [hosts, incidents, data.incidentsLoaded, data.audit, data.merged, data.down, data.agents, hostNameOf, period.ms, now],
  );

  // Швидкість подій для підвалу меню: події за останню годину / 60, лише якщо всі три джерела відомі
  useEffect(() => {
    const last = model.bars[model.bars.length - 1];
    publishEventRate(last && last.normal != null && last.suspicious != null ? (last.normal + last.suspicious + last.incidents) / (HOUR / 60_000) : null);
  }, [model.bars]);
  useEffect(() => () => publishEventRate(null), []);

  const crit = useMemo(() => criticalOpen(incidents), [incidents]);
  const units = { d: t("д"), h: t("год"), m: t("хв") };
  const oldest = crit[0] ? formatDuration(now - crit[0].createdAt, units) : null;
  const sub = [
    period.label,
    data.updatedAt == null ? t("оновлюється…") : `${t("оновлено")} ${fmtWhen(data.updatedAt)}`,
    live ? null : t("автооновлення на паузі"),
  ]
    .filter(Boolean)
    .join(" · ");

  const critTitles = crit
    .slice(0, 2)
    .map((i) => {
      const h = hostNameOf(i.hostId);
      return h && !i.title.includes(h) ? `${i.title} (${h})` : i.title;
    })
    .join("; ");
  const critMore = crit.length > 2 ? ` +${crit.length - 2}` : "";
  const strip = [
    "{n} критичний інцидент чекає на рішення",
    "{n} критичні інциденти чекають на рішення",
    "{n} критичних інцидентів чекають на рішення",
  ][pluralForm(lang, crit.length)];

  if (allHosts.length === 0) {
    return (
      <>
        <PageTitle title="Огляд безпеки" subtitle="Підключи перший сервер, і тут з'явиться стан безпеки." />
        <div className="rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--surface)] px-6 py-14 text-center shadow-[var(--shadow-card)]">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-[var(--r-card)] bg-[var(--code-bg)] text-[var(--primary)]">
            <Server className="h-6 w-6" aria-hidden />
          </span>
          <h2 className="mt-4 text-[18px] font-semibold text-[var(--fg-display)]">{t("Почни з додавання хоста")}</h2>
          <p className="mx-auto mt-1.5 max-w-xl text-[13.5px] text-muted-foreground">{t("Підключи перший сервер — і тут зʼявляться метрики, ризик і статус безпеки. Або подивись продукт на демо-даних.")}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button variant="primary" icon={Plus} onClick={() => go("infra/hosts?new")}>
              {t("Додати хост")}
            </Button>
            <Button icon={FileKey2} onClick={() => go("infra/hosts?import")}>
              {t("Імпорт з ~/.ssh/config")}
            </Button>
            <Button icon={FlaskConical} onClick={() => set({ demo: true })}>
              {t("Спробувати демо")}
            </Button>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            ["01", "Підключи по SSH", "Хост, користувач і ключ — без встановлення агентів."],
            ["02", "Дивись наживо", "Метрики, процеси, зʼєднання й логи в реальному часі."],
            ["03", "Тримай під контролем", "Ризик, інциденти, комплаєнс і аптайм в одній панелі."],
          ].map(([n, ti, d]) => (
            <Widget key={n} title={ti} caption={d} right={<span className="font-mono text-[12px] text-muted-foreground">{n}</span>} />
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      <PageTitle
        title="Огляд безпеки"
        subtitle={sub}
        actions={
          <>
            <Button icon={SlidersHorizontal} onClick={() => setCustomize(true)} aria-label={t("Віджети огляду")} title={t("Віджети огляду")}>
              {t("Віджети")}
            </Button>
            <Button onClick={() => go("grc/reports")} title={t("Сторінка звітів: HTML-звіт, який можна зберегти як PDF через друк")}>
              {t("Звіт PDF")}
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => go("soar/incidents?new")}>
              {t("Новий інцидент")}
            </Button>
          </>
        }
      />

      {crit.length > 0 && (
        <AlertStrip
          title={fill(t(strip), { n: crit.length })}
          action={
            <Button variant="dark" size="lg" onClick={() => go("soar/incidents")}>
              {t("Розібрати")}
            </Button>
          }
        >
          {critTitles}
          {critMore}. {oldest && fill(t("Найдавніший триває {d}."), { d: oldest })}
        </AlertStrip>
      )}

      {show("kpis") && <MetricRow m={model} prevLabel={period.prevLabel} />}

      {(show("chart") || show("feed")) && (
        <div className={`mb-4 grid grid-cols-1 gap-4 ${show("chart") && show("feed") ? "xl:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]" : ""}`}>
          {show("chart") && <EventsChart m={model} onMore={() => go("siem/analytics")} />}
          {show("feed") && <LiveFeed items={model.feed} go={go} />}
        </div>
      )}

      {(show("geo") || show("ips") || show("tech")) && (
        <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {show("geo") && <GeoList m={model} hasData={data.merged != null} />}
          {show("ips") && <IpList m={model} hasData={data.merged != null} />}
          {show("tech") && <TechniqueList m={model} />}
        </div>
      )}

      {show("servers") && <ServerCards rows={model.servers.rows} go={go} />}

      {customize && (
        <Modal title={t("Віджети огляду")} onClose={() => setCustomize(false)}>
          <p className="mb-4 text-[14.5px] text-muted-foreground">{t("Обери, що показувати на огляді. Налаштування зберігається на цьому пристрої.")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {WIDGETS.map(([id, label]) => {
              const on = show(id);
              return (
                <button
                  key={id}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() => set({ hiddenWidgets: on ? [...hidden, id] : hidden.filter((x) => x !== id) })}
                  className={`flex min-h-[44px] items-center justify-between rounded-[var(--r-btn)] border px-4 py-3 text-left text-[14.5px] transition-colors ${on ? "border-[var(--primary)] bg-[var(--accent-subtle)]" : "border-[var(--hairline)]"}`}
                >
                  {t(label)}
                  <span aria-hidden className={`grid h-5 w-5 place-items-center rounded-md border text-[12px] leading-none ${on ? "border-[var(--primary)] bg-[var(--primary)] text-white" : "border-[var(--hairline-strong)]"}`}>{on ? "✓" : ""}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-5 flex justify-end">
            <Button onClick={() => set({ hiddenWidgets: [] })}>{t("Показати все")}</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
