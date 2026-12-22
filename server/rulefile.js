// Правила виявлення у файлах: власний формат YAML (експорт, імпорт, спільні набори) та імпорт підмножини Sigma.
//
// Файл — недовірені дані: розмір і кількість обмежені, схема YAML без виконуваних типів, кожне правило потім проходить `sanitizeRule`.
// Sigma перекладається лише тоді, коли зміст зберігається. Що не перекладається (заперечення, підрахунок, кореляції) — відхиляється з
// поясненням: правило, яке тихо означає щось інше, гірше за відсутнє.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as yaml from "js-yaml";

export const MAX_FILE = 512 * 1024;
export const MAX_RULES = 200;
const FORMAT = 1;
const MAX_PATTERN = 500;
const PACK_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "rulepacks");

const str = (v) => (typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : "");
const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/* ------------------------- власний формат ------------------------- */

export function exportRules(rules) {
  const list = rules.map((r) => ({
    name: r.name,
    enabled: r.enabled !== false,
    source: r.source,
    ...(r.path ? { path: r.path } : {}),
    pattern: r.pattern,
    ...(r.ignoreCase ? { ignore_case: true } : {}),
    threshold: r.threshold,
    window_min: r.windowMin,
    ...(r.groupBy && r.groupBy !== "none" ? { group_by: r.groupBy } : {}),
    severity: r.severity,
    ...(r.technique ? { technique: r.technique } : {}),
    ...(r.category ? { category: r.category } : {}),
  }));
  // Експорт навмисно пише СТАРИЙ ключ `lemonsees_rules`: старіші версії програми імпортують лише його. Імпорт приймає обидва ключі.
  return `# Glinko detection rules. Import: Rules page, or "lemonsees rules import <file>".\n${yaml.dump({ lemonsees_rules: FORMAT, rules: list }, { lineWidth: -1 })}`;
}

const fromNative = (r) => ({
  name: str(r.name),
  enabled: r.enabled !== false,
  source: str(r.source) || "journal",
  path: str(r.path),
  pattern: str(r.pattern),
  ignoreCase: r.ignore_case === true,
  threshold: r.threshold,
  windowMin: r.window_min,
  groupBy: str(r.group_by) || "none",
  severity: str(r.severity) || "medium",
  technique: str(r.technique),
  category: str(r.category),
});

/**
 * Розбирає файл. Повертає { rules, skipped: [{ name, reason }], notes } — `rules` ще НЕ перевірені: це робить `sanitizeRule`.
 * Кидає помилку, якщо файл узагалі не є набором правил.
 */
export function parseRuleFile(text) {
  text = String(text ?? "").replace(/^\uFEFF/, "");
  if (text.length > MAX_FILE) throw new Error("Файл завеликий (максимум 512 КБ)");
  let docs;
  try {
    docs = yaml.loadAll(text, { schema: yaml.CORE_SCHEMA }).filter((d) => d !== null && d !== undefined);
  } catch (e) {
    throw new Error(`Файл не є коректним YAML: ${String(e.reason || e.message).slice(0, 120)}`);
  }
  const rules = [];
  const skipped = [];
  for (const doc of docs.slice(0, MAX_RULES)) {
    const marker = isMap(doc) ? (doc.lemonsees_rules !== undefined ? doc.lemonsees_rules : doc.glinko_rules) : undefined;
    if (isMap(doc) && marker !== undefined) {
      if (marker !== FORMAT) throw new Error("Файл створено новішою версією Glinko: онови програму");
      for (const r of Array.isArray(doc.rules) ? doc.rules : []) {
        if (isMap(r)) rules.push(fromNative(r));
        else skipped.push({ name: "?", reason: "not a rule" });
      }
    } else if (isMap(doc) && isMap(doc.detection)) {
      try {
        rules.push(fromSigma(doc));
      } catch (e) {
        skipped.push({ name: str(doc.title).slice(0, 120) || "?", reason: e.message });
      }
    } else throw new Error("Це не набір правил Glinko і не правило Sigma");
  }
  if (!rules.length && !skipped.length) throw new Error("У файлі немає правил");
  for (const r of rules.splice(MAX_RULES)) skipped.push({ name: r.name.slice(0, 120), reason: `only the first ${MAX_RULES} rules are read` });
  return { rules, skipped };
}

