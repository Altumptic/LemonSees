// EDR: телеметрія кінцевої точки по SSH — процеси та механізми автозапуску (персистентності). Linux, macOS, BSD, Windows.
// Агентлес: SSH-сесія виступає збирачем, нічого не встановлюється. Командні рядки процесів НЕ збираємо: у них бувають паролі.
import { osOf, runPsJson, arr, isBsd, SH_PRELUDE } from "./platform.js";
import { sections } from "./facts.js";

/* ---------------- Процеси ---------------- */

// Два знімки /proc з паузою: частка CPU ЗАРАЗ. `ps %cpu` дає середнє за весь час життя процесу, тож давній процес,
// що раптом завантажив ядро, там непомітний. /proc є на будь-якому Linux, зокрема на Alpine, де `ps` обрізаний.
const LINUX_PS = String.raw`LC_ALL=C; export LC_ALL
echo "@@META@@"
echo "HZ $(getconf CLK_TCK 2>/dev/null || echo 100)"
echo "PAGE $(getconf PAGESIZE 2>/dev/null || echo 4096)"
echo "MEMKB $(awk '/^MemTotal:/{print $2}' /proc/meminfo)"
echo "@@PASSWD@@"
cut -d: -f1,3 /etc/passwd
echo "@@UIDS@@"
grep -H '^Uid:' /proc/[0-9]*/status 2>/dev/null | awk '{print $1, $2}'
echo "@@AA@@"
cut -d' ' -f1 /proc/uptime
cat /proc/[0-9]*/stat 2>/dev/null
sleep 1
echo "@@BB@@"
cut -d' ' -f1 /proc/uptime
cat /proc/[0-9]*/stat 2>/dev/null
echo "@@END@@"`;

const BSD_PS = "LC_ALL=C ps -axo user,pid,ppid,pcpu,pmem,etime,state,comm 2>/dev/null";

// Порожній список означав би «процесів немає»: без прав кажемо прямо, чого бракує
const WMI_DENIED = "Windows не дає цьому обліковому запису читати процеси та служби: потрібен адміністратор";

const WINDOWS_PS = String.raw`
$p='ProcessId','ParentProcessId','Name','KernelModeTime','UserModeTime','WorkingSetSize','CreationDate','SessionId'
$a=@{}; Get-CimInstance Win32_Process -Property $p|ForEach-Object{$a[[int]$_.ProcessId]=[double]$_.KernelModeTime+[double]$_.UserModeTime}
if(-not $a.Count){ '{"denied":true}'; return }
$w=[Diagnostics.Stopwatch]::StartNew(); Start-Sleep -Milliseconds 1000
$b=@(Get-CimInstance Win32_Process -Property $p); $dt=$w.Elapsed.TotalSeconds*1e7
$m=[double](Get-CimInstance Win32_OperatingSystem -Property TotalVisibleMemorySize).TotalVisibleMemorySize*1024
$u=@{}; Get-Process -IncludeUserName|ForEach-Object{$u[[int]$_.Id]=$_.UserName}
$now=Get-Date
[ordered]@{list=@($b|Where-Object {$_.ProcessId -ne 0}|ForEach-Object{ $i=[int]$_.ProcessId; $t=[double]$_.KernelModeTime+[double]$_.UserModeTime
[ordered]@{user=[string]$u[$i];pid=$i;ppid=[int]$_.ParentProcessId;cpu=[Math]::Round($(if($a.ContainsKey($i)){100*($t-$a[$i])/$dt}else{0}),1);mem=[Math]::Round(100*$_.WorkingSetSize/$m,1);up=$(if($_.CreationDate){[int64]($now-$_.CreationDate).TotalSeconds}else{0});ses=[int]$_.SessionId;comm=$_.Name}})}|ConvertTo-Json -Depth 3 -Compress
`;

