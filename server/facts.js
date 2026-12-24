// Факти про стан безпеки хоста: один збір для постури, вразливостей і комплаєнсу. Лише читання.
//
// Головне правило: ФАКТ, ЯКОГО НЕ ВДАЛОСЯ ОТРИМАТИ, — це null («невідомо»), а не «все гаразд» чи 0. Раніше без прав root
// Glinko писав «лише ключі» й «root-логін заборонено», хоча насправді не зміг прочитати конфігурацію sshd.
// Тому скрипти друкують значення, лише якщо перевірка справді виконалась, а відсутній рядок тут стає null.
import { osOf, runPsJson, arr, isBsd, SH_PRELUDE } from "./platform.js";

/* ---------------- Linux ---------------- */

const SSHD_KEYS = "permitrootlogin|passwordauthentication|permitemptypasswords|x11forwarding|maxauthtries|clientaliveinterval|clientalivecountmax|kbdinteractiveauthentication|challengeresponseauthentication|ciphers|macs|kexalgorithms|loglevel|hostbasedauthentication|ignorerhosts|logingracetime|permituserenvironment";

// Ефективні налаштування (sshd -T, потрібен root), інакше — файли конфігурації.
const SSHD = String.raw`echo "@@SSHD@@"
OUT=$($S sshd -T 2>/dev/null </dev/null)
if [ -n "$OUT" ]; then echo "SOURCE sshd -T"; printf '%s\n' "$OUT" | grep -Ei '^(${SSHD_KEYS}) '
elif [ -r /etc/ssh/sshd_config ]; then echo "SOURCE file"; cat /etc/ssh/sshd_config.d/*.conf /etc/ssh/sshd_config 2>/dev/null | head -n 4000
else echo "SOURCE none"; fi
`;

