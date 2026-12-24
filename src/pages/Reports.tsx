import { useMemo, useState } from "react";
import { FileText, Download, Play, ShieldCheck, Bug, Crosshair, Siren } from "lucide-react";
import { api, useAppState , useHostSelection } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import {
  fmtWhen,
  type SecurityPosture,
  type ControlResult,
  type ControlDef,
  type Attestations,
  type VulnReport,
  type ThreatReport,
  type Incident,
} from "@/lib/types";
import { PageHeader, Panel, GhostButton, PrimaryButton, Kpi, ScoreRing, Track, SectionHeader, EmptyState, Tag, scoreTone, toneColor } from "@/components/ui";

type Bundle = {
  host: string;
  security: SecurityPosture;
  auto: ControlResult[];
  manual: ControlDef[];
  attest: Attestations;
  vulns: VulnReport;
  threats: ThreatReport;
  incidents: Incident[];
  version: string;
  at: number;
};

const FAMILIES = [
  { key: "CIS", re: /^CIS/, label: "CIS Benchmarks" },
  { key: "NIST", re: /^NIST/, label: "NIST 800-53" },
  { key: "ISO", re: /^ISO/, label: "ISO 27001" },
  { key: "GDPR", re: /^GDPR/, label: "GDPR" },
];

function coverage(bundle: Bundle) {
  const items: { framework: string; passed: boolean; evaluable: boolean }[] = [];
  for (const c of bundle.auto) items.push({ framework: c.framework, passed: c.status === "pass", evaluable: c.status !== "unknown" });
  for (const c of bundle.manual) {
    const a = bundle.attest[c.id];
    items.push({ framework: c.framework, passed: a?.status === "attested", evaluable: a?.status !== "na" && !!a });
  }
  return FAMILIES.map((f) => {
    const inF = items.filter((i) => f.re.test(i.framework) && i.evaluable);
    const passed = inF.filter((i) => i.passed).length;
    return { ...f, total: inF.length, passed, pct: inF.length ? Math.round((passed / inF.length) * 100) : 0 };
  }).filter((f) => f.total > 0);
}

