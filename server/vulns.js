// Аналіз вразливостей: конфігурація, експозиція та стан патчів хоста (у стилі легкого Lynis). Linux, macOS, BSD, Windows.
// Не CVE-сканер. Перевірки спільні з постурою й комплаєнсом: server/checks.js.
import { collectFacts } from "./facts.js";
import { CATEGORIES, runChecks } from "./checks.js";

const SEV_WEIGHT = { critical: 25, high: 15, medium: 8, low: 3, info: 1 };

export function vulnReport(facts) {
  const findings = runChecks(facts).map((c) => ({
    id: c.id,
    title: c.title,
    category: c.cat,
    categoryLabel: CATEGORIES[c.cat],
    severity: c.severity,
    status: c.status === "bad" ? "vuln" : c.status,
    detail: c.evidence,
    remediation: c.fix,
  }));
  const vulns = findings.filter((f) => f.status === "vuln");
  const evaluable = findings.filter((f) => f.status !== "unknown");
  const passed = evaluable.length - vulns.length;
  const risk = Math.min(100, vulns.reduce((a, v) => a + (SEV_WEIGHT[v.severity] || 1), 0));
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const v of vulns) bySeverity[v.severity]++;
  const categories = Object.keys(CATEGORIES)
    .map((cat) => {
      const inCat = evaluable.filter((f) => f.category === cat);
      const okCount = inCat.filter((f) => f.status === "ok").length;
      return { cat, label: CATEGORIES[cat], total: inCat.length, passed: okCount, pct: inCat.length ? Math.round((okCount / inCat.length) * 100) : 0 };
    })
    .filter((c) => c.total > 0);
  return {
    secScore: evaluable.length ? Math.round((passed / evaluable.length) * 100) : 0,
    risk,
    grade: risk >= 60 ? "critical" : risk >= 35 ? "warning" : risk >= 15 ? "info" : "ok",
    findings,
    vulnCount: vulns.length,
    // Скільки перевірок не вдалося виконати: оцінка без цього числа виглядала б повнішою, ніж вона є
    unknownCount: findings.length - evaluable.length,
    checked: evaluable.length,
    admin: facts.admin,
    bySeverity,
    categories,
    os: facts.pretty || facts.os,
    at: Date.now(),
  };
}

export const scanVulns = async (conn) => vulnReport(await collectFacts(conn));
