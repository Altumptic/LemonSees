// Threat intelligence: невдалі й успішні входи на хост (sshd у journald, auth.log, unified log; RDP, SMB і OpenSSH на Windows).
// Рядки забираються з хоста, а рахує їх локально Rust-ядро (без нього — JS).
import { geoLookup } from "./geoip.js";
import { core } from "./core/index.js";
import { loadSoc } from "./config.js";
import { isAllowed } from "./allowlist.js";
import { findSuspects, parseLineTime } from "./authfallback.js";
import { osOf, runPsText, isBsd, SH_PRELUDE } from "./platform.js";

const AUTH_PATTERN = "sshd.*(Failed |Invalid user |Accepted |authentication failure)";

/**
 * Сценарій збору рядків sshd за `hours` годин + годинник і пояс СЕРВЕРА (аналіз виконує Rust-ядро).
 *
 * Джерело ОДНЕ: journald, а якщо він порожній, то файли журналу. Раніше брались обидва, і на хостах із rsyslog
 * (Debian, Ubuntu) кожна подія потрапляла в обидва джерела й рахувалась двічі: завищені лічильники атак і хибні
 * «підозрілі входи». Фільтр і ліміт рядків діють на хості, ще до того як дані потраплять у змінну.
 * `files` і `journal` перевизначаються лише в тестах.
 */
export function rawScript({ hours = 48, maxLines = 400000, files = "/var/log/auth.log /var/log/secure", journal } = {}) {
  const h = Math.max(1, Math.min(168, Math.floor(Number(hours)) || 48));
  const n = Math.max(1000, Math.min(1_000_000, Math.floor(Number(maxLines)) || 400000));
  const j = journal ?? `$S timeout 20 journalctl _COMM=sshd _COMM=sshd-session _COMM=sshd-auth --since "${h} hours ago" --no-pager -o short-iso 2>/dev/null`;
  return [
    SH_PRELUDE.trimEnd(),
    'echo "@@NOW@@ $(date +%s) $(date +%z)"',
    // Чи маємо право бачити журнал sshd. Без прав journalctl мовчки віддає порожньо, і «0 атак» означало б «не бачу», а не «тихо»
    // Без journald входи пише syslog: auth.log або secure, а де їх немає (Alpine) — messages. Немає жодного джерела — «не бачу», а не «тихо»
    `F=""; for f in ${files}; do [ -e "$f" ] && F="$F $f"; done; [ -n "$F" ] || F=/var/log/messages`,
    `R=denied; command -v journalctl >/dev/null 2>&1 && { priv || id -Gn | grep -qwE 'adm|systemd-journal|wheel'; } && R=ok; for f in $F; do $S test -r "$f" && R=ok; done; echo "@@SRC@@ $R"`,
    `J=$( ${j} | grep -aE '${AUTH_PATTERN}' | tail -n ${n} )`,
    `if [ -n "$J" ]; then printf '%s\\n' "$J"; else for f in $F; do $S tail -n ${n} "$f" 2>/dev/null; done | grep -aE '${AUTH_PATTERN}'; fi`,
  ].join("\n");
}

/**
 * macOS: unified log (потрібен адміністратор). `--info` обов'язковий: sshd пише входи рівнем Info, а без нього `log show` їх мовчки
 * пропускає, і справжня атака мала вигляд «тихо» (знайдено scripts/validate-ssh.mjs).
 * BSD: /var/log/auth.log або authlog. */
export function bsdAuthScript(os, { hours = 48, maxLines = 400000 } = {}) {
  const h = Math.max(1, Math.min(168, Math.floor(Number(hours)) || 48));
  const n = Math.max(1000, Math.min(1_000_000, Math.floor(Number(maxLines)) || 400000));
  const head = `${SH_PRELUDE}echo "@@NOW@@ $(date +%s) $(date +%z)"\n`;
  if (os === "darwin")
    return `${head}{ priv || id -Gn | grep -qw admin; } && echo "@@SRC@@ ok" || echo "@@SRC@@ denied"
$S log show --info --style syslog --last ${h}h --predicate 'process == "sshd" OR process == "sshd-session" OR process == "sshd-auth"' 2>/dev/null | grep -aE '${AUTH_PATTERN}' | tail -n ${n}`;
  return `${head}F=/var/log/auth.log; [ -e "$F" ] || F=/var/log/authlog
$S test -r "$F" && echo "@@SRC@@ ok" || echo "@@SRC@@ denied"
$S tail -n ${n} "$F" 2>/dev/null | grep -aE '${AUTH_PATTERN}'`;
}

