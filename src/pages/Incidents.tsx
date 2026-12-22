// Інциденти: висновок у підзаголовку, вкладки з лічильниками, фільтри, таблиця і картка вибраного інциденту.
// Дані з двигуна (api.listIncidents) або з демо. Усі функції старої сторінки збережено: створення, редагування, статуси,
// таймлайн із нотатками, виконавець, видалення; додано експорт CSV і посилання на «Автоматичні дії».
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, Plus } from "lucide-react";
import { api, useAppState } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useIntent } from "@/lib/intent";
import { useLive, useLivePoll } from "@/lib/period";
import { useSettings } from "@/lib/settings";
import { pluralIdxFor } from "@/lib/threatsUi";
import type { Incident, IncidentInput } from "@/lib/types";
import { Button, CountTabs, FilterSelect, PageTitle, SEVERITIES, sevLabel } from "@/components/kit";
import { IncidentTable } from "@/components/incidents/IncidentTable";
import { IncidentDetail, forgetPlan, type Patch } from "@/components/incidents/IncidentDetail";
import { ExtraFilters } from "@/components/incidents/ExtraFilters";
import { EMPTY_INCIDENT, IncidentForm, toInput } from "@/components/incidents/IncidentForm";
import { NameForm, useDur, useNow, useTpl } from "@/components/incidents/shared";
import { NO_FILTERS, inTab, matchesFilters, sortIncidents, summarize, tabCounts, toCsv, type Filters, type TabId } from "@/components/incidents/logic";

/** У демо-режимі аналітик «o.kovalenko»: щоб вкладка «Мої» мала зміст без налаштування імені. */
const DEMO_ME = "o.kovalenko";

