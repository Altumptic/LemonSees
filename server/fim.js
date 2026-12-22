import { core } from "./core/index.js";
import { osOf, runPsJson, arr, isBsd, psArg, SH_PRELUDE } from "./platform.js";

// FIM — контроль цілісності критичних файлів по SSH (як syscheck у Wazuh, але без агента). Linux, macOS, BSD, Windows.
// Знімаємо sha256 + атрибути, порівнюємо з базовою лінією, що зберігається локально (зашифровано).

const COMMON = ["/etc/passwd", "/etc/group", "/etc/sudoers", "/etc/ssh/sshd_config", "/etc/hosts", "/etc/resolv.conf", "/etc/crontab", "/etc/profile", "/usr/bin/sudo", "/usr/sbin/sshd"];

export const FIM_PATHS = {
  linux: [...COMMON, "/etc/shadow", "/etc/gshadow", "/etc/pam.d/sshd", "/etc/pam.d/common-auth", "/etc/pam.d/system-auth", "/etc/ld.so.preload", "/etc/bash.bashrc", "/etc/rc.local", "/root/.ssh/authorized_keys", "/root/.bashrc", "/usr/bin/passwd"],
  darwin: [...COMMON, "/etc/pam.d/sudo", "/etc/pam.d/sshd", "/etc/zshrc", "/etc/pf.conf", "/var/root/.ssh/authorized_keys"],
  freebsd: [...COMMON, "/etc/master.passwd", "/etc/pam.d/sshd", "/etc/rc.conf", "/etc/pf.conf", "/etc/login.conf", "/usr/local/etc/sudoers", "/root/.ssh/authorized_keys"],
  openbsd: [...COMMON, "/etc/master.passwd", "/etc/doas.conf", "/etc/rc.conf.local", "/etc/pf.conf", "/etc/login.conf", "/root/.ssh/authorized_keys"],
  windows: ["C:/Windows/System32/drivers/etc/hosts", "C:/ProgramData/ssh/sshd_config", "C:/ProgramData/ssh/administrators_authorized_keys", "C:/Windows/System32/GroupPolicy/Machine/Registry.pol", "C:/Windows/System32/WindowsPowerShell/v1.0/profile.ps1",
    // Програми, які Windows запускає на екрані входу з правами SYSTEM: класичне місце для чорного ходу (sethc → cmd)
    "C:/Windows/System32/sethc.exe", "C:/Windows/System32/utilman.exe", "C:/Windows/System32/osk.exe", "C:/Windows/System32/narrator.exe", "C:/Windows/System32/magnify.exe", "C:/Windows/System32/displayswitch.exe", "C:/Windows/System32/atbroker.exe",
    "C:/Windows/System32/userinit.exe", "C:/Windows/System32/OpenSSH/sshd.exe"],
};
FIM_PATHS.netbsd = FIM_PATHS.freebsd;

const FIM_DIRS = {
  linux: ["/etc/cron.d", "/etc/cron.daily", "/etc/cron.hourly", "/etc/sudoers.d", "/etc/ssh/sshd_config.d", "/etc/systemd/system", "/etc/profile.d", "/var/spool/cron/crontabs", "/var/spool/cron"],
  darwin: ["/etc/sudoers.d", "/etc/ssh/sshd_config.d", "/Library/LaunchDaemons", "/Library/LaunchAgents", "/usr/lib/cron/tabs"],
  freebsd: ["/usr/local/etc/sudoers.d", "/usr/local/etc/rc.d", "/var/cron/tabs"],
  openbsd: ["/etc/rc.d", "/var/cron/tabs"],
  windows: ["C:/ProgramData/Microsoft/Windows/Start Menu/Programs/StartUp"],
};
FIM_DIRS.netbsd = FIM_DIRS.openbsd;

/** Критичні шляхи: зміна тут піднімає серйозність інциденту. `*` не перетинає `/`, `/**` — піддерево. */
export const FIM_CRITICAL = ["/etc/passwd", "/etc/shadow", "/etc/gshadow", "/etc/master.passwd", "/etc/sudoers", "/etc/sudoers.d/*", "/usr/local/etc/sudoers", "/usr/local/etc/sudoers.d/*", "/etc/doas.conf", "/etc/ssh/sshd_config", "/etc/ssh/sshd_config.d/*", "/etc/ld.so.preload", "/root/.ssh/**", "/var/root/.ssh/**", "/etc/pam.d/*", "/Library/LaunchDaemons/*", "C:/ProgramData/ssh/**", "C:/Windows/System32/*.exe"];

const known = (h) => !!h && h !== "?";
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

