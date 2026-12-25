// Збирач метрик: один exec на цикл. Linux, macOS, BSD — sh; Windows — PowerShell (див. platform.js).
// CPU рахується всередині сесії через ДВА зчитування лічильників з паузою —
// це дає реальне миттєве навантаження окремо для кожного хоста (не залежить від інтервалу опитування).
import { osOf, runPsJson, arr, isBsd } from "./platform.js";

const DOCKER = String.raw`
echo "@@DOCKERV@@"
docker version --format '{{.Server.Version}}' 2>/dev/null || echo "-"
echo "@@PS@@"
docker ps -a --no-trunc --format '{{json .}}' 2>/dev/null
echo "@@STATS@@"
docker stats --no-stream --format '{{json .}}' 2>/dev/null
echo "@@NET@@"
docker network ls --format '{{json .}}' 2>/dev/null
echo "@@VOL@@"
docker volume ls --format '{{json .}}' 2>/dev/null
echo "@@END@@"`;

// Лише /proc і df: працює на будь-якому Linux, зокрема на Alpine (busybox), де немає ss, free і nproc з coreutils.
// DISKS: df без мережевих ФС (завислий NFS не зупиняє збір).
export const LINUX_SCRIPT = String.raw`LC_ALL=C; export LC_ALL
CPU1=$(head -n 1 /proc/stat)
sleep 0.3 2>/dev/null || sleep 1
CPU2=$(head -n 1 /proc/stat)
echo "CPU1 $CPU1"
echo "CPU2 $CPU2"
awk '/^(MemTotal|MemFree|MemAvailable|Buffers|Cached|SwapTotal|SwapFree):/{sub(":","",$1); print "MI_" $1 " " $2}' /proc/meminfo
echo "UPTIME $(cut -d. -f1 /proc/uptime)"
echo "LOAD $(cut -d' ' -f1-3 /proc/loadavg)"
echo "KERNEL $(uname -r)"
echo "CORES $(grep -c '^processor' /proc/cpuinfo)"
echo "NPROC $(nproc 2>/dev/null)"
echo "HOSTNAME $(hostname 2>/dev/null || cat /proc/sys/kernel/hostname)"
echo "NETIO $(awk 'NR>2 {sub(/^ +/,""); split($0,a,":"); split(a[2],f," "); if (a[1] !~ /^(lo|veth|docker|br-|virbr|cni|flannel|cali|tun|tap|wg|ifb|dummy|bond[0-9]+\.|vnet)/) {rx+=f[1]; tx+=f[9]}} END{printf "%.0f %.0f", rx, tx}' /proc/net/dev)"
echo "CONN $(cat /proc/net/tcp /proc/net/tcp6 2>/dev/null | awk '$4=="01"{n++} END{print n+0}')"
echo "PRETTY $( ([ -r /etc/os-release ] && . /etc/os-release; echo "${"$"}{PRETTY_NAME:-$(uname -sr)}") )"
echo "INODES $( (df -iP / 2>/dev/null || df -i / 2>/dev/null) | awk 'NR>1{print $2, $3}' | tail -n 1)"
echo "@@DISKS@@"
(df -kPl 2>/dev/null || df -kP 2>/dev/null) | awk 'NR>1'
${DOCKER}`;