export default function ReportsPage() {
  const { hosts } = useAppState();
  const { t, lang } = useI18n();
  const { settings } = useSettings();
  const [hostId, setHostId] = useHostSelection();
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [progress, setProgress] = useState("");

  const online = hosts.filter((h) => h.status === "online");
  const active = hostId ?? online[0]?.id ?? hosts[0]?.id ?? null;
  const hostObj = hosts.find((h) => h.id === active) ?? null;

  const generate = async () => {
    if (!active || !hostObj) return;
    setLoading(true);
    setErr("");
    setBundle(null);
    try {
      setProgress(t("Постура безпеки…"));
      const security = await api.security(active);
      setProgress(t("Контролі відповідності…"));
      const [{ controls: auto }, ctrls] = await Promise.all([api.complianceRun(active), api.complianceControls()]);
      setProgress(t("Скан вразливостей…"));
      const vulns = await api.vulns(active);
      setProgress(t("Аналіз загроз…"));
      const threats = await api.threats(active, settings.geoip);
      const incidents = (await api.listIncidents()).filter((i) => !i.hostId || i.hostId === active);
      setBundle({ host: hostObj.name, security, auto, manual: ctrls.manual, attest: ctrls.attest, vulns, threats, incidents, version: (await api.info().catch(() => null))?.version ?? "", at: Date.now() });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
      setProgress("");
    }
  };

  const cov = useMemo(() => (bundle ? coverage(bundle) : []), [bundle]);
  const posture = bundle ? Math.max(0, 100 - bundle.security.risk) : 0;

  const download = () => {
    if (!bundle) return;
    const html = buildHtml(bundle, cov, posture, t, lang);
    const blob = new Blob([html], { type: "text/html" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Glinko-report-${bundle.host}-${new Date().toISOString().slice(0, 10)}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (hosts.length === 0) {
    return (
      <>
        <PageHeader eyebrow={t("GRC · Звітність")} title={t("Звіти")} lede={t("Зведені звіти безпеки та відповідності стандартам.")} />
        <EmptyState icon={FileText} title={t("Немає хостів")} hint={t("Додай сервер, щоб згенерувати звіт.")} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={t("GRC · Звітність")}
        title={t("Звіти")}
        lede={t("Зводить постуру, комплаєнс, вразливості, загрози та інциденти в звіт із мапінгом на CIS / NIST / ISO / GDPR.")}
        action={
          <div className="flex items-center gap-2">
            <select aria-label={t("Хост")} value={active ?? ""} onChange={(e) => setHostId(e.target.value)} className="mono rounded-md border border-[var(--hairline)] bg-transparent px-3 py-2 text-[13px] outline-none focus:border-[var(--hairline-strong)]">
              {hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
            <PrimaryButton onClick={generate} disabled={loading}><Play className="h-3 w-3" /> {loading ? t("Генерую…") : t("Згенерувати звіт")}</PrimaryButton>
          </div>
        }
      />

      {loading ? (
        <Panel><div className="py-16 text-center text-[14.5px] text-muted-foreground">{progress || t("Збираю дані…")}</div></Panel>
      ) : err ? (
        <Panel><div className="mono py-10 text-center text-[14.5px] text-[var(--danger)]">{err}</div></Panel>
      ) : !bundle ? (
        <EmptyState icon={FileText} title={t("Звіт ще не згенеровано")} hint={t("Обери хост і натисни «Згенерувати звіт» — зберемо всі модулі й покриття стандартів.")} action={<PrimaryButton onClick={generate}>{t("Згенерувати звіт")}</PrimaryButton>} />
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="text-[14.5px] text-muted-foreground">{t("Звіт для")} <span className="font-medium text-foreground">{bundle.host}</span> · {fmtWhen(bundle.at)}</div>
            <GhostButton onClick={download}><Download className="h-3 w-3" /> {t("Завантажити HTML")}</GhostButton>
          </div>

          {/* Виконавче зведення */}
          <div className="grid grid-cols-1 gap-[var(--gap)] lg:grid-cols-[280px_1fr]">
            <Panel>
              <div className="flex items-center gap-5">
                <ScoreRing value={posture} size={104} color={toneColor(scoreTone(posture))} label={t("постура")} />
                <div>
                  <div className="eyebrow mb-1">{t("Загальна постура")}</div>
                  <div className="num text-xl font-medium" style={{ color: toneColor(scoreTone(posture)) }}>{posture}%</div>
                  <div className="mt-1 text-[12.5px] text-muted-foreground">{t("ризик")} {bundle.security.risk}</div>
                </div>
              </div>
            </Panel>
            <div className="grid grid-cols-2 gap-[var(--gap)] md:grid-cols-4">
              <Kpi label={t("Захищеність")} value={`${bundle.vulns.secScore}%`} icon={Bug} tone={scoreTone(bundle.vulns.secScore)} sub={`${bundle.vulns.vulnCount} ${t("вразливостей")}`} />
              <Kpi label={t("Провалені контролі")} value={bundle.auto.filter((c) => c.status === "fail").length} icon={ShieldCheck} tone="warning" sub={t("з авто")} />
              <Kpi label={t("Атаки (48 год)")} value={bundle.threats.total.toLocaleString()} icon={Crosshair} tone={bundle.threats.total > 1000 ? "critical" : "neutral"} />
              <Kpi label={t("Відкриті інциденти")} value={bundle.incidents.filter((i) => i.status !== "closed").length} icon={Siren} tone={bundle.incidents.some((i) => i.status !== "closed") ? "warning" : "ok"} />
            </div>
          </div>

          {/* Покриття стандартів — чекбари */}
          <Panel>
            <SectionHeader icon={ShieldCheck} title={t("Покриття стандартів")} sub={t("Частка виконаних контролів за фреймворками")} />
            <div className="grid gap-[var(--gap)] md:grid-cols-2">
              {cov.map((f) => (
                <div key={f.key}>
                  <div className="mb-1.5 flex items-center justify-between text-[13.5px]">
                    <span className="flex items-center gap-2">{f.label} <Tag>{f.key}</Tag></span>
                    <span className="num text-muted-foreground">{f.passed}/{f.total} · {f.pct}%</span>
                  </div>
                  <Track value={f.pct} tone={scoreTone(f.pct)} />
                </div>
              ))}
              {cov.length === 0 && <div className="text-[14.5px] text-muted-foreground">{t("Немає даних для мапінгу.")}</div>}
            </div>
          </Panel>

          {/* Ключові знахідки */}
          <div className="grid grid-cols-1 gap-[var(--gap)] xl:grid-cols-2">
            <Panel>
              <SectionHeader icon={Bug} title={t("Топ вразливостей")} />
              <ul className="space-y-2">
                {bundle.vulns.findings.filter((f) => f.status === "vuln").slice(0, 6).map((f) => (
                  <li key={f.id} className="flex items-start justify-between gap-3 text-[14.5px]">
                    <span className="min-w-0"><span className="truncate">{t(f.title)}</span><div className="mono text-[12px] text-muted-foreground">{f.remediation}</div></span>
                    <span className="shrink-0 text-[12px] font-medium" style={{ color: f.severity === "critical" || f.severity === "high" ? "var(--danger)" : "var(--warning)" }}>{t(SEV_UA[f.severity] ?? f.severity)}</span>
                  </li>
                ))}
                {bundle.vulns.vulnCount === 0 && <li className="text-[14.5px] text-muted-foreground">{t("Вразливостей не знайдено.")}</li>}
              </ul>
            </Panel>
            <Panel>
              <SectionHeader icon={Crosshair} title={t("Топ атакуючих")} />
              <ul className="space-y-1.5">
                {bundle.threats.attackers.slice(0, 6).map((a) => (
                  <li key={a.ip} className="mono flex items-center justify-between gap-2 text-[13.5px]">
                    <span className="truncate">{a.ip} {a.geo?.countryCode ? `· ${a.geo.countryCode}` : ""}</span>
                    <span className="shrink-0 text-[var(--danger)]">{a.count.toLocaleString()}</span>
                  </li>
                ))}
                {bundle.threats.attackers.length === 0 && <li className="text-[14.5px] text-muted-foreground">{t("Атак не зафіксовано.")}</li>}
              </ul>
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}

/* --------- Генерація standalone HTML-звіту --------- */

const SEV_UA: Record<string, string> = { critical: "критичний", high: "високий", medium: "середній", low: "низький", info: "інфо" };
const STATUS_UA: Record<string, string> = { open: "відкритий", investigating: "розслідується", mitigated: "локалізовано", closed: "закрито" };

/** Самодостатній файл: без скриптів і без зовнішніх ресурсів, у кольорах бренду, придатний для друку. */
function buildHtml(b: Bundle, cov: ReturnType<typeof coverage>, posture: number, t: (s: string) => string, lang: string): string {
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const T = (s: string) => esc(t(s));
  const col = (p: number) => (p >= 85 ? "#3d6a2c" : p >= 60 ? "#3e5c9a" : p >= 40 ? "#855a10" : "#a52e27");
  const bar = (pct: number) => `<div class="bar"><i style="width:${Math.max(0, Math.min(100, pct))}%;background:${col(pct)}"></i></div>`;
  const sev = (x: string) => `<span class="sev ${esc(x)}">${T(SEV_UA[x] ?? x)}</span>`;
  const table = (head: string[], rows: string[][], empty: string) =>
    `<table><thead><tr>${head.map((h) => `<th scope="col">${T(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${head.length}" class="m">${T(empty)}</td></tr>`}</tbody></table>`;
  const kpi = (label: string, value: string, color = "") => `<div class="kpi"><div class="l">${T(label)}</div><div class="v"${color ? ` style="color:${color}"` : ""}>${esc(value)}</div></div>`;

  const failed = b.auto.filter((c) => c.status === "fail");
  const bad = b.vulns.findings.filter((f) => f.status === "vuln");
  const unknown = b.vulns.findings.filter((f) => f.status === "unknown");
  const open = b.incidents.filter((i) => i.status !== "closed");
  const denied = b.threats.source === "denied";

  return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Glinko · ${esc(b.host)}</title>
<style>
*{box-sizing:border-box}
body{font:15px/1.55 Inter,ui-sans-serif,system-ui,"Segoe UI",sans-serif;color:#191c1a;margin:0;background:#f2eee6}
.wrap{max-width:960px;margin:0 auto;padding:48px 28px}
header{border-bottom:2px solid #984b2a;padding-bottom:20px;margin-bottom:28px}
.brand{font:600 15px "Source Serif 4",Inter,system-ui,sans-serif;color:#984b2a}
h1{font:600 34px/1.15 "Source Serif 4","Iowan Old Style",Georgia,serif;margin:8px 0 6px;color:#111311}
h2{font:600 22px/1.25 "Source Serif 4","Iowan Old Style",Georgia,serif;margin:36px 0 12px;color:#111311}
.m{color:#565a53}small{font-size:13px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.kpi{background:#fffdf9;border:1px solid #e0dacd;border-radius:14px;padding:16px}
.kpi .l{font-size:13px;color:#565a53}.kpi .v{font-size:28px;font-weight:500;margin-top:4px;font-variant-numeric:tabular-nums}
table{width:100%;border-collapse:collapse;font-size:14px;background:#fffdf9;border:1px solid #e0dacd}
th,td{text-align:left;padding:9px 12px;border-bottom:1px solid #e0dacd;vertical-align:top;overflow-wrap:anywhere}
th{font-weight:500;font-size:13px;color:#565a53}
.cov{display:grid;grid-template-columns:1fr 1fr;gap:16px}.cov div.r{display:flex;justify-content:space-between;font-size:14px;margin-bottom:5px}
.bar{background:#ebe6dc;border-radius:6px;height:8px;overflow:hidden}.bar i{display:block;height:100%}
.sev{font-weight:500;white-space:nowrap}.critical{color:#a52e27}.high{color:#a8521f}.medium{color:#855a10}.low,.info{color:#4b5d80}
.note{background:#fffdf9;border:1px solid #cdc5b5;border-radius:14px;padding:14px 16px;margin:20px 0}
footer{margin-top:40px;padding-top:16px;border-top:1px solid #cdc5b5;color:#565a53;font-size:13px}
@media(max-width:640px){.kpis,.cov{grid-template-columns:1fr 1fr}}
@media print{body{background:#fff}.wrap{padding:0;max-width:none}tr,.kpi,.note{break-inside:avoid}h2{break-after:avoid}}
</style></head><body><div class="wrap">
<header><div class="brand">Glinko by Altumptic</div>
<h1>${T("Звіт про безпеку й відповідність")}</h1>
<div class="m">${esc(b.host)}${b.security.osName ? ` · ${esc(b.security.osName)}` : ""} · ${esc(new Date(b.at).toLocaleString(lang))}</div></header>

<div class="kpis">${kpi("Постура", `${posture}%`, col(posture))}${kpi("Захищеність", `${b.vulns.secScore}%`, col(b.vulns.secScore))}${kpi("Вразливостей", String(b.vulns.vulnCount))}${kpi("Невдалих входів за 48 год", denied ? t("невідомо") : b.threats.total.toLocaleString(lang))}</div>

<div class="note">${T("Звіт показує стан налаштувань, які Glinko прочитав із хоста. Посилання на CIS, NIST, ISO 27001 і GDPR служать орієнтиром: це не сертифікація і не висновок аудитора.")}${unknown.length ? ` <b>${T("Не вдалося перевірити")}: ${unknown.length}.</b> ${unknown.map((u) => T(u.title)).join("; ")}.` : ""}${denied ? ` <b>${T("Журнал входів недоступний")}.</b>` : ""}</div>

<h2>${T("Покриття стандартів")}</h2>
<div class="cov">${cov.map((f) => `<div><div class="r"><span>${esc(f.label)}</span><span>${f.passed}/${f.total} · ${f.pct}%</span></div>${bar(f.pct)}</div>`).join("") || `<span class="m">${T("Немає даних")}</span>`}</div>

<h2>${T("Не виконані перевірки")} (${bad.length})</h2>
${table(["Серйозність", "Перевірка", "Категорія", "Як виправити"], bad.map((v) => [sev(v.severity), `${T(v.title)}<br><small class="m">${esc(v.detail)}</small>`, T(v.categoryLabel), `<small>${esc(v.remediation)}</small>`]), "Серед виконаних перевірок проблем не виявлено.")}

<h2>${T("Провалені контролі")} (${failed.length})</h2>
${table(["Стандарт", "Контроль", "Доказ"], failed.map((c) => [esc(c.framework), T(c.title), `<small class="m">${esc(c.evidence)}</small>`]), "Провалених контролів немає.")}

<h2>${T("Топ атакуючих")}</h2>
${table(["IP", "Спроб", "Країна", "Провайдер"], b.threats.attackers.slice(0, 12).map((a) => [esc(a.ip), a.count.toLocaleString(lang), esc(a.geo?.country || "—"), esc(a.geo?.isp || "—")]), denied ? "Журнал входів недоступний" : "Атак не зафіксовано.")}

<h2>${T("Відкриті інциденти")} (${open.length})</h2>
${table(["Серйозність", "Назва", "Статус"], open.map((i) => [sev(i.severity), esc(i.title), T(STATUS_UA[i.status] ?? i.status)]), "Відкритих інцидентів немає.")}

<footer>Glinko ${esc(b.version)} · AUDIT:NONE · altumptic.com</footer>
</div></body></html>`;
}