const MAX_EXTRA = 50;
const UNIX_PATH = /^\/[^\0\r\n|]{1,255}$/;
const WIN_PATH = /^[A-Za-z]:[\\/][^\0\r\n|<>"?*]{1,250}$/;

/** Власні шляхи аналітика (Налаштування → SOC): лише абсолютні, без `..`, символів керування і роздільника `|`. */
export function cleanFimPaths(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const p = String(raw ?? "").trim();
    if (!(UNIX_PATH.test(p) || WIN_PATH.test(p)) || p.split(/[\\/]/).includes("..")) continue;
    const v = WIN_PATH.test(p) ? p.replace(/\\/g, "/") : p;
    if (!out.includes(v)) out.push(v);
    if (out.length >= MAX_EXTRA) break;
  }
  return out;
}

/** `U|` — не вдалося навіть перевірити, чи є файл (закрита тека на будь-якому рівні шляху, як /root для /root/.ssh/…): це не «файлу немає». */
export function unixFimScript(os, extra = []) {
  const files = [...new Set([...FIM_PATHS[os], ...extra.filter((p) => p.startsWith("/"))])].map(q).join(" ");
  const dirs = FIM_DIRS[os].map(q).join(" ");
  const bsd = os === "darwin" || isBsd(os);
  const stat = bsd ? `stat -f '%z|%Lp|%Su|%m'` : `stat -c '%s|%a|%U|%Y'`;
  const hash = os === "darwin" ? "shasum -a 256" : bsd ? "sha256 -q" : "sha256sum";
  // Нічого не пишемо на хост (жодних тимчасових файлів) — лише читання
  return `${SH_PRELUDE}one() {
  f=$1
  if $S test -e "$f"; then
    h=$($S ${hash} "$f" 2>/dev/null | cut -d' ' -f1)
    printf 'F|%s|%s|%s\\n' "$f" "\${h:-?}" "$($S ${stat} "$f" 2>/dev/null)"
  else
    d=$(dirname "$f")
    while ! [ -d "$d" ] && [ "$d" != / ]; do d=$(dirname "$d"); done
    if [ -z "$S" ] && [ -d "$d" ] && ! [ -x "$d" ]; then printf 'U|%s\\n' "$f"; else printf 'M|%s\\n' "$f"; fi
  fi
}
for f in ${files}; do one "$f"; done
for d in ${dirs}; do $S test -d "$d" && $S find "$d" -maxdepth 1 -type f 2>/dev/null | head -n 400 | while IFS= read -r f; do one "$f"; done; done
echo "@@END@@"`;
}

// Виконувані файли Windows змінюються з кожним оновленням. Тому для .exe із System32 порівнюємо не байти, а особу файлу:
// чи підпис дійсний, хто підписав і яке внутрішнє ім'я. Підміна sethc.exe на cmd.exe змінює ім'я, а оновлення Windows — ні.
export function windowsFimScript(extra = []) {
  const files = [...new Set([...FIM_PATHS.windows, ...extra.filter((p) => WIN_PATH.test(p))])].map(psArg).join(",");
  const dirs = FIM_DIRS.windows.map(psArg).join(",");
  return String.raw`
$sha=[Security.Cryptography.SHA256]::Create()
function ShaHex($s){ -join($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($s))|ForEach-Object{$_.ToString('x2')}) }
$list=@(${files})
foreach($d in @(${dirs})){ $list+=@(Get-ChildItem -LiteralPath $d -File -Force|Where-Object Name -ne 'desktop.ini'|Select-Object -First 400|ForEach-Object{$_.FullName.Replace('\','/')}) }
$r=foreach($p in $list){
  $e=$null; $h=$null; $m=''; $a=$null; $i=Get-Item -LiteralPath $p -Force -ErrorVariable e
  if(-not $i){ if($e -and $e[0].CategoryInfo.Category -eq 'PermissionDenied'){[ordered]@{p=$p;s='U'}}else{[ordered]@{p=$p;s='M'}}; continue }
  if($i.PSIsContainer){continue}
  $a=Get-Acl -LiteralPath $p
  if($p -match '^C:/Windows/System32/.*\.exe$'){ $g=Get-AuthenticodeSignature -LiteralPath $p; $h=ShaHex(([string]$g.Status)+'|'+$g.SignerCertificate.Subject+'|'+$i.VersionInfo.OriginalFilename.ToLower()); $m='signed' ; if($g.Status -ne 'Valid'){$m='unsigned'} }
  else { $h=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash; $m=$(if($a){'acl:'+(ShaHex $a.Sddl).Substring(0,8)}else{''}) }
  [ordered]@{p=$p;s='F';h=$(if($h){$h.ToLower()}else{'?'});z=[int64]$i.Length;m=[string]$m;o=[string]$a.Owner;t=[int64](($i.LastWriteTimeUtc-[datetime]'1970-01-01').TotalMilliseconds)}
}
[ordered]@{files=@($r)}|ConvertTo-Json -Depth 3 -Compress
`;
}

