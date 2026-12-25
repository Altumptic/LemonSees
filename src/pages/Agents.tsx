// «Агенти» (#/edr/agents): необовʼязковий легкий агент (POSIX sh, без root, лише читання). За замовчуванням агенти не потрібні —
// збирачем є SSH-сесія двигуна. Тут: хто з серверів має агента, його режим (pull/push), свіжість даних, розгортання й видалення.
import { useState } from "react";
import { Bot, Check, Copy, RefreshCw, Rocket, Terminal as TermIcon, Trash2 } from "lucide-react";
import { api, useAppState } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fmtWhen } from "@/lib/types";
import { statusMap } from "@/lib/hostStatus.js";
import { useOpenIncidents } from "@/lib/shell";
import { Button, CodeBlock, PageTitle, Segmented, StatTile, StatusLabel, TextLink, Unknown, Widget, tableCls, tdCls, thCls, trCls } from "@/components/kit";
import { Modal } from "@/components/ui";
import { LineChart, SERIES } from "@/components/charts";
import { useAgents } from "@/components/servers/useAgents";
import { agentIndex, agentLive, agentsSummary } from "@/components/servers/logic.js";
import { HostStatusLabel } from "@/components/servers/parts";

export default function AgentsPage() {
  const { hosts } = useAppState();
  const { t } = useI18n();
  const { agents, version, failed, reload } = useAgents();
  const inc = useOpenIncidents();
  const [deploy, setDeploy] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [focus, setFocus] = useState<string | null>(null);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setErr("");
    try {
      await fn();
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const idx = agentIndex(agents);
  const summary = agentsSummary(agents, hosts.length);
  const statuses = statusMap(hosts, inc.loaded ? inc.all : null);
  const list = agents ?? [];
  const sel = list.find((a) => a.hostId === focus) ?? list[0];
  const subtitle = summary
    ? summary.installed === 0
      ? t("Агенти не потрібні: збір іде по SSH. Легкий агент (POSIX sh, без root, лише читання) — необовʼязковий.")
      : `${summary.installed} ${t("з")} ${summary.total} ${t("серверів має агента")} · ${t("решта збирається по SSH")} · ${t("агент лише читає й нічого не змінює")}`
    : t("Агенти не потрібні: збір іде по SSH. Легкий агент (POSIX sh, без root, лише читання) — необовʼязковий.");
  const times = (ts: number[]) => ts.map((x) => new Date(x).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));

  return (
    <>
      <PageTitle title="Агенти" subtitle={subtitle} />
      {err && (
        <div role="alert" className="mb-4 rounded-[var(--r-card)] border border-[var(--alert-crit-border)] bg-[var(--alert-crit-bg)] px-4 py-3 text-[13.5px] text-[var(--foreground)]">
          {err}
        </div>
      )}
      {failed && (
        <div role="status" className="mb-4 rounded-[var(--r-card)] border border-[var(--alert-warn-border)] bg-[var(--alert-warn-bg)] px-4 py-3 text-[13.5px] text-[var(--foreground)]">
          {t("Список агентів зараз недоступний: двигун не відповів.")}
        </div>
      )}

      <div className="mb-4 grid grid-cols-1 gap-[var(--gap)] sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Встановлено" value={summary ? `${summary.installed} / ${summary.total}` : <Unknown />} caption="решта — агентлес по SSH" />
        <StatTile label="На звʼязку" value={summary ? summary.live : <Unknown />} caption="озвалися за останні 5 хвилин" />
        <StatTile label="Режим" value={summary ? `${summary.pull} / ${summary.push}` : <Unknown />} caption="Pull / Push" />
        <StatTile label="Версія агента" value={version || <Unknown />} caption="поточна версія, яку розгортає двигун" />
      </div>

      {hosts.length === 0 ? (
        <div className="card px-6 py-12 text-center">
          <Bot className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
          <h2 className="serif mt-3 text-[20px] text-[var(--fg-display)]">{t("Немає хостів")}</h2>
          <p className="mt-1.5 text-[14px] text-muted-foreground">{t("Спершу додай сервер — агент розгортається по SSH одним кліком.")}</p>
          <div className="mt-3">
            <TextLink to="edr/endpoints">{t("Сервери й агенти")}</TextLink>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-[var(--gap)] xl:grid-cols-[minmax(0,1fr)_360px]">
          <Widget title="Хости та агенти" caption="Хто збирає дані самостійно, а хто лише по SSH" more={{ label: "Сервери", to: "edr/endpoints" }} flush>
            <div className="overflow-x-auto">
              <table className={tableCls}>
                <thead>
                  <tr>
                    <th scope="col" className={`${thCls} pl-5`}>{t("Сервер")}</th>
                    <th scope="col" className={thCls}>{t("Збір даних")}</th>
                    <th scope="col" className={thCls}>{t("Останні дані")}</th>
                    <th scope="col" className={thCls}>{t("Агент")}</th>
                    <th scope="col" className={`${thCls} pr-5 text-right`}>{t("Дії")}</th>
                  </tr>
                </thead>
                <tbody>
                  {hosts.map((h) => {
                    const a = idx?.get(h.id);
                    const live = agentLive(a);
                    const st = statuses.get(h.id)!;
                    const selected = a != null && sel?.hostId === h.id;
                    return (
                      <tr key={h.id} className={trCls(selected, !!a)} onClick={() => a && setFocus(h.id)}>
                        <td className={`${tdCls} pl-5`}>
                          <div className="font-mono text-[13.5px] font-semibold text-[var(--fg-display)]">{h.name}</div>
                          <HostStatusLabel id={st.id} label={t(st.label)} />
                        </td>
                        <td className={`${tdCls} text-[13px]`}>
                          {a ? (
                            <>
                              <div>
                                SSH + {t("агент")} · {a.mode}
                              </div>
                              <div className="text-[12px] text-muted-foreground">
                                v{a.version} · {a.interval} {t("с")}
                              </div>
                            </>
                          ) : (
                            <div>{idx ? t("SSH · без агента") : "SSH"}</div>
                          )}
                        </td>
                        <td className={`${tdCls} whitespace-nowrap text-[13px]`}>{a ? (a.lastSeen ? fmtWhen(a.lastSeen) : t("ще без даних")) : "—"}</td>
                        <td className={tdCls}>
                          {a ? <StatusLabel tone={live ? "ok" : "warn"}>{live ? t("на звʼязку") : t("тихо")}</StatusLabel> : <span className="text-[13px] text-muted-foreground">{idx ? t("без агента") : "—"}</span>}
                        </td>
                        <td className={`${tdCls} pr-5`}>
                          <div className="flex items-center justify-end gap-1.5">
                            {a ? (
                              <>
                                <Button
                                  icon={RefreshCw}
                                  aria-label={`${t("Синхронізувати")} ${h.name}`}
                                  title={t("Синхронізувати")}
                                  className="!px-2.5"
                                  disabled={busy === h.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void act(h.id, () => api.syncAgent(h.id));
                                  }}
                                />
                                <Button
                                  icon={Trash2}
                                  aria-label={`${t("Видалити агента")} ${h.name}`}
                                  title={t("Видалити агента")}
                                  className="!px-2.5"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (confirm(t("Видалити агента з сервера?"))) void act(h.id, () => api.removeAgent(h.id));
                                  }}
                                />
                              </>
                            ) : (
                              <Button
                                icon={Rocket}
                                disabled={h.status !== "online" || !idx}
                                title={h.status !== "online" ? t("Немає звʼязку із сервером") : undefined}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeploy(h.id);
                                }}
                              >
                                {t("Розгорнути")}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Widget>

          <Widget title="Як це працює" caption="Агент необовʼязковий і нічого не змінює на сервері">
            <ol className="space-y-3 text-[13.5px] leading-relaxed text-muted-foreground">
              <li>
                <b className="text-[var(--foreground)]">Pull</b> — {t("агент пише телеметрію у ~/.lemonsees-agent, двигун забирає її по SSH. Вхідних портів не потрібно.")}
              </li>
              <li>
                <b className="text-[var(--foreground)]">Push</b> — {t("агент сам надсилає JSON на /api/agent/ingest з персональним токеном (бажано через HTTPS).")}
              </li>
              <li>{t("Встановлення — user crontab, без root і без демонів. Видалення прибирає все одним кліком.")}</li>
            </ol>
          </Widget>

          {sel && sel.samples.length > 1 && (
            <Widget className="xl:col-span-2" title={`${t("Телеметрія агента")} · ${sel.host}`} caption="Дані з агента, незалежно від SSH-сесії двигуна">
              <div className="grid gap-[var(--gap)] lg:grid-cols-2">
                <LineChart
                  series={[
                    { name: "CPU %", data: sel.samples.map((s) => s.cpu), color: SERIES[0] },
                    { name: t("Памʼять %"), data: sel.samples.map((s) => s.mem), color: SERIES[1] },
                    { name: t("Диск %"), data: sel.samples.map((s) => s.disk), color: SERIES[2] },
                  ]}
                  labels={times(sel.samples.map((s) => s.at))}
                  yMax={100}
                  yFmt={(v) => `${Math.round(v)}%`}
                  height={220}
                />
                <LineChart
                  series={[
                    { name: t("Невдалі SSH-входи"), data: sel.samples.map((s) => s.fails), color: "var(--danger)" },
                    { name: t("Слухаючі порти"), data: sel.samples.map((s) => s.listen), color: SERIES[3] },
                  ]}
                  labels={times(sel.samples.map((s) => s.at))}
                  height={220}
                />
              </div>
            </Widget>
          )}
        </div>
      )}

      {deploy && (
        <DeployModal
          hostId={deploy}
          hostName={hosts.find((h) => h.id === deploy)?.name ?? ""}
          onClose={() => setDeploy(null)}
          onDeploy={async (o) => {
            setBusy(deploy);
            setErr("");
            try {
              await api.deployAgent(deploy, o);
              await reload();
              setDeploy(null);
              return null;
            } catch (e) {
              return e as Error & { code?: string };
            } finally {
              setBusy(null);
            }
          }}
        />
      )}
    </>
  );
}

function DeployModal({ hostId, hostName, onClose, onDeploy }: { hostId: string; hostName: string; onClose: () => void; onDeploy: (o: { mode: "pull" | "push"; interval: number; pushUrl?: string; insecure?: boolean; exposeAddress?: boolean }) => Promise<(Error & { code?: string }) | null> }) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"pull" | "push">("pull");
  const [interval, setInterval_] = useState(30);
  const [pushUrl, setPushUrl] = useState(`${location.origin}/api/agent/ingest`);
  const [insecure, setInsecure] = useState(false);
  const [cmd, setCmd] = useState("");
  const [copied, setCopied] = useState(false);
  const [failure, setFailure] = useState<(Error & { code?: string }) | null>(null);
  const [expose, setExpose] = useState(false);
  const [asked, setAsked] = useState(false); // двигун уже відмовив через адресу: показуємо явний вибір
  const opts = { mode, interval, pushUrl: mode === "push" ? pushUrl : "", insecure, exposeAddress: mode === "push" && expose };
  const fail = (e: (Error & { code?: string }) | null) => {
    setFailure(e);
    if (e?.code === "exposes-address") setAsked(true);
  };
  return (
    <Modal title={`${t("Розгорнути агента")} · ${hostName}`} onClose={onClose} wide>
      <div className="space-y-4">
        <Segmented
          ariaLabel="Режим агента"
          value={mode}
          onChange={(v) => setMode(v as "pull" | "push")}
          items={[
            { id: "pull", label: `Pull · ${t("двигун забирає по SSH")}` },
            { id: "push", label: `Push · ${t("агент надсилає сам")}` },
          ]}
        />
        <label className="block">
          <div className="mb-1.5 text-[13.5px] font-medium">
            {t("Інтервал збору")}: {interval} s
          </div>
          <input type="range" min={10} max={60} step={5} value={interval} onChange={(e) => setInterval_(parseInt(e.target.value, 10))} className="shok-range w-full" />
        </label>
        {mode === "push" && (
          <>
            <label className="block">
              <div className="mb-1.5 text-[13.5px] font-medium">{t("URL двигуна для прийому")}</div>
              <input value={pushUrl} onChange={(e) => setPushUrl(e.target.value)} className="h-10 w-full rounded-[var(--r-btn)] border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 font-mono text-[13.5px] outline-none focus:border-[var(--primary)]" />
            </label>
            <label className="flex min-h-[34px] items-center gap-2 text-[14px]">
              <input type="checkbox" checked={insecure} onChange={(e) => setInsecure(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
              {t("Самопідписаний сертифікат двигуна")}
            </label>
            {asked && (
              <label className="flex min-h-[34px] items-center gap-2 text-[14px]">
                <input type="checkbox" checked={expose} onChange={(e) => setExpose(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
                {t("Усе одно записати пряму адресу: сервер її запамʼятає")}
              </label>
            )}
          </>
        )}
        {cmd && (
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[13.5px] font-medium">
              <span className="flex items-center gap-1.5">
                <TermIcon className="h-4 w-4" aria-hidden /> {t("Команда для ручного встановлення")}
              </span>
              <Button
                icon={copied ? Check : Copy}
                onClick={() => {
                  void navigator.clipboard?.writeText(cmd);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                }}
              >
                {copied ? t("Скопійовано") : t("Копіювати")}
              </Button>
            </div>
            <CodeBlock ariaLabel="Команда для ручного встановлення" maxHeight={224}>
              {cmd}
            </CodeBlock>
          </div>
        )}
        {failure && (
          <p role="alert" className="text-[13.5px] text-[var(--danger)]">
            {failure.message}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button icon={TermIcon} onClick={() => { setCmd(""); fail(null); api.agentCommand(hostId, opts).then((r) => setCmd(r.command)).catch(fail); }}>
            {t("Показати команду")}
          </Button>
          <Button variant="primary" icon={Rocket} onClick={() => { fail(null); void onDeploy(opts).then(fail); }}>
            {t("Розгорнути по SSH")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
