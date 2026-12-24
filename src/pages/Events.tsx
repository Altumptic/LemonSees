import { useEffect, useRef, useState } from "react";
import { ScrollText, RefreshCw, FileText } from "lucide-react";
import { api, useAppState , useHostSelection } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fmtWhen, type AuditEvent } from "@/lib/types";
import { hashParam } from "@/nav";
import { PageHeader, HostBar, Panel, GhostButton, SectionHeader, Histogram, EmptyState, Tag, Notice } from "@/components/ui";

const UNIX_LOGS = ["/var/log/syslog", "/var/log/auth.log", "/var/log/kern.log", "/var/log/nginx/access.log", "/var/log/nginx/error.log", "/var/log/dpkg.log"];
/** Типові журнали кожної ОС. `journal` — системний журнал (journald або unified log), `eventlog:` — журнал подій Windows. */
const LOGS: Record<string, string[]> = {
  linux: ["journal", ...UNIX_LOGS],
  darwin: ["journal", "/var/log/system.log", "/var/log/install.log", "/var/log/wifi.log"],
  bsd: ["/var/log/messages", "/var/log/auth.log", "/var/log/authlog", "/var/log/daemon", "/var/log/security"],
  windows: ["eventlog:System", "eventlog:Security", "eventlog:Application", "eventlog:Microsoft-Windows-Windows Defender/Operational", "eventlog:Microsoft-Windows-PowerShell/Operational", "eventlog:OpenSSH/Operational"],
};
const logsFor = (os?: string) => LOGS[os ?? "linux"] ?? LOGS.bsd;
const logName = (l: string) => l.replace("/var/log/", "").replace("eventlog:", "").replace("Microsoft-Windows-", "").replace("/Operational", "");

function lineTone(l: string): string | undefined {
  if (/\b(error|fail|failed|denied|refused|critical|fatal)\b/i.test(l)) return "var(--danger)";
  if (/\b(warn|warning|invalid)\b/i.test(l)) return "var(--warning)";
  if (/\b(accepted|success|started|listening)\b/i.test(l)) return "var(--success)";
  return undefined;
}