/** Знімок файлів. `unreadable` — шляхи, про які нічого не відомо: у порівнянні вони лишаються такими, як у базовій лінії. */
export async function scanFim(conn, extra = []) {
  const os = await osOf(conn);
  const files = [];
  const unreadable = [];
  const missing = (path) => files.push({ path, sha256: "", size: 0, mode: "", owner: "", mtime: 0, missing: true });
  if (os === "windows") {
    const d = await runPsJson(conn, windowsFimScript(extra), { timeout: 90000 });
    for (const f of arr(d.files)) {
      if (f.s === "F") files.push({ path: f.p, sha256: f.h, size: f.z || 0, mode: f.m || "", owner: f.o || "", mtime: f.t || 0 });
      else if (f.s === "M") missing(f.p);
      else unreadable.push(f.p);
    }
  } else {
    const { stdout } = await conn.exec(unixFimScript(os, extra), { timeout: 60000 });
    if (!stdout.includes("@@END@@")) throw new Error("Хост повернув неповний вивід");
    for (const line of stdout.split("\n")) {
      const p = line.trim().split("|");
      if (p[0] === "F" && p.length >= 7) files.push({ path: p[1], sha256: p[2], size: +p[3] || 0, mode: p[4], owner: p[5], mtime: (+p[6] || 0) * 1000 });
      else if (p[0] === "F") unreadable.push(p[1]);
      else if (p[0] === "M") missing(p[1]);
      else if (p[0] === "U") unreadable.push(p[1]);
    }
  }
  const seen = new Set();
  const uniq = files.filter((f) => !seen.has(f.path) && seen.add(f.path));
  Object.defineProperty(uniq, "unreadable", { value: unreadable, enumerable: false });
  return uniq;
}

/** Порівняння з базовою лінією: Rust-ядро, а без нього — JS-резерв із тією ж семантикою. */
export function diffFim(scan, baseline) {
  // Файл, який цього разу не вдалося прочитати, лишається таким, як у базовій лінії: втрата прав — не «файл видалено»
  const unreadable = new Set(scan.unreadable ?? []);
  const current = unreadable.size ? [...scan, ...(baseline?.files ?? []).filter((f) => unreadable.has(f.path) && !scan.some((x) => x.path === f.path)).map((f) => ({ ...f, sha256: f.missing ? "" : "?" }))] : [...scan];
  const r = diffFiles(current, baseline);
  return { ...r, unreadable: [...unreadable] };
}

/** Файли, які справді змінилися (рівно `changed`). Файл, якого не було й у базовій лінії, у звіті теж «missing», але зміною не є. */
export function changedFiles(report, baseline) {
  const existed = new Set((baseline?.files ?? []).filter((f) => !f.missing).map((f) => f.path));
  return report.files.filter((f) => f.status === "modified" || f.status === "added" || (f.status === "missing" && existed.has(f.path)));
}

function diffFiles(current, baseline) {
  const r = core.available() ? core.fim({ baseline: baseline ? { at: baseline.at || 0, files: baseline.files || [] } : null, current, critical: FIM_CRITICAL, now_ms: Date.now() }) : null;
  if (r) {
    return { baselineAt: r.baseline_at ?? null, at: r.at, files: r.files, changed: r.changed, criticalChanged: r.critical_changed, truncated: r.truncated, engine: "rust-wasm" };
  }
  return diffFimJs(current, baseline);
}

function diffFimJs(current, baseline) {
  const base = new Map((baseline?.files || []).map((f) => [f.path, f]));
  const out = current.map((f) => {
    const b = base.get(f.path);
    let status = "ok";
    if (!baseline) status = f.missing ? "missing" : "new";
    else if (f.missing) status = b && !b.missing ? "missing" : "ok";
    else if (!b || b.missing) status = "added";
    else if ((known(b.sha256) && known(f.sha256) && b.sha256 !== f.sha256) || b.mode !== f.mode || b.owner !== f.owner) status = "modified";
    const { missing, ...rest } = f;
    return { ...rest, status: f.missing && status === "ok" ? "missing" : status };
  });
  for (const [path, b] of base) {
    if (!current.some((f) => f.path === path) && !b.missing) out.push({ ...b, status: "missing" });
  }
  const changed = baseline ? out.filter((f) => f.status === "modified" || f.status === "added" || (f.status === "missing" && base.get(f.path) && !base.get(f.path).missing)).length : 0;
  return { baselineAt: baseline?.at ?? null, at: Date.now(), files: out, changed, engine: "js" };
}