export const LINUX_FACTS = String.raw`${SH_PRELUDE}
kv() { printf '%s %s\n' "$1" "$2"; }
active() { command -v systemctl >/dev/null 2>&1 || return 2; systemctl is-active --quiet "$1" 2>/dev/null; }
svc() { # KEY unit...: active | inactive; мовчить, якщо менеджера служб не знаємо
  k=$1; shift
  if command -v systemctl >/dev/null 2>&1 && systemctl list-units >/dev/null 2>&1; then
    for u in "$@"; do if active "$u"; then kv "$k" active; return; fi; done; kv "$k" inactive
  elif command -v rc-service >/dev/null 2>&1; then
    for u in "$@"; do if rc-service "$u" status >/dev/null 2>&1; then kv "$k" active; return; fi; done; kv "$k" inactive
  fi
}
cnt() { # KEY команда...: кількість рядків; якщо час вийшов, а нічого не знайдено, результат невідомий
  k=$1; shift; o=$("$@" 2>/dev/null); rc=$?; n=$(printf '%s' "$o" | grep -c .)
  [ "$rc" = 124 ] && [ "$n" = 0 ] || kv "$k" "$n"
}
echo "@@KV@@"
priv && kv ADMIN yes || kv ADMIN no
kv PRETTY "$( ([ -r /etc/os-release ] && . /etc/os-release; echo "${"$"}{PRETTY_NAME:-$(uname -sr)}") )"
fw() {
  if command -v ufw >/dev/null 2>&1; then
    o=$($S timeout 6 ufw status verbose 2>/dev/null)
    case "$o" in
      "Status: active"*) kv FW "ufw active"; kv FWDEF "$(printf '%s\n' "$o" | grep -i '^Default:' | head -n 1)"; return;;
      "Status: inactive"*) U=inactive;;
      *) if grep -qs '^ENABLED=yes' /etc/ufw/ufw.conf; then kv FW "ufw active"; return; elif grep -qs '^ENABLED=no' /etc/ufw/ufw.conf; then U=inactive; fi;;
    esac
  fi
  if active firewalld; then kv FW "firewalld active"; return; fi
  K=no
  if command -v nft >/dev/null 2>&1; then
    if o=$($S timeout 6 nft list ruleset 2>/dev/null); then
      K=yes; printf '%s\n' "$o" | awk '/hook input/{h=1; if ($0 ~ /policy drop/) f=1} /^\t}/{h=0} h && /(drop|reject|accept)/ && !/hook input/{f=1} END{exit !f}' && { kv FW "nftables active"; return; }
    fi
  fi
  if command -v iptables >/dev/null 2>&1; then
    if o=$($S timeout 6 iptables -S INPUT 2>/dev/null); then
      K=yes; printf '%s\n' "$o" | grep -qE '^(-A INPUT|-P INPUT (DROP|REJECT))' && { kv FW "iptables active"; return; }
    fi
  fi
  if [ "$U" = inactive ]; then kv FW "ufw inactive"; elif [ "$K" = yes ] || priv; then kv FW "none inactive"; fi
}
fw
upd() {
  if command -v apt-get >/dev/null 2>&1; then
    o=$(timeout 25 apt-get -s -o Debug::NoLocking=true upgrade 2>/dev/null) || return
    # Без окремого каналу безпеки (Kali, testing) кількість саме security-оновлень невідома, а не нуль
    Q=""; grep -rqsE '^[^#]*(-security|debian-security)' /etc/apt/sources.list /etc/apt/sources.list.d && Q=$(printf '%s\n' "$o" | grep '^Inst' | grep -ciE '(-security|debian-security)')
    kv UPD "apt $(printf '%s\n' "$o" | grep -c '^Inst') $Q"
    T=$(stat -c %Y /var/lib/apt/lists 2>/dev/null); [ -n "$T" ] && kv UPDAGE $(( ($(date +%s) - T) / 86400 ))
  elif command -v dnf >/dev/null 2>&1; then
    o=$(timeout 40 dnf -q -C check-update 2>/dev/null); rc=$?
    { [ "$rc" = 0 ] || [ "$rc" = 100 ]; } || return
    kv UPD "dnf $(printf '%s\n' "$o" | grep -cE '^[A-Za-z0-9][^ ]+\.[a-z0-9_]+ +') $(timeout 30 dnf -q -C updateinfo list --security 2>/dev/null | grep -cE '/Sec|Sec\.')"
  elif command -v zypper >/dev/null 2>&1; then
    o=$(timeout 40 zypper --no-refresh -q lu 2>/dev/null) || return; kv UPD "zypper $(printf '%s\n' "$o" | grep -c '^v ')"
  elif command -v pacman >/dev/null 2>&1; then
    kv UPD "pacman $(timeout 20 pacman -Qu 2>/dev/null | grep -c .)"
  elif command -v apk >/dev/null 2>&1; then
    o=$(timeout 20 apk list -u 2>/dev/null) || return; kv UPD "apk $(printf '%s\n' "$o" | grep -c 'upgradable')"
  fi
}
upd
if [ -f /var/run/reboot-required ]; then kv REBOOT yes
elif command -v apt-get >/dev/null 2>&1; then kv REBOOT no
elif command -v needs-restarting >/dev/null 2>&1; then timeout 25 needs-restarting -r >/dev/null 2>&1; case $? in 0) kv REBOOT no;; 1) kv REBOOT yes;; esac
elif ls /lib/modules/*/modules.dep >/dev/null 2>&1; then [ -d "/lib/modules/$(uname -r)" ] && kv REBOOT no || kv REBOOT yes; fi
kv UID0 "$(awk -F: '$3==0 && $1!="root"{printf "%s ", $1}' /etc/passwd)|"
$S test -r /etc/shadow && kv EMPTYPASS "$($S awk -F: '$2==""{printf "%s ", $1}' /etc/shadow)|"
[ -r /etc/login.defs ] && kv PASSMAX "$(awk '/^PASS_MAX_DAYS/{print $2}' /etc/login.defs)"
cnt SUID timeout 15 find /usr/bin /usr/sbin /bin /sbin /usr/local -xdev -perm -4000 -type f
cnt WW timeout 20 find /etc /usr/local /home /srv /opt -xdev -type f -perm -0002
cnt WWETC timeout 10 find /etc -xdev -type f -perm -0002
# Права на файли облікових записів і ключі хоста: лише stat, вміст не читається
kv FPERM "$(stat -c '%a:%U:%G:%n' /etc/passwd /etc/shadow /etc/group /etc/gshadow /etc/ssh/sshd_config /etc/ssh/ssh_host_*_key 2>/dev/null | tr '\n' ' ')|"
# Планувальник і sudo: хто може змінити те, що виконує root; ім'я шляху з пробілом пропускається
kv SCHEDP "$($S stat -c '%a:%U:%G:%n' /etc/crontab /etc/cron.d /etc/cron.hourly /etc/cron.daily /etc/cron.weekly /etc/cron.monthly /etc/cron.d/* /etc/sudoers /etc/sudoers.d 2>/dev/null | head -n 60 | tr '\n' ' ')|"
if [ -d /etc/pam.d ]; then
  if cat /etc/pam.d/common-password /etc/pam.d/system-auth /etc/pam.d/password-auth 2>/dev/null | grep -qE '^[^#]*pam_(pwquality|passwdqc|cracklib)\.so'; then kv PAMQ yes
  elif cat /etc/pam.d/common-password /etc/pam.d/system-auth /etc/pam.d/password-auth 2>/dev/null | grep -q pam_unix; then kv PAMQ no; fi
fi
[ -r /proc/mounts ] && kv MNT "$(awk '$2=="/tmp" || $2=="/var/tmp" || $2=="/dev/shm" {printf "%s:%s ", $2, $4}' /proc/mounts)|"
svc BANNER fail2ban crowdsec sshguard
svc AUDITD auditd
svc TIMESVC systemd-timesyncd chronyd chrony ntpd ntp ntpsec openntpd
kv NTP "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)"
if command -v systemctl >/dev/null 2>&1 && systemctl list-units >/dev/null 2>&1; then
  A=no
  grep -qsE '^[^/#]*Unattended-Upgrade +"1"' /etc/apt/apt.conf.d/* && A=yes
  for t in dnf-automatic.timer dnf-automatic-install.timer dnf5-automatic.timer; do active "$t" && A=yes; done
  kv AUTOUPD "$A"
fi
if command -v getenforce >/dev/null 2>&1; then kv MAC "selinux $(getenforce)"; elif [ -r /sys/module/apparmor/parameters/enabled ]; then kv MAC "apparmor $(cat /sys/module/apparmor/parameters/enabled)"; else kv MAC "none -"; fi
kv SYSCTL "$(for k in kernel/randomize_va_space net/ipv4/tcp_syncookies net/ipv4/conf/all/accept_redirects net/ipv4/conf/all/accept_source_route kernel/dmesg_restrict kernel/kptr_restrict kernel/yama/ptrace_scope fs/protected_symlinks fs/suid_dumpable; do printf '%s=%s ' "$k" "$(cat /proc/sys/$k 2>/dev/null)"; done)"
if o=$(docker ps --format '{{.Names}} {{.Ports}}' 2>/dev/null); then kv PUBDB "$(printf '%s\n' "$o" | grep -E '(0\.0\.0\.0|\[::\]):[0-9-]+->(5432|3306|6379|27017|9200|5984|8123|9042|1433|11211)/' | awk '{printf "%s ", $1}')|"; fi
${SSHD}
echo "@@PORTS@@"
if o=$($S ss -tulnpH 2>/dev/null) && [ -n "$o" ]; then printf '%s\n' "$o" | awk '{p=""; if (match($0,/\(\("[^"]+"/)) p=substr($0,RSTART+3,RLENGTH-4); print $1, $5, p}'
elif command -v netstat >/dev/null 2>&1; then netstat -tuln 2>/dev/null | awk 'NR>2 && $1 ~ /^(tcp|udp)/{print $1, $4}'
else echo "NONE"; fi
echo "@@WHO@@"
who 2>/dev/null
echo "@@LAST@@"
last -n 12 -w 2>/dev/null | grep -v '^$'
echo "@@END@@"`;

