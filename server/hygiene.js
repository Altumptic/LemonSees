// SSH-гігієна парку (docs/features/ssh-hygiene.md): ефективні налаштування sshd, ключі в authorized_keys з відбитками,
// дублікати, невідомі та застарілі ключі. Лише читання: жодна команда нічого не пише на сервер.
// Аналіз виконує Rust-ядро (core.sshParse / core.sshJudge); без ядра (або якщо воно відхилило дані) ту саму роботу робить
// `sshfallback.js`: його дзеркало, яке `test/sshfallback.test.js` порівнює з ядром на згенерованих даних.
import crypto from "node:crypto";
import { core } from "./core/index.js";
import { osOf, runPsText, SH_PRELUDE } from "./platform.js";
import { parseHost as jsParse, judge as jsJudge } from "./sshfallback.js";
import { loadHygiene, saveHygiene, loadSoc } from "./config.js";
import { driftIncidents } from "./hygienealerts.js";
import { hostExtras, withExtras, changesBetween, parseExpectedFile, MAX_CHANGES } from "./hygieneextra.js";

const MAX_FILE_BYTES = 262144;
const MAX_EXPECTED = 2000;
const FP_RE = /^SHA256:[A-Za-z0-9+/]{43}$/;
const DEFAULT_STALE_DAYS = 180;

/* ------------------------- скрипти для хоста (лише читання) ------------------------- */

/**
 * Скрипт 1: налаштування sshd, список користувачів і їхні authorized_keys.
 * `n` — одноразовий nonce: мітки розмітки непередбачувані, тож вміст файлів не може підробити розмітку виводу.
 * `sudo -n` — лише якщо доступний без пароля (як у FIM); інакше читаємо те, що дозволено поточному акаунту.
 */
