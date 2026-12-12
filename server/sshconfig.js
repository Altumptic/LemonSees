// Імпорт хостів з ~/.ssh/config (лише читання, лише на запит аналітика).
//
// Що робить: розбирає файл конфігурації OpenSSH тієї машини, де працює LemonSees, і пропонує список хостів з їхнім User, Port,
// HostName та ключем. Самі хости додаються звичайним POST /api/hosts з його валідацією — тут нічого не записується.
//
// Принципи безпеки:
//   * шлях фіксований (~/.ssh/config), клієнт не може вказати інший файл;
//   * вміст приватних ключів НЕ читається: для IdentityFile робиться лише stat (чи є файл);
//   * розмір файлу, кількість рядків і записів обмежені; шаблони порівнюються без регулярних виразів;
//   * що не підтримується (Match, ProxyCommand, підстановки %-токенів, кілька стрибків ProxyJump) не імпортується мовчки, а позначається;
//   * Include відкриваються лише всередині ~/.ssh: кожен файл проходить realpath і перевірку, що він лежить у реальній теці ~/.ssh
//     (символічне посилання назовні відхиляється), глибина, кількість файлів і сумарний розмір обмежені, цикли пропускаються,
//     шаблони (* ?) працюють лише в імені файлу, а не в теках шляху;
//   * ProxyJump зіставляється з бастіоном (jumpHostId) лише коли стрибковий хост уже відомий LemonSees або імпортується тією ж
//     дією; інакше він показується як нерозвʼязаний, і нічого не вигадується.
//
// Семантика OpenSSH, яку ми відтворюємо: для кожного параметра діє ПЕРШЕ знайдене значення; блок `Host` застосовується,
// якщо аліас збігається з одним із його шаблонів (`*`, `?`) і не збігається з жодним шаблоном-запереченням (`!шаблон`).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const MAX_BYTES = 1024 * 1024;
export const MAX_LINES = 20_000;
export const MAX_ENTRIES = 500;
export const MAX_INCLUDE_DEPTH = 4; // OpenSSH дозволяє 16; для особистого ~/.ssh цього з запасом
export const MAX_INCLUDE_FILES = 32;
export const MAX_INCLUDE_TOTAL = 4 * MAX_BYTES; // сумарно по всіх включених файлах
const MAX_DIR_ENTRIES = 1000;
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
function wild(pat, s) {
  pat = pat.toLowerCase();
  s = s.toLowerCase();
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

const HOP_RE = /^(?:([^@\s/]+)@)?(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9._-]+)(?::(\d{1,5}))?$/;