/* ---------------- macOS і BSD ---------------- */

export const BSD_FACTS = String.raw`${SH_PRELUDE}
kv() { printf '%s %s\n' "$1" "$2"; }
echo "@@KV@@"
priv && kv ADMIN yes || kv ADMIN no
U=$(uname -s)
if [ "$U" = Darwin ]; then
  kv PRETTY "macOS $(sw_vers -productVersion)"
  case "$(/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate 2>/dev/null)" in *enabled*|*"State = 1"*|*"State = 2"*) kv FW "alf active";; *disabled*|*"State = 0"*) kv FW "alf inactive";; esac
  case "$(fdesetup status 2>/dev/null)" in *"is On"*) kv DISKENC on;; *"is Off"*) kv DISKENC off;; esac
  case "$(csrutil status 2>/dev/null)" in *"status: enabled"*) kv SIP on;; *"status: disabled"*) kv SIP off;; esac
  case "$(spctl --status 2>/dev/null)" in *enabled*) kv GATEKEEPER on;; *disabled*) kv GATEKEEPER off;; esac
  kv GUEST "$(defaults read /Library/Preferences/com.apple.loginwindow GuestEnabled 2>/dev/null || echo 0)"
  P=/Library/Preferences/com.apple.SoftwareUpdate
  kv AUTOUPDRAW "$(defaults read $P AutomaticCheckEnabled 2>/dev/null || echo 1) $(defaults read $P CriticalUpdateInstall 2>/dev/null || echo 1)"
  N=$(defaults read $P LastRecommendedUpdatesAvailable 2>/dev/null); [ -n "$N" ] && kv UPD "softwareupdate $N"
  kv SMB "$(launchctl print system/com.apple.smbd >/dev/null 2>&1 && echo on || echo off)"
else
  kv PRETTY "$(uname -sr)"
  if o=$($S pfctl -s info 2>/dev/null); then case "$o" in *"Status: Enabled"*) kv FW "pf active";; *) kv FW "pf inactive";; esac
  elif [ "$U" = FreeBSD ] && sysctl -n net.inet.ip.fw.enable 2>/dev/null | grep -q 1; then kv FW "ipfw active"; fi
  if [ "$U" = FreeBSD ]; then
    command -v pkg >/dev/null 2>&1 && kv UPD "pkg $(timeout 30 pkg version -vRL= 2>/dev/null | grep -c 'needs updating')"
    o=$(timeout 30 pkg audit -q 2>/dev/null); rc=$?; { [ "$rc" = 0 ] || [ -n "$o" ]; } && kv PKGVULN "$(printf '%s\n' "$o" | grep -c .)"
  fi
  service fail2ban status >/dev/null 2>&1 || service sshguard status >/dev/null 2>&1 && kv BANNER active || kv BANNER inactive
fi
kv UID0 "$(awk -F: '$3==0 && $1!="root" && $1!="toor" && $1 !~ /^#/{printf "%s ", $1}' /etc/passwd)|"
kv SUID "$(find /usr/bin /usr/sbin /bin /sbin /usr/local -perm -4000 -type f 2>/dev/null | grep -c .)"
kv WWETC "$(find /etc/ -type f -perm -0002 2>/dev/null | grep -c .)"
${SSHD}
echo "@@PORTS@@"
# Без прав lsof показує лише власні процеси: netstat бачить усі порти, хоч і без назв програм
if [ "$U" = Darwin ] && priv; then
  $S lsof -nP -iTCP -sTCP:LISTEN -iUDP 2>/dev/null | awk 'NR>1 && $9 !~ /->/ {print tolower($8), $9, $1}'
elif [ "$U" = FreeBSD ]; then sockstat -l46 2>/dev/null | awk 'NR>1{print $5, $6, $2}'
else netstat -anl 2>/dev/null | awk '/^(tcp|udp)/ && ($6=="LISTEN" || $1 ~ /^udp/){a=$4; n=match(a,/\.[0-9]+$/); print $1, substr(a,1,n-1) ":" substr(a,n+1)}'; fi
echo "@@WHO@@"
who 2>/dev/null
echo "@@LAST@@"
last -n 12 2>/dev/null | grep -v '^$' || last -12 2>/dev/null
echo "@@END@@"`;