/* ------------------------- Sigma ------------------------- */

const EVENTLOGS = {
  security: "Security", system: "System", application: "Application",
  powershell: "Microsoft-Windows-PowerShell/Operational", "powershell-classic": "Windows PowerShell",
  windefend: "Microsoft-Windows-Windows Defender/Operational", sysmon: "Microsoft-Windows-Sysmon/Operational",
  taskscheduler: "Microsoft-Windows-TaskScheduler/Operational", "terminalservices-localsessionmanager": "Microsoft-Windows-TerminalServices-LocalSessionManager/Operational",
};
const JOURNAL_SERVICES = new Set(["", "syslog", "auth", "sshd", "sudo", "cron", "su", "pam", "systemd", "vsftpd", "clamav", "guacamole"]);

function sigmaSource(ls) {
  const [product, service, category] = ["product", "service", "category"].map((k) => str(ls?.[k]).toLowerCase());
  if (category === "webserver" || ["apache", "nginx"].includes(product) || ["apache", "nginx"].includes(service)) {
    const apache = product === "apache" || service === "apache";
    const error = category === "error";
    return { source: "file", path: apache ? `/var/log/apache2/${error ? "error" : "access"}.log` : `/var/log/nginx/${error ? "error" : "access"}.log`, web: true };
  }
  if (category) throw new Error(`log source category "${category}" needs an agent on the host`);
  if (product === "linux" && service === "auditd") return { source: "file", path: "/var/log/audit/audit.log", audit: true };
  if (product === "linux" && JOURNAL_SERVICES.has(service)) return { source: "journal", path: "" };
  if (product === "windows" && EVENTLOGS[service]) return { source: "eventlog", path: EVENTLOGS[service], windows: true };
  throw new Error(`log source ${[product, service].filter(Boolean).join("/") || "(none)"} is not supported`);
}

const escapeRe = (s) => s.replace(/[\\^$.*+?()[\]{}|/#&~-]/g, "\\$&").replace(/\\([/#&~-])/g, "$1");

/** Значення Sigma → вираз: `*` і `?` — підстановки, `\*` — сама зірочка. */
function valueRe(v) {
  let out = "";
  for (let i = 0; i < v.length; i++) {
    if (v[i] === "\\" && /[*?\\]/.test(v[i + 1] ?? "")) out += escapeRe(v[++i]);
    else if (v[i] === "*") out += ".*";
    else if (v[i] === "?") out += ".";
    else out += escapeRe(v[i]);
  }
  return out.replace(/^(?:\.\*)+|(?:\.\*)+$/g, "");
}

const any = (list) => (list.length === 1 ? list[0] : `(?:${list.join("|")})`);

/** «Усе з цього» в одному рядку: рушій правил без lookahead, тож перебираємо порядок (до трьох частин). */
function all(list) {
  if (list.length === 1) return list[0];
  if (list.length > 3) throw new Error("more than three conditions that must all match");
  const perms = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])));
  return any(perms(list).map((p) => p.join(".*")));
}

function fieldRe(spec, raw, src) {
  const [field, ...mods] = spec.split("|");
  const unknown = mods.find((m) => !["contains", "startswith", "endswith", "all", "re"].includes(m));
  if (unknown) throw new Error(`modifier "${unknown}" is not supported`);
  if (raw === null || isMap(raw)) throw new Error(`field "${field}" has no plain value`);
  const values = (Array.isArray(raw) ? raw : [raw]).map(str).filter(Boolean);
  if (!values.length) throw new Error(`field "${field}" has no value`);
  if (src.windows && /^eventid$/i.test(field)) {
    if (!values.every((v) => /^\d{1,5}$/.test(v))) throw new Error("EventID is not a number");
    return { re: `EventID=${any(values)} `, first: true };
  }
  // У журналі Windows лишається лише текст події, тож поля шукаємо за значенням. Текст перекладено мовою системи, значення — ні
  const body = values.map((v) => (mods.includes("re") ? `(?:${v})` : valueRe(v)));
  if (body.some((b) => b.length < 2)) throw new Error(`field "${field}" matches almost anything`);
  const joined = mods.includes("all") ? all(body) : any(body);
  if (src.audit) return { re: `\\b${escapeRe(field)}="?${mods.some((m) => ["contains", "endswith", "re"].includes(m)) ? '[^" ]*' : ""}${joined}` };
  if (src.web && /^sc-status$/i.test(field)) return { re: `" ${joined} ` };
  return { re: joined };
}