/** Рядок /proc/PID/stat: назва в дужках може містити пробіли й дужки, тож поля рахуються від ОСТАННЬОЇ дужки. */
export function parseStat(line) {
  const a = line.indexOf("(");
  const b = line.lastIndexOf(")");
  if (a < 1 || b < a) return null;
  const pid = parseInt(line, 10);
  const f = line.slice(b + 2).split(" ");
  if (!pid || f.length < 22) return null;
  return { pid, comm: line.slice(a + 1, b), stat: f[0], ppid: +f[1] || 0, ticks: (+f[11] || 0) + (+f[12] || 0), start: +f[19] || 0, rss: +f[21] || 0 };
}

export function linuxProcesses(text) {
  const s = sections(text);
  if (!s.END) throw new Error("Хост повернув неповний вивід");
  const meta = Object.fromEntries((s.META || []).map((l) => l.trim().split(" ")));
  const hz = +meta.HZ || 100;
  const users = new Map((s.PASSWD || []).map((l) => l.split(":")).map(([n, id]) => [id, n]));
  const uid = new Map((s.UIDS || []).map((l) => /^\/proc\/(\d+)\/status:Uid:\s+(\d+)/.exec(l)).filter(Boolean).map((m) => [+m[1], m[2]]));
  const up = [parseFloat(s.AA?.[0]) || 0, parseFloat(s.BB?.[0]) || 0];
  const before = new Map((s.AA || []).slice(1).map(parseStat).filter(Boolean).map((p) => [p.pid, p]));
  const dt = Math.max(0.1, up[1] - up[0]);
  const memKb = +meta.MEMKB || 1;
  return (s.BB || []).slice(1).map(parseStat).filter(Boolean).map((p) => {
    const prev = before.get(p.pid);
    const id = uid.get(p.pid);
    return {
      user: users.get(id) ?? id ?? "",
      pid: p.pid,
      ppid: p.ppid,
      cpu: prev && prev.start === p.start ? round1(((p.ticks - prev.ticks) / hz / dt) * 100) : 0,
      mem: round1(((p.rss * (+meta.PAGE || 4096)) / 1024 / memKb) * 100),
      uptimeSec: Math.max(0, Math.round(up[1] - p.start / hz)),
      stat: p.stat,
      comm: p.comm,
    };
  });
}

const round1 = (v) => Math.round(Math.max(0, v) * 10) / 10;

/** `etime` BSD: [[дні-]години:]хвилини:секунди. */
export function parseEtime(v) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(v).trim());
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + +m[3] * 60 + +m[4] : 0;
}

const MAX_ROWS = 200;

export async function collectProcesses(conn) {
  const os = await osOf(conn);
  let rows;
  if (os === "windows") {
    const d = await runPsJson(conn, WINDOWS_PS, { timeout: 60000 });
    if (d.denied) throw new Error(WMI_DENIED);
    rows = arr(d.list).map((p) => ({ user: p.user || "", pid: p.pid, ppid: p.ppid, cpu: p.cpu || 0, mem: p.mem || 0, uptimeSec: p.up || 0, stat: p.ses === 0 ? "svc" : "R", comm: p.comm || "" }));
  } else if (os === "linux") rows = linuxProcesses((await conn.exec(LINUX_PS, { timeout: 30000 })).stdout);
  else {
    const { stdout } = await conn.exec(BSD_PS, { timeout: 20000 });
    rows = stdout.split("\n").slice(1).filter((l) => l.trim()).map((l) => {
      const p = l.trim().split(/\s+/);
      return { user: p[0], pid: +p[1] || 0, ppid: +p[2] || 0, cpu: parseFloat(p[3]) || 0, mem: parseFloat(p[4]) || 0, uptimeSec: parseEtime(p[5]), stat: p[6] || "", comm: p.slice(7).join(" ") };
    });
  }
  // FreeBSD показує простій процесора як процес «idle», а ядро — як pid 0: це не навантаження
  rows = rows.filter((p) => p.pid > 0 && !(p.comm === "idle" && p.ppid === 0));
  rows.sort((a, b) => b.cpu - a.cpu || b.mem - a.mem);
  const sum = (k) => round1(rows.reduce((a, r) => a + r[k], 0));
  return { processes: rows.slice(0, MAX_ROWS), total: rows.length, cpuSum: sum("cpu"), memSum: sum("mem"), os, at: Date.now() };
}