/* ---------------- Windows ---------------- */

export const WINDOWS_FACTS = String.raw`
function RegV($p,$n){ (Get-ItemProperty -Path $p -Name $n).$n }
function Days($d){ if($d -and $d.Year -gt 2000){ [int]((Get-Date)-$d).TotalDays } }
$o=[ordered]@{}
$o.admin=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$os=Get-CimInstance Win32_OperatingSystem
if($os){ $o.pretty=$os.Caption+' '+$os.Version; $o.server=($os.ProductType -ne 1) }
else{ $cv='HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'; $b=[int](RegV $cv 'CurrentBuildNumber'); $it=RegV $cv 'InstallationType'; $nm=[string](RegV $cv 'ProductName'); if($b -ge 22000 -and $it -eq 'Client'){$nm=$nm -replace 'Windows 10','Windows 11'}; $o.pretty="$nm 10.0.$b"; $o.server=($it -ne 'Client') }
# служба сама пише профілі в ActiveStore: це те, що справді діє, з груповими політиками
$fp=@(Get-NetFirewallProfile -PolicyStore ActiveStore)
$o.fw=@($fp|ForEach-Object{[ordered]@{name=$_.Name;on=([string]$_.Enabled -eq 'True');inbound=[string]$_.DefaultInboundAction}})
$mp=Get-MpComputerStatus
if($mp){ $o.av=[ordered]@{name='Microsoft Defender';realtime=[bool]$mp.RealTimeProtectionEnabled;mode=[string]$mp.AMRunningMode;sigDays=[int]$mp.AntivirusSignatureAge;tamper=[bool]$mp.IsTamperProtected} }
$o.otherAv=@(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct|Where-Object {$_.displayName -notmatch 'Defender'}|ForEach-Object displayName)
$bl=(New-Object -ComObject Shell.Application).NameSpace($env:SystemDrive).Self.ExtendedProperty('System.Volume.BitLockerProtection')
if($bl -ne $null){$o.bitlocker=[int]$bl}
$ts='HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server'
$o.rdpDenied=RegV $ts 'fDenyTSConnections'; $o.rdpNla=RegV "$ts\WinStations\RDP-Tcp" 'UserAuthentication'
$o.smb1=(Get-SmbServerConfiguration).EnableSMB1Protocol
if($o.smb1 -eq $null){ $x=RegV 'HKLM:\SYSTEM\CurrentControlSet\Services\LanmanServer\Parameters' 'SMB1'; if($x -ne $null){$o.smb1=($x -ne 0)} elseif(-not (Test-Path "$env:SystemRoot\System32\drivers\srv.sys")){$o.smb1=$false} }
$o.uac=RegV 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' 'EnableLUA'
$wl='HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
$o.autologon=((RegV $wl 'AutoAdminLogon') -eq '1'); $o.autologonPlain=($o.autologon -and [bool](RegV $wl 'DefaultPassword'))
$lu=@(Get-LocalUser)
if($lu.Count){ $o.guest=[bool]($lu|Where-Object {$_.SID -like '*-501' -and $_.Enabled}); $o.builtinAdmin=[bool]($lu|Where-Object {$_.SID -like '*-500' -and $_.Enabled}); $o.noPassword=@($lu|Where-Object {$_.Enabled -and -not $_.PasswordRequired}|ForEach-Object Name) }
$ad=@(([ADSI]("WinNT://$env:COMPUTERNAME/"+(New-Object Security.Principal.SecurityIdentifier 'S-1-5-32-544').Translate([Security.Principal.NTAccount]).Value.Split('\')[-1]+',group')).psbase.Invoke('Members')|ForEach-Object {$_.GetType().InvokeMember('Name','GetProperty',$null,$_,$null)})
if($ad.Count){$o.admins=$ad}
# net accounts: порядок рядків сталий, а підписи локалізовані, тож беремо значення за номером (4-й — довжина, 6-й — поріг блокування)
$na=@(net accounts 2>$null|Where-Object {$_ -match ':'}|ForEach-Object {($_ -split ':')[-1].Trim()})
if($na.Count -ge 6){ $o.minPass=[int]($na[3] -replace '\D',''); $o.lockout=[int]($na[5] -replace '\D','') }
$o.sbl=RegV 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\PowerShell\ScriptBlockLogging' 'EnableScriptBlockLogging'
$o.psv2=(Test-Path 'HKLM:\SOFTWARE\Microsoft\PowerShell\1\PowerShellEngine') -and ((RegV 'HKLM:\SOFTWARE\Microsoft\PowerShell\1\PowerShellEngine' 'PowerShellVersion') -eq '2.0')
$o.llmnr=RegV 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\DNSClient' 'EnableMulticast'
$o.lsaPpl=RegV 'HKLM:\SYSTEM\CurrentControlSet\Control\Lsa' 'RunAsPPL'
$o.reboot=(Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
$au=(New-Object -ComObject Microsoft.Update.AutoUpdate).Results
$o.updInstalledDays=Days $au.LastInstallationSuccessDate; $o.updSearchDays=Days $au.LastSearchSuccessDate
try{ $s=(New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher(); $s.Online=$false; $r=$s.Search("IsInstalled=0 and IsHidden=0 and Type='Software'"); if($r.ResultCode -eq 2){ $o.updAll=[int]$r.Updates.Count; $n=0; foreach($u in $r.Updates){ if($u.MsrcSeverity -or (@($u.Categories|ForEach-Object CategoryID) -contains '0fa1201d-4330-4fa8-8ae9-b877473b6441')){$n++} }; $o.updSec=$n } }catch{}
$o.updOff=((RegV 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' 'NoAutoUpdate') -eq 1) -or ((Get-Service wuauserv).StartType -eq 'Disabled')
# На клієнтській Windows служба часу законно зупинена між синхронізаціями: дивимось на конфігурацію, а не на стан
$o.timeOk=((Get-Service w32time).StartType -ne 'Disabled') -and ((RegV 'HKLM:\SYSTEM\CurrentControlSet\Services\W32Time\Parameters' 'Type') -ne 'NoSync')
$sc="$env:ProgramData\ssh\sshd_config"; $o.sshdSource='none'
$exe=(Get-Command sshd.exe).Source; if(-not $exe){$exe="$env:SystemRoot\System32\OpenSSH\sshd.exe"}
$t=@(); if($o.admin -and (Test-Path $exe)){ $t=@(& $exe -T 2>$null) }
if($t.Count -gt 5){ $o.sshdSource='sshd -T'; $o.sshd=$t -join [char]10 } elseif(Test-Path $sc){ $g=@(Get-Content $sc -TotalCount 4000); if($g.Count){ $o.sshdSource='file'; $o.sshd=$g -join [char]10 } }
$pn=@{}; Get-Process|ForEach-Object{$pn[[int]$_.Id]=$_.ProcessName}
$o.ports=@(@(Get-NetTCPConnection -State Listen|ForEach-Object{[ordered]@{proto='tcp';addr=$_.LocalAddress;port=[int]$_.LocalPort;process=$pn[[int]$_.OwningProcess]}})+@(Get-NetUDPEndpoint|ForEach-Object{[ordered]@{proto='udp';addr=$_.LocalAddress;port=[int]$_.LocalPort;process=$pn[[int]$_.OwningProcess]}}))
$o.sessions=@(quser 2>$null|Select-Object -Skip 1|ForEach-Object{$p=($_ -replace '^[> ]','').Trim() -split '\s{2,}';[ordered]@{user=$p[0];tty=$p[1];from=''}})
$o|ConvertTo-Json -Depth 4 -Compress
`;

