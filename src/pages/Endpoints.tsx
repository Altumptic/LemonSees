// «Сервери й агенти» (#/edr/endpoints): усі сервери одним поглядом — що горить, що розслідуємо, де немає звʼязку.
// Дані: живий стан хостів із двигуна (useAppState), відкриті інциденти (useOpenIncidents), необовʼязкові агенти (api.agents).
// Стан сервера рахує спільна функція hostStatus (та сама, що й на «Огляді»).
import { useMemo, useState } from "react";
import { FileKey2, Plus, Server } from "lucide-react";
import { useAppState, useHostSelection } from "@/lib/api";
import { pluralIdxFor } from "@/lib/threatsUi";
import { useI18n } from "@/lib/i18n";
import { go } from "@/nav";
import { useEnvironment, useOpenIncidents } from "@/lib/shell";
import { statusMap } from "@/lib/hostStatus.js";
import { AlertStrip, Button, CountTabs, FilterSelect, MiniBars, PageTitle, StatTile, TextLink, Unknown, Widget, fmtNumber } from "@/components/kit";
import ServerTable, { type ServerRow } from "@/components/servers/ServerTable";
import ServerDetail from "@/components/servers/ServerDetail";
import { useHostDialogs } from "@/components/servers/HostDialogs";
import { useAgents } from "@/components/servers/useAgents";
import { agentIndex, agentLive, agentsSummary, countByFilter, filterMatches, osFamily, searchMatches, sortByUrgency, subtitleParts, type ServerFilter } from "@/components/servers/logic.js";

/** Плитки показників: вміст зверху незалежно від того, кнопка це чи блок (кнопка інакше центрує вміст). */
const TILE = "flex flex-col justify-start";

const TONE_FILL: Record<string, string> = { bad: "var(--chart-blocked)", warn: "var(--chart-suspicious)", ok: "var(--chart-good-soft)", idle: "var(--chart-normal)" };

const OS_OPTIONS = [
  { id: "all", label: "усі" },
  { id: "linux", label: "Linux" },
  { id: "windows", label: "Windows" },
  { id: "macos", label: "macOS" },
  { id: "bsd", label: "BSD" },
];