function searchRe(sel, src) {
  if (Array.isArray(sel)) {
    if (sel.every((x) => !isMap(x))) {
      const words = sel.map(str).map(valueRe);
      if (!words.length || words.some((w) => w.length < 2)) throw new Error("a keyword matches almost anything");
      return any(words);
    }
    return any(sel.map((x) => searchRe(x, src)));
  }
  if (typeof sel === "string") return searchRe([sel], src);
  if (!isMap(sel) || !Object.keys(sel).length) throw new Error("an empty search");
  const parts = Object.entries(sel).map(([k, v]) => fieldRe(k, v, src));
  const id = parts.filter((p) => p.first).map((p) => p.re);
  const rest = parts.filter((p) => !p.first).map((p) => p.re);
  // Номер події стоїть у рядку перед текстом, тож його порядок відомий
  return [...id, ...(rest.length ? [all(rest)] : [])].join(id.length && rest.length ? ".*" : "");
}

/** Одне правило Sigma → правило Glinko. Кидає помилку з причиною, якщо зміст не зберегти. */
export function fromSigma(doc) {
  const { condition, timeframe, ...searches } = doc.detection;
  if (timeframe !== undefined) throw new Error("timeframe and counting are not supported");
  const cond = str(condition).trim();
  if (!cond) throw new Error("no condition, or several conditions");
  const names = Object.keys(searches);
  const pick = (pattern) => {
    const found = pattern === "them" ? names.filter((n) => !n.startsWith("_")) : names.filter((n) => (pattern.endsWith("*") ? n.startsWith(pattern.slice(0, -1)) : n === pattern));
    if (!found.length) throw new Error(`condition names an unknown search "${pattern}"`);
    return found;
  };
  if (/[|()]/.test(cond) || /\bnot\b/i.test(cond)) throw new Error("condition uses not, brackets or counting");
  const src = sigmaSource(doc.logsource);
  const term = (t) => {
    const m = /^(?:(1|any|all)\s+of\s+)?([A-Za-z0-9_]+\*?)$/i.exec(t.trim());
    if (!m) throw new Error(`condition part "${t.trim().slice(0, 60)}" is not supported`);
    const res = pick(m[2]).map((n) => searchRe(searches[n], src));
    if (!m[1] && res.length > 1) throw new Error("condition is not supported");
    return m[1]?.toLowerCase() === "all" ? all(res) : any(res);
  };
  const pattern = any(cond.split(/\s+or\s+/i).map((part) => all(part.split(/\s+and\s+/i).map(term))));
  if (Buffer.byteLength(pattern) > MAX_PATTERN) throw new Error(`the rule is longer than ${MAX_PATTERN} bytes after translation`);
  const tags = (Array.isArray(doc.tags) ? doc.tags : []).map(str);
  const level = str(doc.level).toLowerCase();
  return {
    name: str(doc.title).trim().slice(0, 120) || "Sigma rule",
    enabled: true,
    source: src.source,
    path: src.path,
    pattern,
    ignoreCase: true, // у Sigma порівняння без урахування регістру
    threshold: 1,
    windowMin: 60,
    groupBy: "none",
    severity: { critical: "critical", high: "high", medium: "medium", low: "low", informational: "info" }[level] ?? "medium",
    technique: (tags.map((t) => /^attack\.(t\d{4}(?:\.\d{3})?)$/i.exec(t)?.[1]).find(Boolean) ?? "").toUpperCase(),
    category: "sigma",
  };
}

/* ------------------------- набори, що йдуть із програмою ------------------------- */

let packs = null;
/** Набори з теки rulepacks: { id, title, description, rules }. Читаються один раз. */
export function rulePacks() {
  packs ??= fs
    .readdirSync(PACK_DIR)
    .filter((f) => f.endsWith(".yml"))
    .sort()
    .map((f) => {
      const text = fs.readFileSync(path.join(PACK_DIR, f), "utf8");
      const head = yaml.load(text, { schema: yaml.CORE_SCHEMA });
      return { id: f.slice(0, -4), title: str(head.title), description: str(head.description), rules: parseRuleFile(text).rules };
    });
  return packs;
}