/* ---------------- Розбір ---------------- */

export function sections(text) {
  const s = {};
  let cur = null;
  for (const raw of String(text).split("\n")) {
    const line = raw.replace(/\r$/, "");
    const m = /^@@([A-Z0-9]+)@@$/.exec(line.trim());
    if (m) s[(cur = m[1])] = [];
    else if (cur && line.trim() !== "") s[cur].push(line);
  }
  return s;
}

const int = (v) => (/^-?\d+$/.test(String(v ?? "").trim()) ? parseInt(v, 10) : null);
const names = (v) => (v === undefined ? null : v.replace(/\|.*$/, "").trim().split(/\s+/).filter(Boolean));
const yes = (v, t, f) => (v === t ? true : v === f ? false : null);

// Значення OpenSSH за замовчуванням: мають сенс лише коли файл конфігурації прочитано повністю
// Алгоритми (Ciphers, MACs, KexAlgorithms) тут свідомо немає: їхні значення за замовчуванням залежать від версії OpenSSH
const SSHD_DEFAULTS = { permitrootlogin: "prohibit-password", passwordauthentication: "yes", permitemptypasswords: "no", x11forwarding: "no", maxauthtries: "6", clientaliveinterval: "0", clientalivecountmax: "3", loglevel: "info", hostbasedauthentication: "no", ignorerhosts: "yes", logingracetime: "120", permituserenvironment: "no" };