export default function IncidentsPage() {
  const { hosts, connected, demo } = useAppState();
  const { t, lang } = useI18n();
  const tpl = useTpl();
  const { dur } = useDur();
  const { settings, set } = useSettings();
  const live = useLive();
  const now = useNow();

  const [items, setItems] = useState<Incident[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [actionErr, setActionErr] = useState("");
  const [tab, setTab] = useState<TabId>("open");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [selId, setSelId] = useState<string | null>(null);
  const [form, setForm] = useState<IncidentInput | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const detailRef = useRef<HTMLElement>(null);

  const me = settings.profileName.trim() || (demo ? DEMO_ME : "");

  const load = () =>
    api
      .listIncidents()
      .then((list) => {
        setItems(list);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  useLivePoll(load, 30_000, [connected, demo]);
  // «Наживо» вимкнено: опитування мовчить, але список усе одно треба завантажити при відкритті сторінки.
  useEffect(() => {
    if (!live) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, connected, demo]);

  useIntent("new", () => {
    setEditId(null);
    setForm(EMPTY_INCIDENT);
  });

  const hostName = (id: string) => hosts.find((h) => h.id === id)?.name ?? (id ? id : "—");

  const counts = useMemo(() => (items ? tabCounts(items, me) : null), [items, me]);
  const summary = useMemo(() => (items ? summarize(items, now) : null), [items, now]);

  const visible = useMemo(() => (items ? sortIncidents(items.filter((i) => inTab(i, tab, me) && matchesFilters(i, filters, now)), now) : []), [items, tab, me, filters, now]);
  const selected = visible.find((i) => i.id === selId) ?? visible[0] ?? null;
  const filtered = filters.sev !== "all" || filters.host !== "all" || filters.status !== "all" || filters.origin !== "all" || filters.overdueOnly || !!filters.q.trim();

  /* ---- Підзаголовок-висновок: усе обчислено з даних ---- */
  const subtitle = !summary ? (
    failed ? t("Не вдалося отримати інциденти від двигуна.") : t("Завантаження…")
  ) : summary.open === 0 ? (
    t("Відкритих інцидентів немає")
  ) : (
    <>
      {tpl(["{n} відкритий", "{n} відкриті", "{n} відкритих"][pluralIdxFor(lang, summary.open)], { n: String(summary.open) })}
      {" · "}
      {summary.overdue > 0 ? <span className="font-medium text-[var(--danger)]">{tpl(pluralIdxFor(lang, summary.overdue) === 0 ? "{n} порушує строк реакції" : "{n} порушують строк реакції", { n: String(summary.overdue) })}</span> : t("усі в межах строку реакції")}
      {summary.oldestMs != null && <>{" · "}{tpl("найстаріший чекає {d}", { d: dur(summary.oldestMs) })}</>}
    </>
  );

  /* ---- Дії ---- */
  const patch = async (inc: Incident, p: Patch) => {
    const body: IncidentInput = { ...toInput(inc), ...(p.status ? { status: p.status } : {}), ...(p.assignee !== undefined ? { assignee: p.assignee } : {}), ...(p.note ? { note: p.note } : {}) };
    try {
      const u = await api.updateIncident(inc.id, body);
      setItems((prev) => prev?.map((x) => (x.id === u.id ? { ...x, ...u } : x)) ?? prev);
      setActionErr("");
    } catch (e) {
      setActionErr((e as Error).message || t("Не вдалося зберегти зміну."));
    }
  };

  const remove = (inc: Incident) => {
    if (!confirm(t("Видалити інцидент?"))) return;
    api
      .deleteIncident(inc.id)
      .then(() => {
        forgetPlan(inc.id);
        setSelId(null);
        return load();
      })
      .catch((e) => setActionErr((e as Error).message));
  };

  const exportCsv = () => {
    const blob = new Blob(["\ufeff", toCsv(visible, hostName, now)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `glinko-incidents-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const openNew = () => {
    setEditId(null);
    setForm(EMPTY_INCIDENT);
  };

  const tabs = [
    { id: "open", label: "Відкриті", count: counts?.open ?? null },
    { id: "mine", label: "Мої", count: counts?.mine ?? null },
    { id: "unassigned", label: "Без виконавця", count: counts?.unassigned ?? null },
    { id: "closed", label: "Закриті", count: counts?.closed ?? null },
  ];

  return (
    <>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px] 2xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="min-w-0">
          <PageTitle
            title="Інциденти"
            subtitle={subtitle}
            actions={
              <Button variant="primary" size="lg" icon={Plus} onClick={openNew}>
                {t("Новий інцидент")}
              </Button>
            }
          />

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <CountTabs ariaLabel="Вкладки інцидентів" items={tabs} active={tab} onChange={(id) => setTab(id as TabId)} />
            <FilterSelect
              label="Важливість"
              value={filters.sev}
              options={[{ id: "all", label: "усі" }, ...SEVERITIES.map((s) => ({ id: s, label: sevLabel(s) }))]}
              onChange={(sev) => setFilters((f) => ({ ...f, sev }))}
            />
            <FilterSelect
              label="Сервер"
              value={filters.host}
              options={[{ id: "all", label: "усі" }, ...hosts.map((h) => ({ id: h.id, label: h.name }))]}
              onChange={(host) => setFilters((f) => ({ ...f, host }))}
            />
            <ExtraFilters value={filters} onChange={setFilters} />
            <button
              type="button"
              onClick={exportCsv}
              disabled={!visible.length}
              aria-label={t("Експорт")}
              title={t("Експорт")}
              className="ml-auto grid min-h-[36px] min-w-[36px] place-items-center rounded-[var(--r-btn)] border border-[var(--hairline-strong)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-raised)] disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden />
            </button>
          </div>

          {actionErr && (
            <p role="alert" className="mb-3 rounded-[var(--r-btn)] border border-[var(--alert-crit-border)] bg-[var(--alert-crit-bg)] px-3 py-2 text-[13.5px] text-[var(--foreground)]">
              {actionErr}
            </p>
          )}

          <div className="overflow-hidden rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
            {items === null ? (
              <Message text={failed ? t("Не вдалося отримати інциденти від двигуна. Перевірте зʼєднання; список оновиться сам.") : t("Завантаження…")} />
            ) : tab === "mine" && !me ? (
              <div className="p-5">
                <p className="mb-3 text-[14px]">{t("Щоб бачити тут свої інциденти, вкажіть своє імʼя: за ним Glinko впізнає, кому їх призначено.")}</p>
                <NameForm cta="Зберегти" onSave={(name) => set({ profileName: name })} />
              </div>
            ) : visible.length === 0 ? (
              <Message
                text={items.length === 0 ? t("Інцидентів ще немає. Glinko створить їх сам, коли помітить щось підозріле, або створіть свій.") : filtered ? t("За цими умовами нічого не знайдено.") : t("У цій вкладці порожньо.")}
                action={
                  items.length === 0 ? (
                    <Button onClick={openNew}>{t("Новий інцидент")}</Button>
                  ) : filtered ? (
                    <Button onClick={() => setFilters(NO_FILTERS)}>{t("Скинути фільтри")}</Button>
                  ) : undefined
                }
              />
            ) : (
              <IncidentTable rows={visible} selectedId={selected?.id ?? null} onSelect={setSelId} onOpen={() => detailRef.current?.focus()} hostName={hostName} now={now} />
            )}
          </div>
        </div>

        {selected && (
          <IncidentDetail
            ref={detailRef}
            inc={selected}
            hostName={hostName(selected.hostId)}
            now={now}
            me={me}
            onPatch={(p) => patch(selected, p)}
            onSaveName={(name) => set({ profileName: name })}
            onEdit={() => {
              setEditId(selected.id);
              setForm(toInput(selected));
            }}
            onDelete={() => remove(selected)}
          />
        )}
      </div>

      {form && (
        <IncidentForm
          hosts={hosts}
          initial={form}
          editId={editId}
          onClose={(changed) => {
            setForm(null);
            setEditId(null);
            if (changed) void load();
          }}
        />
      )}
    </>
  );
}

function Message({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="grid place-items-center gap-3 px-6 py-14 text-center">
      <p className="max-w-[46ch] text-[14px] text-muted-foreground">{text}</p>
      {action}
    </div>
  );
}
