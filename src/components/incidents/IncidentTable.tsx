// Таблиця інцидентів: важливість, що сталося, сервер, хто, строк реакції, стан. Клавіатура: ↑ ↓ Home End — вибір, Enter — до картки.
import type { KeyboardEvent } from "react";
import { useI18n } from "@/lib/i18n";
import { pluralIdxFor } from "@/lib/threatsUi";
import type { Incident } from "@/lib/types";
import { Assignee, SeverityTag, fmtNumber, tableCls, trCls } from "@/components/kit";
import { SLA_HOURS, displayId, facts, sla } from "./logic";
import { STATUS_COLOR, STATUS_LABEL, cx, useDur, useTpl } from "./shared";

// Тісніші відступи, ніж у kit: біля картки справа таблиці лишається ~700px на 1440.
const thCls = "whitespace-nowrap border-b border-[var(--hairline-soft)] px-3 py-3 text-[12.5px] font-normal text-muted-foreground first:pl-4 last:pr-4";
const tdCls = "border-b border-[var(--hairline-soft)] px-3 py-3 align-middle first:pl-4 last:pr-4";

export function SlaText({ inc, now, long = false }: { inc: Incident; now: number; long?: boolean }) {
  const { t } = useI18n();
  const tpl = useTpl();
  const { dur } = useDur();
  const s = sla(inc, now);
  if (s.state === "overdue")
    return <span className="font-semibold text-[var(--danger)]">{tpl(long ? "строк минув {d} тому" : "прострочено {d}", { d: dur(s.ms) })}</span>;
  if (s.state === "left") return <span>{tpl("ще {d}", { d: dur(s.ms) })}</span>;
  if (s.state === "done") return <span className="text-muted-foreground">{t("виконано")}</span>;
  return (
    <span className="text-muted-foreground" title={t("невідомо")}>
      —
    </span>
  );
}

export function IncidentTable({
  rows,
  selectedId,
  onSelect,
  onOpen,
  hostName,
  now,
}: {
  rows: Incident[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Enter: перейти до картки справа. */
  onOpen: () => void;
  hostName: (id: string) => string;
  now: number;
}) {
  const { t, lang } = useI18n();
  const tpl = useTpl();
  const { dur } = useDur();
  const ids = rows.map((r) => r.id);
  const active = selectedId && ids.includes(selectedId) ? selectedId : ids[0];

  const move = (to: string) => {
    onSelect(to);
    // Рядок уже в DOM (tabIndex=-1 теж фокусується), тож фокус одразу, без очікування рендеру.
    const el = document.querySelector<HTMLElement>(`[data-inc-row="${CSS.escape(to)}"]`);
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  };
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, id: string) => {
    const i = ids.indexOf(id);
    if (e.key === "ArrowDown" && i < ids.length - 1) (e.preventDefault(), move(ids[i + 1]));
    else if (e.key === "ArrowUp" && i > 0) (e.preventDefault(), move(ids[i - 1]));
    else if (e.key === "Home") (e.preventDefault(), move(ids[0]));
    else if (e.key === "End") (e.preventDefault(), move(ids[ids.length - 1]));
    else if (e.key === "Enter") (e.preventDefault(), onSelect(id), onOpen());
  };

  const th = (label: string, cls = "") => (
    <th scope="col" className={cx(thCls, cls)}>
      {t(label)}
    </th>
  );

  return (
    <div className="overflow-x-auto">
      <table role="grid" aria-label={t("Інциденти")} className={tableCls}>
        <thead>
          <tr>
            {th("Важливість", "w-[104px]")}
            {th("Що сталося")}
            {th("Сервер", "w-[104px]")}
            {th("Хто", "w-[52px]")}
            {th("Строк реакції", "w-[118px]")}
            {th("Стан", "w-[96px] text-right")}
          </tr>
        </thead>
        <tbody>
          {rows.map((inc) => {
            const on = inc.id === active;
            const f = facts(inc);
            const sub = [displayId(inc.id), f.events != null ? tpl(["{n} подія", "{n} події", "{n} подій"][pluralIdxFor(lang, f.events)], { n: fmtNumber(f.events) }) : inc.category || ""].filter(Boolean);
            return (
              <tr
                key={inc.id}
                role="row"
                data-inc-row={inc.id}
                tabIndex={on ? 0 : -1}
                aria-selected={on}
                onClick={() => onSelect(inc.id)}
                onKeyDown={(e) => onKey(e, inc.id)}
                className={cx(trCls(on), "min-h-[56px] focus-visible:outline-offset-[-2px]")}
              >
                <td className={tdCls}>
                  <SeverityTag level={inc.severity} />
                </td>
                <td className={cx(tdCls, "min-w-[180px]")}>
                  <div className="font-semibold leading-snug text-[var(--fg-display)]">{inc.title}</div>
                  <div className="mt-0.5 text-[12.5px] text-muted-foreground">
                    <span className="font-mono">{sub[0]}</span>
                    {sub[1] && <> · {sub[1]}</>}
                  </div>
                </td>
                <td className={cx(tdCls, "font-mono text-[12.5px] [overflow-wrap:anywhere]")}>{hostName(inc.hostId)}</td>
                <td className={tdCls}>
                  <Assignee name={inc.assignee} />
                </td>
                <td className={cx(tdCls, "text-[13.5px]")}>
                  <SlaText inc={inc} now={now} />
                </td>
                <td className={cx(tdCls, "text-right text-[13.5px]")} style={{ color: STATUS_COLOR[inc.status] }}>
                  {t(STATUS_LABEL[inc.status])}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-[var(--hairline-soft)] px-4 py-3 text-[12.5px] leading-snug text-muted-foreground">
        {tpl("Ціль реакції від створення інциденту: критичний {c}, високий {h}, середній {m}, низький {l}. Це типові значення Glinko, а не домовленість.", {
          c: dur(SLA_HOURS.critical * 3_600_000),
          h: dur(SLA_HOURS.high * 3_600_000),
          m: dur(SLA_HOURS.medium * 3_600_000),
          l: dur(SLA_HOURS.low * 3_600_000),
        })}
      </p>
    </div>
  );
}
