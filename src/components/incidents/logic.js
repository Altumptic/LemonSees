// Чиста логіка сторінки «Інциденти»: строк реакції, вкладки, висновок-підзаголовок, пояснення простими словами,
// команди блокування, експорт. Без React і без імпортів, тож перевіряється в test/incidents-ui.test.js.
//
// Правила чесності (AGENTS.md, інваріант 7): чого немає в даних інциденту, того тут не вигадуємо. Адреси, користувача, кількість
// невдалих спроб беремо з правила, назви й опису інциденту. Немає цього: речення просто коротшає, а число не показується.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/* ---------------- Строк реакції (SLA) ---------------- */

/**
 * ЦІЛЬОВИЙ строк реакції за важливістю, у годинах від створення інциденту. Єдине місце, де він задається.
 * Двигун не має поля «строк»: це типове значення за замовчуванням, а не домовленість з клієнтом, і сторінка підписує його «ціль».
 */
export const SLA_HOURS = { critical: 1, high: 4, medium: 168, low: 336, info: 720 };

export const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

export const slaTargetMs = (sev) => (SLA_HOURS[sev] ?? SLA_HOURS.medium) * HOUR;

/** Скільки інцидент ще відкритий для реакції: «нове» й «розбираємо». Стримано й закрито годинник зупиняють. */
export const isWaiting = (i) => i.status === "open" || i.status === "investigating";
export const isOpen = (i) => i.status !== "closed";

/**
 * Стан строку реакції на момент `now`:
 *   overdue — строк минув, `ms` = на скільки; left — лишилось `ms`; done — реакцію зроблено (стримано/закрито); unknown — немає часу створення.
 */
export function sla(inc, now = Date.now()) {
  const targetMs = slaTargetMs(inc.severity);
  if (inc.status === "closed" || inc.status === "mitigated") return { state: "done", ms: 0, targetMs };
  if (!Number.isFinite(inc.createdAt) || !inc.createdAt) return { state: "unknown", ms: 0, targetMs };
  const left = inc.createdAt + targetMs - now;
  return left < 0 ? { state: "overdue", ms: -left, targetMs } : { state: "left", ms: left, targetMs };
}

/** Тривалість для людини: {unit: "m"|"h"|"d", n}. Менше години — хвилини, менше доби — години, далі дні. Нуль не показуємо: мінімум 1 хв. */
export function durationParts(ms) {
  const v = Math.max(0, ms);
  const m = Math.max(1, Math.round(v / MIN)); // до найближчої хвилини: 59,6 хв не повинно стати «59»
  if (v < HOUR && m < 60) return { unit: "m", n: m };
  if (v < HOUR) return { unit: "h", n: 1 };
  if (v < DAY) return { unit: "h", n: Math.floor(v / HOUR) };
  return { unit: "d", n: Math.floor(v / DAY) };
}

/* ---------------- Вкладки, фільтри, порядок ---------------- */

export const TAB_IDS = ["open", "mine", "unassigned", "closed"];

const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Чи належить інцидент вкладці. `me` — імʼя аналітика ("" — не вказано: «Мої» тоді порожні). */
export function inTab(inc, tab, me = "") {
  switch (tab) {
    case "open":
      return isOpen(inc);
    case "mine":
      return isOpen(inc) && same(inc.assignee, me);
    case "unassigned":
      return isOpen(inc) && !(inc.assignee ?? "").trim();
    case "closed":
      return inc.status === "closed";
    default:
      return true;
  }
}

/** Лічильники вкладок. `mine` = null, якщо імʼя аналітика невідоме (невідомо ≠ 0). */
export function tabCounts(list, me = "") {
  const c = { open: 0, mine: me.trim() ? 0 : null, unassigned: 0, closed: 0 };
  for (const i of list) {
    if (inTab(i, "open")) c.open++;
    if (c.mine !== null && inTab(i, "mine", me)) c.mine++;
    if (inTab(i, "unassigned")) c.unassigned++;
    if (inTab(i, "closed")) c.closed++;
  }
  return c;
}

