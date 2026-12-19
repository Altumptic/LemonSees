// Журнали хоста: перегляд хвоста (сторінка «Події») і рядки для власних правил виявлення. Лише читання.
// Відсутність доступу завжди видно: `readable: false`, а не порожній список, який легко прийняти за «нічого не сталося».
import { osOf, runPsText, isBsd, psArg, SH_PRELUDE } from "./platform.js";

const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/** Назва журналу Windows: літери, цифри, пробіл, `-`, `/`, `_`, `.`; без символів-шаблонів. */
export const EVENTLOG_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,119}$/;
export const VARLOG_RE = /^\/var\/log\/[a-zA-Z0-9._/-]+$/;
const DEFAULT_EVENTLOGS = ["System", "Security", "Application"];

// Один рядок на подію: час UTC, журнал, джерело, номер і текст без переносів. Номер стоїть окремо (`EventID=4625`),
// бо текст подій Windows перекладений мовою системи, а номер однаковий усюди: правила варто писати за номером.
const psEvents = (logs, sinceMin, max) => String.raw`
$n=Get-Date; '@@NOW@@ '+[int64](($n.ToUniversalTime()-[datetime]'1970-01-01').TotalSeconds)+' +0000'
$bad=@(); $L=New-Object Collections.Generic.List[object]
foreach($g in @(${logs.map(psArg).join(",")})){
  try{ $null=Get-WinEvent -ListLog $g -ErrorAction Stop; $null=Get-WinEvent -LogName $g -MaxEvents 1 -ErrorAction Stop }catch{ if($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*'){$bad+=$g}; continue }
  $f=@{LogName=$g}; ${sinceMin ? `$f.StartTime=$n.AddMinutes(-${sinceMin});` : ""}
  foreach($e in (Get-WinEvent -FilterHashtable $f -MaxEvents ${max})){ $L.Add([pscustomobject]@{t=$e.TimeCreated;s=($e.TimeCreated.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss')+'+0000 '+$g+' '+$e.ProviderName+' EventID='+$e.Id+' Level='+$e.Level+': '+(([string]$e.Message) -replace '\s+',' '))}) } }
'@@SRC@@ '+$(if($bad.Count){'denied '+($bad -join ', ')}else{'ok'})
($L|Sort-Object t|Select-Object -Last ${max}|ForEach-Object{$_.s}) -join [char]10
`;

function parse(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const m = /^@@NOW@@ (\d+) ([+-])(\d\d)(\d\d)/.exec(lines[0] || "");
  const s = /^@@SRC@@ (\w+) ?(.*)/.exec(lines[1] || "");
  if (!m || !s) throw new Error("Хост повернув неповний вивід");
  return { nowMs: +m[1] * 1000, tz: (m[2] === "-" ? -1 : 1) * (+m[3] * 60 + +m[4]), readable: s[1] === "ok", denied: s[2] || "", text: lines.slice(2).join("\n") };
}

/** Хвіст файлу /var/log/*, системного журналу (`journal`) або журналу Windows (`eventlog:Security`). */
export async function tailLog(conn, path, lines) {
  const os = await osOf(conn);
  const n = Math.max(20, Math.min(1000, parseInt(lines, 10) || 200));
  if (os === "windows") {
    const name = String(path || "").replace(/^eventlog:/, "") || "System";
    if (!EVENTLOG_RE.test(name)) throw new Error("Некоректна назва журналу");
    const r = parse((await runPsText(conn, psEvents([name], 0, n), { timeout: 60000 })).text);
    return { path: `eventlog:${name}`, readable: r.readable, lines: r.text.split("\n").filter(Boolean) };
  }
  if (path === "journal") {
    if (os !== "linux" && os !== "darwin") throw new Error("На цій ОС немає системного журналу journald: вибери файл у /var/log");
    const cmd = os === "linux" ? `$S journalctl -n ${n} --no-pager -o short-iso 2>&1` : `$S log show --info --style syslog --last 15m 2>&1 | tail -n ${n}`;
    const r = await conn.exec(`${SH_PRELUDE}{ priv || id -Gn | grep -qwE '${os === "linux" ? "adm|systemd-journal|wheel" : "admin"}'; } && echo ok || echo denied\n${cmd}`, { timeout: 60000 });
    const out = r.stdout.split("\n");
    return { path, readable: out[0] === "ok", lines: out.slice(1) };
  }
  if (!VARLOG_RE.test(path) || path.includes("..")) throw new Error("Дозволено лише /var/log/*");
  const r = await conn.exec(`${SH_PRELUDE}$S test -r ${q(path)} && echo ok || echo denied\n$S tail -n ${n} ${q(path)} 2>&1`, { timeout: 20000 });
  const out = r.stdout.split("\n");
  return { path, readable: out[0] === "ok", lines: out.slice(1) };
}

/** Чи має сенс правило на цій ОС. Журнал Windows шукають лише на Windows, journald і файли Unix — лише на Unix. */
export function ruleApplies(rule, os) {
  if (rule.source === "eventlog") return os === "windows";
  return os !== "windows";
}

/** Сирі рядки за вікно правила та годинник хоста. Регулярний вираз тут не виконується: це робить Rust-ядро локально. */
export async function fetchRuleLines(conn, rule) {
  const os = await osOf(conn);
  if (os === "windows") {
    const logs = rule.path ? [rule.path] : DEFAULT_EVENTLOGS;
    return parse((await runPsText(conn, psEvents(logs, rule.windowMin, 50000), { timeout: 120000, maxBytes: 32 * 1024 * 1024 })).text);
  }
  const head = `${SH_PRELUDE}echo "@@NOW@@ $(date +%s) $(date +%z)"\n`;
  let body;
  if (rule.source === "file") body = `$S test -r ${q(rule.path)} && echo "@@SRC@@ ok" || echo "@@SRC@@ denied"\n$S timeout 15 tail -n 100000 ${q(rule.path)} 2>/dev/null`;
  else if (os === "darwin") body = `{ priv || id -Gn | grep -qw admin; } && echo "@@SRC@@ ok" || echo "@@SRC@@ denied"\n$S log show --info --style syslog --last ${rule.windowMin}m 2>/dev/null | tail -n 200000`;
  else if (isBsd(os)) body = `$S test -r /var/log/messages && echo "@@SRC@@ ok" || echo "@@SRC@@ denied"\nfor f in /var/log/messages /var/log/auth.log /var/log/authlog; do $S tail -n 50000 "$f" 2>/dev/null; done`;
  else {
    // Alpine та інші системи без systemd: звичайні файли syslog
    body = `if command -v journalctl >/dev/null 2>&1; then { priv || id -Gn | grep -qwE 'adm|systemd-journal|wheel'; } && echo "@@SRC@@ ok" || echo "@@SRC@@ denied"
$S timeout 20 journalctl --since "-${rule.windowMin}min" --no-pager -o short-iso 2>/dev/null | tail -n 200000
else { $S test -r /var/log/messages || $S test -r /var/log/syslog; } && echo "@@SRC@@ ok" || echo "@@SRC@@ denied"
for f in /var/log/messages /var/log/syslog /var/log/auth.log; do $S tail -n 50000 "$f" 2>/dev/null; done; fi`;
  }
  return parse((await conn.exec(head + body, { timeout: 60000, maxBytes: 32 * 1024 * 1024 })).stdout);
}
