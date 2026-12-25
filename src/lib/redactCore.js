// Режим приватності для скриншотів: чиста логіка пошуку чутливих фрагментів у тексті (без DOM, тестується в Node).
// Лише відображення: нічого не змінює ні на сервері, ні в експортах.
// Без користувацьких регулярних виразів: IP шукаємо фіксованими шаблонами, імена хостів/користувачів: звичайним пошуком підрядка.

const V4 = /\b(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}\b/g;
const V6_CANDIDATE = /[0-9A-Fa-f:]{3,45}/g;
const WORD = /[A-Za-z0-9_-]/;
// Тека користувача в шляху: C:\Users\<імʼя>, /home/<імʼя>, /Users/<імʼя>
const HOME_DIR = /(?<=[A-Za-z]:\\Users\\)(?:[^\\/"'<>:|\r\n]{1,64}(?=[\\/])|[^\\/\s"'<>:|]{1,64})|(?<=\/(?:home|Users)\/)[^\\/\s"'<>:|]{1,64}/g;

/** Чи це IPv6-адреса: або рівно 8 груп, або один «::» і не більше 7 груп; групи до 4 hex-цифр. Час «12:34:56» не підходить. */
export function isIPv6(s) {
  if (!/^[0-9A-Fa-f:]+$/.test(s) || !s.includes(":")) return false;
  const dbl = s.split("::");
  if (dbl.length > 2) return false;
  const groups = (part) => (part === "" ? [] : part.split(":"));
  const all = dbl.flatMap(groups);
  if (all.some((g) => g.length < 1 || g.length > 4)) return false;
  return dbl.length === 2 ? all.length <= 7 : all.length === 8;
}

/** Токени для маскування: імена, адреси й користувачі хостів та імʼя профілю довжиною від 3 символів, без повторів. */
export function tokensFromHosts(hosts, profileName = "") {
  const out = new Set();
  if (profileName.trim().length >= 3) out.add(profileName.trim());
  for (const h of hosts || []) for (const v of [h?.name, h?.host, h?.user]) if (typeof v === "string" && v.trim().length >= 3) out.add(v.trim());
  return [...out].sort((a, b) => b.length - a.length).slice(0, 500);
}

/** Діапазони [початок, кінець) у тексті, які треба сховати. Перекриття зливаються. */
export function findRedactions(text, tokens = []) {
  const s = String(text ?? "");
  if (s.length < 3 || s.length > 20000) return [];
  const found = [];
  for (const m of s.matchAll(V4)) found.push([m.index, m.index + m[0].length]);
  for (const m of s.matchAll(HOME_DIR)) found.push([m.index, m.index + m[0].length]);
  if (s.includes(":")) {
    for (const m of s.matchAll(V6_CANDIDATE)) {
      // зрізаємо двокрапки по краях, окрім ведучого/кінцевого «::»
      let a = m.index;
      let b = m.index + m[0].length;
      let c = m[0];
      if (c.startsWith(":") && !c.startsWith("::")) (a++, (c = c.slice(1)));
      if (c.endsWith(":") && !c.endsWith("::")) (b--, (c = c.slice(0, -1)));
      if (isIPv6(c) && !(WORD.test(s[a - 1] ?? "") || WORD.test(s[b] ?? ""))) found.push([a, b]);
    }
  }
  const low = s.toLowerCase();
  for (const tok of tokens) {
    const t = String(tok).toLowerCase();
    if (t.length < 3) continue;
    for (let i = low.indexOf(t); i >= 0; i = low.indexOf(t, i + t.length)) {
      const before = low[i - 1] ?? "";
      const after = low[i + t.length] ?? "";
      if (!WORD.test(before) && !WORD.test(after)) found.push([i, i + t.length]);
    }
  }
  found.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const merged = [];
  for (const r of found) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}