/**
 * Додаткові фільтри: {sev, host, status, overdueOnly, origin ("all"|"auto"|"manual"), q}.
 * `q` шукає в назві, ID, категорії, імені виконавця й адресах інциденту.
 */
export const NO_FILTERS = { sev: "all", host: "all", status: "all", overdueOnly: false, origin: "all", q: "" };

export function activeFilterCount(f) {
  return (f.sev !== "all" ? 1 : 0) + (f.host !== "all" ? 1 : 0) + (f.status !== "all" ? 1 : 0) + (f.overdueOnly ? 1 : 0) + (f.origin !== "all" ? 1 : 0) + (f.q.trim() ? 1 : 0);
}

export function matchesFilters(inc, f, now = Date.now()) {
  if (f.sev !== "all" && inc.severity !== f.sev) return false;
  if (f.host !== "all" && inc.hostId !== f.host) return false;
  if (f.status !== "all" && inc.status !== f.status) return false;
  if (f.overdueOnly && sla(inc, now).state !== "overdue") return false;
  if (f.origin === "auto" && !inc.auto) return false;
  if (f.origin === "manual" && inc.auto) return false;
  const q = f.q.trim().toLowerCase();
  if (q) {
    const hay = [inc.title, inc.id, displayId(inc.id), inc.category, inc.assignee, ...facts(inc).ips].join(" ").toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

/** Спершу найважливіші, у межах рівня: найближчий або вже прострочений строк. Стримані/закриті внизу, свіжіші вище. */
export function sortIncidents(list, now = Date.now()) {
  const key = (i) => {
    const s = sla(i, now);
    const live = s.state === "overdue" || s.state === "left";
    const deadline = live ? i.createdAt + s.targetMs : Infinity;
    return { live, deadline };
  };
  return list
    .map((i) => ({ i, k: key(i) }))
    .sort((a, b) => {
      if (a.k.live !== b.k.live) return a.k.live ? -1 : 1;
      const r = (SEV_RANK[a.i.severity] ?? 9) - (SEV_RANK[b.i.severity] ?? 9);
      if (r) return r;
      if (a.k.deadline !== b.k.deadline) return a.k.deadline - b.k.deadline;
      return (b.i.createdAt ?? 0) - (a.i.createdAt ?? 0);
    })
    .map((x) => x.i);
}

/** Підсумок для підзаголовка: скільки відкритих, скільки прострочили строк, як давно чекає найстаріший. */
export function summarize(list, now = Date.now()) {
  const open = list.filter(isOpen);
  const overdue = open.filter((i) => sla(i, now).state === "overdue").length;
  const waiting = open.filter((i) => isWaiting(i) && Number.isFinite(i.createdAt) && i.createdAt > 0);
  const oldestMs = waiting.length ? Math.max(...waiting.map((i) => now - i.createdAt)) : null;
  return { open: open.length, overdue, oldestMs };
}

/* ---------------- ID ---------------- */

/** inc_1f3a9c02 → INC-1F3A9C02; inc_1042 → INC-1042. Це той самий ідентифікатор, лише в читабельному вигляді. */
export function displayId(id) {
  const m = /^inc_(.+)$/i.exec(String(id ?? ""));
  return m ? `INC-${m[1].toUpperCase()}` : String(id ?? "—");
}

/* ---------------- Адреси ---------------- */

export function isIPv4(s) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  return !!m && m.slice(1).every((o) => Number(o) <= 255 && String(Number(o)) === o);
}

export function isIPv6(s) {
  if (!/^[0-9a-f:]+$/i.test(s) || s.length < 3 || s.length > 39) return false;
  const dbl = s.split("::");
  if (dbl.length > 2) return false;
  const groups = (p) => (p === "" ? [] : p.split(":"));
  const all = dbl.length === 2 ? [...groups(dbl[0]), ...groups(dbl[1])] : groups(s);
  if (!all.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return false;
  return dbl.length === 2 ? all.length < 8 : all.length === 8;
}

export const isIp = (s) => isIPv4(s) || isIPv6(s);

/** Внутрішні, службові й нерутовані адреси: їх не пропонуємо блокувати (можна відрізати власну мережу). */
export function isPublicIp(ip) {
  if (isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }
  if (isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === "::" || l === "::1") return false;
    if (/^f[cd]/.test(l) || /^fe[89ab]/.test(l) || /^ff/.test(l)) return false;
    return true;
  }
  return false;
}

/** Усі адреси з тексту (IPv4 завжди, IPv6 лише з щонайменше двома двокрапками), без повторів, не більше `max`. */
export function extractIps(text, max = 20) {
  const out = [];
  const add = (ip) => {
    if (isIp(ip) && !out.includes(ip) && out.length < max) out.push(ip);
  };
  const s = String(text ?? "");
  for (const m of s.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g)) add(m[1]);
  for (const m of s.matchAll(/(?<![0-9a-f:])((?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4})(?![0-9a-f:])/gi)) add(m[1]);
  return out;
}