export const keysScript = (n, os = "linux") => String.raw`${SH_PRELUDE}
echo "@@NOW:${n}@@ $(date +%s) $(date +%z)"
echo "@@SSHD:${n}@@"
SD=sshd; OUT=$($S $SD -T 2>/dev/null </dev/null)
[ -n "$OUT" ] || { SD=/usr/sbin/sshd; OUT=$($S $SD -T 2>/dev/null </dev/null); }
# Старі версії з блоками Match не відповідають без опису підключення: питаємо про акаунт, якого блоки зазвичай не називають
[ -n "$OUT" ] || OUT=$($S $SD -T -C user=nobody,host=client.invalid,addr=192.0.2.1 2>/dev/null </dev/null)
RAW=$( { $S cat /etc/ssh/sshd_config.d/*.conf; $S cat /etc/ssh/sshd_config; } 2>/dev/null | head -n 2000 )
if [ -n "$OUT" ]; then echo "SOURCE sshd -T"; CFG=$OUT; printf '%s\n' "$OUT" | head -n 400
elif [ -n "$RAW" ]; then echo "SOURCE file"; CFG=$RAW; printf '%s\n' "$RAW"
else CFG=""; echo "SOURCE unavailable"; fi
opt() { printf '%s\n' "$1" | awk -v k="$2" 'tolower($1)=="match"{exit} tolower($1)==k{$1=""; gsub(/["=]/," "); print; exit}'; }
M=none
if printf '%s\n' "$RAW" | grep -qiE '^[[:space:]]*match[[:space:]=]'; then if [ -n "$OUT" ]; then M=evaluated; else M=unevaluated; fi; fi
DEF=".ssh/authorized_keys .ssh/authorized_keys2"
AKF=$(opt "$CFG" authorizedkeysfile); [ -n "$(echo $AKF)" ] || AKF=$DEF
expand() {
  r=""; s=$1
  while :; do
    case "$s" in *%*) ;; *) break ;; esac
    r="$r${'$'}{s%%\%*}"; s="${'$'}{s#*%}"
    case "$s" in h*) r="$r$h" ;; u*) r="$r$u" ;; %*) r="$r%" ;; *) return 1 ;; esac
    s="${'$'}{s#?}"
  done
  r="$r$s"; case "$r" in /*) ;; *) r="$h/$r" ;; esac
}
show() {
  if $S test -e "$2" </dev/null; then
    if $S test -r "$2" </dev/null; then
      printf '@@FILE:${n}@@\t%s\t%s\n' "$1" "$2"
      $S head -c ${MAX_FILE_BYTES} "$2" 2>/dev/null </dev/null
      printf '\n'
      sz=$($S ${os === "linux" ? "stat -c %s" : "stat -f %z"} "$2" 2>/dev/null </dev/null || echo 0)
      [ "$sz" -gt ${MAX_FILE_BYTES} ] && printf '@@TRUNCATED:${n}@@\n'
      printf '@@ENDFILE:${n}@@\n'
    else printf '@@UNREADABLE:${n}@@\t%s\t%s\n' "$1" "$2"; fi
  else
    d="${'$'}{2%/*}"
    if $S test -d "$d" </dev/null && ! $S test -x "$d" </dev/null; then
      [ "$hid" = "$d" ] || printf '@@UNREADABLE:${n}@@\t%s\t%s\n' "$1" "$2"
      hid=$d
    fi
  fi
}
echo "@@MATCH:${n}@@ $M"
echo "@@KEYS:${n}@@"
set -f
${os === "darwin" ? String.raw`dscl . -list /Users UniqueID | awk '$2>=500 || $2==0 {print $1}' | while read -r u; do echo "$u:$(dscl . -read "/Users/$u" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"; done` : String.raw`getent passwd | awk -F: '($3>=1000||$3==0) && $7!~/(nologin|false)$/ && $6 ~ /^\// {print $1 ":" $6}'`} | head -n 500 | { i=0; while IFS=: read -r u h; do
  i=$((i+1)); F=$AKF; hid=""
  if [ "$M" = evaluated ] && [ "$i" -le 200 ]; then
    case "$u" in -*|*[!A-Za-z0-9._-]*) ;; *)
      E=$($S $SD -T -C "user=$u,host=client.invalid,addr=192.0.2.1" 2>/dev/null </dev/null)
      if [ -n "$E" ]; then
        printf '@@USERCFG:${n}@@\t%s\n' "$u"; printf '%s\n' "$E" | head -n 400; printf '@@ENDUSERCFG:${n}@@\n'
        F=$(opt "$E" authorizedkeysfile); [ -n "$(echo $F)" ] || F=$AKF
      fi ;;
    esac
  fi
  if ! $S test -x "$h" </dev/null; then printf '@@UNREADABLE:${n}@@\t%s\t%s\n' "$u" "$h/.ssh/authorized_keys"; hid="$h/.ssh"; fi
  for f in $F; do
    [ "$f" = none ] && continue
    if expand "$f"; then show "$u" "$r"; else printf '@@UNREADABLE:${n}@@\t%s\t%s\n' "$u" "$f"; fi
  done
done; }
for c in $(opt "$CFG" trustedusercakeys); do
  [ "$c" = none ] && continue
  if $S test -r "$c" </dev/null; then printf '@@CA:${n}@@\t%s\n' "$c"; $S head -c ${MAX_FILE_BYTES} "$c" 2>/dev/null </dev/null; printf '\n@@ENDFILE:${n}@@\n'
  else printf '@@CAUNREADABLE:${n}@@\t%s\n' "$c"; fi
done
echo "@@END:${n}@@"`;

/** Скрипт 2: коли і якими ключами заходили (рядки `Accepted publickey`) і найстаріший рядок журналу. */
export const usageScript = (n, os = "linux") => os === "linux" ? usageLinux(n) : usageBsd(n, os);

const usageBsd = (n, os) => String.raw`${SH_PRELUDE}
echo "@@NOW:${n}@@ $(date +%s) $(date +%z)"
echo "@@OLDEST:${n}@@"
${os === "darwin" ? "" : String.raw`f=$(ls -tr /var/log/auth.log* /var/log/authlog* 2>/dev/null | head -n 1); [ -n "$f" ] && { $S zcat -f "$f" 2>/dev/null </dev/null || $S cat "$f" 2>/dev/null </dev/null; } | head -n 1`}
echo "@@USAGE:${n}@@"
${os === "darwin" ? String.raw`$S log show --info --style syslog --last 30d --predicate '(process == "sshd" OR process == "sshd-session") AND eventMessage CONTAINS "Accepted publickey"' 2>/dev/null </dev/null | tail -n 200000` : String.raw`for f in /var/log/auth.log* /var/log/authlog*; do $S zcat -f "$f" 2>/dev/null </dev/null || $S cat "$f" 2>/dev/null </dev/null; done | grep -a 'Accepted publickey' | tail -n 200000`}
echo "@@END:${n}@@"`;

