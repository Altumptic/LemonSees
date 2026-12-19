// Сповіщення про ЗМІНИ SSH-гігієни: новий ключ в authorized_keys і погіршення налаштувань sshd між двома сканами одного хоста.
//
// Модуль чистий (нічого не читає й не пише), тож його легко тестувати. Він порівнює два результати скану (`ParsedHost`) і повертає
// вхідні дані для інцидентів. Головна турбота тут не саме порівняння, а ХИБНІ ТРИВОГИ: якщо порівняти неповні дані, всі ключі
// стануть «новими» і засиплють журнал. Тому порівняння відбувається лише коли обидва скани повні й порівнянні (див. `comparable`).
import { isSuppressed } from "./suspects.js";
import { say } from "./alertlang.js";

const MAX_PER_HOST = 20;

const clean = (v, n = 64) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, n);

/** Налаштування, погіршення яких важливе: значення "yes" небезпечне. [назва в sshd_config, серйозність, пояснення]. */
const WATCHED = {
  permitrootlogin: ["PermitRootLogin", "high", ["Вхід root через SSH тепер дозволений.", "Root sign-in over SSH is now allowed."]],
  passwordauthentication: ["PasswordAuthentication", "high", ["Вхід за паролем тепер увімкнений: сервер вразливіший до підбору паролів.", "Password sign-in is now on: the server is more exposed to password guessing."]],
  permitemptypasswords: ["PermitEmptyPasswords", "critical", ["Порожні паролі тепер дозволені.", "Empty passwords are now allowed."]],
};
const unsafe = (v) => v === "yes";

/** Результат скану придатний для порівняння: є розібрані ключі й відомо, звідки взято налаштування. */
const usable = (e) => !!e && Array.isArray(e.host?.keys) && typeof e.host?.sshd_source === "string";

/** Користувачі, чий authorized_keys не вдалося прочитати: їхніх ключів у скані немає, але це не означає, що ключів нема. */
const unreadableUsers = (h) => new Set((h.unreadable ?? []).map((u) => String(u).split(":")[0]));

const weak = (k) => k.key_type === "ssh-dss" || (k.key_type === "ssh-rsa" && k.bits !== null && k.bits !== undefined && k.bits < 2048);

/**
 * Серйозність нового ключа. Слабкий ключ — завжди висока. Ключ, який аналітик оголосив очікуваним для цього хоста — низька
 * (ймовірно, навмисне розгортання). Ключ для root чи невідомий ключ при оголошеному списку — висока. Інакше середня.
 */
export function newKeySeverity(k, host, expected) {
  if (weak(k)) return "high";
  const listed = expected.find((e) => e.fingerprint === k.fingerprint);
  if (listed && (!listed.hosts?.length || listed.hosts.includes(host.id))) return "low";
  if (k.user === "root") return "high";
  if (expected.length > 0) return "high";
  return "medium";
}

function keyIncident(host, k, severity, { prevAt, nextAt }) {
  const user = clean(k.user) || "(empty)";
  const type = clean(k.key_type, 40) + (k.bits ? ` ${k.bits}` : "");
  const span = prevAt && nextAt ? say(` Ключ зʼявився між скануваннями ${new Date(prevAt).toISOString()} і ${new Date(nextAt).toISOString()}.`, ` The key appeared between the scans at ${new Date(prevAt).toISOString()} and ${new Date(nextAt).toISOString()}.`) : "";
  return {
    title: say(`Новий SSH-ключ на ${clean(host.name, 80)}: акаунт ${user}`, `New SSH key on ${clean(host.name, 80)}: account ${user}`),
    severity,
    hostId: host.id,
    category: "persistence",
    rule: `ssh-newkey:${clean(host.id)}:${user}:${clean(k.fingerprint, 80)}`,
    detail: say(
      `Новий ключ в authorized_keys акаунта ${user} (${clean(k.path, 200)}): ${type}, відбиток ${clean(k.fingerprint, 80)}.${span} ` +
      "Додавання ключа — типовий спосіб закріпитися на сервері. Якщо це не ти чи твоя команда, видали ключ, перевір, як він туди потрапив " +
      "(журнал входів, історія команд акаунта), і зміни пароль та ключі акаунта. LemonSees нічого не змінює на сервері сам.",
      `New key in authorized_keys of ${user} (${clean(k.path, 200)}): ${type}, fingerprint ${clean(k.fingerprint, 80)}.${span} ` +
      "Adding a key is a common way to keep access to a server. If this was not you or your team, remove the key, find out how it got there " +
      "(sign-in log, command history of the account), and change the password and keys of the account. LemonSees never changes anything on the server by itself.",
    ),
  };
}

