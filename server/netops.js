// NDR та утиліти аналітика: активні зʼєднання, мережеві інструменти (dig/whois/ping/…),
// IP-розвідка (гео + reverse DNS + звірка з базою атак). Усе виконується на віддаленому хості по SSH.
import { geoLookup } from "./geoip.js";
import { osOf, runPsJson, runPsText, arr, psArg, SH_PRELUDE } from "./platform.js";

/* ---------------- Активні зʼєднання ---------------- */

// -p показує процес (без root — лише свої). Без ss (Alpine, старі системи) — netstat.
const LINUX_CONN = String.raw`${SH_PRELUDE}
if command -v ss >/dev/null 2>&1; then $S ss -tunaHp 2>/dev/null
else netstat -tunap 2>/dev/null | awk '/^(tcp|udp)/{st=$6; pr=$7; if ($1 ~ /^udp/ && $6 !~ /^[A-Z]/){st="UNCONN"; pr=$6} if(st=="ESTABLISHED")st="ESTAB"; sub(/^[0-9]+\//,"",pr); print $1, st, 0, 0, $4, $5, "users:((\"" pr "\""}'; fi`;

// Адреси BSD і macOS: 10.0.0.1.443, порт після останньої крапки
const BSD_CONN = String.raw`LC_ALL=C netstat -an 2>/dev/null | awk '/^(tcp|udp)/{st=$6; if($1 ~ /^udp/) st="UNCONN"; if(st=="ESTABLISHED") st="ESTAB"; l=$4; p=$5; sub(/\.[0-9*]+$/,":&",l); sub(/:\./,":",l); sub(/\.[0-9*]+$/,":&",p); sub(/:\./,":",p); print $1, st, 0, 0, l, p}'`;

const WINDOWS_CONN = String.raw`
$pn=@{}; Get-Process|ForEach-Object{$pn[[int]$_.Id]=$_.ProcessName}
function J($a,$p){ if($a -like '*:*'){"[$a]:$p"}else{"${'$'}{a}:$p"} }
[ordered]@{c=@(Get-NetTCPConnection -State Established,Listen|ForEach-Object{[ordered]@{s=[string]$_.State;l=(J $_.LocalAddress $_.LocalPort);p=(J $_.RemoteAddress $_.RemotePort);n=$pn[[int]$_.OwningProcess]}});u=@(Get-NetUDPEndpoint|ForEach-Object{[ordered]@{l=(J $_.LocalAddress $_.LocalPort);n=$pn[[int]$_.OwningProcess]}})}|ConvertTo-Json -Depth 4 -Compress
`;

/** Усі зʼєднання хоста: { proto, state: LISTEN | ESTAB | …, local, peer, process }. */
async function readConnections(conn) {
  const os = await osOf(conn);
  if (os === "windows") {
    const d = await runPsJson(conn, WINDOWS_CONN, { timeout: 60000 });
    return [
      ...arr(d.c).map((x) => ({ proto: "tcp", state: x.s === "Listen" ? "LISTEN" : "ESTAB", local: x.l, peer: x.s === "Listen" ? "*" : x.p, process: x.n || "" })),
      ...arr(d.u).map((x) => ({ proto: "udp", state: "LISTEN", local: x.l, peer: "*", process: x.n || "" })),
    ];
  }
  const { stdout } = await conn.exec(os === "linux" ? LINUX_CONN : BSD_CONN, { timeout: 25000, maxBytes: 16 * 1024 * 1024 });
  const out = [];
  for (const raw of stdout.split("\n")) {
    const p = raw.trim().split(/\s+/);
    if (p.length < 5) continue;
    const proc = /users:\(\("([^"]+)"/.exec(raw);
    out.push({ proto: p[0].replace(/[46]+$/, ""), state: p[1] === "UNCONN" ? "LISTEN" : p[1], local: p[4], peer: p[5] || "", process: proc && proc[1] !== "-" ? proc[1] : "" });
  }
  return out;
}