/* ---------------- Факти про інцидент (з даних, без вигадок) ---------------- */

const num = (s) => {
  const n = Number(String(s ?? "").replace(/[\s\u00a0]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Вид інциденту за ключем правила (його ставить двигун), а для ручних і демо: за категорією та назвою. */
export function kindOf(inc) {
  const rule = inc.rule ?? "";
  if (rule.startsWith("ssh-suspect:")) return "suspect";
  if (rule === "ssh-bruteforce") return "brute";
  if (rule.startsWith("ssh-newkey:")) return "sshkey";
  if (rule.startsWith("ssh-newca:")) return "sshca";
  if (rule.startsWith("ssh-setting:")) return "sshsetting";
  if (rule.startsWith("health:")) return "health";
  if (rule === "fim-change") return "fim";
  if (rule) return "generic";
  const hay = `${inc.category ?? ""} ${inc.title ?? ""}`;
  if (/brute|брутфорс|підбір/i.test(hay)) return "brute";
  return "generic";
}

/**
 * Що відомо про інцидент: {kind, ips, user, failures, events, technique}.
 * ips: явне поле `ips`, інакше адреси з назви, опису й записів таймлайну. events: явне `events`, інакше число невдалих входів
 * для брутфорсу, інакше null (невідомо). technique: «T1110» з тексту або явного поля; назву техніки додає сторінка.
 */
export function facts(inc) {
  const kind = kindOf(inc);
  const text = [inc.title, inc.detail].join(" \n ");
  const ips = Array.isArray(inc.ips) && inc.ips.length ? inc.ips.filter(isIp).slice(0, 50) : extractIps(text);
  let user = null;
  const um = /:\s*(\S{1,64})\s+(?:з|from)\s+\S+\s*$/.exec(String(inc.title ?? ""));
  if (kind === "suspect" && um) user = um[1];
  if (kind === "sshkey") user = String(inc.rule).split(":")[2] || null;
  let failures = null;
  const fm = /(\d[\d\s\u00a0]*)\s+(?:невдалих|failed)/i.exec(String(inc.detail ?? ""));
  if (fm) failures = num(fm[1]);
  const events = Number.isFinite(inc.events) ? inc.events : kind === "brute" ? failures : null;
  const tm = /\bT\d{4}(?:\.\d{3})?\b/.exec(`${inc.technique ?? ""} ${text}`);
  return { kind, ips, user, failures, events, technique: tm ? tm[0] : null };
}

/** Перше речення опису (до 220 знаків): власний текст інциденту, нічого не додаємо. */
export function firstSentence(text, max = 220) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const m = /^(.+?[.!?])(\s|$)/.exec(s);
  const one = (m ? m[1] : s).trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}

/**
 * Два речення простими словами. Повертає масив описів {k, p?}: `k` — український ключ i18n із {заповнювачами}, `p` — значення.
 * Сторінка перекладає `k` й підставляє `p`. Числа ставимо після двокрапки, щоб не залежати від відмінювання.
 * Другий елемент — пояснення виду інциденту (що це зазвичай означає), а не твердження про факти.
 */
export function plainSummary(inc) {
  const f = facts(inc);
  const sent = [];
  switch (f.kind) {
    case "brute": {
      if (f.failures != null && f.ips.length)
        sent.push({ k: "Невдалих спроб увійти по SSH: {n}, адрес-джерел: {a}.", p: { n: fmtInt(f.failures), a: String(f.ips.length) } });
      else if (f.failures != null) sent.push({ k: "Невдалих спроб увійти по SSH: {n}.", p: { n: fmtInt(f.failures) } });
      else sent.push({ k: "Хтось перебирає паролі до SSH на цьому сервері." });
      sent.push({ k: "Схоже на автоматичний підбір пароля. Якщо вхід за паролем увімкнено, його варто закрити." });
      break;
    }
    case "suspect": {
      if (f.user && f.ips[0] && f.failures != null) sent.push({ k: "Користувач {u} успішно увійшов з адреси {ip}, хоча раніше з неї були невдалі спроби: {n}.", p: { u: f.user, ip: f.ips[0], n: fmtInt(f.failures) } });
      else if (f.user && f.ips[0]) sent.push({ k: "Користувач {u} успішно увійшов з адреси {ip}, хоча раніше з неї було багато невдалих спроб.", p: { u: f.user, ip: f.ips[0] } });
      else if (f.ips[0]) sent.push({ k: "Успішний вхід з адреси {ip} після серії невдалих спроб.", p: { ip: f.ips[0] } });
      else sent.push({ k: "Успішний вхід після серії невдалих спроб з тієї самої адреси." });
      sent.push({ k: "Так виглядає вдалий підбір пароля, але це міг бути й колега, який помилився. Перевірте, чи це свої." });
      break;
    }
    case "sshkey":
      sent.push(f.user ? { k: "У authorized_keys акаунта {u} зʼявився новий SSH-ключ.", p: { u: f.user } } : { k: "У authorized_keys зʼявився новий SSH-ключ." });
      sent.push({ k: "Так зловмисники закріплюються на сервері. Якщо ключ додали не ви, його треба прибрати." });
      break;
    case "sshca":
      sent.push({ k: "У налаштуваннях SSH зʼявився новий довірений центр сертифікатів." });
      sent.push({ k: "Через нього можна входити без окремих ключів. Якщо його додали не ви, це серйозно." });
      break;
    case "sshsetting":
      sent.push({ k: "Налаштування SSH на сервері стало менш безпечним." });
      sent.push({ k: "Перевірте, чи це зробили ви, і поверніть безпечне значення." });
      break;
    case "health":
      sent.push({ k: "Показник стану сервера вийшов за допустиму межу." });
      sent.push({ k: "Це не обовʼязково атака: перевірте навантаження, місце на диску чи мережу." });
      break;
    case "fim":
      sent.push({ k: "На сервері змінився файл, за цілісністю якого стежить Glinko." });
      sent.push({ k: "Якщо ви цього не робили, це може бути ознакою чужого втручання." });
      break;
    default: {
      const own = firstSentence(inc.detail);
      if (own) sent.push({ k: "{s}", p: { s: own } });
      else if (inc.category) sent.push({ k: "Подія безпеки, категорія: {c}.", p: { c: inc.category } });
      else sent.push({ k: "Подія безпеки без додаткового опису." });
      sent.push({ k: "Перегляньте запис події та таймлайн нижче й вирішіть, чи це справжня загроза." });
    }
  }
  return sent;
}

const fmtInt = (n) => Math.round(n).toLocaleString("uk-UA").replace(/\u00a0|\u202f/g, "\u00a0");

/** Підставляє {заповнювачі} в уже перекладений шаблон. Невідомий заповнювач лишається як є. */
export function fillTemplate(tpl, p = {}) {
  return String(tpl).replace(/\{(\w+)\}/g, (m, k) => (p[k] != null ? String(p[k]) : m));
}

/* ---------------- План дій ---------------- */

const PLANS = {
  brute: ["Перевірити, чи не було успішних входів з цих адрес", "Заблокувати адреси на firewall", "Заборонити вхід root по SSH", "Увімкнути вхід лише за ключем"],
  suspect: ["Перевірити, чи це ви або ваш колега", "Якщо ні, заблокувати адресу на firewall", "Змінити пароль або ключ акаунта", "Переглянути authorized_keys та історію команд"],
  sshkey: ["Перевірити, чи ключ додали ви або ваша команда", "Якщо ні, видалити ключ з authorized_keys", "Зʼясувати за журналом входів, як він туди потрапив", "Змінити пароль і ключі акаунта"],
  sshca: ["Перевірити, чи центр сертифікатів додали ви", "Якщо ні, прибрати його з налаштувань sshd", "Перевірити журнал входів по сертифікатах"],
  sshsetting: ["Перевірити, чи зміну зробили ви", "Повернути безпечне значення в sshd_config", "Перевірити конфігурацію й перезавантажити sshd"],
  health: ["Подивитися, що саме навантажує сервер", "Перевірити мережу, VPN чи проксі, якщо сервер недоступний", "Переконатися, що показник повернувся до норми"],
  fim: ["Перевірити, чи зміну зробили ви", "Порівняти файл з очікуваним вмістом", "Якщо зміна чужа, розслідувати, хто й коли її зробив"],
  generic: ["Переглянути запис події й таймлайн", "Вирішити, чи це справжня загроза", "Вжити заходів і записати їх у таймлайн", "Закрити інцидент із коротким висновком"],
};

/** План дій за видом: [{id, label}], label — український ключ i18n. id стабільні (kind-номер), тож позначки зберігаються. */
export function planFor(inc) {
  const kind = kindOf(inc);
  const list = PLANS[kind] ?? PLANS.generic;
  return list.map((label, n) => ({ id: `${PLANS[kind] ? kind : "generic"}-${n}`, label }));
}

/* ---------------- Блокування: лише команди для аналітика ---------------- */

/** Адреси, які можна запропонувати заблокувати: публічні, без повторів. */
export const blockableIps = (ips) => [...new Set((ips ?? []).filter(isPublicIp))];

/**
 * Рядки команд для firewall (ufw і iptables). Glinko нічого не виконує на сервері: аналітик копіює й застосовує сам.
 * Адреси проходять сувору перевірку, інша форма не потрапить у команду.
 */
export function blockCommands(ips, tag = "glinko") {
  const safeTag = String(tag).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 40) || "glinko";
  const list = blockableIps(ips);
  return {
    ufw: list.map((ip) => `sudo ufw insert 1 deny from ${ip} to any comment '${safeTag}'`),
    iptables: list.map((ip) => (isIPv6(ip) ? `sudo ip6tables -I INPUT -s ${ip} -j DROP` : `sudo iptables -I INPUT -s ${ip} -j DROP`)),
  };
}

/* ---------------- Експорт ---------------- */

const csvCell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // захист від формул у Excel/Sheets
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV зі списку інцидентів. hostName(id) → імʼя хоста. Час у ISO-8601 (UTC), щоб файл читався однаково будь-де. */
export function toCsv(list, hostName = (id) => id, now = Date.now()) {
  const head = ["id", "title", "severity", "status", "host", "assignee", "category", "created_at", "updated_at", "response_deadline", "response_state"];
  const iso = (t) => (Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : "");
  const rows = list.map((i) => {
    const s = sla(i, now);
    return [displayId(i.id), i.title, i.severity, i.status, hostName(i.hostId), i.assignee, i.category, iso(i.createdAt), iso(i.updatedAt), s.state === "unknown" ? "" : iso(i.createdAt + s.targetMs), s.state];
  });
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