/** Налаштування sshd: перше входження перемагає, усе після Match не глобальне. source: "sshd -T" | "file" | "none". */
export function parseSshd(lines, source) {
  const set = {};
  if (source === "none") return { source, set };
  for (const raw of lines) {
    const l = raw.trim();
    if (!l || l.startsWith("#")) continue;
    const m = /^([A-Za-z0-9]+)(?:\s*=\s*|\s+)"?([^"]*)"?$/.exec(l);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === "match") break;
    if (!(k in set)) set[k] = m[2].trim().toLowerCase().replace("without-password", "prohibit-password");
  }
  return { source, set: source === "file" ? { ...SSHD_DEFAULTS, ...set } : set };
}

const LOOPBACK = /^(127\.|\[?::1\]?$|localhost)/;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[?f[cd]|\[?fe80)/i;

/** Чи доступний порт ззовні: усі інтерфейси або публічна адреса. Петля й приватна мережа — ні. */
export function isPublicAddr(addr) {
  const a = String(addr).replace(/%[^\]:]*/, "").trim();
  if (a === "" || a === "*" || a === "0.0.0.0" || a === "::" || a === "[::]") return true;
  return !LOOPBACK.test(a) && !PRIVATE.test(a);
}

function ports(lines) {
  if (!lines || lines[0]?.trim() === "NONE") return null;
  const out = [];
  const seen = new Set();
  for (const line of lines) {
    const [proto = "", full = "", process = ""] = line.trim().split(/\s+/);
    const m = /^(.*)[:.](\d+)$/.exec(full);
    if (!m) continue;
    push(out, seen, proto.toLowerCase().replace(/[46]+$/, ""), m[1], +m[2], process);
  }
  return out.length ? out.sort((a, b) => a.port - b.port) : null;
}

