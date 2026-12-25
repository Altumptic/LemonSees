// Розширення двигуна Glinko 3.1: мережа/приватність, інтеграції (у т.ч. Wazuh), агенти, власні правила.
import crypto from "node:crypto";
import { core } from "./core/index.js";
import {
  loadNetwork,
  saveNetwork,
  publicNetwork,
  loadIntegrations,
  saveIntegrations,
  publicIntegration,
  loadRules,
  saveRules,
  loadAgents,
  saveAgents,
  sanitizeIncident,
} from "./config.js";
import { setNetConfig, egressCheck, getNetConfig, proxyEnabled, parseEnvProxy, lockNetwork, unlockedNetwork, restorePlan } from "./netproxy.js";
import { vaultInfo, encryptBackup, decryptBackup } from "./vault.js";
import { GEO_PROVIDER } from "./geoip.js";
import { CATALOG, sanitizeIntegration, dispatch, wazuhPull, integrationDestinations } from "./integrations.js";
import { AGENT_VERSION, checkPushUrl, checkPushRoute, installCommand, uninstallCommand, statusCommand, parseStatus, newAgentToken, sanitizeSample } from "./agent.js";
import { authEnabled } from "./auth.js";
import { osOf } from "./platform.js";
import { say } from "./alertlang.js";
import { fetchRuleLines, ruleApplies, EVENTLOG_RE } from "./logs.js";
import { exportRules, parseRuleFile, rulePacks, MAX_RULES } from "./rulefile.js";

const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/* ---------------- Шаблони правил виявлення ---------------- */

export const RULE_PRESETS = [
  { name: "Невдалі sudo", source: "journal", pattern: "sudo.*(authentication failure|incorrect password)", threshold: 3, windowMin: 15, severity: "high", technique: "T1548", category: "privilege-escalation" },
  { name: "Створено нового користувача", source: "journal", pattern: "useradd.*new user", threshold: 1, windowMin: 60, severity: "medium", technique: "T1136", category: "persistence" },
  { name: "Вхід root по SSH", source: "journal", pattern: "Accepted .* for root from", threshold: 1, windowMin: 60, severity: "high", technique: "T1078", category: "credential access" },
  { name: "OOM killer", source: "journal", pattern: "Out of memory: Killed process", threshold: 1, windowMin: 30, severity: "medium", technique: "T1499", category: "downtime" },
  { name: "Segfault процесів", source: "journal", pattern: "segfault at", threshold: 5, windowMin: 30, severity: "low", technique: "T1203", category: "malware" },
  { name: "Сплеск блокувань UFW", source: "journal", pattern: "UFW BLOCK", threshold: 500, windowMin: 10, severity: "medium", technique: "T1595", category: "recon / scan" },
  { name: "Зміни crontab", source: "journal", pattern: "crontab.*(REPLACE|BEGIN EDIT)", threshold: 1, windowMin: 60, severity: "medium", technique: "T1053", category: "persistence" },
  { name: "Встановлення пакетів", source: "file", path: "/var/log/dpkg.log", pattern: " install ", threshold: 1, windowMin: 60, severity: "low", technique: "T1072", category: "misconfiguration" },
  // Windows: за номером події, бо текст подій перекладений мовою системи
  { name: "Windows: журнал безпеки очищено", source: "eventlog", path: "Security", pattern: "EventID=1102 ", threshold: 1, windowMin: 60, severity: "critical", technique: "T1070", category: "defense-evasion" },
  { name: "Windows: встановлено нову службу", source: "eventlog", path: "System", pattern: "EventID=7045 ", threshold: 1, windowMin: 60, severity: "medium", technique: "T1543", category: "persistence" },
  { name: "Windows: створено користувача", source: "eventlog", path: "Security", pattern: "EventID=4720 ", threshold: 1, windowMin: 60, severity: "high", technique: "T1136", category: "persistence" },
  { name: "Windows: додано до групи з правами", source: "eventlog", path: "Security", pattern: "EventID=47(28|32|56) ", threshold: 1, windowMin: 60, severity: "high", technique: "T1098", category: "privilege-escalation" },
  { name: "Windows: блокування облікового запису", source: "eventlog", path: "Security", pattern: "EventID=4740 ", threshold: 1, windowMin: 60, severity: "medium", technique: "T1110", category: "credential access" },
  { name: "Windows: Defender знайшов загрозу", source: "eventlog", path: "Microsoft-Windows-Windows Defender/Operational", pattern: "EventID=(1006|1116) ", threshold: 1, windowMin: 60, severity: "high", technique: "T1204", category: "malware" },
  { name: "Windows: захист Defender вимкнено", source: "eventlog", path: "Microsoft-Windows-Windows Defender/Operational", pattern: "EventID=(5001|5010|5012) ", threshold: 1, windowMin: 60, severity: "critical", technique: "T1562", category: "defense-evasion" },
  { name: "Windows: аварійне перезавантаження", source: "eventlog", path: "System", pattern: "EventID=(41|1001|6008) ", threshold: 1, windowMin: 60, severity: "medium", technique: "T1529", category: "downtime" },
];