export async function collectConnections(conn) {
  const all = await readConnections(conn);
  const est = all.filter((c) => c.state === "ESTAB");
  const listen = all.filter((c) => c.state === "LISTEN");
  return { established: est.slice(0, 300), listening: listen.slice(0, 200), estabCount: est.length, listenCount: listen.length, at: Date.now() };
}

/** Адреса без порту й дужок; IPv4, записана як IPv6 (::ffff:1.2.3.4), зводиться до IPv4. */
export function peerIp(peer) {
  const m = /^(.*):[^:]*$/.exec(peer);
  return (m ? m[1] : peer).replace(/^\[|\]$/g, "").replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.)/i, "");
}

/** Віддалені адреси з кількістю встановлених зʼєднань. */
export async function collectPeers(conn) {
  const count = new Map();
  for (const c of await readConnections(conn)) {
    if (c.state !== "ESTAB") continue;
    const ip = peerIp(c.peer);
    if (!ip || ip === "*" || ip.startsWith("127.") || ip === "::1") continue;
    count.set(ip, (count.get(ip) || 0) + 1);
  }
  return [...count].map(([ip, n]) => ({ ip, count: n, geo: null })).sort((a, b) => b.count - a.count).slice(0, 20);
}

/** Порти TCP, які слухає хост (для пошуку баз даних). */
export async function listeningPorts(conn) {
  return [...new Set((await readConnections(conn)).filter((c) => c.state === "LISTEN" && c.proto === "tcp").map((c) => parseInt(/:(\d+)$/.exec(c.local)?.[1], 10)).filter(Boolean))];
}

/* ---------------- Мережеві інструменти ---------------- */

const TARGET_RE = /^[a-zA-Z0-9.\-_:]{1,255}$/;

const TOOLS = {
  dig: (t) => `dig +noall +answer +stats ${shq(t)} A 2>/dev/null || nslookup ${shq(t)} 2>/dev/null`,
  reverse: (t) => `dig +short -x ${shq(t)} 2>/dev/null || nslookup ${shq(t)} 2>/dev/null`,
  whois: (t) => `whois ${shq(t)} 2>/dev/null | grep -viE '^(%|#|>>>|NOTICE|TERMS)' | grep -vE '^\\s*$' | head -50`,
  ping: (t) => `ping -c 4 ${shq(t)} 2>&1`,
  traceroute: (t) => `PATH=$PATH:/usr/sbin; traceroute -m 15 -w 2 -q 1 ${shq(t)} 2>&1 || tracepath -m 15 ${shq(t)} 2>&1`,
  http: (t) => `curl -sS -o /dev/null -w 'HTTP %{http_code} · ${'$'}{time_total}s · ${'$'}{remote_ip}' --max-time 8 ${shq(t)} 2>&1`,
};

function shq(s) {
  return `'${String(s).replace(/'/g, "")}'`;
}

// Явний allowlist: лише ці імена; кожен виклик — статичний, без доступу до властивостей за рядком користувача
const KNOWN_TOOLS = ["dig", "reverse", "whois", "ping", "traceroute", "http"];

function toolCommand(tool, t) {
  switch (tool) {
    case "dig": return TOOLS.dig(t);
    case "reverse": return TOOLS.reverse(t);
    case "whois": return TOOLS.whois(t);
    case "ping": return TOOLS.ping(t);
    case "traceroute": return TOOLS.traceroute(t);
    case "http": return TOOLS.http(t);
    default: throw new Error("Невідомий інструмент");
  }
}

/** Ті самі інструменти засобами Windows. Ціль уже перевірена TARGET_RE і передається як base64-літерал. */
function windowsTool(tool, t, port) {
  const T = psArg(t);
  switch (tool) {
    case "dig": return `Resolve-DnsName -Name ${T} -Type A|Format-Table Name,Type,TTL,IPAddress,NameHost -AutoSize`;
    case "reverse": return `Resolve-DnsName -Name ${T} -Type PTR|Format-Table Name,TTL,NameHost -AutoSize`;
    case "ping": return `ping.exe -n 4 ${T}`;
    case "traceroute": return `tracert.exe -d -h 15 -w 2000 ${T}`;
    case "http": return `curl.exe -sS -o NUL -w 'HTTP %{http_code}  %{time_total}s  %{remote_ip}' --max-time 8 ${T} 2>&1`;
    case "port": return `$c=New-Object Net.Sockets.TcpClient; $h=${T}; $r=$c.BeginConnect($h,${port},$null,$null); if($r.AsyncWaitHandle.WaitOne(5000) -and $c.Connected){"OPEN ${"$"}{h}:${port}"}else{"CLOSED/FILTERED ${"$"}{h}:${port}"}; $c.Close()`;
    default: return "'whois is not available on Windows hosts: run it from a Linux host'";
  }
}

