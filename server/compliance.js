// Комплаєнс: автоматичні контролі (CIS-подібні) перевіряються по SSH, ручні (governance) атестує аналітик, стан зберігається локально.
// Автоматичні контролі — ті самі перевірки, що й у вразливостях (server/checks.js): дві сторінки не можуть показати різне.
// Номери ISO/IEC 27001 — за редакцією 2022 року.
import { collectFacts } from "./facts.js";
import { CHECKS, runChecks } from "./checks.js";

const SEVERITY = { critical: "critical", high: "warning", medium: "warning", low: "info" };

export const AUTO_CONTROLS = CHECKS.filter((c) => c.framework).map((c) => ({ id: c.id, title: c.title, framework: c.framework, severity: SEVERITY[c.severity], os: c.os }));

// Ручні контролі (governance) — атестує аналітик, зберігається локально.
export const MANUAL_CONTROLS = [
  { id: "m-access-review", title: "Перегляд доступів проводиться щоквартально", framework: "ISO 27001 A.5.18", severity: "warning" },
  { id: "m-backups", title: "Резервні копії налаштовані й протестовані", framework: "ISO 27001 A.8.13", severity: "critical" },
  { id: "m-ir-plan", title: "План реагування на інциденти задокументовано", framework: "NIST IR-8", severity: "warning" },
  { id: "m-retention", title: "Політику зберігання даних визначено", framework: "GDPR Art.5", severity: "info" },
  { id: "m-mfa", title: "MFA для адмін-доступу увімкнено", framework: "NIST IA-2", severity: "critical" },
  { id: "m-vuln-scan", title: "Сканування вразливостей за розкладом", framework: "NIST RA-5", severity: "warning" },
  { id: "m-central-log", title: "Логування/моніторинг централізовано", framework: "NIST AU-6", severity: "info" },
  { id: "m-encryption", title: "Шифрування чутливих даних у спокої", framework: "ISO 27001 A.8.24", severity: "warning" },
];

export const controlResults = (facts) =>
  runChecks(facts)
    .filter((c) => c.framework)
    .map((c) => ({ id: c.id, title: c.title, framework: c.framework, severity: SEVERITY[c.severity], status: c.status === "ok" ? "pass" : c.status === "bad" ? "fail" : "unknown", evidence: c.evidence }));

export const runAuto = async (conn) => controlResults(await collectFacts(conn));
