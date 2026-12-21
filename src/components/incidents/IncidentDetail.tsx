// Картка вибраного інциденту: хто/що/де простими словами, доказ, план дій, дії аналітика, статус, таймлайн.
import { forwardRef, useEffect, useRef, useState } from "react";
import { Copy, Check, Pencil, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { fmtWhen, type Incident } from "@/lib/types";
import { techniqueOf } from "@/lib/analytics";
import { go } from "@/nav";
import { Assignee, Button, Checklist, CodeBlock, EntityTag, Segmented, SeverityTag, TextLink } from "@/components/kit";
import { blockCommands, blockableIps, displayId, facts, fillTemplate, plainSummary, planFor, sla } from "./logic";
import { SlaText } from "./IncidentTable";
import { NameForm, STATUSES, STATUS_LABEL, cx, useDur, useTpl } from "./shared";

export type Patch = { status?: Incident["status"]; assignee?: string; note?: string };

/* ---------------- План дій: позначки зберігаються лише на цьому ПК (localStorage), двигун такого поля не має ---------------- */

const PLAN_KEY = "glinko.incident-plan.v1";
type PlanStore = Record<string, string[]>;
const readPlans = (): PlanStore => {
  try {
    const v = JSON.parse(localStorage.getItem(PLAN_KEY) || "{}");
    return v && typeof v === "object" ? (v as PlanStore) : {};
  } catch {
    return {};
  }
};
const writePlans = (p: PlanStore) => {
  try {
    localStorage.setItem(PLAN_KEY, JSON.stringify(p));
  } catch {
    /* сховище недоступне: позначки живуть до закриття сторінки */
  }
};
export const forgetPlan = (id: string) => {
  const p = readPlans();
  if (id in p) {
    delete p[id];
    writePlans(p);
  }
};

function usePlan(inc: Incident) {
  const [done, setDone] = useState<string[]>(() => readPlans()[inc.id] ?? []);
  useEffect(() => setDone(readPlans()[inc.id] ?? []), [inc.id]);
  const items = planFor(inc);
  const toggle = (id: string) => {
    const next = done.includes(id) ? done.filter((x) => x !== id) : [...done, id];
    setDone(next);
    const all = readPlans();
    all[inc.id] = next;
    writePlans(all);
  };
  return { items: items.map((i) => ({ id: i.id, label: i.label, done: done.includes(i.id) })), toggle };
}

const hhmmss = (ts: number) => new Date(ts).toTimeString().slice(0, 8);

export const IncidentDetail = forwardRef<
  HTMLElement,
  {
    inc: Incident;
    hostName: string;
    now: number;
    me: string;
    onPatch: (p: Patch) => Promise<void>;
    onSaveName: (name: string) => void;
    onEdit: () => void;
    onDelete: () => void;
  }
>(function IncidentDetail({ inc, hostName, now, me, onPatch, onSaveName, onEdit, onDelete }, ref) {
  const { t } = useI18n();
  const tpl = useTpl();
  const { dur } = useDur();
  const f = facts(inc);
  const s = sla(inc, now);
  const plan = usePlan(inc);
  const blockIps = blockableIps(f.ips);
  const internalOnly = f.ips.length > 0 && blockIps.length === 0;
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const [askName, setAskName] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | null>(null);

  // Інший інцидент: скидаємо тимчасові стани картки.
  useEffect(() => {
    setCopied("");
    setAskName(false);
    setNote("");
  }, [inc.id]);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  const run = async (p: Patch) => {
    setBusy(true);
    try {
      await onPatch(p);
    } finally {
      setBusy(false);
    }
  };

  const tech = (() => {
    const guess = techniqueOf(inc);
    const id = f.technique ?? guess?.id ?? null;
    if (!id) return null;
    return { id, name: guess && guess.id === id ? guess.name : "", guessed: !f.technique };
  })();

  const evidenceLines = inc.evidence?.length
    ? inc.evidence
    : [...(inc.detail ? [inc.detail] : []), ...inc.timeline.map((e) => `${hhmmss(e.at)}  ${e.text}`)];
  const realEvidence = !!inc.evidence?.length;

  const copyBlock = async () => {
    const c = blockCommands(blockIps, displayId(inc.id));
    const text = [
      `# ${t("Glinko нічого не змінює на сервері сам: перегляньте адреси й виконайте команди самі.")}`,
      `# ${t("Переконайтеся, що серед адрес немає вашої власної.")}`,
      "# ufw",
      ...c.ufw,
      "# iptables",
      ...c.iptables,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(""), 6000);
  };

  const take = () => {
    if (!me) return setAskName(true);
    void run({ assignee: me, status: inc.status === "open" ? "investigating" : inc.status, note: `${t("Взято в роботу")}: ${me}` });
  };
  const mine = !!me && inc.assignee.trim().toLowerCase() === me.toLowerCase();

  const addNote = () => {
    const n = note.trim();
    if (!n) return;
    setNote("");
    void run({ note: n });
  };

  const cmds = blockCommands(blockIps, displayId(inc.id));
  const summary = plainSummary(inc);

  return (
    <aside
      ref={ref}
      tabIndex={-1}
      aria-label={`${t("Картка інциденту")} ${displayId(inc.id)}`}
      className="rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] outline-offset-2 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <SeverityTag level={inc.severity} />
        <span className="font-mono text-[12.5px] text-muted-foreground">{displayId(inc.id)}</span>
        <span
          className="ml-auto text-[13px]"
          title={tpl("Ціль реакції для цієї важливості: {d}. Це типове значення Glinko, а не домовленість.", { d: dur(s.targetMs) })}
        >
          <SlaText inc={inc} now={now} long />
        </span>
      </div>

      <h2 className="serif mt-4 text-[22px] font-semibold leading-tight text-[var(--fg-display)]">{inc.title}</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-[var(--foreground)]">
        {summary.map((m, i) => (
          <span key={i}>
            {i > 0 && " "}
            {fillTemplate(t(m.k), m.p)}
          </span>
        ))}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {hostName && hostName !== "—" && <EntityTag kind="host">{hostName}</EntityTag>}
        {f.ips.slice(0, 6).map((ip) => (
          <EntityTag key={ip} kind="ip" onClick={() => go(`cti/investigate?ip=${encodeURIComponent(ip)}`)} title={t("Розвідка IP")}>
            {ip}
          </EntityTag>
        ))}
        {f.ips.length > 6 && <span className="text-[12.5px] text-muted-foreground">{tpl("і ще {n}", { n: String(f.ips.length - 6) })}</span>}
        {tech && (
          <EntityTag kind="technique" title={tech.guessed ? t("Техніку MITRE підібрано за категорією інциденту") : "MITRE ATT&CK"}>
            {tech.name ? `${tech.id} · ${tech.name}` : tech.id}
          </EntityTag>
        )}
      </div>

      {evidenceLines.length > 0 && (
        <section className="mt-5">
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <h3 className="text-[13px] font-medium text-muted-foreground">{t(realEvidence ? "Доказ із журналу" : "Що зафіксовано")}</h3>
            <TextLink onClick={() => go("siem/events")}>Журнал подій</TextLink>
          </div>
          <CodeBlock lines={evidenceLines} ariaLabel={realEvidence ? "Доказ із журналу" : "Що зафіксовано"} />
          {!realEvidence && <p className="mt-1.5 text-[12.5px] text-muted-foreground">{t("Рядків журналу при інциденті не збережено: це запис самого інциденту.")}</p>}
        </section>
      )}

      <section className="mt-5">
        <Checklist title="План дій" items={plan.items} onToggle={plan.toggle} />
        <p className="mt-1 text-[12.5px] text-muted-foreground">{t("Позначки зберігаються лише на цьому ПК.")}</p>
      </section>

      <div className="mt-5 space-y-2">
        {blockIps.length > 0 && (
          <>
            <Button variant="dark" size="lg" block icon={copied === "ok" ? Check : Copy} onClick={copyBlock}>
              {tpl("Скопіювати правило блокування · IP: {n}", { n: String(blockIps.length) })}
            </Button>
            <p role="status" className="text-[12.5px] leading-snug text-muted-foreground">
              {copied === "ok"
                ? t("Скопійовано. Виконайте команди на сервері самі: Glinko нічого там не змінює.")
                : copied === "fail"
                  ? t("Не вдалося скопіювати: виділіть команди нижче вручну.")
                  : t("Glinko нічого не змінює на сервері сам: це команди для firewall, які виконуєте ви.")}
            </p>
            <details open={copied === "fail"} className="rounded-[var(--r-btn)] border border-[var(--hairline-soft)] px-3 py-1">
              <summary className="min-h-[34px] cursor-pointer py-1.5 text-[13px] text-[var(--link)]">{t("Показати команди")}</summary>
              <CodeBlock lines={["# ufw", ...cmds.ufw, "# iptables", ...cmds.iptables]} ariaLabel="Команди блокування" maxHeight={160} />
            </details>
          </>
        )}
        {internalOnly && <p className="text-[12.5px] leading-snug text-muted-foreground">{t("Усі адреси внутрішні: блокувати їх на firewall не пропонуємо.")}</p>}

        {askName && !me && (
          <NameForm
            cta="Зберегти й взяти"
            onSave={(n) => {
              onSaveName(n);
              setAskName(false);
              void run({ assignee: n, status: inc.status === "open" ? "investigating" : inc.status, note: `${t("Взято в роботу")}: ${n}` });
            }}
          />
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={take} disabled={busy || mine || inc.status === "closed"}>
            {t(mine ? "Взято вами" : "Взяти собі")}
          </Button>
          <Button onClick={() => run({ status: "closed", note: t("Закрито як хибна тривога") })} disabled={busy || inc.status === "closed"}>
            {t("Хибна тривога")}
          </Button>
        </div>
      </div>

      <section className="mt-6 border-t border-[var(--hairline-soft)] pt-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-[13px] font-medium text-muted-foreground">{t("Стан")}</h3>
          <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
            {t("Виконавець")}: <Assignee name={inc.assignee} showName />
          </span>
        </div>
        <Segmented
          ariaLabel="Стан інциденту"
          value={inc.status}
          items={STATUSES.map((st) => ({ id: st, label: STATUS_LABEL[st] }))}
          onChange={(id) => id !== inc.status && run({ status: id as Incident["status"] })}
        />
      </section>

      <section className="mt-5">
        <label htmlFor="inc-note" className="mb-1.5 block text-[13px] font-medium text-muted-foreground">
          {t("Запис у таймлайн")}
        </label>
        <div className="flex gap-2">
          <input
            id="inc-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addNote()}
            placeholder={t("Що зроблено…")}
            maxLength={500}
            autoComplete="off"
            className="min-h-[36px] min-w-0 flex-1 rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] px-3 text-[13.5px]"
          />
          <Button onClick={addNote} disabled={busy || !note.trim()}>
            {t("Додати")}
          </Button>
        </div>
        <details className="mt-3">
          <summary className="min-h-[34px] cursor-pointer py-1.5 text-[13.5px] font-medium">
            {t("Таймлайн")} <span className="tabular-nums text-muted-foreground">· {inc.timeline.length}</span>
          </summary>
          <ol className={cx("relative mt-2 space-y-3 border-l border-[var(--hairline)] pl-4")}>
            {[...inc.timeline].reverse().map((e, i) => (
              <li key={i} className="relative">
                <span aria-hidden className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[var(--primary)]" />
                <div className="text-[13.5px]">{e.text}</div>
                <div className="font-mono text-[12px] text-muted-foreground">{fmtWhen(e.at)}</div>
              </li>
            ))}
          </ol>
        </details>
      </section>

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--hairline-soft)] pt-4">
        <Button icon={Pencil} onClick={onEdit}>
          {t("Редагувати")}
        </Button>
        <Button icon={Trash2} onClick={onDelete} className="text-[var(--danger)]">
          {t("Видалити")}
        </Button>
        <span className="ml-auto">
          <TextLink to="soar/playbooks">Автоматичні дії</TextLink>
        </span>
      </div>
    </aside>
  );
});