const usageLinux = (n) => String.raw`${SH_PRELUDE}
echo "@@NOW:${n}@@ $(date +%s) $(date +%z)"
# zcat -f у busybox не читає нестиснені файли, тож тоді cat
show() { for f in "$@"; do $S zcat -f "$f" 2>/dev/null </dev/null || $S cat "$f" 2>/dev/null </dev/null; done; }
set -- /var/log/auth.log* /var/log/secure*; [ -e "$1" ] || [ -e /var/log/secure ] || set -- /var/log/messages*
echo "@@OLDEST:${n}@@"
o=$(timeout 10 $S journalctl _COMM=sshd _COMM=sshd-session _COMM=sshd-auth --no-pager -o short-iso --since "400 days ago" 2>/dev/null </dev/null | head -n 1)
if [ -z "$o" ]; then f=$(ls -tr "$@" 2>/dev/null | head -n 1); [ -n "$f" ] && o=$(show "$f" | head -n 1); fi
printf '%s\n' "$o"
echo "@@USAGE:${n}@@"
( timeout 25 $S journalctl _COMM=sshd _COMM=sshd-session _COMM=sshd-auth --no-pager -o short-iso --since "400 days ago" 2>/dev/null </dev/null; show "$@" ) | grep -a 'Accepted publickey' | tail -n 200000
echo "@@END:${n}@@"`;

/**
 * Windows: ті самі мітки, що й у sh-скриптів, тож розбір спільний. Ключі адміністраторів OpenSSH для Windows читає не з профілю,
 * а з %ProgramData%\ssh\administrators_authorized_keys: вони показані під ім'ям Administrators.
 */
export const windowsKeysScript = (n) => String.raw`
$n=Get-Date; '@@NOW:${n}@@ '+[int64](($n.ToUniversalTime()-[datetime]'1970-01-01').TotalSeconds)+' +0000'
'@@SSHD:${n}@@'
$exe="$env:SystemRoot\System32\OpenSSH\sshd.exe"; $adm=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$t=@(); if($adm -and (Test-Path $exe)){ $t=@(& $exe -T 2>$null) }
if($t.Count -gt 5){'SOURCE sshd -T'; $t|Select-Object -First 400} else { $g=@(Get-Content "$env:ProgramData\ssh\sshd_config" -TotalCount 2000); if($g.Count){'SOURCE file'; $g}else{'SOURCE unavailable'} }
# Блок «Match Group administrators» є в кожній установці: його файл ключів читаємо нижче. Інші умовні блоки не обчислюються
$c=@(Get-Content "$env:ProgramData\ssh\sshd_config" -TotalCount 2000)
'@@MATCH:${n}@@ '+$(if(@($c -match '^\s*Match\s' -notmatch '^\s*Match\s+Group\s+administrators\s*$').Count){'unevaluated'}else{'none'})
$ca=[string]((@($c -match '^\s*TrustedUserCAKeys\s')[0]) -replace '^\s*\S+\s+','' -replace '"','').Trim()
if($ca -and $ca -ne 'none'){ $ca=$ca -replace '__PROGRAMDATA__',$env:ProgramData; $e=$null; $t=Get-Content -LiteralPath $ca -Raw -Encoding UTF8 -ErrorVariable e; if($e){'@@CAUNREADABLE:${n}@@'+[char]9+$ca}else{ '@@CA:${n}@@'+[char]9+$ca; ([string]$t); '@@ENDFILE:${n}@@' } }
'@@KEYS:${n}@@'
function Show($u,$f){
  $e=$null; $i=Get-Item -LiteralPath $f -Force -ErrorVariable e
  if(-not $i){ if($e -and $e[0].CategoryInfo.Category -eq 'PermissionDenied'){ '@@UNREADABLE:${n}@@'+[char]9+$u+[char]9+$f }; return }
  $e=$null; $c=Get-Content -LiteralPath $f -Raw -Encoding UTF8 -ErrorVariable e
  if($e){ '@@UNREADABLE:${n}@@'+[char]9+$u+[char]9+$f; return }
  '@@FILE:${n}@@'+[char]9+$u+[char]9+$f
  $c=[string]$c; if($c.Length -gt ${MAX_FILE_BYTES}){$c.Substring(0,${MAX_FILE_BYTES}); '@@TRUNCATED:${n}@@'}else{$c}
  '@@ENDFILE:${n}@@'
}
Show 'Administrators' "$env:ProgramData\ssh\administrators_authorized_keys"
Get-CimInstance Win32_UserProfile -Filter 'Special=False'|Select-Object -First 500|ForEach-Object{ if($_.LocalPath){ $u=Split-Path $_.LocalPath -Leaf; Show $u (Join-Path $_.LocalPath '.ssh\authorized_keys') } }
'@@END:${n}@@'
`;