/**
 * Windows: входи з журналу Security (4625 — невдалий, 4624 — успішний; типи 3 «мережа» і 10 «RDP») і журналу OpenSSH.
 * Події зводяться до рядків того самого вигляду, що й у sshd, тож далі працює той самий аналізатор, що й для Linux.
 * Імена з події — чужі дані: пробіли й керівні символи в них замінюються, а адресу беремо окремим полем і перевіряємо.
 * Комп'ютерні акаунти ($) та анонімний вхід пропускаються: це службовий шум домену.
 */
export function windowsAuthScript({ hours = 48, maxLines = 50000 } = {}) {
  const h = Math.max(1, Math.min(168, Math.floor(Number(hours)) || 48));
  const n = Math.max(1000, Math.min(100_000, Math.floor(Number(maxLines)) || 50000));
  return String.raw`
$n=Get-Date; '@@NOW@@ '+[int64](($n.ToUniversalTime()-[datetime]'1970-01-01').TotalSeconds)+' +0000'
$since=$n.AddHours(-${h}); $src='denied'; $L=New-Object Collections.Generic.List[string]
function T($d){ $d.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss')+'+0000 host sshd[0]: ' }
function IpOk($i){ $o=$null; $i -and $i -ne '-' -and [Net.IPAddress]::TryParse($i,[ref]$o) }
try { $null=Get-WinEvent -LogName Security -MaxEvents 1 -ErrorAction Stop; $src='ok'
  foreach($e in (Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624,4625;StartTime=$since} -MaxEvents ${n})){
    $v=$e.Properties; $f=($e.Id -eq 4625)
    if($f){$t=[int]$v[10].Value;$ip=[string]$v[19].Value;$port=[string]$v[20].Value}else{$t=[int]$v[8].Value;$ip=[string]$v[18].Value;$port=[string]$v[19].Value}
    if($t -ne 3 -and $t -ne 10){continue}
    $u=([string]$v[5].Value) -replace '[\s\x00-\x1f]','_'
    if($u -like '*$' -or $u -eq 'ANONYMOUS_LOGON' -or -not (IpOk $ip)){continue}
    $ip=$ip -replace '^::ffff:',''
    if($f){$L.Add((T $e.TimeCreated)+'Failed password for '+$u+' from '+$ip+' port '+$port+' ssh2')}
    else{$L.Add((T $e.TimeCreated)+'Accepted '+$(if($t -eq 10){'rdp'}else{'network'})+' for '+$u+' from '+$ip+' port '+$port+' ssh2')}
  } } catch {}
try { foreach($e in (Get-WinEvent -FilterHashtable @{LogName='OpenSSH/Operational';StartTime=$since} -MaxEvents ${n} -ErrorAction Stop)){
    $m=([string]$e.Message) -replace '[\r\n]+',' '
    if($m -match '(Failed |Invalid user |Accepted |authentication failure)'){ $L.Add((T $e.TimeCreated)+($m -replace '^sshd(-session|-auth)?: ','')) } }
  if($src -ne 'ok'){$src='partial'} } catch {}
'@@SRC@@ '+$src
$L.Reverse(); $L -join [char]10
`;
}

/** "+0200" → хвилини. */
function tzMinutes(z) {
  const m = /^([+-])(\d\d)(\d\d)$/.exec(z || "");
  return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
}

/** Розбір виводу rawScript: час сервера, пояс і текст журналу. */
export function parseRaw(stdout) {
  let text = stdout.replace(/\r\n/g, "\n");
  const take = (re) => {
    const nl = text.indexOf("\n");
    const m = re.exec(nl < 0 ? text : text.slice(0, nl));
    if (m) text = nl < 0 ? "" : text.slice(nl + 1);
    return m;
  };
  const head = take(/^@@NOW@@ (\d+) ([+-]\d{4})/);
  if (!head) {
    const nl = text.indexOf("\n");
    text = nl < 0 ? "" : text.slice(nl + 1);
  }
  const src = take(/^@@SRC@@ (\w+)/);
  return { nowMs: head ? +head[1] * 1000 : Date.now(), tz: tzMinutes(head?.[2]), text, source: src?.[1] ?? "ok" };
}