// macOS і BSD. Рядки KV ті самі, що й у Linux, де це можливо; решту розбирає JS.
export const BSD_SCRIPT = String.raw`LC_ALL=C; export LC_ALL
PATH="$PATH:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin"; export PATH
U=$(uname -s)
if [ "$U" = Darwin ]; then
  echo "CPUIDLE $(top -l 2 -n 0 -s 1 2>/dev/null | awk '/CPU usage/{v=$0} END{n=split(v,a,","); for(i=1;i<=n;i++) if (a[i] ~ /idle/) {gsub(/[^0-9.]/,"",a[i]); print a[i]}}')"
  echo "MEMBYTES $(sysctl -n hw.memsize)"
  vm_stat | awk '/page size of/{print "PAGESIZE " $8} /^Pages free/{print "PFREE " $3+0} /^Pages inactive/{print "PINACT " $3+0} /^Pages speculative/{print "PSPEC " $3+0} /^Pages purgeable/{print "PPURGE " $3+0}'
  echo "PRETTY macOS $(sw_vers -productVersion 2>/dev/null)"
  echo "SWAPLINE $(sysctl -n vm.swapusage 2>/dev/null)"
else
  echo "CPT1 $(sysctl -n kern.cp_time | tr ',' ' ')"
  sleep 1
  echo "CPT2 $(sysctl -n kern.cp_time | tr ',' ' ')"
  if [ "$U" = NetBSD ]; then MK=hw.physmem64; else MK=hw.physmem; fi
  echo "MEMBYTES $(sysctl -n $MK)"
  if [ "$U" = FreeBSD ]; then
    echo "PAGESIZE $(sysctl -n hw.pagesize)"
    echo "PFREE $(sysctl -n vm.stats.vm.v_free_count)"
    echo "PINACT $(sysctl -n vm.stats.vm.v_inactive_count)"
    echo "PSPEC $(sysctl -n vm.stats.vm.v_laundry_count 2>/dev/null || echo 0)"
    echo "ARCBYTES $(sysctl -n kstat.zfs.misc.arcstats.size 2>/dev/null || echo 0)"
  else
    vmstat -s | awk '/bytes per page/{print "PAGESIZE " $1} /pages free/{print "PFREE " $1} /pages inactive/{print "PINACT " $1}'
  fi
  echo "PRETTY $(uname -sr)"
fi
echo "BOOT $(sysctl -n kern.boottime | sed -E 's/^[^0-9]*([0-9]+).*/\1/')"
echo "NOWSEC $(date +%s)"
echo "LOAD $(sysctl -n vm.loadavg | tr -d '{},')"
echo "KERNEL $(uname -r)"
echo "CORES $(sysctl -n hw.ncpu)"
echo "HOSTNAME $(hostname)"
echo "CONN $(netstat -an -p tcp 2>/dev/null | grep -c ESTABLISHED)"
echo "@@IFACES@@"
netstat -ibn 2>/dev/null
echo "@@DISKS@@"
df -kPl 2>/dev/null | awk 'NR>1'
${DOCKER}`;