export default function EndpointsPage() {
  const { t, lang } = useI18n();
  const { connected, hosts: allHosts } = useAppState();
  const env = useEnvironment();
  const hosts = env.hosts;
  const inc = useOpenIncidents();
  const incidents = inc.loaded ? inc.all : null;
  const { agents } = useAgents();
  const dlg = useHostDialogs(allHosts);
  const [hostSel, setHostSel] = useHostSelection();

  const [filter, setFilter] = useState<ServerFilter>("all");
  const [os, setOs] = useState("all");
  const [collect, setCollect] = useState("all");
  const [tag, setTag] = useState("all");
  const [q, setQ] = useState("");

  const statuses = useMemo(() => statusMap(hosts, incidents), [hosts, incidents]);
  const idx = useMemo(() => agentIndex(agents), [agents]);
  const ordered = useMemo(() => sortByUrgency(hosts, statuses), [hosts, statuses]);
  const rowsAll: ServerRow[] = useMemo(
    () => ordered.map((host) => ({ host, status: statuses.get(host.id)!, agent: idx?.get(host.id) ?? null, agentsKnown: idx != null })),
    [ordered, statuses, idx],
  );

  const counts = countByFilter(rowsAll.map((r) => r.status.id));
  const tags = useMemo(() => [...new Set(hosts.flatMap((h) => h.tags ?? []))].sort((a, b) => a.localeCompare(b)), [hosts]);

  const rows = rowsAll.filter(
    (r) =>
      filterMatches(filter, r.status.id) &&
      (os === "all" || osFamily(r.host) === os) &&
      (collect === "all" || (collect === "agent" ? !!r.agent : !r.agent)) &&
      (tag === "all" || (r.host.tags ?? []).includes(tag)) &&
      searchMatches(r.host, q),
  );
  const selected = rows.find((r) => r.host.id === hostSel) ?? rows[0] ?? null;
  const filtersActive = filter !== "all" || os !== "all" || collect !== "all" || tag !== "all" || q.trim() !== "";
  const reset = () => {
    setFilter("all");
    setOs("all");
    setCollect("all");
    setTag("all");
    setQ("");
  };

  /* ---------- висновок угорі ---------- */
  const forms = [t("сервер"), t("сервери"), t("серверів")];
  const sp = subtitleParts(rowsAll.map((r) => r.status.id));
  const subtitle = (() => {
    const parts = [`${sp.total} ${forms[pluralIdxFor(lang, sp.total)]}`];
    if (sp.attack) parts.push(`${sp.attack} ${t("під атакою")}`);
    if (sp.investigating) parts.push(`${sp.investigating} ${t("розслідуємо")}`);
    if (sp.offline) parts.push(`${sp.offline} ${t("без звʼязку")}`);
    if (!sp.attack && !sp.investigating && !sp.offline) parts.push(sp.unknown ? t("стан інцидентів уточнюємо") : t("усе добре"));
    parts.push(t("агенти не потрібні"));
    return parts.join(" · ");
  })();

  const attacked = rowsAll.filter((r) => r.status.id === "attack");
  const openTotal = incidents ? rowsAll.reduce((a, r) => a + r.status.open, 0) : null;
  const online = hosts.filter((h) => h.status === "online").length;
  const offlineNames = hosts.filter((h) => h.status === "offline" || h.status === "error").map((h) => h.name);
  const topOpen = [...rowsAll].sort((a, b) => b.status.open - a.status.open)[0];
  const summary = agentsSummary(agents, hosts.length);

  if (hosts.length === 0) {
    return (
      <>
        <PageTitle title="Сервери й агенти" subtitle="Поки що немає жодного сервера" actions={<Button variant="primary" icon={Plus} onClick={dlg.add}>{t("Додати сервер")}</Button>} />
        <div className="rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--surface)] px-6 py-14 text-center shadow-[var(--shadow-card)]">
          <Server className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
          <h2 className="serif mt-3 text-[20px] text-[var(--fg-display)]">{t("Немає серверів")}</h2>
          <p className="mx-auto mt-1.5 max-w-lg text-[14px] text-muted-foreground">{t("Додай сервер за адресою й SSH-ключем: агент на ньому не потрібен, метрики зʼявляться за кілька секунд. Дані лишаються тільки на цьому ПК.")}</p>
          <div className="mt-4 flex justify-center">
            <Button icon={FileKey2} onClick={dlg.importSsh}>{t("Імпорт з ~/.ssh/config")}</Button>
          </div>
          {!connected && <p className="mt-3 text-[12.5px] text-muted-foreground">{t("Двигун Glinko зараз недоступний.")}</p>}
        </div>
        {dlg.dialogs}
      </>
    );
  }

  return (
    <>
      <PageTitle
        title="Сервери й агенти"
        subtitle={subtitle}
        actions={
          <>
            <Button icon={FileKey2} onClick={dlg.importSsh}>{t("Імпорт з ~/.ssh/config")}</Button>
            <Button variant="primary" icon={Plus} onClick={dlg.add}>{t("Додати сервер")}</Button>
          </>
        }
      />

      {attacked.length > 0 && (
        <AlertStrip
          title={`${attacked.length} ${forms[pluralIdxFor(lang, attacked.length)]} ${t("під атакою")}`}
          action={<Button variant="dark" onClick={() => go("soar/incidents")}>{t("Розібрати")}</Button>}
        >
          <span className="font-mono">{attacked.map((r) => r.host.name).join(", ")}</span> · {t("Серйозні інциденти ще не взяті в роботу")}: {fmtNumber(attacked.reduce((a, r) => a + r.status.serious, 0))}.
        </AlertStrip>
      )}
      {attacked.length === 0 && offlineNames.length > 0 && (
        <AlertStrip tone="warning" title={`${offlineNames.length} ${forms[pluralIdxFor(lang, offlineNames.length)]} ${t("без звʼязку")}`} action={<Button variant="dark" onClick={() => setFilter("offline")}>{t("Показати")}</Button>}>
          <span className="font-mono">{offlineNames.join(", ")}</span> · {t("Поки звʼязку немає, ми не бачимо, що там відбувається.")}
        </AlertStrip>
      )}

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          className={TILE}
          label="Сервери на звʼязку"
          value={`${online} / ${hosts.length}`}
          chart={<MiniBars data={hosts.map(() => 1)} height={22} color={(_v, i) => (hosts[i].status === "online" ? "var(--chart-good-soft)" : hosts[i].status === "connecting" ? "var(--chart-normal)" : "var(--chart-blocked)")} label={t("Звʼязок із кожним сервером")} />}
          caption={online === hosts.length ? t("усі відповідають") : offlineNames.length ? `${t("немає звʼязку")}: ${offlineNames.slice(0, 2).join(", ")}${offlineNames.length > 2 ? "…" : ""}` : t("частина серверів ще підключається")}
        />
        <StatTile
          className={TILE}
          label="Потребують уваги"
          value={incidents ? fmtNumber(sp.attack + sp.investigating) : <Unknown />}
          unit={incidents ? `${t("з")} ${hosts.length}` : undefined}
          chart={<MiniBars data={rowsAll.map(() => 1)} height={22} color={(_v, i) => TONE_FILL[rowsAll[i].status.tone]} label={t("Стан кожного сервера")} />}
          caption={incidents ? `${t("Під атакою")} ${sp.attack} · ${t("Розслідуємо")} ${sp.investigating}` : t("Список інцидентів ще завантажується.")}
          onClick={() => setFilter(sp.attack ? "attack" : "investigating")}
        />
        <StatTile
          className={TILE}
          label="Відкриті інциденти"
          value={openTotal == null ? <Unknown /> : fmtNumber(openTotal)}
          chart={incidents ? <MiniBars data={rowsAll.map((r) => r.status.open)} height={22} color="var(--chart-suspicious)" label={t("Відкриті інциденти по серверах")} /> : undefined}
          caption={openTotal ? `${t("найбільше")}: ${topOpen.host.name} (${topOpen.status.open})` : incidents ? t("на серверах усе спокійно") : undefined}
          to="soar/incidents"
        />
        <StatTile
          className={TILE}
          label="Агенти"
          value={summary ? `${summary.installed} / ${summary.total}` : <Unknown />}
          chart={idx ? <MiniBars data={hosts.map(() => 1)} height={22} color={(_v, i) => { const a = idx.get(hosts[i].id); return !a ? "var(--chart-normal)" : agentLive(a) ? "var(--chart-good-soft)" : "var(--chart-suspicious)"; }} label={t("Агенти по серверах")} /> : undefined}
          caption={summary ? (summary.installed === 0 ? t("усі сервери збираються по SSH, агент не потрібен") : `${t("на зв'язку")}: ${summary.live} · ${t("решта збирається по SSH")}`) : t("Список агентів недоступний.")}
          to="edr/agents"
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Widget title="Усі сервери" caption="Стан, навантаження й останні дані кожного сервера" more={{ label: "Керувати", to: "infra/hosts" }} flush>
          <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
            <CountTabs
              ariaLabel="Стан серверів"
              active={filter}
              onChange={(id) => setFilter(id as ServerFilter)}
              items={[
                { id: "all", label: "Усі", count: counts.all },
                { id: "attack", label: "Під атакою", count: incidents ? counts.attack : null },
                { id: "investigating", label: "Розслідуємо", count: incidents ? counts.investigating : null },
                { id: "ok", label: "Усе добре", count: incidents ? counts.ok : null },
                { id: "offline", label: "Не на звʼязку", count: counts.offline },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label={t("Знайти сервер")}
              placeholder={t("Знайти: назва, IP, тег")}
              className="h-9 w-[210px] rounded-[var(--r-btn)] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[13.5px] outline-none placeholder:text-muted-foreground focus:border-[var(--primary)]"
            />
            <FilterSelect label="ОС" value={os} onChange={setOs} options={OS_OPTIONS} />
            <FilterSelect
              label="Збір даних"
              value={collect}
              onChange={setCollect}
              options={[
                { id: "all", label: "усі" },
                { id: "ssh", label: "SSH без агента" },
                { id: "agent", label: "З агентом" },
              ]}
            />
            {tags.length > 0 && <FilterSelect label="Тег" value={tag} onChange={setTag} options={[{ id: "all", label: "усі" }, ...tags.map((x) => ({ id: x, label: x }))]} />}
            {filtersActive && <TextLink onClick={reset}>{t("Скинути фільтри")}</TextLink>}
          </div>
          <ServerTable
            rows={rows}
            selectedId={selected?.host.id ?? null}
            onSelect={setHostSel}
            incidentsKnown={incidents != null}
            empty={
              <>
                {t("Немає серверів за цим фільтром.")} <TextLink onClick={reset}>{t("Скинути фільтри")}</TextLink>
              </>
            }
          />
        </Widget>

        <div>{selected && <ServerDetail row={selected} incidents={incidents} onEdit={dlg.edit} onRemove={dlg.remove} />}</div>
      </div>

      {dlg.dialogs}
    </>
  );
}