/** Забирає рядки журналу з хоста разом із годинником і поясом сервера. Кидає помилку, якщо хост не відповів. */
async function fetchAuthRaw(conn, { hours = 48, maxLines = 400000, timeout = 60000, maxBytes = 64 * 1024 * 1024 } = {}) {
  const os = await osOf(conn);
  if (os === "windows") {
    const r = await runPsText(conn, windowsAuthScript({ hours, maxLines }), { timeout: Math.max(timeout, 120000), maxBytes });
    return { ...parseRaw(r.text), truncated: r.truncated };
  }
  const script = os === "darwin" || isBsd(os) ? bsdAuthScript(os, { hours, maxLines }) : rawScript({ hours, maxLines });
  const { stdout, truncated } = await conn.exec(script, { timeout: os === "darwin" ? Math.max(timeout, 120000) : timeout, maxBytes });
  return { ...parseRaw(stdout), truncated: !!truncated };
}

/** Аналіз ядром для сторінки загроз: { rep, truncated } або null, якщо ядро недоступне чи відхилило дані. */
async function analyzeAuthLog(conn, opts = {}) {
  if (!core.available()) return null;
  const hours = opts.hours ?? 48;
  const raw = await fetchAuthRaw(conn, opts);
  // Поріг «підозрілого входу» один для сторінки загроз і для планових сповіщень (Налаштування → SOC)
  const rep = core.auth(raw.text, { now_ms: raw.nowMs, tz_offset_min: raw.tz, window_hours: hours, suspect_threshold: loadSoc().suspectThreshold });
  return rep ? { rep, truncated: raw.truncated, source: raw.source } : null;
}

const collectViaCore = (conn) => analyzeAuthLog(conn);

/**
 * Легка перевірка для планових циклів: лише останні години, до 50k рядків, без геолокації.
 * Повертає { suspects, truncated, engine } або null, якщо хост не відповів.
 * Спершу Rust-ядро; якщо його немає (немає .wasm, LEMONSEES_CORE=off, збій модуля), працює JS-відповідник
 * (server/authfallback.js), який тестами зведено до тієї самої поведінки. Тож сповіщення не залежать від ядра.
 */
export async function scanSuspects(conn, { hours = 3 } = {}) {
  let raw;
  try {
    raw = await fetchAuthRaw(conn, { hours, maxLines: 50000, timeout: 30000, maxBytes: 8 * 1024 * 1024 });
  } catch {
    return null;
  }
  const { suspectThreshold: threshold, suspectAllow } = loadSoc();
  // Білий список лише приховує ІНЦИДЕНТ про вхід із цих адрес; журнал і сторінка загроз нічого не ховають
  const keep = (list) => list.filter((s) => !isAllowed(s.ip, suspectAllow));
  const rep = core.available() ? core.auth(raw.text, { now_ms: raw.nowMs, tz_offset_min: raw.tz, window_hours: hours, suspect_threshold: threshold }) : null;
  if (rep) return { suspects: keep(rep.suspects), truncated: raw.truncated || !!rep.truncated, engine: "rust-wasm" };
  return { suspects: keep(findSuspects(raw.text, { nowMs: raw.nowMs, tzOffsetMin: raw.tz, windowHours: hours, threshold })), truncated: raw.truncated, engine: "js" };
}