/** Розбір одного стрибка ProxyJump: [ssh://][user@]host[:port]. Повертає { name, user, port } або null. */
function parseHop(spec) {
  const m = HOP_RE.exec(spec.replace(/^ssh:\/\//i, ""));
  if (!m) return null;
  const port = m[3] === undefined ? null : parseInt(m[3], 10);
  if (port !== null && (port < 1 || port > 65535)) return null;
  return { name: m[2].replace(/^\[|\]$/g, ""), user: m[1] ?? null, port };
}

/**
 * Зіставляє ProxyJump кожного запису з бастіоном LemonSees (jumpHostId). Результат у `entry.jump`:
 *   none        — ProxyJump немає;
 *   known       — стрибковий хост уже є в LemonSees (збіг адреси, користувача й порту); `hostId` — його id;
 *   batch       — стрибковий хост є іншим імпортованим записом цього ж файлу (`via` — його аліас): імпортуй його першим;
 *   unresolved  — стрибкового хоста ні в LemonSees, ні в імпорті немає (або це цикл): бастіон не призначається;
 *   unsupported — кілька стрибків підряд чи невалідний запис.
 * Користувач і порт стрибка беруться з запису, а якщо їх немає, з ефективної конфігурації імені (як зробив би ssh).
 */
function resolveJumps(entries, build, known) {
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const importable = (e) => e.ready && !known.some((k) => same(k.host, e.host) && k.user === e.user && Number(k.port) === e.port);
  for (const e of entries) {
    if (!e.proxyJump) continue;
    const spec = e.proxyJump;
    e.jump = { state: "unresolved", spec };
    if (spec.includes(",")) {
      e.jump.state = "unsupported";
      continue;
    }
    const hop = parseHop(spec);
    if (!hop) {
      e.jump.state = "unsupported";
      continue;
    }
    const base = build(hop.name);
    const target = { host: base.host, user: hop.user ?? base.user, port: hop.port ?? base.port };
    const k = known.find((x) => same(x.host, target.host) && x.user === target.user && Number(x.port) === target.port);
    if (k) {
      e.jump = { state: "known", spec, hostId: String(k.id), via: String(k.name ?? "").slice(0, 80) };
      continue;
    }
    const b = entries.find((x) => x !== e && importable(x) && same(x.host, target.host) && x.user === target.user && x.port === target.port);
    if (b) e.jump = { state: "batch", spec, via: b.alias };
  }
  // Цикл у залежностях (A через B, B через A) розвʼязати неможливо: такі записи лишаються без бастіона
  const byAlias = new Map(entries.map((e) => [e.alias, e]));
  const cyclic = [];
  for (const e of entries) {
    const seen = new Set([e.alias]);
    let cur = e;
    while (cur.jump?.state === "batch") {
      const next = byAlias.get(cur.jump.via);
      if (!next) break;
      if (seen.has(next.alias)) {
        cyclic.push(e);
        break;
      }
      seen.add(next.alias);
      cur = next;
    }
  }
  for (const e of cyclic) e.jump = { state: "unresolved", spec: e.proxyJump, reason: "cycle" };
}

/**
 * Розбирає текст конфігурації. `ctx`: { home, user, exists(path) } — підставляються в тестах.
 * Повертає { entries, skipped, warnings }.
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
  // Блоки в порядку появи. Перший блок — "глобальний" (до першого Host): діє на всіх.
  const blocks = [{ patterns: ["*"], opts: {} }];
  let cur = blocks[0];
  let skipping = false; // всередині Match: його умови ми не обчислюємо, тож параметри ігноруються
  const aliases = [];

  const lines = String(text).split(/\r?\n/).slice(0, MAX_LINES);
  for (const raw of lines) {
    if (raw.length > 4096) continue; // жоден рядок не повинен навантажувати розбір
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^([A-Za-z][A-Za-z0-9]*)(?:\s*=\s*|\s+)(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const args = splitArgs(m[2].trim());

    if (key === "host") {
      skipping = false;
      cur = { patterns: args, opts: {} };
      blocks.push(cur);
      for (const a of args) if (isConcrete(a) && !aliases.includes(a)) aliases.push(a);
    } else if (key === "match") {
      skipping = true;
      warnings.add("Match blocks are not evaluated; hosts that depend on them may be incomplete.");
    } else if (key === "include") {
      warnings.add("Include is not followed; only ~/.ssh/config itself is read.");
    } else if (!skipping && args.length && !(key in cur.opts)) {
      cur.opts[key] = key === "identityfile" ? args[0] : args.join(" ");
    }
  }

  // Ефективні параметри аліасу: перше значення з усіх блоків, що застосовуються, у порядку файлу
  const effective = (alias) => {
    const o = {};
    for (const b of blocks) {
      if (!applies(b.patterns, alias)) continue;
      for (const [k, v] of Object.entries(b.opts)) if (!(k in o)) o[k] = v;
    }
    return o;
  };

  const expand = (p) => (p.startsWith("~/") ? path.join(home, p.slice(2)) : p === "~" ? home : p.replace(/%d/g, home));

  /** Ефективний запис для імені (аліасу чи будь-якого імені: до нього теж застосовуються блоки з шаблонами). */
  const build = (alias) => {
    const o = effective(alias);
    let host = (o.hostname ?? alias).replace(/%%/g, "\0").replace(/%h/g, alias).replace(/\0/g, "%");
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
    if (o.proxycommand) reasons.push("ProxyCommand is not supported");

    return {
      alias,
      host: host.slice(0, 255),
      user: (o.user ?? localUser).slice(0, 64),
      userSource: o.user ? "config" : "local",
      port: portOk ? port : 22,
      keyPath: keyPath.slice(0, 500),
      keySource,
      keyExists,
      proxyJump: o.proxyjump && o.proxyjump.toLowerCase() !== "none" ? o.proxyjump.slice(0, 255) : "",
      jump: { state: "none" },
      ready: reasons.length === 0,
      reasons,
    };
  };

  const entries = [];
  let skipped = 0;
  for (const alias of aliases) {
    if (entries.length >= MAX_ENTRIES) {
      warnings.add(`Only the first ${MAX_ENTRIES} hosts are listed.`);
      break;
    }
    entries.push(build(alias));
  }
  resolveJumps(entries, build, ctx.knownHosts ?? []);
  skipped = [...new Set(blocks.flatMap((b) => b.patterns))].filter((p) => !isConcrete(p) && p !== "*").length;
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
    const inc = expandIncludes(fs.readFileSync(file, "utf8"), home, file);
    const parsed = parseSshConfig(inc.text, { ...ctx, home });
    return { ...base, found: true, includedFiles: inc.files, ...parsed, warnings: [...inc.warnings, ...parsed.warnings] };
  } catch {
    return { ...base, found: true, warnings: ["The file could not be read."] };
  }
}