/** Без невидимих символів і символів зміни напрямку: назва з чужого файлу правил має читатися так, як записана. */
const visible = (s) => String(s || "").replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "").trim();

function sanitizeRule(r, existing) {
  const sev = ["critical", "high", "medium", "low", "info"];
  const rule = {
    id: existing?.id ?? r.id ?? "rule_" + crypto.randomBytes(4).toString("hex"),
    name: visible(r.name).slice(0, 120),
    enabled: r.enabled !== false,
    source: ["journal", "file", "eventlog"].includes(r.source) ? r.source : "journal",
    path: String(r.path || "").trim().slice(0, 300),
    pattern: String(r.pattern || "").slice(0, 500),
    ignoreCase: r.ignoreCase === true,
    threshold: Math.max(1, Math.min(1e6, parseInt(r.threshold, 10) || 1)),
    windowMin: Math.max(1, Math.min(1440, parseInt(r.windowMin, 10) || 15)),
    groupBy: ["none", "ip", "user"].includes(r.groupBy) ? r.groupBy : "none",
    severity: sev.includes(r.severity) ? r.severity : "medium",
    technique: String(r.technique || "").trim().slice(0, 16),
    category: visible(r.category).slice(0, 60),
    hosts: Array.isArray(r.hosts) ? r.hosts.map(String) : [],
    lastHit: existing?.lastHit ?? null,
  };
  if (!rule.name) throw new Error("Вкажи назву правила");
  if (!rule.pattern) throw new Error("Вкажи шаблон (регулярний вираз)");
  // Ядро (Rust regex) не підтримує зворотні посилання та lookaround — відсікаємо одразу, а не під час перевірки
  const viaCore = core.available();
  if (!viaCore) {
    try {
      new RegExp(rule.pattern); // лише перевірка запису: на журналах цей вираз у JavaScript не виконується
    } catch {
      throw new Error("Некоректний регулярний вираз");
    }
  } else {
    const t = core.rules("", [{ id: "check", pattern: rule.pattern, threshold: 1, window_min: rule.windowMin }]);
    if (t?.error) throw new Error(`Шаблон не підтримується рушієм (лінійні регулярні вирази): ${String(t.error.message).split("\n").pop()}`);
  }
  if (rule.source === "file" && !rule.path.startsWith("/")) throw new Error("Вкажи абсолютний шлях до файлу журналу");
  if (rule.source === "eventlog" && rule.path && !EVENTLOG_RE.test(rule.path)) throw new Error("Некоректна назва журналу");
  return rule;
}

/** Без ядра рахує віддалений `grep -E`: він не знає `(?:…)` і `\\d`, а для підрахунку рядків вони рівні `(…)` і `[0-9]`. */
export const toEre = (p) => p.replace(/\\.|\[(?:\^?\]?(?:\\.|[^\]\\])*)\]|\(\?:/g, (m) => (m === "(?:" ? "(" : m === "\\d" ? "[0-9]" : m));

function ruleCommand(rule) {
  const pat = `${rule.ignoreCase ? "-i " : ""}-e ${q(toEre(rule.pattern))}`;
  // `-e` — шаблон, що починається з «-», не стає опцією grep
  if (rule.source === "file") return `timeout 15 tail -n 20000 ${q(rule.path)} 2>/dev/null | grep -cE ${pat} || true`;
  return `timeout 20 journalctl --since "-${rule.windowMin}min" --no-pager 2>/dev/null | grep -cE ${pat} || true`;
}