export const windowsUsageScript = (n) => String.raw`
$n=Get-Date; '@@NOW:${n}@@ '+[int64](($n.ToUniversalTime()-[datetime]'1970-01-01').TotalSeconds)+' +0000'
function T($d){ $d.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss')+'+0000 host sshd[0]: ' }
'@@OLDEST:${n}@@'
$o=Get-WinEvent -LogName 'OpenSSH/Operational' -Oldest -MaxEvents 1; if($o){(T $o.TimeCreated)+'x'}else{''}
'@@USAGE:${n}@@'
Get-WinEvent -LogName 'OpenSSH/Operational' -MaxEvents 200000|Where-Object {$_.Message -match 'Accepted publickey'}|ForEach-Object{(T $_.TimeCreated)+((([string]$_.Message) -replace '[\r\n]+',' ') -replace '^sshd(-session|-auth)?: ','')}
'@@END:${n}@@'
`;

const tzMinutes = (z) => {
  const m = /^([+-])(\d\d)(\d\d)$/.exec(z || "");
  return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
};

/** Розбір виводу скрипту 1. Повертає null, якщо вивід неповний (немає кінцевої мітки). */
export function parseKeysOutput(stdout, n) {
  const res = { now_ms: 0, tz_offset_min: 0, sshd_source: "unavailable", sshd_lines: [], keys: [], match: "none", users: [], ca: [], ended: false };
  let section = "";
  let file = null;
  let own = null; // налаштування sshd для окремого акаунта (блоки Match)
  for (const raw of stdout.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (line.startsWith(`@@NOW:${n}@@`)) {
      const m = /^@@NOW:[0-9a-f]+@@ (\d+) ([+-]\d{4})/.exec(line);
      if (m) [res.now_ms, res.tz_offset_min] = [+m[1] * 1000, tzMinutes(m[2])];
    } else if (line === `@@SSHD:${n}@@`) section = "sshd";
    else if (line.startsWith(`@@MATCH:${n}@@ `)) {
      res.match = line.split(" ")[1];
      section = "";
    } else if (line.startsWith(`@@USERCFG:${n}@@\t`)) {
      own = { user: line.split("\t")[1].slice(0, 64), lines: [] };
      res.users.push(own);
    } else if (line === `@@ENDUSERCFG:${n}@@`) own = null;
    else if (line.startsWith(`@@CA:${n}@@\t`)) {
      file = { path: line.split("\t")[1].slice(0, 300), text: "", unreadable: false };
      res.ca.push(file);
      section = "keys";
    } else if (line.startsWith(`@@CAUNREADABLE:${n}@@\t`)) res.ca.push({ path: line.split("\t")[1].slice(0, 300), text: "", unreadable: true });
    else if (line === `@@KEYS:${n}@@`) section = "keys";
    else if (line === `@@END:${n}@@`) res.ended = true;
    else if (line.startsWith(`@@FILE:${n}@@\t`)) {
      const [, user = "", path = ""] = line.split("\t");
      file = { user: user.slice(0, 64), path: path.slice(0, 300), text: "", unreadable: false, truncated: false };
      res.keys.push(file);
    } else if (line.startsWith(`@@UNREADABLE:${n}@@\t`)) {
      const [, user = "", path = ""] = line.split("\t");
      res.keys.push({ user: user.slice(0, 64), path: path.slice(0, 300), text: "", unreadable: true, truncated: false });
    } else if (line === `@@TRUNCATED:${n}@@`) {
      if (file) file.truncated = true;
    } else if (line === `@@ENDFILE:${n}@@`) file = null;
    else if (section === "sshd") {
      if (line.startsWith("SOURCE ") && res.sshd_lines.length === 0 && res.sshd_source === "unavailable") res.sshd_source = line.slice(7).trim();
      else res.sshd_lines.push(line);
    } else if (own) own.lines.push(line);
    else if (section === "keys" && file) file.text += line + "\n";
  }
  return res.ended ? res : null;
}