export async function runTool(conn, tool, target, port) {
  if (!KNOWN_TOOLS.includes(tool) && tool !== "port") throw new Error("Невідомий інструмент");
  const t = String(target || "").trim();
  if (!TARGET_RE.test(t) || t.startsWith("-")) throw new Error("Некоректна ціль (дозволено літери, цифри, .-_:)");

  const pnum = parseInt(port, 10);
  if (tool === "port" && !(pnum > 0 && pnum < 65536)) throw new Error("Некоректний порт");
  if ((await osOf(conn)) === "windows") {
    const { text } = await runPsText(conn, windowsTool(tool, t, pnum), { timeout: 45000 });
    return { tool, target: t, output: text.trim() || "(порожній вивід)", at: Date.now() };
  }
  let cmd;
  if (tool === "port") {
    // nc є майже всюди; bash /dev/tcp — запасний шлях. Без обох чесно кажемо, що перевірити нічим
    cmd = `if command -v nc >/dev/null 2>&1; then nc -z -w 5 ${shq(t)} ${pnum} >/dev/null 2>&1 && echo "OPEN ${t}:${pnum}" || echo "CLOSED/FILTERED ${t}:${pnum}"; elif command -v bash >/dev/null 2>&1; then bash -c 'exec 3<>/dev/tcp/${t}/${pnum}' >/dev/null 2>&1 && echo "OPEN ${t}:${pnum}" || echo "CLOSED/FILTERED ${t}:${pnum}"; else echo "nc or bash is required on the host"; fi`;
  } else {
    cmd = toolCommand(tool, t);
  }
  const { stdout } = await conn.exec(cmd, { timeout: 30000 });
  return { tool, target: t, output: stdout.trim() || "(порожній вивід)", at: Date.now() };
}

/* ---------------- IP-розвідка (CTI) ---------------- */

export async function investigateIp(conn, ip, geo = true, attackers = []) {
  const t = String(ip || "").trim();
  if (!/^[0-9a-fA-F.:]{3,45}$/.test(t)) throw new Error("Некоректний IP");

  const { stdout } = (await osOf(conn)) === "windows" ? { stdout: (await runPsText(conn, `'@@RDNS@@'; (Resolve-DnsName -Name ${psArg(t)} -Type PTR).NameHost; '@@WHOIS@@'`, { timeout: 25000 })).text } : await conn.exec(
    `echo "@@RDNS@@"; dig +short -x ${shq(t)} 2>/dev/null | head -3; echo "@@WHOIS@@"; whois ${shq(t)} 2>/dev/null | grep -iE 'netname|orgname|org-name|country|abuse|descr' | head -12`,
    { timeout: 25000 },
  );
  const rdns = grab(stdout, "RDNS");
  const whois = grab(stdout, "WHOIS");

  let geoInfo = null;
  if (geo) {
    try {
      geoInfo = (await geoLookup([t]))[t] || null;
    } catch {
      /* без гео */
    }
  }

  const attack = attackers.find((a) => a.ip === t) || null;
  const known = !!attack;
  const reputation = known ? "malicious" : "unknown";

  return {
    ip: t,
    geo: geoInfo,
    rdns: rdns[0] || "",
    whois: whois,
    known,
    attackCount: attack?.count || 0,
    reputation,
    at: Date.now(),
  };
}

function grab(text, tag) {
  const out = [];
  let on = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === `@@${tag}@@`) {
      on = true;
      continue;
    }
    if (/^@@[A-Z]+@@$/.test(line)) {
      on = false;
      continue;
    }
    if (on && line) out.push(line);
  }
  return out;
}