export async function collectThreats(conn, { geo = true } = {}) {
  let attackers, users, accepted, total, extra = {};
  const viaCore = core.available() ? await collectViaCore(conn).catch(() => null) : null;
  if (viaCore) {
    const { rep } = viaCore;
    attackers = rep.attackers.map((a) => ({ ip: a.ip, count: a.count, geo: null, firstMs: a.first_ms, lastMs: a.last_ms, users: a.users, private: a.private }));
    users = rep.users.map((u) => ({ user: u.user, count: u.count }));
    accepted = rep.accepted.map((a) => ({ ip: a.ip, count: a.count, user: a.user, method: a.method, private: a.private }));
    total = rep.total;
    extra = { suspects: rep.suspects, hourly: rep.hourly, engine: "rust-wasm", truncated: rep.truncated || viaCore.truncated, source: viaCore.source };
  } else {
    // Без Rust-ядра: той самий збір, простіший підсумок на JS
    const raw = await fetchAuthRaw(conn);
    const r = summarize(raw.text, { nowMs: raw.nowMs, tzOffsetMin: raw.tz });
    ({ attackers, users, accepted, total } = r);
    extra = { suspects: findSuspects(raw.text, { nowMs: raw.nowMs, tzOffsetMin: raw.tz, windowHours: 48, threshold: loadSoc().suspectThreshold }), hourly: r.hourly, engine: "js", truncated: raw.truncated, source: raw.source };
  }

  if (geo && attackers.length) {
    try {
      const g = await geoLookup(attackers.map((a) => a.ip));
      for (const a of attackers) a.geo = g[a.ip] || null;
    } catch {
      /* лишаємо без гео */
    }
  }

  // Розподіл по країнах
  const byCountry = {};
  for (const a of attackers) {
    const cc = a.geo?.countryCode || "??";
    byCountry[cc] = (byCountry[cc] || 0) + a.count;
  }
  const countries = Object.entries(byCountry)
    .map(([cc, count]) => ({ cc, count, country: attackers.find((a) => a.geo?.countryCode === cc)?.geo?.country || cc }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return { attackers, users, accepted, countries, total, uniqueIps: attackers.length, at: Date.now(), ...extra };
}

const FAILED_RE = /Failed (?:password|publickey|keyboard-interactive\/pam) for (?:invalid user )?(.*) from (\S+) port /;
const ACCEPTED_RE = /Accepted (\S+) for (.*) from (\S+) port /;

/** Підсумок журналу за вікно без Rust-ядра: атакуючі, цілі, успішні входи, погодинний розподіл. Рахуються лише рядки «Failed … for». */
export function summarize(text, { nowMs, tzOffsetMin = 0, windowHours = 48 }) {
  const att = new Map();
  const usr = new Map();
  const acc = new Map();
  const hourly = new Array(windowHours).fill(0);
  let total = 0;
  const from = nowMs - windowHours * 3_600_000;
  for (const line of text.split("\n")) {
    const l = line.length > 4096 ? line.slice(0, 4096) : line;
    const f = FAILED_RE.exec(l);
    const a = f ? null : ACCEPTED_RE.exec(l);
    if (!f && !a) continue;
    const at = parseLineTime(l, { nowMs, tzOffsetMin });
    if (at === null || at < from || at > nowMs + 300_000) continue;
    if (f) {
      total++;
      const e = att.get(f[2]) ?? { ip: f[2], count: 0, geo: null, firstMs: at, lastMs: at, names: new Set() };
      e.count++;
      e.firstMs = Math.min(e.firstMs, at);
      e.lastMs = Math.max(e.lastMs, at);
      if (e.names.size < 1000) e.names.add(f[1]);
      if (att.size < 50_000 || att.has(f[2])) att.set(f[2], e);
      if (usr.size < 50_000 || usr.has(f[1])) usr.set(f[1], (usr.get(f[1]) || 0) + 1);
      hourly[Math.min(windowHours - 1, Math.max(0, Math.floor((at - from) / 3_600_000)))]++;
    } else {
      const e = acc.get(a[3]) ?? { ip: a[3], count: 0, user: a[2], method: a[1] };
      e.count++;
      acc.set(a[3], e);
    }
  }
  const top = (m, n) => [...m.values()].sort((x, y) => y.count - x.count).slice(0, n);
  return {
    attackers: top(att, 50).map(({ names, ...e }) => ({ ...e, users: names.size })),
    users: [...usr].map(([user, count]) => ({ user, count })).sort((x, y) => y.count - x.count).slice(0, 15),
    accepted: top(acc, 10),
    total,
    hourly,
  };
}

/**
 * Невдалі входи за останні 24 години (для монітора автоінцидентів і постури). null — журнал недоступний: це не нуль.
 * Раніше рядки auth.log рахувались усі підряд, тож «за 24 години» насправді означало «відколи журнал не ротували».
 */
export async function countRecentFailed(conn) {
  const raw = await fetchAuthRaw(conn, { hours: 24, maxLines: 200000, maxBytes: 32 * 1024 * 1024 });
  const n = summarize(raw.text, { nowMs: raw.nowMs, tzOffsetMin: raw.tz, windowHours: 24 }).total;
  return raw.source === "denied" && n === 0 ? null : n;
}