/** Розбір виводу скрипту 2. */
export function parseUsageOutput(stdout, n) {
  const res = { now_ms: 0, tz_offset_min: 0, oldest_line: "", usage: "", ended: false };
  let section = "";
  const usage = [];
  for (const raw of stdout.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (line.startsWith(`@@NOW:${n}@@`)) {
      const m = /^@@NOW:[0-9a-f]+@@ (\d+) ([+-]\d{4})/.exec(line);
      if (m) [res.now_ms, res.tz_offset_min] = [+m[1] * 1000, tzMinutes(m[2])];
    } else if (line === `@@OLDEST:${n}@@`) section = "oldest";
    else if (line === `@@USAGE:${n}@@`) section = "usage";
    else if (line === `@@END:${n}@@`) res.ended = true;
    else if (section === "oldest" && !res.oldest_line) res.oldest_line = line.slice(0, 4096);
    else if (section === "usage") usage.push(line);
  }
  res.usage = usage.join("\n");
  return res;
}

const randomSeed = () => crypto.randomBytes(6).readUIntBE(0, 6);

/** Збирає і розбирає дані одного хоста. Кидає помилку, якщо ядро чи хост недоступні. */
export async function collectHost(conn) {
  const n = crypto.randomBytes(8).toString("hex");
  const os = await osOf(conn);
  // Один спосіб виконання на всі ОС: PowerShell віддає текст із тими самими мітками
  const run = async (sh, ps, opts) => {
    if (os !== "windows") return conn.exec(sh(n, os), opts);
    const r = await runPsText(conn, ps(n), opts);
    return { stdout: r.text, truncated: r.truncated };
  };
  const a = await run(keysScript, windowsKeysScript, { timeout: 90000, maxBytes: 24 * 1024 * 1024 });
  const first = parseKeysOutput(a.stdout, n);
  if (!first) throw new Error("Хост повернув неповний вивід");

  let second = { now_ms: first.now_ms, tz_offset_min: first.tz_offset_min, oldest_line: "", usage: "" };
  let usageTruncated = false;
  try {
    const b = await run(usageScript, windowsUsageScript, { timeout: 120000, maxBytes: 48 * 1024 * 1024 });
    second = parseUsageOutput(b.stdout, n);
    usageTruncated = !!b.truncated;
  } catch {
    /* історія журналів недоступна: ключі все одно оцінюються, лише без "застарілих" */
  }

  const params = {
      sshd_text: first.sshd_lines.join("\n"),
      sshd_source: first.sshd_source,
      keys: first.keys,
      oldest_line: second.oldest_line,
      now_ms: second.now_ms || first.now_ms || Date.now(),
      tz_offset_min: second.now_ms ? second.tz_offset_min : first.tz_offset_min,
      seed: randomSeed(),
  };
  const parsed = (core.available() ? core.sshParse(params, second.usage) : null) ?? jsParse(params, second.usage);
  if (a.truncated || usageTruncated) parsed.truncated = true;
  parsed.extra = hostExtras(first, parsed.settings);
  return parsed;
}