// Windows: без лічильників продуктивності (Win32_Perf*): на частині машин ці класи WMI пошкоджені або зникли («Invalid class»).
// CPU — за часом процесу System Idle (PID 0), який ядро рахує завжди. Get-NetAdapter не вживаємо: ~3 с на виклик проти ~0,1 с у .NET.
export const WINDOWS_SCRIPT = String.raw`
function Idle { (Get-CimInstance Win32_Process -Filter 'ProcessId=0' -Property KernelModeTime).KernelModeTime }
$cores=[Environment]::ProcessorCount
$w=[Diagnostics.Stopwatch]::StartNew(); $a=Idle; $t0=$w.ElapsedTicks; Start-Sleep -Milliseconds 700; $b=Idle; $t1=$w.ElapsedTicks
$cpu=$null
if($a -ne $null -and $b -ne $null){ $dt=($t1-$t0)/[Diagnostics.Stopwatch]::Frequency*1e7*$cores; if($dt -gt 0){ $cpu=100*(1-([double]$b-[double]$a)/$dt) } }
if($cpu -eq $null){ $cpu=(Get-CimInstance Win32_Processor|Measure-Object LoadPercentage -Average).Average }
$os=Get-CimInstance Win32_OperatingSystem
$pf=@(Get-CimInstance Win32_PageFileUsage|Measure-Object AllocatedBaseSize,CurrentUsage -Sum)
# Звичайному користувачеві через SSH Windows не дає WMI: беремо те саме з .NET і реєстру. Навантаження процесора так не дізнатись, тож воно «невідомо»
if(-not $os){
  Add-Type -AssemblyName Microsoft.VisualBasic; $vb=New-Object Microsoft.VisualBasic.Devices.ComputerInfo
  $cv=Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'; $name=[string]$cv.ProductName; if([int]$cv.CurrentBuildNumber -ge 22000 -and $cv.InstallationType -eq 'Client'){$name=$name -replace 'Windows 10','Windows 11'}
  $os=@{TotalVisibleMemorySize=[int64]($vb.TotalPhysicalMemory/1024);FreePhysicalMemory=[int64]($vb.AvailablePhysicalMemory/1024);Caption=$name;Version='10.0.'+$cv.CurrentBuildNumber;LastBootUpTime=(Get-Date).AddSeconds(-[Diagnostics.Stopwatch]::GetTimestamp()/[Diagnostics.Stopwatch]::Frequency)}
  $disks=@([IO.DriveInfo]::GetDrives()|Where-Object {$_.DriveType -eq 'Fixed' -and $_.IsReady -and $_.TotalSize}|ForEach-Object {[ordered]@{mount=$_.Name.TrimEnd('\');fs=$_.DriveFormat;totalKb=[int64]($_.TotalSize/1024);freeKb=[int64]($_.TotalFreeSpace/1024)}})
} else { $disks=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3'|Where-Object {$_.Size}|ForEach-Object {[ordered]@{mount=$_.DeviceID;fs=$_.FileSystem;totalKb=[int64]($_.Size/1024);freeKb=[int64]($_.FreeSpace/1024)}}) }
$rx=[int64]0;$tx=[int64]0
foreach($n in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()){
  if($n.OperationalStatus -ne 'Up' -or $n.NetworkInterfaceType -in 'Loopback','Tunnel'){continue}
  if($n.Name -like 'vEthernet*' -or $n.Description -match 'VirtualBox Host-Only|VMware Virtual Ethernet Adapter for|TAP-|Wintun|WireGuard|Bluetooth|WAN Miniport'){continue}
  $s=$n.GetIPStatistics();$rx+=$s.BytesReceived;$tx+=$s.BytesSent }
$est=@([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpConnections()|Where-Object {$_.State -eq 'Established' -and -not [Net.IPAddress]::IsLoopback($_.RemoteEndPoint.Address)}).Count
$d=[ordered]@{v='-';ps='';stats='';net='';vol=''}
if(Get-Command docker){
  $v=(docker version --format '{{.Server.Version}}' 2>$null|Out-String).Trim()
  if($v){ $d.v=$v; $d.ps=(docker ps -a --no-trunc --format '{{json .}}' 2>$null|Out-String); $d.stats=(docker stats --no-stream --format '{{json .}}' 2>$null|Out-String); $d.net=(docker network ls --format '{{json .}}' 2>$null|Out-String); $d.vol=(docker volume ls --format '{{json .}}' 2>$null|Out-String) }
}
[ordered]@{cpu=$cpu;memTotalKb=[int64]$os.TotalVisibleMemorySize;memFreeKb=[int64]$os.FreePhysicalMemory;swapTotalMb=$(if($pf.Count){[int64]$pf[0].Sum}else{0});swapUsedMb=$(if($pf.Count){[int64]$pf[1].Sum}else{0});disks=$disks;system=$env:SystemDrive;uptimeSec=[int64]((Get-Date)-$os.LastBootUpTime).TotalSeconds;kernel=$os.Version;pretty=$os.Caption;cores=$cores;hostname=$env:COMPUTERNAME;rx=$rx;tx=$tx;conn=$est;docker=$d}|ConvertTo-Json -Depth 4 -Compress
`;

// Розбиває на пари ключ→значення (до першого @@…@@) та секції докера.
function parseOutput(text) {
  const kv = {};
  const sections = {};
  let current = null;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    const marker = line.trim().match(/^@@([A-Z]+)@@$/);
    if (marker) {
      current = marker[1];
      sections[current] = [];
      continue;
    }
    if (current === null) {
      const sp = line.indexOf(" ");
      if (sp > 0) kv[line.slice(0, sp)] = line.slice(sp + 1).trim();
      else if (line.trim()) kv[line.trim()] = "";
    } else if (line.trim() !== "") {
      sections[current].push(line.trim());
    }
  }
  return { kv, sections };
}