export default function EventsPage() {
  const { hosts } = useAppState();
  const { t } = useI18n();
  const [hostId, setHostId] = useHostSelection();
  const [path, setPath] = useState("");
  const [custom, setCustom] = useState("");
  const [lines, setLines] = useState<string[]>([]);
  const [readable, setReadable] = useState(true);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const logRef = useRef<HTMLDivElement>(null);
  // Пошук із верхньої панелі (ip:… / user:…) приходить у хеші: #/siem/events?ip=… — фільтр по завантажених рядках (без регістру, * ігнорується)
  const fromHash = () => (hashParam("ip") || hashParam("user")).replace(/\*/g, "");
  const [filter, setFilter] = useState(fromHash);
  useEffect(() => {
    const on = () => setFilter(fromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const needle = filter.trim().toLowerCase();
  const shown = needle ? lines.filter((l) => l.toLowerCase().includes(needle)) : lines;

  const active = hostId ?? hosts.find((h) => h.status === "online")?.id ?? hosts[0]?.id ?? null;
  const host = hosts.find((h) => h.id === active);
  const logs = logsFor(host?.metrics?.os);
  // Журнал, якого на цій ОС немає, замінюється першим типовим для неї
  const current = custom || (logs.includes(path) ? path : logs[0]);

  const tail = (id: string, p: string) => {
    setLoading(true);
    setErr("");
    api.logtail(id, p, 300).then((r) => { setLines(r.lines); setReadable(r.readable !== false); }).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => {
    if (active) tail(active, current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, path, host?.metrics?.os]);
  useEffect(() => {
    api.audit(300).then((r) => setAudit(r.events)).catch(() => {});
  }, []);

  const sev = lines.reduce(
    (a, l) => {
      const tone = lineTone(l);
      if (tone === "var(--danger)") a.error++;
      else if (tone === "var(--warning)") a.warn++;
      else if (tone === "var(--success)") a.ok++;
      else a.other++;
      return a;
    },
    { error: 0, warn: 0, ok: 0, other: 0 },
  );
  const sevTotal = Math.max(1, lines.length);

  // Гістограма подій застосунку за часом (30 бакетів)
  const buckets = (() => {
    if (audit.length < 2) return audit.length ? [audit.length] : [];
    const times = audit.map((e) => e.at);
    const min = Math.min(...times);
    const max = Math.max(...times);
    const span = Math.max(1, max - min);
    const N = 30;
    const b = new Array(N).fill(0);
    for (const at of times) b[Math.min(N - 1, Math.floor(((at - min) / span) * N))]++;
    return b;
  })();
  useEffect(() => {
    // Прокручується лише вікно журналу, а не вся сторінка
    const box = logRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [lines]);

  if (hosts.length === 0) return <EmptyState icon={ScrollText} title={t("Немає хостів")} hint={t("Додай сервер, щоб дивитись його логи.")} />;

  return (
    <>
      <PageHeader eyebrow="SIEM" title={t("Події")} lede={t("Логи хоста та журнал подій застосунку в одному місці.")} />
      <HostBar hosts={hosts} value={active} onChange={setHostId} onRefresh={() => active && tail(active, current)} loading={loading} />

      <div className="grid grid-cols-1 items-start gap-[var(--gap)] xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <SectionHeader
            icon={FileText}
            title={t("Перегляд логів")}
            sub={<span className="mono">{current}</span>}
          />
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {logs.map((l) => (
              <GhostButton key={l} active={current === l} onClick={() => { setCustom(""); setPath(l); }}>
                <span className="mono text-[12px]">{l === "journal" ? t("системний журнал") : logName(l)}</span>
              </GhostButton>
            ))}
            <input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && active && tail(active, current)}
              aria-label={t("Інший журнал")}
              placeholder={host?.metrics?.os === "windows" ? "eventlog:…" : "/var/log/…"}
              className="mono w-40 rounded-md border border-[var(--hairline)] bg-transparent px-2 py-1 text-[12.5px] outline-none focus:border-[var(--hairline-strong)]"
            />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label={t("Фільтр")}
              placeholder={t("Фільтр")}
              className="mono w-40 rounded-md border border-[var(--hairline)] bg-transparent px-2 py-1 text-[12.5px] outline-none focus:border-[var(--hairline-strong)]"
            />
          </div>
          {!readable && !err && (
            <Notice title={t("Журнал недоступний повністю")}>{t("Обліковий запис не має прав читати цей журнал або його немає. Порожній список тут не означає, що подій не було.")}</Notice>
          )}
          {/* Зведення важливості логів */}
          <div className="mb-3">
            <div className="mb-1.5 flex items-center gap-3 text-[12px] text-muted-foreground font-medium">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[var(--danger)]" />{t("помилки")} {sev.error}</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[var(--warning)]" />{t("увага")} {sev.warn}</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[var(--success)]" />ok {sev.ok}</span>
              <span className="ml-auto">{needle ? `${shown.length} / ${lines.length}` : lines.length} {t("рядків")}</span>
            </div>
            <div className="flex h-2 w-full overflow-hidden rounded-[1px]">
              <div style={{ width: `${(sev.error / sevTotal) * 100}%`, background: "var(--danger)" }} />
              <div style={{ width: `${(sev.warn / sevTotal) * 100}%`, background: "var(--warning)" }} />
              <div style={{ width: `${(sev.ok / sevTotal) * 100}%`, background: "var(--success)" }} />
              <div style={{ width: `${(sev.other / sevTotal) * 100}%`, background: "var(--hairline-strong)" }} />
            </div>
          </div>
          {err ? (
            <div className="mono rounded-lg border border-[var(--danger)]/40 px-3 py-3 text-[13.5px] text-[var(--danger)]">{err}</div>
          ) : (
            <div ref={logRef} tabIndex={0} role="region" aria-label={t("Журнал подій")} className="mono h-[520px] overflow-auto rounded-lg border border-[var(--hairline)] bg-[var(--code-bg)] p-3 text-[13px] leading-relaxed">
              {shown.map((l, i) => (
                <div key={i} style={{ color: lineTone(l) }} className={lineTone(l) ? "" : "text-muted-foreground"}>{l || " "}</div>
              ))}
            </div>
          )}
        </Panel>

        <Panel>
          <SectionHeader icon={ScrollText} title={t("Події застосунку")} sub={t("Дії аналітика й авто-детекти")} />
          {buckets.length > 1 && (
            <div className="mb-4">
              <Histogram buckets={buckets} height={48} color="var(--primary)" />
              <div className="mt-1 flex justify-between text-[11px] text-muted-foreground font-medium">
                <span>{audit.length ? fmtWhen(Math.min(...audit.map((e) => e.at))) : ""}</span>
                <span>{t("зараз")}</span>
              </div>
            </div>
          )}
          {audit.length === 0 ? (
            <div className="py-6 text-center text-[14.5px] text-muted-foreground">{t("Поки тихо.")}</div>
          ) : (
            <ul tabIndex={0} aria-label={t("Події застосунку")} className="max-h-[560px] space-y-2 overflow-y-auto pr-2">
              {audit.map((e, i) => (
                <li key={i} className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] pb-2 text-[13px] last:border-0">
                  <span className="mono flex min-w-0 flex-col">
                    <span className={e.action.startsWith("incident.auto") ? "text-[var(--danger)]" : "text-foreground/85"}>{e.action}</span>
                    {e.target && <span className="truncate text-muted-foreground" title={e.target}>{e.target}</span>}
                  </span>
                  <span className="mono shrink-0 text-muted-foreground">{fmtWhen(e.at)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex items-center gap-1.5 text-[12px] text-muted-foreground font-medium">
            <Tag>SIEM</Tag> {t("логи хоста + журнал застосунку")}
          </div>
        </Panel>
      </div>
    </>
  );
}