/* ---------------- Персистентність ---------------- */

const CRON = String.raw`echo "@@CRON@@"
strip() { grep -avE '^[[:space:]]*(#|$)' | while IFS= read -r l; do printf '%s: %s\n' "$1" "$l"; done; }
for f in /etc/crontab /etc/anacrontab /etc/cron.d/* /var/cron/tabs/* /usr/lib/cron/tabs/*; do [ -f "$f" ] && $S cat "$f" 2>/dev/null | strip "$f"; done
for d in /var/spool/cron/crontabs /var/spool/cron; do $S ls -1 "$d" 2>/dev/null | while IFS= read -r u; do $S test -f "$d/$u" && $S cat "$d/$u" 2>/dev/null | strip "crontab $u"; done; done
priv || crontab -l 2>/dev/null | strip "crontab $(id -un)"
for d in hourly daily weekly monthly; do for f in /etc/cron.$d/*; do [ -f "$f" ] && echo "/etc/cron.$d: $f"; done; done
`;

const LINUX_PERSIST = String.raw`${SH_PRELUDE}
${CRON}
echo "@@SERVICES@@"
if command -v systemctl >/dev/null 2>&1; then systemctl list-units --type=service --state=running --no-legend --no-pager --plain 2>/dev/null | awk '{print $1}'
else rc-status -a 2>/dev/null | awk '/started/{print $1}'; fi
echo "@@ENABLED@@"
if command -v systemctl >/dev/null 2>&1; then systemctl list-unit-files --type=service --state=enabled --no-legend --no-pager 2>/dev/null | awk '{print $1}'
else rc-update show 2>/dev/null | awk '{print $1}'; fi
echo "@@TIMERS@@"
systemctl list-timers --all --no-legend --no-pager 2>/dev/null | awk '{print $(NF-1), $NF}'
echo "@@STARTUP@@"
for f in /etc/rc.local /etc/profile.d/*.sh /etc/ld.so.preload /etc/init.d/*; do [ -s "$f" ] && echo "$f"; done
getent passwd 2>/dev/null | awk -F: '$3==0||$3>=1000{print $6}' | sort -u | while IFS= read -r h; do for f in "$h"/.config/systemd/user/*.service "$h"/.config/autostart/*.desktop; do $S test -f "$f" && echo "$f"; done; done
echo "@@END@@"`;

const BSD_PERSIST = String.raw`${SH_PRELUDE}
${CRON}
echo "@@SERVICES@@"
if [ "$(uname -s)" = Darwin ]; then $S launchctl list 2>/dev/null | awk 'NR>1 && $1 != "-" {print $3}'
elif command -v rcctl >/dev/null 2>&1; then rcctl ls started 2>/dev/null
else for s in $(service -e 2>/dev/null); do n=$(basename "$s"); service "$n" onestatus 2>/dev/null | grep -q 'is running' && echo "$n"; done; fi
echo "@@ENABLED@@"
if [ "$(uname -s)" = Darwin ]; then ls -1 /Library/LaunchDaemons /Library/LaunchAgents 2>/dev/null | grep '\.plist$'
elif command -v rcctl >/dev/null 2>&1; then rcctl ls on 2>/dev/null
else service -e 2>/dev/null; fi
echo "@@STARTUP@@"
for f in /etc/rc.local /etc/rc.conf.local /Library/LaunchDaemons/*.plist /Library/LaunchAgents/*.plist /Users/*/Library/LaunchAgents/*.plist /Library/StartupItems/*; do [ -e "$f" ] && echo "$f"; done
echo "@@END@@"`;