function parseJsonLines(lines = []) {
  const out = [];
  for (const l of lines) {
    try {
      out.push(JSON.parse(l));
    } catch {
      /* пропускаємо биті рядки */
    }
  }
  return out;
}

// "cpu 123 0 456 789 ..." → { idle, total }
function parseCpuLine(line) {
  const m = String(line).trim().match(/^cpu\s+(.+)$/);
  if (!m) return null;
  const parts = m[1].trim().split(/\s+/).map(Number);
  if (parts.length < 4 || parts.some(Number.isNaN)) return null;
  const idle = (parts[3] || 0) + (parts[4] || 0); // idle + iowait
  // Лише перші 8 полів: guest і guest_nice вже враховані в user і nice, їх додавання занижувало частку на KVM-хостах
  const total = parts.slice(0, 8).reduce((a, b) => a + b, 0);
  return { idle, total };
}

function cpuPercent(l1, l2) {
  const a = parseCpuLine(l1);
  const b = parseCpuLine(l2);
  if (!a || !b) return null;
  const dTotal = b.total - a.total;
  const dIdle = b.idle - a.idle;
  if (dTotal <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100)));
}

// "128MiB / 1.944GiB" → { used: MB, limit: MB }
function parseMemUsage(s) {
  const toMb = (v) => {
    const m = String(v).trim().match(/^([\d.]+)\s*([A-Za-z]+)$/);
    if (!m) return 0;
    const n = parseFloat(m[1]);
    const u = m[2].toLowerCase();
    if (u.startsWith("b")) return n / 1024 / 1024;
    if (u.startsWith("k")) return n / 1024;
    if (u.startsWith("m")) return n;
    if (u.startsWith("g")) return n * 1024;
    if (u.startsWith("t")) return n * 1024 * 1024;
    return n;
  };
  const [used, limit] = String(s).split("/");
  return { used: Math.round(toMb(used || "0")), limit: Math.round(toMb(limit || "0")) };
}

function normState(s) {
  const v = String(s || "").toLowerCase();
  if (["running", "restarting", "paused", "exited", "created", "dead"].includes(v)) return v;
  return "exited";
}

function nums(s) {
  return String(s || "")
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter((n) => !Number.isNaN(n));
}

const clampPct = (v) => Math.max(0, Math.min(100, Math.round(v)));

/**
 * Один диск. Відсоток як у `df`: used / (used + avail). Від загального розміру він був би занижений, бо ext4 тримає ~5 % для root,
 * і диск, на який звичайні процеси вже не можуть писати, виглядав би заповненим на 95 %.
 */
function disk(mount, fs, totalKb, usedKb, availKb) {
  if (!(totalKb > 0)) return null;
  const denom = usedKb + availKb;
  return { mount, fs: fs || "", totalKb, usedKb, pct: denom > 0 ? Math.min(100, Math.ceil((usedKb / denom) * 100)) : 0 };
}

const PSEUDO_FS = /^(drivers|rootfs|tmpfs|devtmpfs|udev|overlay|shm|none|cgroup\S*|efivarfs|squashfs|map|devfs|procfs|fdescfs|linprocfs|run|\/dev\/loop\d+)$/;
const PSEUDO_MOUNT = /^\/(proc|sys|dev|run|snap|var\/lib\/(docker|containers|kubelet)|boot\/efi|System\/Volumes\/(VM|Preboot|Update|xarts|iSCPreboot|Hardware))(\/|$)/;

/** Рядки `df -kP` → диски без псевдо-ФС, кожен пристрій один раз. Точка монтування може містити пробіли. */
export function parseDf(lines = [], os = "linux") {
  const out = [];
  const seen = new Set();
  for (const l of lines) {
    const m = /^(.+?)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(?:\d+%|-)\s+(.+)$/.exec(l.trim());
    if (!m) continue;
    const [, dev, total, used, avail, mount] = m;
    if (mount !== "/" && (PSEUDO_FS.test(dev) || PSEUDO_MOUNT.test(mount))) continue;
    // APFS: «/» — запечатаний системний том, а простір спільний для контейнера. Зайняте = усе, що не вільне.
    const usedKb = os === "darwin" ? +total - +avail : +used;
    const key = os === "darwin" ? `${dev.replace(/s\d+(s\d+)?$/, "")}:${total}` : dev;
    if (mount !== "/" && seen.has(key)) continue;
    seen.add(key);
    const d = disk(mount, dev, +total, usedKb, Math.max(0, +avail));
    if (d) out.push(d);
  }
  return out.slice(0, 64);
}

