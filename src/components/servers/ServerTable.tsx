// Таблиця серверів: назва (mono) + ОС, стан простими словами, CPU/RAM/диск, відкриті інциденти, останні дані й спосіб збору.
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { fmtWhen, type AgentView, type HostState } from "@/lib/types";
import { alertText } from "@/lib/health";
import type { HostStatusInfo } from "@/lib/hostStatus.js";
import { tableCls, tdCls as tdBase, thCls as thBase, trCls, fmtNumber } from "@/components/kit";

/* Ячейки трохи тісніші за стандартні (px-3): таблиця має вміщатися поруч із карткою сервера на 1440 px. */
const tdCls = tdBase.replace("px-4", "px-3");
const thCls = thBase.replace("px-4", "px-3");
import { loadValues, osLabel } from "@/components/servers/logic.js";
import { HostStatusLabel, LoadBar } from "@/components/servers/parts";

export type ServerRow = {
  host: HostState;
  status: HostStatusInfo;
  agent: AgentView | null;
  /** Чи знаємо ми список агентів (інакше про агента нічого не стверджуємо). */
  agentsKnown: boolean;
};

/** Підпис способу збору: «SSH», «SSH · без агента», «SSH + агент · pull/push». */
export function collectionLabel(kind: "ssh" | "pull" | "push", known: boolean, t: (s: string) => string): string {
  if (kind === "ssh") return known ? t("SSH · без агента") : "SSH";
  return `${t("SSH + агент")} · ${kind}`;
}

export default function ServerTable({
  rows,
  selectedId,
  onSelect,
  incidentsKnown,
  empty,
}: {
  rows: ServerRow[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  incidentsKnown: boolean;
  empty: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="overflow-x-auto">
      <table className={tableCls}>
        <thead>
          <tr>
            <th scope="col" className={`${thCls} pl-5`}>{t("Сервер")}</th>
            <th scope="col" className={thCls}>{t("Стан")}</th>
            <th scope="col" className={thCls}>{t("Навантаження")}</th>
            <th scope="col" className={`${thCls} text-right`}>{t("Інциденти")}</th>
            <th scope="col" className={`${thCls} pr-5`}>{t("Останні дані")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ host: h, status, agent, agentsKnown }) => {
            const load = loadValues(h);
            const sel = h.id === selectedId;
            const alerts = (h.alerts ?? []).map((a) => alertText(a, t));
            return (
              <tr key={h.id} className={trCls(sel)} onClick={() => onSelect(h.id)}>
                <td className={`${tdCls} pl-5`}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(h.id);
                    }}
                    aria-current={sel ? "true" : undefined}
                    aria-label={`${t("Показати сервер")} ${h.name}`}
                    className="block min-h-[34px] max-w-[170px] text-left"
                  >
                    <span className="block truncate font-mono text-[13.5px] font-semibold text-[var(--fg-display)]">{h.name}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {osLabel(h) ?? t("ОС невідома")} · <span className="font-mono">{h.host}</span>
                    </span>
                  </button>
                </td>
                <td className={tdCls}>
                  <HostStatusLabel id={status.id} label={t(status.label)} />
                  {status.id === "offline" && h.error && (
                    <div className="mt-0.5 max-w-[150px] truncate text-[12px] text-muted-foreground" title={t(h.error)}>
                      {t(h.error)}
                    </div>
                  )}
                  {alerts.length > 0 && status.id !== "offline" && (
                    <div className="mt-0.5 max-w-[150px] truncate text-[12px] font-medium text-[var(--warning)]" title={alerts.join(", ")}>
                      {alerts.join(", ")}
                    </div>
                  )}
                </td>
                <td className={tdCls}>
                  <div className="flex w-[176px] gap-2.5">
                    <LoadBar label="CPU" kind="cpu" value={load.cpu} />
                    <LoadBar label="RAM" kind="mem" value={load.mem} />
                    <LoadBar label={t("Диск")} kind="disk" value={load.disk} />
                  </div>
                </td>
                <td className={`${tdCls} text-right tabular-nums`}>
                  {!incidentsKnown ? (
                    <span className="text-muted-foreground" title={t("невідомо")}>—</span>
                  ) : status.open > 0 ? (
                    <span className={status.id === "attack" ? "font-semibold text-[var(--danger)]" : "font-semibold text-[var(--foreground)]"}>{fmtNumber(status.open)}</span>
                  ) : (
                    <span className="text-muted-foreground">0</span>
                  )}
                </td>
                <td className={`${tdCls} pr-5`}>
                  <div className="whitespace-nowrap text-[13px]">{h.updatedAt ? fmtWhen(h.updatedAt) : "—"}</div>
                  <div className="whitespace-nowrap text-[12px] text-muted-foreground">{collectionLabel(agent ? agent.mode : "ssh", agentsKnown, t)}</div>
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={5} className="px-5 py-10 text-center text-[13.5px] text-muted-foreground">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