// Місця автозапуску, якими на Windows користуються і програми, і зловмисники: завдання, служби, Run, Startup, Winlogon, IFEO, WMI.
const WINDOWS_PERSIST = String.raw`
$o=[ordered]@{}
$o.tasks=@(Get-ScheduledTask|Where-Object {$_.State -ne 'Disabled' -and $_.TaskPath -notlike '\Microsoft\*'}|ForEach-Object{ $t=$_; foreach($x in $t.Actions){ [ordered]@{source=$t.TaskPath+$t.TaskName;entry=((([string]$x.Execute)+' '+([string]$x.Arguments)).Trim()+' ['+[string]$t.Principal.UserId+']')} } })
$sv=@(Get-CimInstance Win32_Service -Property Name,State,StartMode,PathName,StartName)
if(-not $sv.Count){ '{"denied":true}'; return }
$o.running=@($sv|Where-Object State -eq 'Running'|ForEach-Object Name)
$o.enabled=@($sv|Where-Object StartMode -eq 'Auto'|ForEach-Object Name)
# служби, чий файл лежить поза Windows і Program Files: варті уваги
$o.odd=@($sv|Where-Object {$_.PathName -and $_.PathName -notmatch '^"?([A-Z]:\\(Windows|Program Files)|\\SystemRoot|system32)'}|ForEach-Object{$_.Name+': '+$_.PathName})
$s=@()
foreach($k in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run','HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce'){
  $i=Get-Item $k; if($i){ foreach($n in $i.GetValueNames()){ $s+=($k -replace 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\','...\')+'\'+$n+' = '+$i.GetValue($n) } } }
foreach($d in "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\StartUp","$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup"){ Get-ChildItem $d -File|Where-Object Name -ne 'desktop.ini'|ForEach-Object{$s+='Startup: '+$_.FullName} }
$w=Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
if($w.Shell -and $w.Shell -ne 'explorer.exe'){$s+='Winlogon Shell = '+$w.Shell}
if($w.Userinit -and $w.Userinit -notmatch '^[A-Z]:\\Windows\\system32\\userinit\.exe,?$'){$s+='Winlogon Userinit = '+$w.Userinit}
Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options'|ForEach-Object{ $g=$_.GetValue('Debugger'); if($g){$s+='IFEO '+$_.PSChildName+' -> '+$g} }
Get-CimInstance -Namespace root/subscription -ClassName CommandLineEventConsumer|ForEach-Object{$s+='WMI consumer '+$_.Name+' = '+$_.CommandLineTemplate}
$o.startup=$s
$o|ConvertTo-Json -Depth 4 -Compress
`;

const cut = (v, n = 400) => String(v ?? "").slice(0, n);
const trim = (l) => [...new Set((l || []).map((x) => x.trim()).filter(Boolean))];

export async function collectPersistence(conn) {
  const os = await osOf(conn);
  let r;
  if (os === "windows") {
    const d = await runPsJson(conn, WINDOWS_PERSIST, { timeout: 90000 });
    if (d.denied) throw new Error(WMI_DENIED);
    r = {
      cron: arr(d.tasks).map((x) => ({ source: cut(x.source, 200), entry: cut(x.entry) })),
      running: arr(d.running),
      enabled: arr(d.enabled),
      timers: [],
      startup: [...arr(d.startup), ...arr(d.odd).map((x) => `Service outside system folders: ${x}`)].map((x) => cut(x)),
    };
  } else {
    const { stdout } = await conn.exec(os === "darwin" || isBsd(os) ? BSD_PERSIST : LINUX_PERSIST, { timeout: 40000 });
    const s = sections(stdout);
    if (!s.END) throw new Error("Хост повернув неповний вивід");
    r = {
      cron: (s.CRON || []).map((l) => {
        const i = l.indexOf(": ");
        return i > 0 ? { source: l.slice(0, i), entry: cut(l.slice(i + 2).trim()) } : { source: "?", entry: cut(l.trim()) };
      }),
      running: trim(s.SERVICES),
      enabled: trim(s.ENABLED),
      timers: trim(s.TIMERS),
      startup: trim(s.STARTUP),
    };
  }
  // counts — справжня кількість; списки обмежені, щоб сторінка лишалась читабельною
  const counts = { cron: r.cron.length, running: r.running.length, enabled: r.enabled.length, timers: r.timers.length };
  return { cron: r.cron.slice(0, 300), running: r.running.slice(0, 300), enabled: r.enabled.slice(0, 300), timers: r.timers.slice(0, 100), startup: r.startup.slice(0, 200), counts, os, at: Date.now() };
}