function linuxFacts(kv, sections) {
  const mi = (k) => parseInt(kv[`MI_${k}`], 10) || 0;
  const totalKb = mi("MemTotal");
  // MemAvailable з'явився в ядрі 3.14; на старіших рахуємо приблизно
  const availKb = kv.MI_MemAvailable !== undefined ? mi("MemAvailable") : mi("MemFree") + mi("Buffers") + mi("Cached");
  const disks = parseDf(sections.DISKS);
  const ino = nums(kv.INODES);
  return {
    os: "linux",
    pretty: kv.PRETTY || "",
    cpu: cpuPercent(kv.CPU1, kv.CPU2),
    memTotalMb: Math.round(totalKb / 1024),
    memUsedMb: Math.round((totalKb - availKb) / 1024),
    swapTotalMb: Math.round(mi("SwapTotal") / 1024),
    swapUsedMb: Math.round((mi("SwapTotal") - mi("SwapFree")) / 1024),
    disks,
    root: disks.find((d) => d.mount === "/") ?? disks[0] ?? null,
    inodePct: ino[0] > 0 ? Math.round((ino[1] / ino[0]) * 100) : null,
    uptimeSec: parseInt(kv.UPTIME, 10) || 0,
    load1: nums(kv.LOAD)[0] || 0,
    kernel: kv.KERNEL || "-",
    cores: parseInt(kv.NPROC, 10) || parseInt(kv.CORES, 10) || 1,
    hostname: kv.HOSTNAME || "",
    net: nums(kv.NETIO),
    connections: parseInt(kv.CONN, 10) || 0,
  };
}

// kern.cp_time: FreeBSD/NetBSD — user nice sys intr idle; OpenBSD — user nice sys [spin] intr idle. Простій завжди останній.
function cpTimePercent(a, b) {
  const x = nums(a);
  const y = nums(b);
  if (x.length < 5 || x.length !== y.length) return null;
  const total = y.reduce((s, v, i) => s + v - x[i], 0);
  return total > 0 ? clampPct((1 - (y[y.length - 1] - x[x.length - 1]) / total) * 100) : null;
}

const VIRTUAL_IF = /^(lo|utun|tun|tap|wg|bridge|awdl|llw|gif|stf|anpi|ap|vlan|pflog|enc|pfsync|epair|vnet)\d*/;

/** Сума байтів фізичних інтерфейсів із `netstat -ibn` (рядки <Link#…>; на OpenBSD лише дві останні колонки). */
function bsdNet(lines = [], os) {
  let rx = 0;
  let tx = 0;
  const seen = new Set();
  for (const l of lines) {
    const p = l.trim().split(/\s+/);
    if (p.length < 5 || !/<Link/.test(l)) continue;
    const name = p[0].replace(/\*$/, "");
    if (VIRTUAL_IF.test(name) || seen.has(name)) continue;
    seen.add(name);
    const [r, t] = os === "openbsd" ? [p[p.length - 2], p[p.length - 1]] : [p[p.length - 5], p[p.length - 2]];
    rx += Number(r) || 0;
    tx += Number(t) || 0;
  }
  return [rx, tx];
}