function caIncident(host, c) {
  const where = c.user ? clean(c.user) : say("усіх акаунтів", "all accounts");
  return {
    title: say(`Новий центр сертифікації SSH на ${clean(host.name, 80)}`, `New SSH certificate authority on ${clean(host.name, 80)}`),
    severity: "high",
    hostId: host.id,
    category: "persistence",
    rule: `ssh-newca:${clean(host.id)}:${clean(c.user)}:${clean(c.fingerprint, 80)}`,
    detail: say(
      `Сервер тепер довіряє сертифікатам, підписаним ключем ${clean(c.fingerprint, 80)} (${clean(c.path, 200)}), для ${where}. Власник цього ключа може видати собі вхід будь-коли. Якщо це не планова зміна, прибери центр і перевір, хто його додав. LemonSees нічого не змінює на сервері сам.`,
      `The server now trusts certificates signed by the key ${clean(c.fingerprint, 80)} (${clean(c.path, 200)}) for ${where}. Whoever holds this key can issue a login at any time. If this was not planned, remove the authority and find out who added it. LemonSees never changes anything on the server by itself.`,
    ),
  };
}

function settingIncident(host, key, from, to) {
  const [name, severity, explain] = WATCHED[key];
  return {
    title: say(`Погіршення налаштувань SSH на ${clean(host.name, 80)}: ${name} став «${clean(to, 32)}»`, `Weaker SSH settings on ${clean(host.name, 80)}: ${name} is now “${clean(to, 32)}”`),
    severity,
    hostId: host.id,
    category: "misconfiguration",
    rule: `ssh-setting:${clean(host.id)}:${key}`,
    detail: say(
      `${name} змінилося з «${clean(from, 32)}» на «${clean(to, 32)}». ${explain[0]} Якщо це не планова зміна, поверни значення в sshd_config і перезавантаж sshd. LemonSees нічого не змінює на сервері сам.`,
      `${name} changed from “${clean(from, 32)}” to “${clean(to, 32)}”. ${explain[1]} If this was not planned, restore the value in sshd_config and reload sshd. LemonSees never changes anything on the server by itself.`,
    ),
  };
}

/**
 * Інциденти про зміни між `prev` і `next` (записи скану одного хоста: { id, name, error, host }).
 * opts: { expected, existing, now, prevAt, nextAt }. Повертає масив вхідних даних для addIncident (порожній, якщо порівнювати не можна).
 */
export function driftIncidents(prev, next, { expected = [], existing = [], now = Date.now(), prevAt = null, nextAt = null } = {}) {
  try {
    if (!usable(prev) || !usable(next) || next.error) return [];
    const host = { id: next.id, name: next.name };
    const out = [];
    const push = (spec) => {
      if (out.length < MAX_PER_HOST && !out.some((o) => o.rule === spec.rule) && !isSuppressed(existing, spec.rule, now)) out.push(spec);
    };
    const p = prev.host;
    const n = next.host;

    // 1. Налаштування: лише коли обидва скани мали те саме джерело (sshd -T чи файл) і воно відоме. Інакше «зміна» може бути
    //    просто різницею між точним значенням і значенням за замовчуванням.
    if (p.sshd_source === n.sshd_source && n.sshd_source !== "unavailable") {
      for (const key of Object.keys(WATCHED)) {
        const a = p.settings?.[key];
        const b = n.settings?.[key];
        if (a !== undefined && b !== undefined && !unsafe(a) && unsafe(b)) push(settingIncident(host, key, a, b));
      }
    }

    // 1а. Те саме для окремих акаунтів: блок Match послабив налаштування лише для когось одного
    if (p.extra?.match !== "unevaluated" && n.extra?.match === "evaluated" && p.extra) {
      const was = (user, key) => p.extra.overrides.find((o) => o.user === user)?.settings[key] ?? p.settings?.[key];
      for (const o of n.extra.overrides) {
        for (const key of Object.keys(WATCHED)) {
          if (key === "permitrootlogin" && o.user !== "root") continue;
          const a = was(o.user, key);
          if (a === undefined || unsafe(a) || !unsafe(o.settings[key])) continue;
          const spec = settingIncident(host, key, a, o.settings[key]);
          push({ ...spec, title: `${spec.title} (${clean(o.user)})`, rule: `${spec.rule}:${clean(o.user)}` });
        }
      }
    }

    // 2. Нові ключі: не порівнюємо, якщо будь-який зі сканів обрізано, і пропускаємо акаунти, чий файл не читався в одному зі сканів
    if (!p.truncated && !n.truncated) {
      const skip = new Set([...unreadableUsers(p), ...unreadableUsers(n)]);
      const before = new Set(p.keys.map((k) => `${k.user}\0${k.fingerprint}`));
      for (const k of n.keys) {
        if (skip.has(k.user) || before.has(`${k.user}\0${k.fingerprint}`)) continue;
        push(keyIncident(host, k, newKeySeverity(k, host, expected), { prevAt, nextAt }));
      }
      // 3. Нові центри сертифікації: лише якщо обидва скани їх читали
      if (p.extra && n.extra && !p.extra.caUnreadable.length && !n.extra.caUnreadable.length) {
        const known = new Set(p.extra.ca.map((c) => `${c.user}\0${c.fingerprint}`));
        for (const c of n.extra.ca) if (!skip.has(c.user) && !known.has(`${c.user}\0${c.fingerprint}`)) push(caIncident(host, c));
      }
    }
    return out;
  } catch {
    return []; // порівняння ніколи не повинно ламати скан
  }
}