function push(out, seen, proto, addr, port, process) {
  if (!port) return;
  const pub = isPublicAddr(addr);
  const key = `${proto}:${port}:${pub}`;
  if (seen.has(key)) return;
  seen.add(key);
  out.push({ proto, port, addr: `${addr}:${port}`, public: pub, process: String(process || "").slice(0, 64) });
}

/** `mode:user:group:path …|` → [{ mode, user, group, path }]; немає рядка або жодного файлу — null (невідомо). */
export function filePerms(v) {
  if (v === undefined) return null;
  const out = [];
  for (const t of String(v).replace(/\|$/, "").trim().split(/\s+/)) {
    const m = /^([0-7]{3,4}):([^:]+):([^:]+):(\/\S+)$/.exec(t);
    if (m) out.push({ mode: parseInt(m[1], 8), user: m[2], group: m[3], path: m[4] });
  }
  return out.length ? out : null;
}

/** `/tmp:rw,nosuid /dev/shm:rw|` → [{ path, opts }]; якщо каталог змонтовано двічі, діє останнє. */
export function tmpMounts(v) {
  if (v === undefined) return null;
  const last = new Map();
  for (const t of v.replace(/\|$/, "").trim().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(":");
    if (i > 0) last.set(t.slice(0, i), t.slice(i + 1).split(","));
  }
  return [...last].map(([path, opts]) => ({ path, opts }));
}

function unixFacts(text, os) {
  const s = sections(text);
  if (!s.END) throw new Error("Хост повернув неповний вивід");
  const kv = {};
  for (const l of s.KV || []) {
    const i = l.indexOf(" ");
    if (i > 0 && l.slice(i + 1).trim() !== "") kv[l.slice(0, i)] = l.slice(i + 1).trim();
  }
  const src = (s.SSHD?.[0] || "SOURCE none").replace(/^SOURCE /, "").trim();
  const [fwTool, fwState] = (kv.FW || "").split(" ");
  const [updTool, updAll, updSec] = (kv.UPD || "").split(" ");
  const [macTool, macState] = (kv.MAC || "").split(" ");
  const sysctl = Object.fromEntries((kv.SYSCTL || "").split(" ").map((x) => x.split("=")).filter((x) => x[1] !== undefined && x[1] !== ""));
  const auto = (kv.AUTOUPDRAW || "").split(" ");
  return {
    os,
    family: "unix",
    pretty: kv.PRETTY || "",
    admin: kv.ADMIN === "yes",
    firewall: kv.FW ? { tool: fwTool, active: fwState === "active" } : null,
    fwDefault: kv.FWDEF || null,
    updates: kv.UPD ? { tool: updTool, all: int(updAll) ?? 0, sec: int(updSec), ageDays: int(kv.UPDAGE) } : null,
    reboot: yes(kv.REBOOT, "yes", "no"),
    uid0: names(kv.UID0),
    emptyPass: names(kv.EMPTYPASS),
    passMax: int(kv.PASSMAX),
    suid: int(kv.SUID),
    ww: int(kv.WW),
    wwEtc: int(kv.WWETC),
    filePerms: filePerms(kv.FPERM),
    schedPerms: filePerms(kv.SCHEDP),
    pamQuality: yes(kv.PAMQ, "yes", "no"),
    tmpMounts: tmpMounts(kv.MNT),
    banner: yes(kv.BANNER, "active", "inactive"),
    auditd: yes(kv.AUDITD, "active", "inactive"),
    timeSync: kv.NTP === "yes" ? true : kv.TIMESVC === "active" ? true : kv.NTP === "no" || kv.TIMESVC === "inactive" ? false : null,
    autoUpdates: kv.AUTOUPDRAW ? auto[0] === "1" && auto[1] !== "0" : yes(kv.AUTOUPD, "yes", "no"),
    mac: kv.MAC ? { tool: macTool, on: /^(Enforcing|Y)$/.test(macState || "") } : null,
    sysctl: kv.SYSCTL ? sysctl : null,
    pubDb: names(kv.PUBDB),
    pkgVuln: int(kv.PKGVULN),
    diskEnc: yes(kv.DISKENC, "on", "off"),
    sip: yes(kv.SIP, "on", "off"),
    gatekeeper: yes(kv.GATEKEEPER, "on", "off"),
    guest: kv.GUEST === undefined ? null : kv.GUEST === "1",
    sshd: parseSshd((s.SSHD || []).slice(1), src),
    ports: ports(s.PORTS), // порожньо — «невідомо»: на хості, куди ми зайшли по SSH, хоч один порт слухає завжди
    sessions: (s.WHO || []).slice(0, 50).map((l) => {
      const p = l.trim().split(/\s+/);
      const from = /\(([^)]+)\)\s*$/.exec(l);
      return { user: p[0] || "", tty: p[1] || "", from: from ? from[1] : "" };
    }),
    lastLogins: (s.LAST || []).filter((l) => !/^(wtmp|reboot|shutdown|utx)/.test(l.trim())).slice(0, 8).map((l) => l.trim()),
  };
}