function bsdFacts(kv, sections, os) {
  const n = (k) => parseFloat(kv[k]) || 0;
  const total = n("MEMBYTES");
  const avail = (n("PFREE") + n("PINACT") + n("PSPEC") + n("PPURGE")) * (n("PAGESIZE") || 4096) + n("ARCBYTES");
  const disks = parseDf(sections.DISKS, os);
  const swap = /total = ([\d.]+)M\s+used = ([\d.]+)M/.exec(kv.SWAPLINE || "");
  const idle = parseFloat(kv.CPUIDLE);
  return {
    os,
    pretty: kv.PRETTY || "",
    cpu: os === "darwin" ? (Number.isFinite(idle) ? clampPct(100 - idle) : null) : cpTimePercent(kv.CPT1, kv.CPT2),
    memTotalMb: Math.round(total / 1048576),
    memUsedMb: Math.max(0, Math.round((total - avail) / 1048576)),
    swapTotalMb: swap ? Math.round(+swap[1]) : 0,
    swapUsedMb: swap ? Math.round(+swap[2]) : 0,
    disks,
    root: disks.find((d) => d.mount === "/") ?? disks[0] ?? null,
    uptimeSec: Math.max(0, n("NOWSEC") - n("BOOT")),
    load1: nums(kv.LOAD)[0] || 0,
    kernel: kv.KERNEL || "-",
    cores: parseInt(kv.CORES, 10) || 1,
    hostname: kv.HOSTNAME || "",
    net: bsdNet(sections.IFACES, os),
    connections: parseInt(kv.CONN, 10) || 0,
  };
}

/** Кожне опитування Windows запускає powershell.exe (~1 с CPU), тож частіше ніж раз на 15 с моніторинг сам навантажував би сервер. */
export const pollSeconds = (interval, os) => Math.max(os === "windows" ? 15 : 2, interval || 5);

export class Poller {
  constructor(conn, cfg, onUpdate) {
    this.conn = conn;
    this.cfg = cfg;
    this.onUpdate = onUpdate;
    this.timer = null;
    this.stopped = false;
    this.running = false;
    this.state = {
      id: cfg.id,
      os: null,
      status: "connecting",
      error: "",
      metrics: null,
      containers: [],
      networks: [],
      volumes: [],
      dockerVersion: "-",
      updatedAt: 0,
    };
  }

  updateConfig(cfg) {
    this.cfg = cfg;
  }

  start() {
    this.stopped = false;
    this.loop();
  }