/**
 * Кількість збігів правила за його вікно: { count, readable } або null, якщо правило не для цієї ОС.
 * Регулярний вираз виконує Rust-ядро (лінійний час). Без ядра — резервний віддалений grep (лише Unix).
 */
export async function ruleCount(conn, rule) {
  const os = await osOf(conn);
  if (!ruleApplies(rule, os)) return null;
  if (core.available()) {
    const raw = await fetchRuleLines(conn, rule);
    const r = core.rules(raw.text, [{ id: "r", pattern: rule.pattern, threshold: rule.threshold, window_min: rule.windowMin, group_by: rule.groupBy || "none", ignore_case: !!rule.ignoreCase }], { now_ms: raw.nowMs, tz_offset_min: raw.tz });
    // З group_by рахуємо найактивнішу групу (одна IP/один користувач), а не суму по всіх
    if (r?.results?.[0]) return { count: rule.groupBy && rule.groupBy !== "none" ? r.results[0].top_group : r.results[0].in_window, readable: raw.readable };
  }
  if (os === "windows") throw new Error("Правила для Windows потребують Rust-ядра");
  const { stdout } = await conn.exec(ruleCommand(rule), { timeout: 30000 });
  return { count: parseInt(stdout.trim(), 10) || 0, readable: true };
}

/* ---------------- Підключення ---------------- */