/** Сканує хости з обмеженою паралельністю. Недоступний хост потрапляє у звіт з помилкою, а не зникає. */
export async function scanHosts(hosts, conns, { concurrency = 4 } = {}) {
  const out = new Array(hosts.length);
  let next = 0;
  const worker = async () => {
    while (next < hosts.length) {
      const i = next++;
      const h = hosts[i];
      const conn = conns.get(h.id);
      try {
        if (!conn || !conn.ready) throw new Error("Хост не підключено");
        out[i] = { id: h.id, name: h.name, error: null, host: await collectHost(conn) };
      } catch (e) {
        out[i] = { id: h.id, name: h.name, error: String(e?.message || e).slice(0, 200), host: {} };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, hosts.length) }, worker));
  return out;
}

/* ------------------------- очікувані ключі ------------------------- */

/** Перевіряє і нормалізує список очікуваних ключів. Кидає помилку з поясненням. */
export function sanitizeExpected(list, knownHostIds = []) {
  if (!Array.isArray(list)) throw new Error("Очікується масив ключів");
  if (list.length > MAX_EXPECTED) throw new Error(`Забагато ключів (максимум ${MAX_EXPECTED})`);
  const known = new Set(knownHostIds);
  const seen = new Set();
  return list.map((e, i) => {
    const fingerprint = String(e?.fingerprint ?? "").trim();
    if (!FP_RE.test(fingerprint)) throw new Error(`Запис ${i + 1}: відбиток має вигляд SHA256:… (43 символи base64)`);
    if (seen.has(fingerprint)) throw new Error(`Запис ${i + 1}: відбиток повторюється`);
    seen.add(fingerprint);
    const hosts = Array.isArray(e.hosts) ? [...new Set(e.hosts.map(String))].filter((h) => known.has(h)).slice(0, 500) : [];
    return { fingerprint, owner: String(e.owner ?? "").trim().slice(0, 80), purpose: String(e.purpose ?? "").trim().slice(0, 120), hosts };
  });
}

const clampDays = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.max(7, Math.min(3650, n)) : DEFAULT_STALE_DAYS;
};

/* ------------------------- експорт ------------------------- */

/** Імена хостів і акаунтів надходять із самого хоста: екрануємо розмітку Markdown, щоб звіт не міг містити чужі посилання чи зображення. */
const mdEsc = (v) => String(v ?? "").replace(/[\\`*_{}[\]<>()#+!|~]/g, "\\$&").replace(/[\r\n]+/g, " ");

const csvCell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // захист від CSV-ін'єкції формул
  return `"${s.replace(/"/g, '""')}"`;
};

/** Коментарі ключів часто містять імена й email: у експортованому звіті вони маскуються, якщо не заявлено інше. */
function maskFindings(findings, includeComments) {
  return findings.map((f) => (includeComments || !f.params?.comment ? f : { ...f, params: { ...f.params, comment: "***" } }));
}

