// Імпорт хостів з ~/.ssh/config (лише читання, лише на запит аналітика).
//
// Що робить: розбирає файл конфігурації OpenSSH тієї машини, де працює LemonSees, і пропонує список хостів з їхнім User, Port,
// HostName та ключем. Самі хости додаються звичайним POST /api/hosts з його валідацією — тут нічого не записується.
//
// Принципи безпеки:
//   * шлях фіксований (~/.ssh/config), клієнт не може вказати інший файл;
//   * вміст приватних ключів НЕ читається: для IdentityFile робиться лише stat (чи є файл);
//   * розмір файлу, кількість рядків і записів обмежені; шаблони порівнюються без регулярних виразів;
//   * `Include` відкриває лише файли, які назвав сам аналітик у своєму конфігу (як робить ssh), з лімітами глибини, кількості й розміру;
//   * `Match exec` НІКОЛИ не виконується; що не обчислюється (exec, canonical, final, localnetwork, tagged, ProxyCommand, підстановки
//     %-токенів), не імпортується мовчки, а позначається.
//
// Семантика OpenSSH, яку ми відтворюємо: для кожного параметра діє ПЕРШЕ знайдене значення; блок `Host` застосовується,
// якщо аліас збігається з одним із його шаблонів (`*`, `?`) і не збігається з жодним шаблоном-запереченням (`!шаблон`).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const MAX_BYTES = 1024 * 1024;
export const MAX_LINES = 20_000;
export const MAX_ENTRIES = 500;
export const MAX_FILES = 64;
const MAX_DEPTH = 8;
const DEFAULT_KEYS = ["id_ed25519", "id_ecdsa", "id_rsa"];

/** Розбиття значення на аргументи з урахуванням лапок. */
function splitArgs(s) {
  const out = [];
  let cur = "";
  let q = false;
  let had = false;
  for (const ch of s) {
    if (ch === '"') {
      q = !q;
      had = true;
    } else if (!q && /\s/.test(ch)) {
      if (cur || had) out.push(cur);
      cur = "";
      had = false;
    } else cur += ch;
  }
  if (cur || had) out.push(cur);
  return out;
}

/** Порівняння шаблону з `*` та `?` без регулярних виразів (ітеративно, без експоненційного відкату). */
function wild(pat, s, { exact = false } = {}) {
  if (!exact) {
    pat = pat.toLowerCase();
    s = s.toLowerCase();
  }
  let p = 0;
  let i = 0;
  let star = -1;
  let mark = 0;
  while (i < s.length) {
    if (p < pat.length && (pat[p] === "?" || pat[p] === s[i])) {
      p++;
      i++;
    } else if (p < pat.length && pat[p] === "*") {
      star = p++;
      mark = i;
    } else if (star >= 0) {
      p = star + 1;
      i = ++mark;
    } else return false;
  }
  while (p < pat.length && pat[p] === "*") p++;
  return p === pat.length;
}

/** Чи застосовується блок `Host` із цими шаблонами до аліасу (OpenSSH: заперечення перемагає). */
function applies(patterns, alias) {
  let hit = false;
  for (const raw of patterns) {
    const neg = raw.startsWith("!");
    const pat = neg ? raw.slice(1) : raw;
    if (pat.length > 255) continue;
    if (wild(pat, alias)) {
      if (neg) return false;
      hit = true;
    }
  }
  return hit;
}

const isConcrete = (a) => a.length > 0 && a.length <= 255 && !/[*?!]/.test(a) && !/\s/.test(a);

