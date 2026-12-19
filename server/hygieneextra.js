// SSH-гігієна: те, чого не видно з глобальних налаштувань — перевизначення з блоків `Match` для окремих акаунтів, центри сертифікації,
// `AuthorizedKeysCommand`, а також імпорт списку очікуваних ключів з файлу та історія змін між сканами.
//
// Модуль чистий: нічого не читає й не виконує. Дані зібрав hygiene.js; базову оцінку робить ядро (або sshfallback.js), а тут до неї
// додаються знахідки. Одна реалізація на обидва рушії, тож розійтися вони тут не можуть.
import { parseHost } from "./sshfallback.js";

export const MAX_CHANGES = 1000;
const MAX_USERS = 200;
const MAX_FINDINGS = 5000;
const FP_RE = /^SHA256:[A-Za-z0-9+/]{43}$/;
const SEV = ["critical", "high", "medium", "low", "info"];
const NAMES = {
  permitrootlogin: "PermitRootLogin",
  passwordauthentication: "PasswordAuthentication",
  permitemptypasswords: "PermitEmptyPasswords",
  maxauthtries: "MaxAuthTries",
  x11forwarding: "X11Forwarding",
  pubkeyauthentication: "PubkeyAuthentication",
  kbdinteractiveauthentication: "KbdInteractiveAuthentication",
};

/** Ключі з тексту у форматі authorized_keys (той самий розбір, що й у резервному рушії). */
const keysOf = (path, text) => parseHost({ sshd_source: "unavailable", keys: [{ user: "", path, text }] }, "").keys;

/** Значення параметра sshd з глобальної частини конфігурації («none» і порожнє — немає). */
function option(lines, name) {
  for (const raw of lines) {
    const m = /^\s*([A-Za-z0-9]+)(?:\s*=\s*|\s+)(.*)$/.exec(raw.slice(0, 1024));
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "match") return "";
    if (key === name) {
      const v = m[2].trim().replace(/^"(.*)"$/, "$1").slice(0, 300);
      return /^none$/i.test(v) ? "" : v;
    }
  }
  return "";
}

/**
 * Додаткові дані хоста з розібраного виводу скрипту.
 * `match`: "none" — умовних блоків немає, "evaluated" — обчислено для кожного акаунта, "unevaluated" — блоки є, але обчислити не вдалося.
 */