export function renderCsv(report, includeComments) {
  const head = ["severity", "code", "host", "user", "fingerprint", "title", "suggestion"];
  const rows = maskFindings(report.findings, includeComments).map((f) => [f.severity, f.code, f.host_name ?? "", f.user ?? "", f.fingerprint ?? "", f.title, f.suggestion]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function renderMarkdown(report, { includeComments = false, version = "" } = {}) {
  const day = new Date(report.generated_ms).toISOString().slice(0, 10);
  const sev = ["critical", "high", "medium", "low", "info"];
  const lines = [
    `# SSH hygiene report — ${day}`,
    "",
    `Hosts scanned: **${report.hosts_scanned} of ${report.hosts_total}** · keys: **${report.keys_total}** (${report.unique_keys} unique) · stale threshold: ${report.stale_days} days`,
    "",
    "| Severity | Findings |",
    "|---|---|",
    ...sev.map((s) => `| ${s} | ${report.by_severity?.[s] ?? 0} |`),
    "",
    report.expected_declared ? "An expected-keys list is declared." : "No expected-keys list is declared, so unknown keys are not reported.",
    "",
  ];
  const findings = maskFindings(report.findings, includeComments);
  for (const s of sev) {
    const group = findings.filter((f) => f.severity === s);
    if (!group.length) continue;
    lines.push(`## ${s[0].toUpperCase()}${s.slice(1)} (${group.length})`, "");
    for (const f of group) {
      const where = [f.host_name && `host ${mdEsc(f.host_name)}`, f.user && `user ${mdEsc(f.user)}`, f.fingerprint && `key ${mdEsc(f.fingerprint)}`].filter(Boolean).join(", ");
      lines.push(`- **${mdEsc(f.title)}**${where ? ` — ${where}` : ""}`, `  - ${mdEsc(f.detail)}`, `  - Suggested change (not applied): ${mdEsc(f.suggestion)}`);
    }
    lines.push("");
  }
  if (report.truncated) lines.push("_The report was truncated by limits; some findings are not listed._", "");
  lines.push("---", `Generated by LemonSees${version ? ` ${version}` : ""}. The scan is read-only: nothing was changed on any server. Key comments are ${includeComments ? "included" : "masked"}.`, "");
  return lines.join("\n");
}

/* ------------------------- HTTP ------------------------- */

/** Дані хоста, який не вдалося перевірити: у відповіді API порожні (щоб застарілі ключі не виглядали актуальними). */
const EMPTY_HOST = { extra: null, sshd_source: "unavailable", settings: {}, defaulted: [], keys: [], unreadable: [], skipped_lines: 0, coverage_days: null, truncated: false };

export function mountHygiene(app, ctx) {
  let scanning = false;

  const nameOf = (id, fallback) => ctx.hosts().find((h) => h.id === id)?.name ?? fallback;

  function view() {
    const st = loadHygiene();
    const scan = st.scan ?? null;
    const expected = st.expected ?? [];
    const staleDays = st.staleDays ?? DEFAULT_STALE_DAYS;
    const hosts = (scan?.hosts ?? []).map((e) => ({ ...e, name: nameOf(e.id, e.name) }));
    const judgeIn = { hosts, expected, stale_days: staleDays, now_ms: Date.now() };
    const viaCore = scan && core.available() ? core.sshJudge(judgeIn) : null;
    const report = scan ? withExtras(viaCore ?? jsJudge(judgeIn), hosts) : null;
    return {
      core: true, // аналіз доступний завжди: ядро або його JS-дзеркало (див. `engine`)
      engine: viaCore ? "rust-wasm" : "js",
      scanning,
      scannedAt: scan?.at ?? null,
      staleDays,
      expected,
      report,
      history: (st.history ?? []).slice(0, 200).map((c) => ({ ...c, host: nameOf(c.hostId, c.host) })),
      scanEveryHours: loadSoc().hygieneHours,
      hosts: hosts.map((e) => ({ id: e.id, name: e.name, error: e.error, ...(e.error ? EMPTY_HOST : e.host) })),
    };
  }

  /**
   * Сканує `targets`, зберігає результат, порівнює його з попереднім і піднімає інциденти про зміни (новий ключ, гірші налаштування).
   * `want` — множина id для часткового скану (решта хостів лишається з попередніх даних) або null для повного.
   */
  async function runScan(targets, want, trigger) {
    const startedAt = Date.now();
    const fresh = await scanHosts(targets, ctx.conns);
    const st = loadHygiene();
    const prevHosts = st.scan?.hosts ?? [];
    const prevAt = st.scan?.at ?? null;
    const prevById = new Map(prevHosts.map((e) => [e.id, e]));

    // Хост, який не вдалося перевірити, зберігає останні ДОБРІ дані. Інакше наступний успішний скан порівнювався б із порожнім
    // і оголосив би «новими» всі ключі, а зміни під час збою лишились би непоміченими.
    const hosts = fresh.map((e) => (e.error && prevById.get(e.id)?.host?.keys ? { ...e, host: prevById.get(e.id).host } : e));

    const raise = loadSoc().autoIncidents !== false && !!ctx.addIncident;
    const existing = ctx.incidents ? ctx.incidents() : [];
    const specs = [];
    if (raise) {
      for (const e of fresh) {
        const before = prevById.get(e.id);
        if (before && !e.error) specs.push(...driftIncidents(before, e, { expected: st.expected ?? [], existing, now: startedAt, prevAt, nextAt: startedAt }));
      }
    }

    const keep = want ? prevHosts.filter((e) => !want.has(e.id)) : [];
    const changes = fresh.flatMap((e) => changesBetween(prevById.get(e.id), e, startedAt));
    const history = [...changes, ...(st.history ?? [])].slice(0, MAX_CHANGES);
    saveHygiene({ ...st, history, scan: { at: Date.now(), hosts: [...keep, ...hosts] } });
    const ok = fresh.filter((h) => !h.error).length;
    ctx.audit("hygiene.scan", `${targets.length} host(s)`, { trigger, ok, failed: fresh.length - ok, raised: specs.length });
    for (const spec of specs) ctx.addIncident(spec);
    return { ok, failed: fresh.length - ok, raised: specs.length };
  }

  /**
   * Плановий скан: викликається з циклу перевірок двигуна. Працює, якщо в налаштуваннях SOC задано інтервал (години; 0 — вимкнено),
   * є ядро, не йде інший скан і з минулого скану минув інтервал. Скануються лише підключені хости.
   */
  async function scheduled() {
    const hours = loadSoc().hygieneHours;
    if (!hours || scanning) return null;
    if (Date.now() - (loadHygiene().scan?.at ?? 0) < hours * 3_600_000) return null;
    const targets = ctx.hosts().filter((h) => ctx.conns.get(h.id)?.ready).slice(0, 500);
    if (!targets.length) return null;
    scanning = true;
    try {
      return await runScan(targets, new Set(targets.map((h) => h.id)), "scheduled");
    } finally {
      scanning = false;
    }
  }

  app.get("/api/hygiene", (req, res) => res.json(view()));

  app.post("/api/hygiene/scan", async (req, res) => {
    if (scanning) return res.status(409).json({ error: "Сканування вже виконується" });
    const all = ctx.hosts();
    const want = Array.isArray(req.body?.hostIds) ? new Set(req.body.hostIds.map(String)) : null;
    const targets = (want ? all.filter((h) => want.has(h.id)) : all).slice(0, 500);
    if (!targets.length) return res.status(400).json({ error: "Немає хостів для перевірки" });
    scanning = true;
    try {
      await runScan(targets, want, "manual");
      res.json(view());
    } catch (e) {
      res.status(500).json({ error: String(e?.message || e) });
    } finally {
      scanning = false;
    }
  });

  app.put("/api/hygiene/expected", (req, res) => {
    try {
      if (!Array.isArray(req.body?.expected)) throw new Error("Очікується поле expected (масив ключів)");
      const expected = sanitizeExpected(req.body.expected, ctx.hosts().map((h) => h.id));
      const st = loadHygiene();
      saveHygiene({ ...st, expected, staleDays: req.body?.staleDays === undefined ? (st.staleDays ?? DEFAULT_STALE_DAYS) : clampDays(req.body.staleDays) });
      ctx.audit("hygiene.expected", `${expected.length} key(s)`, {});
      res.json(view());
    } catch (e) {
      res.status(400).json({ error: String(e?.message || e) });
    }
  });

  // Файл лише розбирається: список зберігає окремий PUT, коли аналітик підтвердив його у вікні
  app.post("/api/hygiene/expected/parse", (req, res) => {
    try {
      const text = String(req.body?.text ?? "");
      if (text.length > 1024 * 1024) throw new Error("Файл завеликий (максимум 1 МБ)");
      res.json(parseExpectedFile(text));
    } catch (e) {
      res.status(400).json({ error: String(e?.message || e) });
    }
  });

  app.get("/api/hygiene/export", (req, res) => {
    const v = view();
    if (!v.report) return res.status(404).json({ error: "Спочатку виконай сканування" });
    const format = ["csv", "json", "md"].includes(req.query.format) ? req.query.format : "md";
    const includeComments = req.query.comments === "1";
    const day = new Date(v.report.generated_ms).toISOString().slice(0, 10);
    ctx.audit("hygiene.export", format, { comments: includeComments });
    res.setHeader("Content-Disposition", `attachment; filename="ssh-hygiene-${day}.${format}"`);
    if (format === "csv") return res.type("text/csv").send(renderCsv(v.report, includeComments));
    if (format === "json") return res.json({ ...v.report, findings: maskFindings(v.report.findings, includeComments) });
    res.type("text/markdown").send(renderMarkdown(v.report, { includeComments, version: ctx.version }));
  });

  return { scheduled };
}