const def = (v) => (v === undefined ? null : v);

function windowsFacts(d) {
  const out = [];
  const seen = new Set();
  for (const p of arr(d.ports)) push(out, seen, p.proto, p.addr, p.port, p.process);
  const fw = arr(d.fw);
  return {
    os: "windows",
    family: "windows",
    pretty: String(d.pretty || "Windows").replace(/^\S+ (?=Windows)/, ""),
    server: !!d.server,
    admin: !!d.admin,
    firewall: fw.length ? { tool: "Windows Firewall", active: fw.every((p) => p.on), off: fw.filter((p) => !p.on).map((p) => p.name) } : null,
    fwInboundAllow: fw.length ? fw.filter((p) => p.inbound === "Allow").map((p) => p.name) : null,
    av: d.av ?? null,
    otherAv: arr(d.otherAv),
    // 1 — увімкнено, 3 — шифрується, 5 — призупинено, 6 — заблоковано; 2, 4 — вимкнено або розшифровується; 0 — не підтримується
    diskEnc: d.bitlocker === undefined ? null : [1, 3, 6].includes(d.bitlocker) ? true : [0, 2, 4, 5].includes(d.bitlocker) ? false : null,
    rdp: def(d.rdpDenied) === null ? null : { on: d.rdpDenied === 0, nla: d.rdpNla === undefined || d.rdpNla === null ? null : d.rdpNla === 1 },
    smb1: def(d.smb1),
    uac: def(d.uac) === null ? null : d.uac !== 0,
    autologon: !!d.autologon,
    autologonPlain: !!d.autologonPlain,
    guest: def(d.guest),
    builtinAdmin: def(d.builtinAdmin),
    noPassword: d.noPassword === undefined ? null : arr(d.noPassword),
    admins: d.admins === undefined ? null : arr(d.admins),
    minPass: def(d.minPass),
    lockout: def(d.lockout),
    scriptBlockLogging: d.sbl === 1,
    psv2: !!d.psv2,
    llmnr: d.llmnr !== 0,
    lsaPpl: d.lsaPpl === 1 || d.lsaPpl === 2,
    reboot: def(d.reboot),
    updates: def(d.updAll) === null ? null : { tool: "Windows Update", all: d.updAll, sec: def(d.updSec), ageDays: def(d.updSearchDays) },
    lastPatchDays: def(d.updInstalledDays),
    autoUpdates: d.updOff === undefined ? null : !d.updOff,
    timeSync: def(d.timeOk),
    sshd: parseSshd(String(d.sshd || "").split("\n"), d.sshdSource || "none"),
    ports: out.length === 0 ? null : out.sort((a, b) => a.port - b.port),
    sessions: arr(d.sessions).slice(0, 50),
    lastLogins: [],
    suid: null,
  };
}

/** Збирає факти з хоста. Недоступний хост чи неповний вивід — помилка, а не порожній «чистий» результат. */
export async function collectFacts(conn) {
  const os = await osOf(conn);
  if (os === "windows") return windowsFacts(await runPsJson(conn, WINDOWS_FACTS, { timeout: 120000 }));
  const { stdout } = await conn.exec(os === "darwin" || isBsd(os) ? BSD_FACTS : LINUX_FACTS, { timeout: 120000 });
  return unixFacts(stdout, os);
}
export const _test = { unixFacts, windowsFacts };