  loop() {
    if (this.stopped) return;
    this.tick().finally(() => {
      if (this.stopped) return;
      this.timer = setTimeout(() => this.loop(), pollSeconds(this.cfg.interval, this.state.os) * 1000);
    });
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const os = await osOf(this.conn);
      this.state.os = os;
      if (os === "windows") this.parseWindows(await runPsJson(this.conn, WINDOWS_SCRIPT, { timeout: 45000 }));
      else {
        const { stdout } = await this.conn.exec(os === "linux" ? LINUX_SCRIPT : BSD_SCRIPT, { timeout: 30000 });
        this.parse(stdout, os);
      }
      this.state.status = "online";
      this.state.error = "";
    } catch (e) {
      this.state.status = this.conn.ready ? "error" : "offline";
      this.state.error = e?.message || String(e);
    } finally {
      this.state.updatedAt = Date.now();
      this.running = false;
      // зупинений опитувач уже замінено: його помилка не має затирати стан нового зʼєднання
      if (!this.stopped) this.onUpdate(this.cfg.id, this.state);
    }
  }

  parse(text, os = "linux") {
    const { kv, sections } = parseOutput(text);
    this.apply(isBsd(os) || os === "darwin" ? bsdFacts(kv, sections, os) : linuxFacts(kv, sections));
    this.applyDocker({ version: (sections.DOCKERV || ["-"])[0], ps: sections.PS, stats: sections.STATS, net: sections.NET, vol: sections.VOL });
  }

  parseWindows(d) {
    const disks = arr(d.disks).map((x) => disk(x.mount, x.fs, x.totalKb, x.totalKb - x.freeKb, x.freeKb)).filter(Boolean);
    this.apply({
      os: "windows",
      pretty: String(d.pretty || "Windows").replace(/^\S+ (?=Windows)/, ""),
      cpu: Number.isFinite(d.cpu) ? clampPct(d.cpu) : null,
      memTotalMb: Math.round((d.memTotalKb || 0) / 1024),
      memUsedMb: Math.round(((d.memTotalKb || 0) - (d.memFreeKb || 0)) / 1024),
      swapTotalMb: d.swapTotalMb || 0,
      swapUsedMb: d.swapUsedMb || 0,
      disks,
      root: disks.find((x) => x.mount === d.system) ?? disks[0] ?? null,
      uptimeSec: d.uptimeSec || 0,
      load1: null, // у Windows немає середнього навантаження Unix: не підміняємо його іншою величиною
      kernel: d.kernel || "-",
      cores: d.cores || 1,
      hostname: d.hostname || "",
      net: [d.rx || 0, d.tx || 0],
      connections: d.conn || 0,
    });
    const ln = (v) => String(v || "").split(/\r?\n/).filter((l) => l.trim());
    const k = d.docker || {};
    this.applyDocker({ version: k.v, ps: ln(k.ps), stats: ln(k.stats), net: ln(k.net), vol: ln(k.vol) });
  }

  /** Записує метрики; мережа — дельти байтів між опитуваннями. Невідоме значення — null, а не 0. */
  apply(f) {
    const now = Date.now();
    const prev = this.state.metrics;
    let netRxBps = prev?.netRxBps ?? 0;
    let netTxBps = prev?.netTxBps ?? 0;
    const net = f.net ?? [];
    if (net.length >= 2 && this.prevNet) {
      const dt = (now - this.prevNet.at) / 1000;
      if (dt > 0) {
        netRxBps = Math.max(0, Math.round((net[0] - this.prevNet.rx) / dt));
        netTxBps = Math.max(0, Math.round((net[1] - this.prevNet.tx) / dt));
      }
    }
    if (net.length >= 2) this.prevNet = { rx: net[0], tx: net[1], at: now };
    const root = f.root;
    this.state.os = f.os;
    this.state.metrics = {
      cpu: f.cpu ?? null,
      memTotalMb: f.memTotalMb,
      memUsedMb: f.memUsedMb,
      memPct: f.memTotalMb ? Math.round((f.memUsedMb / f.memTotalMb) * 100) : 0,
      swapTotalMb: f.swapTotalMb || 0,
      swapUsedMb: f.swapUsedMb || 0,
      diskTotalKb: root?.totalKb || 0,
      diskUsedKb: root?.usedKb || 0,
      diskPct: root?.pct || 0,
      disks: f.disks,
      inodePct: f.inodePct ?? null,
      uptimeSec: f.uptimeSec,
      load1: f.load1,
      kernel: f.kernel,
      os: f.os,
      osName: f.pretty || "",
      cores: f.cores,
      hostname: f.hostname,
      netRxBps,
      netTxBps,
      netRxTotal: net[0] || 0,
      netTxTotal: net[1] || 0,
      connections: f.connections,
    };
  }

  applyDocker(d) {
    this.state.dockerVersion = d.version || "-";
    const ps = parseJsonLines(d.ps);
    const stats = parseJsonLines(d.stats);
    const statByName = new Map();
    for (const st of stats) statByName.set(st.Name, st);

    this.state.containers = ps.map((c) => {
      const st = statByName.get(c.Names) || null;
      const memU = st ? parseMemUsage(st.MemUsage) : { used: 0, limit: 0 };
      return {
        id: String(c.ID || "").slice(0, 12),
        name: c.Names || "",
        image: c.Image || "",
        state: normState(c.State),
        status: c.Status || "",
        ports: c.Ports || "",
        cpuPct: st ? parseFloat(String(st.CPUPerc).replace("%", "")) || 0 : 0,
        memUsedMb: memU.used,
        memLimitMb: memU.limit,
      };
    });

    this.state.networks = parseJsonLines(d.net).map((n) => ({
      id: n.ID || "",
      name: n.Name || "",
      driver: n.Driver || "",
      scope: n.Scope || "",
    }));

    this.state.volumes = parseJsonLines(d.vol).map((v) => ({
      name: v.Name || "",
      driver: v.Driver || "",
      scope: v.Scope || "",
      mountpoint: v.Mountpoint || "",
    }));
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }
}
