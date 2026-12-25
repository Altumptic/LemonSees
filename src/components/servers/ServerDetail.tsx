// Картка вибраного сервера праворуч: стан простими словами, ключові факти, навантаження, спроби входу,
// відкриті інциденти, останні події й швидкі дії (термінал, вразливості, SSH-гігієна, FIM, процеси, редагування).
import { useEffect, useState, type ReactNode } from "react";
import { Terminal as TermIcon, Pencil, Trash2 } from "lucide-react";
import { api, setHostSelection, useAppState } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { go } from "@/nav";
import { useLivePoll, usePeriod } from "@/lib/period";
import { fmtUptime, fmtWhen, type HostState, type Incident, type MetricSample } from "@/lib/types";
import { alertText } from "@/lib/health";
import type { HostStatusInfo } from "@/lib/hostStatus.js";
import { Button, EntityTag, SeverityTag, Sparkline, TextLink, fmtNumber, sevLabel, toSeverity, type Severity } from "@/components/kit";
import { attemptsInWindow, hostEvents, loadValues, osLabel, routeKind } from "@/components/servers/logic.js";
import { useRouteLocked } from "./useRouteLocked";
import { Dl, HostStatusLabel, LoadBar } from "@/components/servers/parts";
import { collectionLabel, type ServerRow } from "@/components/servers/ServerTable";
import { useHostThreats } from "@/components/servers/useHostThreats";

const SEV_RANK: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

/** Речення «що з цим сервером» без жаргону. */
const SUMMARY: Record<HostStatusInfo["id"], string> = {
  attack: "Тут є серйозні інциденти, які ще ніхто не взяв у роботу.",
  investigating: "Відкриті інциденти вже розбирають; серйозних без виконавця немає.",
  ok: "Відкритих інцидентів немає, дані надходять.",
  offline: "Двигун не має звʼязку із сервером, тому показників немає.",
  connecting: "Двигун підключається до сервера.",
  unknown: "Список інцидентів ще завантажується.",
};