export function hostExtras(first, settings) {
  const overrides = [];
  for (const u of (first.users ?? []).slice(0, MAX_USERS)) {
    const own = parseHost({ sshd_source: "sshd -T", sshd_text: u.lines.join("\n"), keys: [] }, "").settings;
    const diff = Object.fromEntries(Object.entries(own).filter(([k, v]) => settings[k] !== undefined && settings[k] !== v));
    if (Object.keys(diff).length) overrides.push({ user: u.user, settings: diff });
  }
  const ca = [];
  const caUnreadable = [];
  for (const f of first.ca ?? []) {
    if (f.unreadable) caUnreadable.push(f.path);
    else for (const k of keysOf(f.path, f.text)) ca.push({ user: "", path: f.path, fingerprint: k.fingerprint, key_type: k.key_type, comment: k.comment });
  }
  // Рядок `cert-authority` в authorized_keys — теж центр сертифікації, але лише для цього акаунта
  for (const f of first.keys) {
    if (f.unreadable) continue;
    const lines = f.text.split("\n").filter((l) => /^\s*(?:[^\s"]|"(?:[^"\\]|\\.)*")*\bcert-authority\b/i.test(l.slice(0, 2000)) && !/^\s*#/.test(l));
    if (lines.length) for (const k of keysOf(f.path, lines.join("\n"))) ca.push({ user: f.user, path: f.path, fingerprint: k.fingerprint, key_type: k.key_type, comment: k.comment });
  }
  return {
    match: ["none", "evaluated", "unevaluated"].includes(first.match) ? first.match : "none",
    overrides,
    ca: ca.slice(0, 200),
    caUnreadable: caUnreadable.slice(0, 20),
    keysCommand: option(first.sshd_lines, "authorizedkeyscommand"),
    keysFile: option(first.sshd_lines, "authorizedkeysfile"),
  };
}

/* ------------------------- знахідки ------------------------- */

const FIX = {
  permitrootlogin: ["high", "Change the Match block that sets 'PermitRootLogin yes' to 'no' or 'prohibit-password' and reload sshd."],
  passwordauthentication: ["high", "Change the Match block that sets 'PasswordAuthentication yes' to 'no', after confirming that key login works, and reload sshd."],
  permitemptypasswords: ["critical", "Change the Match block that sets 'PermitEmptyPasswords yes' to 'no' and reload sshd."],
};

function findingsFor(h) {
  const x = h.host?.extra;
  if (h.error || !x) return [];
  const out = [];
  const add = (code, severity, user, fingerprint, params, title, detail, suggestion) => out.push({ code, severity, host_id: h.id, host_name: h.name, user, fingerprint, params, title, detail, suggestion });
  for (const o of x.overrides ?? []) {
    for (const [key, [severity, fix]] of Object.entries(FIX)) {
      if (o.settings[key] !== "yes") continue;
      if (key === "permitrootlogin" && o.user !== "root") continue; // параметр діє лише на вхід root
      add("MATCH_OVERRIDE", severity, o.user, null, { value: `${NAMES[key]} yes`, setting: key }, "A Match block weakens the settings for one account", `${NAMES[key]} is 'yes' for ${o.user} on ${h.name}, although the global value is '${h.host.settings?.[key]}'.`, fix);
    }
  }
  if (x.match === "unevaluated")
    add("MATCH_UNEVALUATED", "info", null, null, {}, "Match blocks could not be evaluated", `The sshd configuration on ${h.name} has Match blocks, but their effect per account is unknown.`, "Run the scan with an account that may run 'sshd -T' (root or sudo without a password), or accept the gap.");
  if (x.keysCommand)
    add("AUTHKEYS_COMMAND", "info", null, null, { value: x.keysCommand }, "Keys also come from a command", `sshd on ${h.name} asks ${x.keysCommand} for keys. LemonSees does not run it, so the key list is incomplete.`, "Review the keys in the system that the command reads (for example a directory service).");
  for (const c of x.ca ?? [])
    add("CA_TRUSTED", "info", c.user || null, c.fingerprint, { file: c.path, comment: c.comment }, "A certificate authority is trusted for logins", `Every certificate signed by this authority can log in ${c.user ? `as ${c.user} ` : ""}on ${h.name}.`, "Confirm who holds the authority key and that certificates are short-lived.");
  for (const path of x.caUnreadable ?? [])
    add("CA_UNREADABLE", "info", null, null, { file: path }, "The certificate authority file could not be read", `${path} on ${h.name} could not be read, so the trusted authorities are unknown.`, "Grant read access to the scanning account, or accept the gap.");
  return out;
}

/** Додає знахідки до звіту ядра, зберігаючи порядок за серйозністю й підсумки. */
export function withExtras(report, hosts) {
  const more = hosts.flatMap(findingsFor);
  if (!report || !more.length) return report;
  const findings = [...report.findings, ...more].sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity));
  const kept = findings.slice(0, MAX_FINDINGS);
  const by_severity = {};
  for (const f of kept) by_severity[f.severity] = (by_severity[f.severity] ?? 0) + 1;
  return { ...report, findings: kept, by_severity, truncated: report.truncated || kept.length < findings.length };
}

/* ------------------------- історія змін ------------------------- */

const unreadableUsers = (h) => new Set((h.unreadable ?? []).map((u) => String(u).split(":")[0]));

/**
 * Що змінилося між двома сканами хоста. Ті самі запобіжники, що й у сповіщеннях (hygienealerts.js): неповні дані не порівнюються,
 * бо відсутність у неповному скані — не видалення.
 */
export function changesBetween(prev, next, at) {
  if (!prev || next.error || !Array.isArray(prev.host?.keys) || !Array.isArray(next.host?.keys)) return [];
  const [p, n] = [prev.host, next.host];
  const out = [];
  const add = (kind, o) => out.push({ at, hostId: next.id, host: next.name, kind, ...o });
  if (p.sshd_source === n.sshd_source && n.sshd_source !== "unavailable") {
    for (const key of Object.keys(NAMES)) {
      const [from, to] = [p.settings?.[key], n.settings?.[key]];
      if (from !== undefined && to !== undefined && from !== to) add("setting", { name: NAMES[key], from, to });
    }
  }
  if (!p.truncated && !n.truncated) {
    const skip = new Set([...unreadableUsers(p), ...unreadableUsers(n)]);
    const id = (k) => `${k.user}\0${k.fingerprint}`;
    const [before, after] = [new Set(p.keys.map(id)), new Set(n.keys.map(id))];
    const row = (k) => ({ user: k.user, name: k.key_type, fingerprint: k.fingerprint });
    for (const k of n.keys) if (!skip.has(k.user) && !before.has(id(k))) add("key-added", row(k));
    for (const k of p.keys) if (!skip.has(k.user) && !after.has(id(k))) add("key-removed", row(k));
    if (p.extra && n.extra && !p.extra.caUnreadable.length && !n.extra.caUnreadable.length) {
      const [ca0, ca1] = [new Set(p.extra.ca.map(id)), new Set(n.extra.ca.map(id))];
      for (const c of n.extra.ca) if (!skip.has(c.user) && !ca0.has(id(c))) add("ca-added", row(c));
      for (const c of p.extra.ca) if (!skip.has(c.user) && !ca1.has(id(c))) add("ca-removed", row(c));
    }
  }
  return out.slice(0, 200);
}

/* ------------------------- імпорт очікуваних ключів ------------------------- */

/** Один рядок CSV з лапками. */
function csvRow(line) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q && c === '"' && line[i + 1] === '"') (cur += '"'), i++;
    else if (c === '"') q = !q;
    else if (c === "," && !q) out.push(cur.trim()), (cur = "");
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/**
 * Список очікуваних ключів з файлу. Розпізнає: JSON (масив або експорт із полем `expected`), CSV
 * (fingerprint,owner,purpose) і відкриті ключі рядками, як у `authorized_keys` чи `*.pub` (відбиток рахується тут).
 * Повертає { keys, skipped }: рядки, які не вдалося зрозуміти, рахуються, а не зникають.
 */
export function parseExpectedFile(text) {
  text = String(text ?? "").replace(/^\uFEFF/, "");
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|^\s*PuTTY-User-Key-File-\d+:|openssh-key-v1/im.test(text)) throw new Error("Це приватний ключ. Вибери відкритий ключ (.pub) або список відбитків");
  const keys = new Map();
  let skipped = 0;
  const add = (fingerprint, owner, purpose) => {
    if (!FP_RE.test(fingerprint)) return void skipped++;
    if (!keys.has(fingerprint)) keys.set(fingerprint, { fingerprint, owner: String(owner ?? "").trim().slice(0, 80), purpose: String(purpose ?? "").trim().slice(0, 120), hosts: [] });
  };
  if (/^\s*[[{]/.test(text)) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("Файл не є коректним JSON");
    }
    const list = Array.isArray(data) ? data : data?.expected;
    if (!Array.isArray(list)) throw new Error("У JSON немає списку ключів");
    for (const e of list.slice(0, 5000)) add(String(e?.fingerprint ?? ""), e?.owner, e?.purpose);
  } else {
    for (const raw of text.split(/\r?\n/).slice(0, 20_000)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const cells = csvRow(line);
      if (FP_RE.test(cells[0])) add(cells[0], cells[1], cells[2]);
      else if (/^"?fingerprint"?\s*(,|$)/i.test(line)) continue; // заголовок CSV
      else {
        const k = keysOf("", line)[0];
        if (k) add(k.fingerprint, k.comment, "");
        else skipped++;
      }
    }
  }
  if (!keys.size) throw new Error("У файлі немає жодного ключа. Підходять: відкриті ключі (.pub, authorized_keys), CSV (fingerprint,owner,purpose) або JSON");
  return { keys: [...keys.values()], skipped };
}