export function mountExtensions(app, ctx) {
  // ctx: { hosts(), conns, addIncident(inc), audit(action,target,meta), saveHosts(), onAuth? }
  // GLINKO_SOCKS5=host:port (старе ім'я LEMONSEES_SOCKS5 теж діє) (Docker/Tor): проксі + kill switch задає середовище, з UI чи API це не послабити.
  // Некоректне значення кидає виняток: двигун не стартує без захисту, який оператор просив.
  const envProxy = parseEnvProxy();
  let network = loadNetwork();
  setNetConfig(lockNetwork(network, envProxy));
  if (envProxy) ctx.audit?.("network.env", `socks5://${envProxy.host}:${envProxy.port}`, { killSwitch: true });
  let integrations = loadIntegrations();
  let rules = loadRules();
  let agents = loadAgents(); // hostId -> {mode, token, interval, pushUrl, installedAt}
  const pushed = new Map(); // hostId -> samples[]
  const wazuhCache = new Map(); // integrationId -> pull result
  const hostName = (id) => ctx.hosts().find((h) => h.id === id)?.name || id;

  const setStatus = (id, st) => {
    integrations = integrations.map((i) => (i.id === id ? { ...i, lastStatus: { ...st, at: Date.now() } } : i));
    saveIntegrations(integrations);
  };
  const send = (event) => dispatch(integrations, event, { onStatus: setStatus }).catch(() => []);

  /* ----- Мережа та безпека ----- */

  app.get("/api/network", (req, res) => res.json(publicNetwork(lockNetwork(network, envProxy))));
  app.put("/api/network", (req, res) => {
    try {
      // під замком середовища на диск іде лише те, що аналітик може змінювати; заблоковані поля лишаються як є
      const body = unlockedNetwork(req.body || {}, network, envProxy);
      // чого запит не назвав, лишається як було: часткове оновлення не знімає захист
      network = saveNetwork({ ...network, ...body }, network);
      setNetConfig(lockNetwork(network, envProxy));
      ctx.audit("network.update", proxyEnabled(network.proxy) ? `${network.proxy.type}://${network.proxy.host}:${network.proxy.port}` : "direct", { killSwitch: network.killSwitch, requireProxy: network.requireProxy });
      ctx.reconnectAll?.();
      res.json(publicNetwork(lockNetwork(network, envProxy)));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.post("/api/network/test", async (req, res) => {
    try {
      res.json(await egressCheck());
    } catch (e) {
      res.status(502).json({ error: e.cause?.message || e.message });
    }
  });
  app.get("/api/security/status", (req, res) => {
    const n = getNetConfig();
    res.json({
      vault: vaultInfo(),
      storage: ctx.storage(),
      tls: !!ctx.tls,
      auth: authEnabled(),
      proxy: proxyEnabled() ? { type: n.proxy.type, host: n.proxy.host, port: n.proxy.port } : null,
      killSwitch: n.killSwitch,
      hardenedCrypto: n.hardenedCrypto,
      strictHostKeys: n.strictHostKeys,
      pinnedHosts: ctx.hosts().filter((h) => h.hostKey).length,
      totalHosts: ctx.hosts().length,
      bastionHosts: ctx.hosts().filter((h) => h.jumpHostId).length,
    });
  });
  app.post("/api/hosts/:id/hostkey/reset", (req, res) => {
    const h = ctx.hosts().find((x) => x.id === req.params.id);
    if (!h) return res.status(404).json({ error: "Хост не знайдено" });
    h.hostKey = "";
    ctx.saveHosts();
    ctx.restartHost?.(h.id);
    ctx.audit("hostkey.reset", h.name, {});
    res.json({ ok: true });
  });

  /* ----- Шифрований бекап ----- */

  // full — повна копія для відновлення на іншому компʼютері: разом із паролями хостів, ключами інтеграцій і базовими лініями.
  // Без full секретів у файлі немає. Обидва варіанти зашифровані паролем аналітика.
  app.post("/api/backup/export", (req, res) => {
    try {
      const { settings, passphrase } = req.body || {};
      const full = req.body?.full === true;
      const data = ctx.backupData();
      const common = { app: "Glinko", vendor: "Altumptic", full, exportedAt: new Date().toISOString(), settings: settings && typeof settings === "object" ? settings : {} };
      const payload = full
        ? { ...common, ...data, rules, integrations, network, agents }
        : { ...common, soc: data.soc, incidents: data.incidents, monitors: data.monitors, rules, integrations: integrations.map(publicIntegration), network: publicNetwork(network) };
      const blob = encryptBackup(payload, String(passphrase || ""));
      ctx.audit("backup.export", full ? "full" : "settings", {});
      res.json(blob);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  // Без `restore` файл лише розшифровується і показується його вміст. З `restore` дані з копії ЗАМІНЮЮТЬ поточні;
  // попередні версії файлів лишаються поруч як .bak.
  app.post("/api/backup/import", (req, res) => {
    try {
      const data = decryptBackup(req.body?.blob, String(req.body?.passphrase || ""));
      const count = (v) => (Array.isArray(v) ? v.length : 0);
      const summary = { full: data.full === true, hosts: count(data.hosts), dbs: count(data.dbs), incidents: count(data.incidents), monitors: count(data.monitors), rules: count(data.rules) };
      let skipped = 0;
      let routeKept = false;
      let globalSsh = false;
      if (req.body?.restore === true) {
        const valid = (r) => { try { return r(); } catch { skipped++; return null; } };
        if (Array.isArray(data.rules)) saveRules((rules = data.rules.map((r) => valid(() => sanitizeRule(r, { id: String(r.id || "") || undefined, lastHit: r.lastHit ?? null }))).filter(Boolean)));
        if (data.full === true) {
          if (Array.isArray(data.integrations)) saveIntegrations((integrations = data.integrations.map((i) => valid(() => sanitizeIntegration(i, { id: i.id }))).filter(Boolean)));
          // копія не послаблює маршрут цього компʼютера, а тим паче проксі, заданий середовищем
          const plan = restorePlan(lockNetwork(network, envProxy), data.network, ctx.hosts());
          ({ routeKept, globalSsh } = plan);
          if (plan.network) setNetConfig(lockNetwork((network = saveNetwork(unlockedNetwork(plan.network, network, envProxy), network)), envProxy));
          if (data.agents && typeof data.agents === "object") saveAgents((agents = data.agents));
        }
        skipped += ctx.restoreBackup(data, { globalSsh }).skipped;
      }
      ctx.audit("backup.import", req.body?.restore === true ? "restore" : "read", { ...summary, skipped });
      res.json({ settings: data.settings || {}, soc: data.soc || null, exportedAt: data.exportedAt, summary, restored: req.body?.restore === true, skipped, routeKept });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  /* ----- Інвентар вихідних зʼєднань (PSB §6) ----- */

  app.get("/api/security/outbound", (req, res) => {
    const n = getNetConfig();
    res.json({
      route: proxyEnabled() ? `${n.proxy.type}://${n.proxy.host}:${n.proxy.port}` : "direct",
      killSwitch: n.killSwitch,
      telemetry: "none",
      items: [
        { id: "ssh", target: "your servers (SSH)", purpose: "telemetry, scans, terminal", when: "always, for configured hosts", enabled: ctx.hosts().length > 0 },
        { id: "geoip", target: GEO_PROVIDER, purpose: "country/ISP of attacker IPs", when: "opt-in (Settings → SOC)", enabled: null },
        { id: "egress", target: "https://api.ipify.org", purpose: "show which IP servers see", when: "only when you press the button", enabled: false },
        { id: "updates", target: "https://api.github.com", purpose: "check for a newer Glinko release", when: "only when you press the button (Settings → About)", enabled: false },
        { id: "uptime", target: "your monitored URLs", purpose: "uptime checks", when: "for configured monitors", enabled: (ctx.monitorCount?.() ?? 0) > 0 },
        ...integrations.filter((i) => i.enabled).map((i) => ({ id: i.id, target: `${i.name} → ${integrationDestinations(i).join(", ") || "?"}`, purpose: CATALOG[i.type].dir === "in" ? "import agents/alerts (read-only)" : "forward alerts", when: CATALOG[i.type].dir === "in" ? "every 5 min + on Test (configured integration)" : "on matching events (configured integration)", enabled: true })),
      ],
    });
  });

  /* ----- Інтеграції ----- */

  app.get("/api/integrations", (req, res) => res.json({ catalog: CATALOG, integrations: integrations.map(publicIntegration) }));
  app.post("/api/integrations", (req, res) => {
    try {
      const i = sanitizeIntegration(req.body || {});
      integrations.push(i);
      saveIntegrations(integrations);
      ctx.audit("integration.create", i.name, { type: i.type });
      res.json(publicIntegration(i));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.put("/api/integrations/:id", (req, res) => {
    const idx = integrations.findIndex((i) => i.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: "Не знайдено" });
    try {
      integrations[idx] = sanitizeIntegration(req.body || {}, integrations[idx]);
      saveIntegrations(integrations);
      ctx.audit("integration.update", integrations[idx].name, {});
      res.json(publicIntegration(integrations[idx]));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.delete("/api/integrations/:id", (req, res) => {
    const i = integrations.find((x) => x.id === req.params.id);
    integrations = integrations.filter((x) => x.id !== req.params.id);
    saveIntegrations(integrations);
    wazuhCache.delete(req.params.id);
    if (i) ctx.audit("integration.delete", i.name, {});
    res.json({ ok: true });
  });
  app.post("/api/integrations/:id/test", async (req, res) => {
    const i = integrations.find((x) => x.id === req.params.id);
    if (!i) return res.status(404).json({ error: "Не знайдено" });
    try {
      if (CATALOG[i.type].dir === "in") {
        const r = await wazuhPull(i.config);
        wazuhCache.set(i.id, r);
        setStatus(i.id, { ok: true, info: `${r.agents.length} agents · ${r.alerts.length} alerts${r.truncated ? " (truncated)" : ""}` });
        return res.json({ ok: true, agents: r.agents.length, alerts: r.alerts.length });
      }
      const [r] = await dispatch([i], { kind: "test", severity: "info", title: "Glinko test", text: say("Тестова подія від Glinko by Altumptic — інтеграція працює.", "Test event from Glinko by Altumptic: the integration works.") }, { force: true, onStatus: setStatus });
      if (!r.ok) throw new Error(r.error);
      res.json(r);
    } catch (e) {
      setStatus(i.id, { ok: false, error: e.message });
      res.status(502).json({ error: e.message });
    }
  });

  // Wazuh: періодичний імпорт агентів і тривог
  const knownAlerts = new Set();
  async function pullWazuh() {
    for (const i of integrations.filter((x) => x.type === "wazuh" && x.enabled)) {
      try {
        const r = await wazuhPull(i.config);
        wazuhCache.set(i.id, r);
        setStatus(i.id, { ok: true, info: `${r.agents.length} agents · ${r.alerts.length} alerts${r.truncated ? " (truncated)" : ""}` });
        for (const a of r.alerts) {
          if (a.level < 12 || knownAlerts.has(a.id)) continue;
          if (knownAlerts.size >= 5000) knownAlerts.delete(knownAlerts.values().next().value);
          knownAlerts.add(a.id);
          ctx.addIncident({
            title: `Wazuh: ${a.rule}${a.agent ? ` (${a.agent})` : ""}`,
            severity: a.severity,
            category: a.tactic[0] || "wazuh",
            detail: `Rule ${a.ruleId}, level ${a.level}${a.mitre.length ? `, MITRE ${a.mitre.join(", ")}` : ""}${a.srcip ? `, src ${a.srcip}` : ""}.\n${a.log}`,
            rule: `wazuh:${a.ruleId}:${a.agent}`,
          });
        }
      } catch (e) {
        setStatus(i.id, { ok: false, error: e.message });
      }
    }
  }
  setTimeout(pullWazuh, 20000);
  setInterval(pullWazuh, 5 * 60 * 1000);

  app.get("/api/wazuh", (req, res) => {
    const agentsAll = [];
    const alertsAll = [];
    for (const [id, r] of wazuhCache) {
      const src = integrations.find((i) => i.id === id)?.name || "Wazuh";
      agentsAll.push(...r.agents.map((a) => ({ ...a, source: src })));
      alertsAll.push(...r.alerts.map((a) => ({ ...a, source: src })));
    }
    res.json({ connected: wazuhCache.size > 0, agents: agentsAll, alerts: alertsAll.sort((a, b) => b.at - a.at) });
  });
  app.post("/api/wazuh/refresh", async (req, res) => {
    await pullWazuh();
    res.json({ ok: true });
  });

  /* ----- Власні правила виявлення ----- */

  // Хости, де правило «сліпе»: журнал недоступний або перевірка впала. Без цього «0 спрацювань» виглядало б як «усе гаразд»
  const blind = new Map(); // ruleId -> Map(hostName -> причина)
  app.get("/api/rules", (req, res) => res.json({ rules: rules.map((r) => ({ ...r, blind: [...(blind.get(r.id) ?? [])].map(([host, reason]) => ({ host, reason })) })), presets: RULE_PRESETS }));
  app.put("/api/rules", (req, res) => {
    try {
      const list = (req.body?.rules || []).map((r) => sanitizeRule(r, rules.find((x) => x.id === r.id)));
      rules = list;
      saveRules(rules);
      ctx.audit("rules.update", `${rules.length} rules`, {});
      res.json({ rules });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.get("/api/rules/packs", (req, res) => res.json(rulePacks().map((p) => ({ id: p.id, title: p.title, description: p.description, count: p.rules.length }))));
  app.get("/api/rules/export", (req, res) => {
    ctx.audit("rules.export", `${rules.length} rules`, {});
    res.setHeader("Content-Disposition", 'attachment; filename="lemonsees-rules.yml"');
    res.type("text/yaml").send(exportRules(rules));
  });
  // Імпорт файлу (YAML Glinko або Sigma) чи вбудованого набору. Без `apply` лише показує, що буде додано. Наявні правила не змінюються
  app.post("/api/rules/import", (req, res) => {
    try {
      const pack = req.body?.pack ? rulePacks().find((p) => p.id === req.body.pack) : null;
      if (req.body?.pack && !pack) throw new Error("Немає такого набору правил");
      const parsed = pack ? { rules: pack.rules, skipped: [] } : parseRuleFile(req.body?.text);
      const skipped = [...parsed.skipped];
      const key = (r) => `${r.source}\0${r.path}\0${r.pattern}`;
      const have = new Set(rules.map(key));
      const added = [];
      let duplicates = 0;
      for (const raw of parsed.rules) {
        try {
          const r = sanitizeRule({ ...raw, id: undefined, hosts: [] });
          if (have.has(key(r))) duplicates++;
          else if (rules.length + added.length >= MAX_RULES) skipped.push({ name: r.name, reason: `the limit is ${MAX_RULES} rules` });
          else have.add(key(r)), added.push(r);
        } catch (e) {
          skipped.push({ name: String(raw.name || "?").slice(0, 120), reason: e.message });
        }
      }
      if (req.body?.apply === true && added.length) {
        rules = [...rules, ...added];
        saveRules(rules);
        ctx.audit("rules.import", pack ? pack.id : "file", { added: added.length, duplicates, skipped: skipped.length });
      }
      res.json({ applied: req.body?.apply === true, added: added.map(({ id, ...r }) => r), duplicates, skipped });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.post("/api/rules/test", async (req, res) => {
    try {
      const rule = sanitizeRule(req.body?.rule || {});
      const conn = ctx.conns.get(req.body?.hostId);
      if (!conn) throw new Error("Хост не підключено");
      const r = await ruleCount(conn, rule);
      if (!r) throw new Error("Це джерело журналу не для ОС вибраного хоста");
      res.json({ count: r.count, readable: r.readable, triggered: r.count >= rule.threshold });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  async function runRules() {
    for (const rule of rules.filter((r) => r.enabled)) {
      const blindHere = new Map();
      for (const h of ctx.hosts()) {
        if (rule.hosts.length && !rule.hosts.includes(h.id)) continue;
        const conn = ctx.conns.get(h.id);
        if (!conn || !conn.ready) continue;
        try {
          const r = await ruleCount(conn, rule);
          if (!r) continue;
          if (!r.readable) blindHere.set(h.name, "denied");
          const { count } = r;
          if (count < rule.threshold) continue;
          rule.lastHit = Date.now();
          ctx.addIncident({
            title: `${rule.name} ${say("на", "on")} ${h.name}`,
            severity: rule.severity,
            hostId: h.id,
            category: rule.category || "custom rule",
            detail: say(
              `Власне правило «${rule.name}»: ${count} збігів за ${rule.windowMin} хв (поріг ${rule.threshold}). Шаблон: ${rule.pattern}${rule.technique ? `. MITRE ${rule.technique}` : ""}`,
              `Custom rule “${rule.name}”: ${count} matches in ${rule.windowMin} min (threshold ${rule.threshold}). Pattern: ${rule.pattern}${rule.technique ? `. MITRE ${rule.technique}` : ""}`,
            ),
            rule: `custom:${rule.id}:${h.id}`,
          });
        } catch (e) {
          if (conn.ready) blindHere.set(h.name, String(e.message).slice(0, 160));
        }
      }
      blind.set(rule.id, blindHere);
    }
    saveRules(rules);
  }

  /* ----- Агенти ----- */

  const agentView = (hostId) => {
    const a = agents[hostId];
    const samples = pushed.get(hostId) || a?.samples || [];
    return a ? { hostId, host: hostName(hostId), mode: a.mode, interval: a.interval, installedAt: a.installedAt, version: a.version || AGENT_VERSION, lastSeen: samples.at(-1)?.at || a.lastSeen || null, samples: samples.slice(-120) } : null;
  };

  app.get("/api/agents", (req, res) => res.json({ version: AGENT_VERSION, agents: Object.keys(agents).map(agentView).filter(Boolean) }));

  app.post("/api/agents/:id/deploy", async (req, res) => {
    const conn = ctx.conns.get(req.params.id);
    if (!conn) return res.status(400).json({ error: "Хост не підключено" });
    const mode = req.body?.mode === "push" ? "push" : "pull";
    const interval = Math.max(10, Math.min(60, parseInt(req.body?.interval, 10) || 30));
    const token = agents[req.params.id]?.token || newAgentToken();
    let pushUrl = "";
    try {
      if (mode === "push" && !(pushUrl = checkPushUrl(req.body?.pushUrl))) throw new Error("Для push-режиму вкажи URL двигуна (https://…/api/agent/ingest)");
      checkPushRoute(pushUrl, getNetConfig(), ctx.hosts().find((h) => h.id === req.params.id), req.body?.exposeAddress === true);
    } catch (e) {
      return res.status(400).json({ error: e.message, code: e.code });
    }
    if ((await osOf(conn).catch(() => "")) !== "linux") return res.status(400).json({ error: "Агент працює лише на Linux. Для цієї системи моніторинг іде по SSH без агента." });
    try {
      const { stdout, stderr, code } = await conn.exec(installCommand({ interval, pushUrl, token, insecure: !!req.body?.insecure }), { timeout: 40000 });
      if (code !== 0) throw new Error(stderr || stdout || `exit ${code}`);
      agents[req.params.id] = { mode, token, interval, pushUrl, installedAt: Date.now(), version: AGENT_VERSION };
      saveAgents(agents);
      ctx.audit("agent.deploy", hostName(req.params.id), { mode, interval });
      res.json(agentView(req.params.id));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/agents/:id/remove", async (req, res) => {
    const conn = ctx.conns.get(req.params.id);
    try {
      if (conn) await conn.exec(uninstallCommand(), { timeout: 20000 });
      delete agents[req.params.id];
      pushed.delete(req.params.id);
      saveAgents(agents);
      ctx.audit("agent.remove", hostName(req.params.id), {});
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/agents/:id/sync", async (req, res) => {
    const conn = ctx.conns.get(req.params.id);
    if (!conn) return res.status(400).json({ error: "Хост не підключено" });
    try {
      const { stdout } = await conn.exec(statusCommand(), { timeout: 20000 });
      const st = parseStatus(stdout);
      if (!st.installed) {
        delete agents[req.params.id];
        saveAgents(agents);
        return res.json(null);
      }
      agents[req.params.id] = { ...(agents[req.params.id] || { mode: st.push ? "push" : "pull", token: newAgentToken(), installedAt: Date.now() }), interval: st.interval, version: st.version, samples: st.samples.slice(-120), lastSeen: st.samples.at(-1)?.at || null };
      saveAgents(agents);
      res.json(agentView(req.params.id));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Ручне встановлення: команда, яку можна виконати на сервері самостійно
  app.post("/api/agents/:id/command", (req, res) => {
    const token = agents[req.params.id]?.token || newAgentToken();
    const interval = Math.max(10, Math.min(60, parseInt(req.body?.interval, 10) || 30));
    let pushUrl;
    try {
      pushUrl = checkPushRoute(checkPushUrl(req.body?.pushUrl), getNetConfig(), ctx.hosts().find((h) => h.id === req.params.id), req.body?.exposeAddress === true);
    } catch (e) {
      return res.status(400).json({ error: e.message, code: e.code });
    }
    agents[req.params.id] = { ...(agents[req.params.id] || {}), mode: pushUrl ? "push" : "pull", token, interval, pushUrl, installedAt: agents[req.params.id]?.installedAt || Date.now() };
    saveAgents(agents);
    res.json({ command: installCommand({ interval, pushUrl, token, insecure: !!req.body?.insecure }), uninstall: uninstallCommand() });
  });

  // Прийом даних від агента (push). Автентифікація — персональний токен агента, без сесії.
  app.post("/api/agent/ingest", (req, res) => {
    const m = String(req.headers.authorization || "").match(/^Bearer ([a-f0-9]{48})$/);
    const hostId = m && Object.keys(agents).find((id) => crypto.timingSafeEqual(Buffer.from(agents[id].token || "".padEnd(48, "0")), Buffer.from(m[1])));
    if (!hostId) return res.status(401).json({ error: "bad agent token" });
    const sample = sanitizeSample(req.body || {});
    const arr = pushed.get(hostId) || [];
    arr.push(sample);
    if (arr.length > 1440) arr.shift();
    pushed.set(hostId, arr);
    agents[hostId].lastSeen = sample.at;
    res.json({ ok: true });
  });

  return {
    notifyIncident: (inc) => send({ id: inc.id, kind: inc.rule?.startsWith("fim") ? "fim" : "incident", severity: inc.severity, title: inc.title, text: inc.detail || "", host: hostName(inc.hostId) }),
    notifyResolved: (inc, text) => send({ id: inc.id, kind: "incident", severity: "info", title: `${say("Відновлено", "Resolved")}: ${inc.title}`, text, host: hostName(inc.hostId) }),
    notifyDowntime: (evt) => send({ kind: "downtime", severity: evt.ok ? "info" : "high", title: evt.ok ? `${evt.name} ${say("відновився", "is back")}` : `${evt.name} ${say("недоступний", "is down")}`, text: `${evt.url} · ${evt.ok ? `HTTP ${evt.status}, ${evt.ms} ms` : evt.error || `HTTP ${evt.status}`}` }),
    runRules,
  };
}

export { sanitizeIncident };
