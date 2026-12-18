// Постура безпеки хоста по SSH (агентлес): порти, сесії, невдалі входи, брандмауер, оновлення, sshd.
// Усе, чого не вдалося дізнатися, — null: інтерфейс показує «невідомо», а не 0 чи «вимкнено».
import { collectFacts } from "./facts.js";
import { runChecks } from "./checks.js";
import { countRecentFailed } from "./threats.js";

const POINTS = { critical: 20, high: 14, medium: 7, low: 2 };
const LEVEL = { critical: "critical", high: "warning", medium: "warning", low: "info" };

export function postureReport(f, failed = null) {
  const checks = runChecks(f);
  const findings = checks.filter((c) => c.status === "bad").map((c) => ({ severity: LEVEL[c.severity], check: c.id, text: c.title, detail: c.evidence }));
  let risk = checks.filter((c) => c.status === "bad").reduce((a, c) => a + POINTS[c.severity], 0);
  if (failed > 10) {
    risk += failed > 50 ? 10 : 5;
    findings.push({ severity: failed > 50 ? "warning" : "info", text: "Невдалі спроби входу за 24 години", detail: String(failed) });
  }
  risk = Math.min(100, risk);
  const order = { critical: 0, warning: 1, info: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const set = f.sshd?.set ?? {};
  const known = checks.filter((c) => c.status !== "unknown");
  return {
    os: f.os,
    osName: f.pretty,
    admin: f.admin,
    risk,
    grade: risk >= 60 ? "critical" : risk >= 35 ? "warning" : risk >= 15 ? "info" : "ok",
    findings,
    unknowns: checks.filter((c) => c.status === "unknown").map((c) => c.title),
    score: known.length ? Math.round((known.filter((c) => c.status === "ok").length / known.length) * 100) : 0,
    ports: f.ports ?? [],
    portsKnown: f.ports !== null,
    publicPortCount: (f.ports ?? []).filter((p) => p.public).length,
    sessions: f.sessions,
    lastLogins: f.lastLogins,
    failedLogins: failed,
    firewall: { tool: f.firewall?.tool ?? "", active: f.firewall ? f.firewall.active : null },
    updates: f.updates ? f.updates.all : null,
    securityUpdates: f.updates ? f.updates.sec : null,
    suid: f.suid,
    ssh: {
      source: f.sshd?.source ?? "none",
      rootLogin: set.permitrootlogin ?? "unknown",
      passwordAuth: set.passwordauthentication ?? "unknown",
      emptyPasswords: set.permitemptypasswords ?? "unknown",
      x11: set.x11forwarding ?? "unknown",
      maxAuthTries: set.maxauthtries ?? "",
    },
    fail2ban: f.banner ?? null,
    at: Date.now(),
  };
}

export async function collectSecurity(conn) {
  const [facts, failed] = await Promise.all([collectFacts(conn), countRecentFailed(conn).catch(() => null)]);
  return postureReport(facts, failed);
}