/** Файли, на які вказує шаблон Include. Підстановки `*` і `?` — у будь-якій частині шляху; приховані файли не беремо, як і glob(3). */
function expandInclude(pattern, home) {
  let p = pattern.startsWith("~/") ? path.join(home, pattern.slice(2)) : pattern.replace(/%d/g, () => home);
  if (!path.isAbsolute(p)) p = path.join(home, ".ssh", p);
  p = path.normalize(p);
  const root = path.parse(p).root;
  let found = [root];
  for (const part of p.slice(root.length).split(path.sep).filter(Boolean)) {
    const next = [];
    for (const dir of found) {
      if (!/[*?]/.test(part)) next.push(path.join(dir, part));
      else {
        let names = [];
        try {
          names = fs.readdirSync(dir).sort();
        } catch {
          /* немає теки — немає збігів */
        }
        for (const n of names) if ((part.startsWith(".") || !n.startsWith(".")) && wild(part, n, { exact: true })) next.push(path.join(dir, n));
      }
      if (next.length > 1000) break;
    }
    found = next;
  }
  return found;
}

function readConfigFile(file) {
  try {
    const st = fs.statSync(file);
    return st.isFile() && st.size <= MAX_BYTES ? fs.readFileSync(file, "utf8") : null;
  } catch {
    return null;
  }
}

/** Умова блоку `Match` або null, якщо її не можна обчислити без запуску команд чи мережі. */
function matchCondition(args, localUser) {
  const tests = [];
  for (let i = 0; i < args.length; i++) {
    const eq = args[i].indexOf("=");
    let name = (eq > 0 ? args[i].slice(0, eq) : args[i]).toLowerCase();
    const neg = name.startsWith("!");
    if (neg) name = name.slice(1);
    if (name === "all") {
      tests.push(() => !neg);
      continue;
    }
    const value = eq > 0 ? args[i].slice(eq + 1) : args[++i];
    const subject = {
      host: (alias, o) => (o.hostname ?? alias).replace(/%h/g, () => alias),
      originalhost: (alias) => alias,
      user: (alias, o) => o.user ?? localUser,
      localuser: () => localUser,
    }[name];
    if (!subject || !value) return null;
    const patterns = value.split(",").slice(0, 100);
    tests.push((alias, o) => applies(patterns, subject(alias, o)) !== neg);
  }
  return tests.length ? (alias, o) => tests.every((t) => t(alias, o)) : null;
}

/** `[user@]host[:port]` або `ssh://…` з ProxyJump. null — не розібрано. */
function parseJump(spec) {
  const m = /^(?:ssh:\/\/)?(?:([^@\s]{1,64})@)?(\[[0-9a-fA-F:]+\]|[^:@\s/]{1,255})(?::(\d{1,5}))?\/?$/.exec(spec);
  return m && !m[2].startsWith("-") ? { user: m[1] ?? "", host: m[2].replace(/^\[|\]$/g, ""), port: m[3] ? +m[3] : 0 } : null;
}

/**
 * Розбирає текст конфігурації. `ctx`: { home, user, exists(path) } — підставляються в тестах.
 * Повертає { entries, skipped, warnings }. `jumpAlias` запису — аліас іншого запису, через який іде підключення.
 */