/** Лише факт наявності файлу й розмір (stat): вміст не читається. Для пропозиції імпорту при першому запуску. */
export function probeSshConfig(ctx = {}) {
  const home = ctx.home ?? os.homedir();
  try {
    const st = fs.statSync(path.join(home, ".ssh", "config"));
    return { found: st.isFile() && st.size > 0, bytes: st.isFile() ? st.size : 0 };
  } catch {
    return { found: false, bytes: 0 };
  }
}

const INCLUDE_RE = /^\s*include(?:\s*=\s*|\s+)(.*)$/i;

/**
 * Підставляє вміст Include на місце рядка Include (так OpenSSH обробляє їх: у порядку файлу, з тим самим контекстом Host/Match).
 * Відносні шляхи рахуються від ~/.ssh. Кожен файл має лежати в РЕАЛЬНІЙ теці ~/.ssh після розвʼязання символічних посилань.
 * Ніколи не кидає: що не вдалося прочитати, пропускається з попередженням (статичні англійські рядки, без імен файлів).
 * Повертає { text, files, warnings }.
 */
export function expandIncludes(mainText, home, mainFile = "") {
  const warnings = new Set();
  const state = { files: 0, bytes: 0, directives: 0 };
  let root = null;
  try {
    root = fs.realpathSync.native(path.join(home, ".ssh"));
  } catch {
    /* немає ~/.ssh: Include нема звідки читати */
  }
  const within = (real, allowRoot = false) => {
    if (!root) return false;
    const rel = path.relative(root, real);
    if (rel === "") return allowRoot;
    return !rel.startsWith("..") && !path.isAbsolute(rel);
  };

  /** Файли, на які вказує один аргумент Include (реальні шляхи, відсортовані). */
  const candidates = (arg) => {
    if (/[$%]/.test(arg)) {
      warnings.add("Include uses a variable or token that LemonSees does not expand.");
      return [];
    }
    const expanded = arg === "~" ? home : arg.startsWith("~/") ? path.join(home, arg.slice(2)) : arg;
    const full = path.isAbsolute(expanded) ? expanded : path.join(home, ".ssh", expanded);
    const dir = path.dirname(full);
    const name = path.basename(full);
    if (/[*?[]/.test(dir) || /\[/.test(name)) {
      warnings.add("Include supports wildcards (* and ?) only in the file name, not in directories.");
      return [];
    }
    let realDir;
    try {
      realDir = fs.realpathSync.native(dir);
    } catch {
      return []; // немає теки: OpenSSH теж мовчки пропускає Include без збігів
    }
    if (!within(realDir, true)) {
      warnings.add("An Include points outside ~/.ssh and was not read.");
      return [];
    }
    let names = [name];
    if (/[*?]/.test(name)) {
      try {
        names = fs.readdirSync(realDir).slice(0, MAX_DIR_ENTRIES).filter((n) => (n.startsWith(".") ? name.startsWith(".") : true) && wild(name, n)).sort();
      } catch {
        return [];
      }
    }
    const out = [];
    for (const n of names) {
      try {
        const real = fs.realpathSync.native(path.join(realDir, n));
        if (!within(real)) {
          warnings.add("An Include points outside ~/.ssh and was not read."); // символічне посилання назовні
          continue;
        }
        out.push(real);
      } catch {
        /* немає файлу */
      }
    }
    return out;
  };

  const walk = (text, depth, chain) => {
    const out = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const m = raw.length > 4096 ? null : INCLUDE_RE.exec(raw);
      if (!m || raw.trim().startsWith("#")) {
        out.push(raw);
        continue;
      }
      if (depth >= MAX_INCLUDE_DEPTH || ++state.directives > 512) {
        warnings.add("Include limits (depth, number of files or total size) were reached; some included files were not read.");
        continue;
      }
      for (const arg of splitArgs(m[1].trim())) {
        for (const real of candidates(arg)) {
          if (chain.includes(real)) {
            warnings.add("An Include cycle was skipped.");
            continue;
          }
          try {
            const st = fs.statSync(real);
            if (!st.isFile()) continue;
            if (state.files >= MAX_INCLUDE_FILES || st.size > MAX_BYTES || state.bytes + st.size > MAX_INCLUDE_TOTAL) {
              warnings.add("Include limits (depth, number of files or total size) were reached; some included files were not read.");
              continue;
            }
            state.files++;
            state.bytes += st.size;
            out.push(...walk(fs.readFileSync(real, "utf8"), depth + 1, [...chain, real]));
          } catch {
            warnings.add("An included file could not be read.");
          }
        }
      }
    }
    return out;
  };

  let mainReal = mainFile;
  try {
    if (mainFile) mainReal = fs.realpathSync.native(mainFile);
  } catch {
    /* використаємо як є */
  }
  const text = walk(mainText, 0, [mainReal]).join("\n");
  return { text, files: state.files, warnings: [...warnings] };
}