export default function ServerDetail({ row, incidents, onEdit, onRemove }: { row: ServerRow; incidents: Incident[] | null; onEdit: (h: HostState) => void; onRemove: (h: HostState) => void }) {
  const { t } = useI18n();
  const routeLocked = useRouteLocked();
  const { host: h, status, agent, agentsKnown } = row;
  const period = usePeriod();
  const { hosts } = useAppState();
  const online = h.status === "online";
  const load = loadValues(h);
  const m = h.metrics;

  const mine = (incidents ?? []).filter((i) => i.hostId === h.id && (i.status === "open" || i.status === "investigating")).sort((a, b) => SEV_RANK[toSeverity(b.severity)] - SEV_RANK[toSeverity(a.severity)] || b.createdAt - a.createdAt);
  const events = hostEvents(h.id, incidents, 5);
  const alerts = (h.alerts ?? []).map((a) => alertText(a, t));

  const open = (path: string) => {
    setHostSelection(h.id);
    go(path);
  };

  const containers = h.containers ?? [];
  const hasDocker = !!h.dockerVersion && h.dockerVersion !== "-";
  const kind = routeKind(h, routeLocked);
  const routeText =
    kind === "bastion" ? `${t("Через бастіон")} ${hosts.find((x) => x.id === h.jumpHostId)?.name ?? ""}`.trim() : kind === "proxy" ? `${t("Через проксі")} ${h.proxy?.type ?? ""}`.trim() : t("Глобальний маршрут");

  return (
    <aside aria-label={`${t("Сервер")} ${h.name}`} className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <HostStatusLabel id={status.id} label={t(status.label)} />
        <span className="text-[12.5px] text-muted-foreground">
          {t("дані")} {h.updatedAt ? fmtWhen(h.updatedAt) : "—"}
        </span>
      </div>

      <h2 className="serif mt-3 break-words text-[24px] leading-tight text-[var(--fg-display)]">{h.name}</h2>
      <p className="mt-1.5 text-[14px] leading-snug text-[var(--foreground)]">{t(SUMMARY[status.id])}</p>
      {status.id === "offline" && h.error && <p className="mt-1 break-words font-mono text-[12.5px] text-muted-foreground">{h.error}</p>}

      <div className="mt-3 flex flex-wrap gap-1.5">
        <EntityTag kind="host">{h.name}</EntityTag>
        <EntityTag kind="ip">{h.host}</EntityTag>
        {osLabel(h) && <EntityTag>{osLabel(h)}</EntityTag>}
        {(h.tags ?? []).map((tg) => (
          <EntityTag key={tg}>{tg}</EntityTag>
        ))}
      </div>

      {alerts.length > 0 && (
        <div role="status" className="mt-4 rounded-[var(--r-mid)] border border-[var(--alert-warn-border)] bg-[var(--alert-warn-bg)] px-3 py-2 text-[13px] text-[var(--foreground)]">
          <span className="font-semibold">{t("Сповіщення про стан")}:</span> {alerts.join(", ")}
        </div>
      )}

      <div className="mt-5 grid gap-2">
        <Button variant="dark" size="lg" block icon={TermIcon} disabled={!online} title={online ? undefined : t("Немає звʼязку із сервером")} onClick={() => open("tools/terminal")}>
          {t("Відкрити термінал")}
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button className="!px-2" disabled={!online} onClick={() => open("edr/vulns")}>
            {t("Вразливості")}
          </Button>
          <Button className="!px-2" disabled={!online} onClick={() => open("edr/hygiene")}>
            {t("SSH-гігієна")}
          </Button>
          <Button className="!px-2" disabled={!online} onClick={() => open("edr/fim")}>
            {t("Цілісність файлів")}
          </Button>
          <Button className="!px-2" disabled={!online} onClick={() => open("edr/processes")}>
            {t("Процеси")}
          </Button>
        </div>
      </div>

      <Section title="Навантаження" note={online ? undefined : "Немає звʼязку: показників немає"}>
        <div className="grid grid-cols-3 gap-[var(--gap)]">
          <LoadBar label="CPU" kind="cpu" value={load.cpu} wide />
          <LoadBar label="RAM" kind="mem" value={load.mem} wide />
          <LoadBar label={t("Диск")} kind="disk" value={load.disk} wide />
        </div>
        {online && <Trend hostId={h.id} />}
      </Section>

      <Section title="Спроби входу по SSH" note="Аналіз журналу входів, лише читання">
        <Logins hostId={h.id} online={online} ms={period.ms} onMore={() => open("cti/threats")} />
      </Section>

      <Section title="Відкриті інциденти" count={incidents ? mine.length : null}>
        {incidents == null ? (
          <p className="text-[13px] text-muted-foreground">{t("Список інцидентів ще завантажується.")}</p>
        ) : mine.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{t("На цьому сервері відкритих інцидентів немає.")}</p>
        ) : (
          <ul className="-mx-2">
            {mine.slice(0, 4).map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => go("soar/incidents")} className="flex min-h-[44px] w-full items-start gap-3 rounded-[var(--r-mid)] px-2 py-1.5 text-left hover:bg-[var(--hover)]">
                  <SeverityTag level={i.severity} label={t(sevLabel(toSeverity(i.severity)))} className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] leading-snug text-[var(--foreground)]">{i.title}</span>
                    <span className="block text-[12px] text-muted-foreground">
                      <span className="font-mono">{i.id}</span> · {fmtWhen(i.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {mine.length > 4 && (
              <li className="px-2">
                <TextLink to="soar/incidents">{`${t("Усі")} ${mine.length}`}</TextLink>
              </li>
            )}
          </ul>
        )}
      </Section>

      <Section title="Останні події" note="Записи з таймлайнів інцидентів цього сервера">
        {events.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{incidents == null ? t("Список інцидентів ще завантажується.") : t("Подій з інцидентів поки немає.")}</p>
        ) : (
          <ul className="space-y-2.5">
            {events.map((e, idx) => (
              <li key={`${e.incidentId}-${e.at}-${idx}`} className="flex gap-3">
                <span aria-hidden className="w-[3px] shrink-0 self-stretch rounded-full" style={{ background: "var(--chart-normal)" }} />
                <span className="min-w-0">
                  <span className="block text-[13.5px] leading-snug text-[var(--foreground)]">{e.text}</span>
                  <span className="block truncate text-[12px] text-muted-foreground">
                    {e.title} · {fmtWhen(e.at)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Про сервер">
        <Dl
          rows={[
            { k: "Адреса", v: <span className="font-mono">{`${h.user}@${h.host}:${h.port}`}</span> },
            { k: "Ядро", v: m?.kernel ? <span className="font-mono">{m.kernel}</span> : "—" },
            { k: "Ядер CPU", v: m && online ? fmtNumber(m.cores) : "—" },
            { k: "Аптайм", v: m && online ? fmtUptime(m.uptimeSec) : "—" },
            { k: "Контейнери", v: !online ? "—" : hasDocker ? `${containers.filter((c) => c.state === "running").length} ${t("з")} ${containers.length}` : t("немає") },
            { k: "Збір даних", v: collectionLabel(agent ? agent.mode : "ssh", agentsKnown, t) + (agent ? ` · v${agent.version}` : "") },
            { k: "Маршрут", v: routeText },
            { k: "Автентифікація", v: h.authType === "key" ? t("SSH-ключ") : t("Пароль") },
            { k: "Ключ сервера", v: h.hostKey ? <span className="font-mono text-[12px]">{`${h.hostKey.slice(0, 18)}…`}</span> : t("ще не закріплено") },
          ]}
        />
      </Section>

      <div className="mt-5 grid gap-2 border-t border-[var(--hairline-soft)] pt-4">
        <div className="grid grid-cols-2 gap-2">
          <Button icon={Pencil} onClick={() => onEdit(h)}>
            {t("Редагувати")}
          </Button>
          <Button icon={Trash2} onClick={() => onRemove(h)}>
            {t("Прибрати")}
          </Button>
        </div>
        {!agent && agentsKnown && (
          <div className="text-center">
            <TextLink to="edr/agents">{t("Розгорнути агента (необовʼязково)")}</TextLink>
          </div>
        )}
      </div>
    </aside>
  );
}

function Section({ title, note, count, children }: { title: string; note?: string; count?: number | null; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="mt-5 border-t border-[var(--hairline-soft)] pt-4">
      <h3 className="text-[13.5px] font-semibold text-[var(--fg-display)]">
        {t(title)}
        {count != null && <span className="ml-1.5 tabular-nums text-muted-foreground">{count}</span>}
      </h3>
      {note && <p className="mb-2 mt-0.5 text-[12px] text-muted-foreground">{t(note)}</p>}
      <div className={note ? "" : "mt-2"}>{children}</div>
    </section>
  );
}

/** Тренд CPU і RAM за останні хвилини з історії двигуна (порожньо, якщо точок менше двох). */
function Trend({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  const [h, setH] = useState<MetricSample[]>([]);
  useEffect(() => setH([]), [hostId]);
  useLivePoll(
    () => {
      api
        .history(hostId)
        .then((r) => setH(r.history.slice(-60)))
        .catch(() => {});
    },
    30_000,
    [hostId],
  );
  const cpu = h.map((s) => (typeof s.cpu === "number" ? s.cpu : null));
  const mem = h.map((s) => (typeof s.memPct === "number" ? s.memPct : null));
  if (h.length < 2) return null;
  return (
    <div className="mt-3 grid gap-1.5 rounded-[var(--r-mid)] bg-[var(--surface-raised)] px-3 py-2">
      <div className="flex items-center gap-3">
        <span className="w-8 text-[12px] text-muted-foreground">CPU</span>
        <Sparkline data={cpu} height={22} color="var(--chart-suspicious)" label={`CPU, ${t("останні хвилини")}`} />
      </div>
      <div className="flex items-center gap-3">
        <span className="w-8 text-[12px] text-muted-foreground">RAM</span>
        <Sparkline data={mem} height={22} color="var(--chart-good)" label={`RAM, ${t("останні хвилини")}`} />
      </div>
    </div>
  );
}

function Logins({ hostId, online, ms, onMore }: { hostId: string; online: boolean; ms: number; onMore: () => void }) {
  const { t } = useI18n();
  const { loading, report, error } = useHostThreats(hostId, online);
  if (!online) return <p className="text-[13px] text-muted-foreground">{t("Немає звʼязку із сервером: журнал входів недоступний.")}</p>;
  if (loading) return <p className="text-[13px] text-muted-foreground">{t("Перевіряю журнал входів…")}</p>;
  if (error) return <p className="text-[13px] text-muted-foreground">{t("Не вдалося прочитати журнал входів")}: {error}</p>;
  if (!report) return null;
  if (report.source === "denied") return <p className="text-[13px] text-muted-foreground">{t("Немає прав читати журнал входів на цьому сервері.")}</p>;
  const win = attemptsInWindow(report.hourly, ms);
  const suspects = report.suspects?.length ?? 0;
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[24px] font-semibold tabular-nums leading-none text-[var(--fg-display)]">{win ? fmtNumber(win.count) : fmtNumber(report.total)}</span>
        <span className="text-[13px] text-muted-foreground">
          {win ? `${t("невдалих спроб за")} ${win.hours} ${t("год")}${win.capped ? ` (${t("максимум, що є в журналі")})` : ""}` : t("спроб у доступному журналі")}
        </span>
      </div>
      {report.source === "partial" && <p className="mt-1 text-[12px] text-muted-foreground">{t("Прочитано лише частину джерел журналу.")}</p>}
      {suspects > 0 && (
        <p className="mt-2 rounded-[var(--r-mid)] bg-[var(--sev-high-bg)] px-3 py-2 text-[13px] text-[var(--sev-high-fg)]">
          {t("Є успішний вхід після серії невдалих спроб")}: {suspects}
        </p>
      )}
      <div className="mt-1">
        <TextLink onClick={onMore}>{t("Атаки й загрози")}</TextLink>
      </div>
    </div>
  );
}