export function parseSshConfig(text, ctx = {}) {
  const home = ctx.home ?? os.homedir();
  const localUser = ctx.user ?? safeUser();
  const exists = ctx.exists ?? ((p) => {
    try {
      return fs.statSync(p).isFile(); // лише stat: вміст ключа не читаємо
    } catch {
      return false;
    }
  });

  const warnings = new Set();
  // Блоки в порядку появи; `conds` — усі умови, які мають виконатись (умови файлу, що підключає, плюс власна)
  const blocks = [];
  const aliases = [];
  const patternsSeen = new Set();
  let files = 0;
  let lineCount = 0;

  const load = (source, parent, depth) => {
    let cur = { conds: parent, opts: {} };
    blocks.push(cur);
    for (const raw of String(source).split(/\r?\n/)) {
      if (++lineCount > MAX_LINES) return;
      if (raw.length > 4096) continue; // жоден рядок не повинен навантажувати розбір
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const m = /^([A-Za-z][A-Za-z0-9]*)(?:\s*=\s*|\s+)(.*)$/.exec(line);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const args = splitArgs(m[2].trim());

      if (key === "host") {
        cur = { conds: [...parent, (alias) => applies(args, alias)], opts: {} };
        blocks.push(cur);
        for (const a of args) {
          patternsSeen.add(a);
          if (isConcrete(a) && !aliases.includes(a) && aliases.length <= MAX_ENTRIES) aliases.push(a);
        }
      } else if (key === "match") {
        const cond = matchCondition(args, localUser);
        if (!cond) warnings.add("Some Match blocks use conditions that LemonSees does not evaluate (for example exec); their settings are ignored.");
        cur = { conds: [...parent, cond ?? (() => false)], opts: {} };
        blocks.push(cur);
      } else if (key === "include") {
        for (const pattern of args.slice(0, 50)) {
          if (depth >= MAX_DEPTH) {
            warnings.add("Include files are nested too deeply; the rest is not read.");
            break;
          }
          const list = expandInclude(pattern, home);
          if (/[$%]/.test(pattern.replace(/%d/g, ""))) warnings.add("An Include path uses a substitution that LemonSees does not expand.");
          for (const file of list) {
            if (++files > MAX_FILES) {
              warnings.add(`Only the first ${MAX_FILES} included files are read.`);
              break;
            }
            const body = readConfigFile(file);
            if (body === null) {
              if (!/[*?]/.test(pattern)) warnings.add("An included file could not be read.");
            } else load(body, cur.conds, depth + 1);
          }
        }
        // Після Include діє той самий блок, але його наступні параметри стоять уже ПІСЛЯ підключених: порядок важливий
        cur = { conds: cur.conds, opts: {} };
        blocks.push(cur);
      } else if (args.length && !(key in cur.opts)) {
        cur.opts[key] = key === "identityfile" ? args[0] : args.join(" ");
      }
    }
  };
  load(text, [], 0);

  // Ефективні параметри аліасу: перше значення з усіх блоків, що застосовуються, у порядку файлу
  const effective = (alias) => {
    const o = Object.create(null);
    for (const b of blocks) {
      if (!b.conds.every((c) => c(alias, o))) continue;
      for (const [k, v] of Object.entries(b.opts)) if (!(k in o)) o[k] = v;
    }
    return o;
  };

  const expand = (p) => (p.startsWith("~/") ? path.join(home, p.slice(2)) : p === "~" ? home : p.replace(/%d/g, () => home));

  const makeEntry = (alias) => {
    const o = effective(alias);
    const host = (o.hostname ?? alias).replace(/%%/g, "\0").replace(/%h/g, () => alias).replace(/\0/g, "%");
    const reasons = [];
    if (/%/.test(host)) reasons.push("HostName uses a substitution that LemonSees does not expand");
    if (host.length > 255 || /\s/.test(host)) reasons.push("HostName is not a valid address");
    const port = parseInt(o.port, 10);
    const portOk = Number.isInteger(port) && port >= 1 && port <= 65535;
    if (o.port !== undefined && !portOk) reasons.push("Port is not a valid number");

    // Ключ: IdentityFile із конфігу, інакше стандартні ключі в ~/.ssh (як робить ssh)
    let keyPath = "";
    let keySource = "none";
    if (o.identityfile) {
      keyPath = expand(o.identityfile);
      keySource = "config";
      if (!path.isAbsolute(keyPath)) reasons.push("IdentityFile is not an absolute path");
    } else {
      for (const k of DEFAULT_KEYS) {
        const p = path.join(home, ".ssh", k);
        if (exists(p)) {
          keyPath = p;
          keySource = "default";
          break;
        }
      }
    }
    const keyExists = keyPath ? exists(keyPath) : false;
    if (!keyPath) reasons.push("No key found: add IdentityFile or place a key in ~/.ssh");
    else if (!keyExists) reasons.push("The key file does not exist");
    // ssh бере той із ProxyJump і ProxyCommand, що стоїть раніше; поруч вони бувають рідко, тож будь-який ProxyCommand позначаємо
    if (o.proxycommand && !/^none$/i.test(o.proxycommand)) reasons.push("ProxyCommand is not supported");

    return {
      alias,
      host: host.slice(0, 255),
      user: (o.user ?? localUser).slice(0, 64),
      userSource: o.user ? "config" : "local",
      port: portOk ? port : 22,
      keyPath: keyPath.slice(0, 500),
      keySource,
      keyExists,
      proxyJump: o.proxyjump && !/^none$/i.test(o.proxyjump) ? o.proxyjump.slice(0, 255) : "",
      jumpAlias: "",
      ready: true,
      reasons,
    };
  };

  const entries = [];
  for (const alias of aliases) {
    if (entries.length >= MAX_ENTRIES) {
      warnings.add(`Only the first ${MAX_ENTRIES} hosts are listed.`);
      break;
    }
    entries.push(makeEntry(alias));
  }

  // ProxyJump → бастіон. Проміжний вузол теж проходить через конфігурацію (так робить ssh), тому його може не бути серед блоків Host:
  // тоді він додається до списку окремим записом.
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e.proxyJump) continue;
    const hops = e.proxyJump.split(",").map((x) => parseJump(x.trim()));
    if (hops.length > 1 || !hops[0]) {
      e.reasons.push("ProxyJump with several hosts is not supported: set up the bastion manually");
      continue;
    }
    const hop = hops[0];
    let target = entries.find((x) => x.alias === hop.host && (!hop.user || x.user === hop.user) && (!hop.port || x.port === hop.port));
    if (!target && entries.length < MAX_ENTRIES * 2) {
      target = { ...makeEntry(hop.host), ...(hop.user ? { user: hop.user, userSource: "config" } : {}), ...(hop.port ? { port: hop.port } : {}) };
      if (entries.some((x) => x.alias === target.alias)) target.alias = e.proxyJump;
      entries.push(target);
    }
    if (target && target !== e) e.jumpAlias = target.alias;
    else e.reasons.push("ProxyJump points to the host itself");
  }
  // Бастіон, що не імпортується, або петля: хост без нього все одно не підключиться
  const byAlias = new Map(entries.map((e) => [e.alias, e]));
  const usable = (e, seen = new Set()) => {
    if (seen.has(e)) return false;
    seen.add(e);
    return e.reasons.length === 0 && (!e.jumpAlias || usable(byAlias.get(e.jumpAlias), seen));
  };
  const ok = entries.map((e) => usable(e));
  entries.forEach((e, i) => {
    e.ready = ok[i];
    if (!ok[i] && !e.reasons.length) e.reasons.push("The jump host cannot be imported");
  });

  const skipped = [...patternsSeen].filter((p) => !isConcrete(p) && p !== "*").length;
  return { entries, skipped, warnings: [...warnings] };
}

function safeUser() {
  try {
    return os.userInfo().username || "root";
  } catch {
    return "root";
  }
}

/** Читає ~/.ssh/config цієї машини. Шлях фіксований; ніколи не кидає. */
export function readSshConfig(ctx = {}) {
  const home = ctx.home ?? os.homedir();
  const file = path.join(home, ".ssh", "config");
  const base = { path: "~/.ssh/config", found: false, entries: [], skipped: 0, warnings: [] };
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return base;
  }
  if (!st.isFile()) return base;
  if (st.size > MAX_BYTES) return { ...base, found: true, warnings: [`The file is larger than ${MAX_BYTES / 1024} KiB and was not read.`] };
  try {
    return { ...base, found: true, ...parseSshConfig(fs.readFileSync(file, "utf8"), { ...ctx, home }) };
  } catch {
    return { ...base, found: true, warnings: ["The file could not be read."] };
  }
}
