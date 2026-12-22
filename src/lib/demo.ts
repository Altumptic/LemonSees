// Демо-режим: повністю локальний «двигун» з правдоподібними даними.
// Дозволяє оцінити продукт без серверів і робити скриншоти. IP — лише з документаційних
// діапазонів (RFC 5737), імена хостів вигадані.
import type {
  AuditEvent,
  Attestations,
  ConnectionsReport,
  Container,
  ControlResult,
  HostState,
  Incident,
  IncidentInput,
  IpIntel,
  MetricSample,
  Monitor,
  MonitorCheck,
  MonitorEvent,
  PersistenceReport,
  ProcessReport,
  SecurityPosture,
  SshConfigView,
  SocConfig,
  ThreatReport,
  VulnReport,
  FimReport,
  HygieneView,
  HygieneFinding,
  HygieneHost,
  HygieneKey,
  HygieneSeverity,
  ExpectedKey,
  HistoryRange,
  HostOs,
  VulnFinding,
} from "./types";

import { settingsStore } from "./settings";
import { tr } from "./i18n";
import { demoExtRequest } from "./demoExt";

/** Демо-тексти: українською для uk, англійською для решти мов. */
const L = (uk: string, en: string) => (settingsStore.value.lang === "uk" ? uk : en);

/* ---------------- Детермінований генератор ---------------- */

let seed = 42;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
const ri = (a: number, b: number) => Math.floor(a + rnd() * (b - a + 1));
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)];
const NOW = () => Date.now();
const H = 3600000;
const D = 24 * H;
const ip = (n: number) => `${["203.0.113", "198.51.100", "192.0.2"][n % 3]}.${(n * 37) % 250 + 3}`;

/* ---------------- Хости ---------------- */

type HostSeed = { id: string; name: string; host: string; base: [number, number, number]; cores: number; mem: number; kernel: string; containers: string[]; os?: HostOs; osName?: string };

const HOSTS: HostSeed[] = [
  { id: "h_web01", name: "web-prod-01", host: "10.20.0.11", base: [34, 58, 61], cores: 8, mem: 16384, kernel: "6.8.0-45-generic", containers: ["nginx", "api-gateway", "node-app", "redis-cache"] },
  { id: "h_web02", name: "web-prod-02", host: "10.20.0.12", base: [41, 63, 57], cores: 8, mem: 16384, kernel: "6.8.0-45-generic", containers: ["nginx", "node-app", "otel-collector"] },
  { id: "h_db01", name: "db-primary", host: "10.20.1.5", base: [52, 81, 72], cores: 16, mem: 65536, kernel: "6.1.0-25-amd64", containers: ["postgres-16", "pgbouncer", "pg-exporter"] },
  { id: "h_edge", name: "edge-gateway", host: "10.20.0.2", base: [18, 37, 33], cores: 4, mem: 8192, kernel: "6.8.0-45-generic", containers: ["traefik", "crowdsec"] },
  { id: "h_k8s1", name: "k8s-worker-a", host: "10.20.3.21", base: [67, 72, 48], cores: 32, mem: 131072, kernel: "6.5.0-41-generic", containers: ["kubelet", "containerd", "cilium-agent", "fluent-bit", "prom-node"] },
  { id: "h_mail", name: "mail-relay", host: "10.20.4.8", base: [9, 29, 88], cores: 2, mem: 4096, kernel: "5.15.0-122-generic", containers: [], osName: "Ubuntu 22.04.5 LTS" },
  { id: "h_win", name: "win-app-01", host: "10.20.5.14", base: [29, 66, 74], cores: 8, mem: 32768, kernel: "10.0.20348", containers: [], os: "windows", osName: "Windows Server 2022 Standard" },
  { id: "h_mac", name: "mac-build", host: "10.20.6.3", base: [44, 70, 55], cores: 10, mem: 32768, kernel: "24.6.0", containers: [], os: "darwin", osName: "macOS 15.7" },
];
const osOf = (id: string): HostOs => HOSTS.find((h) => h.id === id)?.os ?? "linux";
const osNameOf = (id: string) => HOSTS.find((h) => h.id === id)?.osName ?? "Ubuntu 24.04.1 LTS";

const IMAGES: Record<string, string> = {
  nginx: "nginx:1.27-alpine",
  "api-gateway": "kong:3.7",
  "node-app": "registry.local/app:2.14.3",
  "redis-cache": "redis:7.4",
  "otel-collector": "otel/opentelemetry-collector:0.108.0",
  "postgres-16": "postgres:16.4",
  pgbouncer: "bitnami/pgbouncer:1.23",
  "pg-exporter": "prometheuscommunity/postgres-exporter:0.15",
  traefik: "traefik:v3.1",
  crowdsec: "crowdsecurity/crowdsec:v1.6",
  kubelet: "k8s/kubelet:1.30",
  containerd: "containerd:1.7",
  "cilium-agent": "cilium/cilium:1.16",
  "fluent-bit": "fluent/fluent-bit:3.1",
  "prom-node": "prom/node-exporter:1.8",
};

const wave = (t: number, period: number, amp: number) => Math.sin((t / period) * Math.PI * 2) * amp;

function metricsAt(h: HostSeed, t: number) {
  const k = HOSTS.indexOf(h) + 1;
  const cpu = Math.max(2, Math.min(99, h.base[0] + wave(t + k * 7e5, 45 * 60000, 14) + wave(t, 6 * 60000, 5) + (Math.sin(t / 9973 + k) * 3)));
  const mem = Math.max(5, Math.min(97, h.base[1] + wave(t + k * 3e5, 80 * 60000, 6) + Math.sin(t / 7919) * 1.5));
  const disk = Math.min(96, h.base[2] + (t % D) / D * 0.6);
  const rx = Math.max(0, (2.4e6 + wave(t + k * 1e6, 30 * 60000, 1.6e6) + Math.sin(t / 3331) * 3e5) * (k === 4 ? 3 : 1));
  const tx = Math.max(0, (1.1e6 + wave(t + k * 9e5, 30 * 60000, 7e5)) * (k === 4 ? 2.5 : 1));
  const conn = Math.round(120 + wave(t, 20 * 60000, 60) + k * 40);
  return { cpu, mem, disk, rx, tx, conn };
}

function container(name: string, hi: number, t: number): Container {
  const exited = name === "otel-collector" && hi === 1;
  return {
    id: (name + hi).padEnd(12, "0").slice(0, 12),
    name,
    image: IMAGES[name] ?? `${name}:latest`,
    state: exited ? "exited" : "running",
    status: exited ? "Exited (137) 2 hours ago" : `Up ${ri(2, 40)} days`,
    ports: name === "nginx" ? "0.0.0.0:443->443/tcp, 0.0.0.0:80->80/tcp" : name === "postgres-16" ? "5432/tcp" : "",
    cpuPct: exited ? 0 : Math.max(0.1, 4 + Math.abs(Math.sin(t / 5000 + name.length)) * 22),
    memUsedMb: exited ? 0 : 80 + name.length * 41,
    memLimitMb: 2048,
  };
}

function demoDisks(h: HostSeed, pct: number) {
  const kb = 512 * 1024 * 1024;
  const d = (mount: string, fs: string, share: number, p: number) => ({ mount, fs, totalKb: kb * share, usedKb: Math.round(kb * share * (p / 100)), pct: Math.round(p) });
  if (h.os === "windows") return [d("C:", "NTFS", 1, pct), d("D:", "NTFS", 2, pct * 0.6)];
  if (h.os === "darwin") return [d("/", "apfs", 1, pct)];
  return [d("/", "ext4", 1, pct * 0.7), d("/var", "ext4", 1, pct)];
}

export function demoHosts(): HostState[] {
  const t = NOW();
  return HOSTS.map((h, i) => {
    const m = metricsAt(h, t);
    const offline = h.id === "h_mail" && Math.floor(t / 60000) % 9 === 0; // зрідка «блимає»
    return {
      id: h.id,
      name: h.name,
      host: h.host,
      port: 22,
      user: "soc",
      authType: "key",
      keyPath: "~/.ssh/id_ed25519",
      interval: 5,
      hasPassword: false,
      hostKey: `SHA256:${btoa(h.id + h.host).replace(/=+$/, "").padEnd(43, "Q").slice(0, 43)}`,
      tags: i < 2 ? ["prod", "web"] : i === 2 ? ["prod", "db"] : i === 3 ? ["edge"] : i === 4 ? ["k8s"] : i === 5 ? ["mail"] : i === 6 ? ["prod", "windows"] : ["ci"],
      alerts: m.disk >= 88 ? ["disk:/var"] : [],
      jumpHostId: i === 2 ? "h_edge" : "",
      proxy: { type: "none", host: "", port: 0, user: "", hasPass: false },
      status: offline ? "connecting" : "online",
      error: "",
      metrics: {
        cpu: Math.round(m.cpu * 10) / 10,
        memTotalMb: h.mem,
        memUsedMb: Math.round((h.mem * m.mem) / 100),
        memPct: Math.round(m.mem),
        diskTotalKb: 512 * 1024 * 1024,
        diskUsedKb: Math.round(512 * 1024 * 1024 * (m.disk / 100)),
        diskPct: Math.round(m.disk),
        uptimeSec: 86400 * (12 + i * 9) + (t / 1000) % 86400,
        load1: h.os === "windows" ? null : Math.round(((m.cpu / 100) * h.cores) * 100) / 100,
        swapTotalMb: 4096,
        swapUsedMb: Math.round(m.mem * 6),
        disks: demoDisks(h, m.disk),
        inodePct: h.os === "windows" ? null : Math.round(m.disk / 6),
        os: h.os ?? "linux",
        osName: osNameOf(h.id),
        kernel: h.kernel,
        cores: h.cores,
        hostname: h.name,
        netRxBps: m.rx,
        netTxBps: m.tx,
        netRxTotal: 8e11 + i * 1e11,
        netTxTotal: 3e11 + i * 5e10,
        connections: m.conn,
      },
      containers: h.containers.map((c) => container(c, i, t)),
      networks: h.containers.length ? [{ id: "a1b2c3", name: "bridge", driver: "bridge", scope: "local" }, { id: "d4e5f6", name: `${h.name}-net`, driver: "bridge", scope: "local" }] : [],
      volumes: h.containers.length ? [{ name: `${h.name}-data`, driver: "local", scope: "local", mountpoint: `/var/lib/docker/volumes/${h.name}-data/_data` }] : [],
      dockerVersion: h.containers.length ? "27.2.0" : "-",
      updatedAt: t,
    };
  });
}

const RANGE_MS: Record<HistoryRange, number> = { "15m": 15 * 60000, "1h": H, "6h": 6 * H, "24h": D, "7d": 7 * D, "30d": 30 * D, "90d": 90 * D };
function history(id: string, range: HistoryRange): MetricSample[] {
  const h = HOSTS.find((x) => x.id === id) ?? HOSTS[0];
  const t = NOW();
  const step = RANGE_MS[range] / 180;
  return Array.from({ length: 180 }, (_, i) => {
    const at = t - (179 - i) * step;
    const m = metricsAt(h, at);
    const base = { at, cpu: m.cpu, memPct: m.mem, diskPct: m.disk, rx: m.rx, tx: m.tx, conn: m.conn };
    if (range === "15m") return base;
    const up = 1.08 + 0.16 * Math.abs(Math.sin(i * 1.7));
    return { ...base, cpuMax: Math.min(100, m.cpu * up), memPctMax: Math.min(100, m.mem * 1.03), diskPctMax: m.disk, rxMax: m.rx * up, txMax: m.tx * up, connMax: Math.round(m.conn * up) };
  });
}

/* ---------------- Інциденти й аудит ---------------- */

const INC_TPL: [string, string, Incident["severity"], string][] = [
  ["Брутфорс SSH на {h}", "SSH brute force on {h}", "high", "brute-force"],
  ["Сканування портів з зовнішньої адреси", "Port scan from external address", "low", "recon / scan"],
  ["Підозрілий cron-запис у /etc/cron.d", "Suspicious cron entry in /etc/cron.d", "high", "persistence"],
  ["Процес-майнер xmrig на {h}", "Crypto-miner xmrig running on {h}", "critical", "malware"],
  ["Відкритий Redis 6379 у публічну мережу", "Redis 6379 exposed to the internet", "critical", "exposure"],
  ["Вимкнено auditd на {h}", "auditd disabled on {h}", "medium", "misconfiguration"],
  ["Ескалація привілеїв через sudoers", "Privilege escalation via sudoers", "high", "privilege-escalation"],
  ["Змінено /etc/ssh/sshd_config (FIM)", "/etc/ssh/sshd_config modified (FIM)", "medium", "integrity"],
  ["Аномальний вихідний трафік на 198.51.100.77", "Anomalous outbound traffic to 198.51.100.77", "high", "exfiltration"],
  ["Недоступний сервіс api.example.org", "Service api.example.org unreachable", "medium", "downtime"],
  ["Повторні невдалі входи sudo", "Repeated failed sudo attempts", "low", "credential access"],
  ["Новий SUID-бінарник у /tmp", "New SUID binary in /tmp", "high", "privilege-escalation"],
  ["Фішинговий лист із вкладенням", "Phishing email with attachment", "medium", "phishing"],
  ["Бекон на нетиповий домен (C2)", "Beacon to unusual domain (C2)", "critical", "c2 beacon"],
];
const ASSIGNEES = ["o.kovalenko", "m.nowak", "d.shevchenko", "l1-queue", "a.lin"];

let incidentsLang = "";
let incidentsCache: Incident[] = [];
/** Інциденти генеруються під поточну мову (і зберігають зміни в межах мови). */
function getIncidents(): Incident[] {
  const lang = settingsStore.value.lang === "uk" ? "uk" : "en";
  if (lang !== incidentsLang) {
    incidentsLang = lang;
    incidentsCache = genIncidents();
  }
  return incidentsCache;
}
function setIncidents(list: Incident[]) {
  incidentsCache = list;
}

function genIncidents(): Incident[] {
  seed = 7;
  const out: Incident[] = [];
  for (let n = 0; n < 24; n++) {
    const [tUk, tEn, sev, cat] = pick(INC_TPL);
    const title = L(tUk, tEn);
    const h = pick(HOSTS);
    const created = NOW() - ri(1, 29 * 24) * H - ri(0, 59) * 60000;
    const age = NOW() - created;
    const status: Incident["status"] = "closed"; // історія закрита; відкриті інциденти (як на макеті) задає curatedIncidents()
    void age;
    const ack = created + ri(4, 90) * 60000;
    const closedAt = created + ri(2, 40) * H;
    out.push({
      id: `inc_${n.toString(36)}${ri(100, 999)}`,
      title: title.replace("{h}", h.name),
      severity: sev,
      status,
      hostId: h.id,
      assignee: pick(ASSIGNEES),
      detail: L("Автоматично скорельовано з подій хоста. Перевір таймлайн і застосуй рекомендований плейбук.", "Automatically correlated from host events. Review the timeline and apply the recommended playbook."),
      category: cat,
      createdAt: created,
      updatedAt: status === "closed" || status === "mitigated" ? Math.min(NOW(), closedAt) : ack,
      timeline: [
        { at: created, text: L("Інцидент створено правилом кореляції", "Incident created by correlation rule") },
        { at: ack, text: L("Взято в роботу аналітиком", "Picked up by an analyst") },
        ...(status === "closed" ? [{ at: Math.min(NOW(), closedAt), text: L("Закрито: загрозу усунено", "Closed: threat remediated") }] : []),
      ],
    });
  }
  return [...curatedIncidents(), ...out].sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Відкриті інциденти демо, узгоджені з макетом: 10 відкритих, 2 з них прострочили строк реакції, 3 «мої» (o.kovalenko),
 * 2 без виконавця. Ключі `rule` такі самі, як ставить двигун. Адреси з документаційних діапазонів (RFC 5737), текст вигаданий.
 */
function curatedIncidents(): Incident[] {
  const now = NOW();
  const MIN = 60000;
  const hh = (t: number) => new Date(t).toTimeString().slice(0, 8);
  const mk = (
    n: number,
    ageMin: number,
    o: { sev: Incident["severity"]; status: Incident["status"]; host: string; who?: string; uk: string; en: string; cat: string; rule: string; dUk: string; dEn: string; events?: number; ips?: string[]; technique?: string; evidence?: string[] },
  ): Incident => {
    const created = now - ageMin * MIN;
    return {
      id: `inc_${n}`,
      title: L(o.uk, o.en),
      severity: o.sev,
      status: o.status,
      hostId: o.host,
      assignee: o.who ?? "",
      detail: L(o.dUk, o.dEn),
      category: o.cat,
      createdAt: created,
      updatedAt: o.who ? created + 5 * MIN : created,
      timeline: [
        { at: created, text: `${L("Автостворено", "Created automatically")}: ${o.rule}` },
        ...(o.who ? [{ at: created + 5 * MIN, text: `${L("Взято в роботу", "Picked up")}: ${o.who}` }] : []),
        ...(o.status === "mitigated" ? [{ at: created + 40 * MIN, text: `${L("Статус", "Status")} → mitigated` }] : []),
      ],
      rule: o.rule,
      auto: true,
      events: o.events,
      ips: o.ips,
      technique: o.technique,
      evidence: o.evidence,
    };
  };
  const t0 = now - 14 * MIN;
  return [
    mk(1042, 62, {
      sev: "critical", status: "open", host: "h_web01", uk: "Підбір пароля SSH", en: "SSH password guessing", cat: "brute-force", rule: "ssh-bruteforce",
      dUk: "Автоматично виявлено: 1204 невдалих входів за 24 год (поріг 300). Рекомендація: увімкнути захист від перебору (fail2ban, блокування облікових записів) і вимкнути вхід паролем.",
      dEn: "Detected automatically: 1204 failed sign-ins in 24 h (threshold 300). Recommendation: turn on brute-force protection (fail2ban, account lockout) and turn off password sign-in.",
      events: 1204, ips: ["203.0.113.41", "198.51.100.23", "192.0.2.77"], technique: "T1110",
      evidence: [
        `${hh(t0)} sshd[2211]: Failed password for root from 203.0.113.41 port 51122`,
        `${hh(t0 + 1000)} sshd[2213]: Failed password for admin from 198.51.100.23 port 40210`,
        `${hh(t0 + 1000)} sshd[2214]: Failed password for root from 203.0.113.41 port 51130`,
        `${hh(t0 + 2000)} sshd[2216]: Invalid user test from 192.0.2.77 port 33841`,
      ],
    }),
    mk(1041, 54, {
      sev: "critical", status: "investigating", host: "h_db01", who: "o.kovalenko", uk: "Невідомий процес слухає порт 4444", en: "Unknown process listening on port 4444", cat: "malware", rule: "custom:r_listen:h_db01",
      dUk: "Власне правило «Новий порт, що слухає»: процес nc слухає TCP 4444 на всіх інтерфейсах. MITRE T1059.",
      dEn: "Custom rule “New listening port”: process nc listens on TCP 4444 on all interfaces. MITRE T1059.",
      events: 3,
      evidence: ['ss -ltnp: LISTEN 0 128 0.0.0.0:4444 users:(("nc",pid=18211,fd=3))', 'auditd: exe="/tmp/.x/nc" a0="-lvp" a1="4444" uid=33'],
    }),
    mk(1040, 120, {
      sev: "high", status: "investigating", host: "h_edge", who: "m.nowak", uk: "Підозрілий вхід на edge-gateway: admin з 203.0.113.88", en: "Suspicious sign-in on edge-gateway: admin from 203.0.113.88", cat: "credential access", rule: "ssh-suspect:h_edge:203.0.113.88:admin",
      dUk: "Успішний вхід (password) користувача admin з 203.0.113.88 після 12 невдалих спроб з цієї ж адреси за останні години.",
      dEn: "A successful sign-in (password) by admin from 203.0.113.88 after 12 failed attempts from the same address in the last hours.",
      events: 1, ips: ["203.0.113.88"], evidence: [`${hh(now - 118 * MIN)} sshd[3120]: Accepted password for admin from 203.0.113.88 port 51804 ssh2`],
    }),
    mk(1038, 300, {
      sev: "high", status: "open", host: "h_web02", uk: "Змінено файл /etc/sudoers", en: "File /etc/sudoers changed", cat: "privilege-escalation", rule: "fim-change",
      dUk: "FIM: змінилася контрольна сума /etc/sudoers.", dEn: "FIM: the checksum of /etc/sudoers changed.",
      events: 2, evidence: ["fim: /etc/sudoers sha256 9f2c1be4 -> c41a07bd", 'auditd: type=PATH name="/etc/sudoers" nametype=NORMAL'],
    }),
    mk(1037, 100, {
      sev: "high", status: "investigating", host: "h_db01", who: "o.kovalenko", uk: "Новий SSH-ключ на db-primary: акаунт root", en: "New SSH key on db-primary: account root", cat: "persistence", rule: "ssh-newkey:h_db01:root:SHA256:Zk3bQ7",
      dUk: "Новий ключ в authorized_keys акаунта root (/root/.ssh/authorized_keys): ssh-ed25519 256, відбиток SHA256:Zk3bQ7.",
      dEn: "New key in authorized_keys of root (/root/.ssh/authorized_keys): ssh-ed25519 256, fingerprint SHA256:Zk3bQ7.",
    }),
    mk(1036, 4320, {
      sev: "medium", status: "mitigated", host: "h_edge", who: "a.lin", uk: "Сканування портів ззовні", en: "Port scan from outside", cat: "recon / scan", rule: "custom:r_scan:h_edge",
      dUk: "Власне правило «Сплеск блокувань UFW»: 1102 збіги за 10 хв (поріг 500). MITRE T1595.",
      dEn: "Custom rule “UFW block burst”: 1102 matches in 10 min (threshold 500). MITRE T1595.",
      events: 1102, ips: ["198.51.100.23"],
      evidence: ["kernel: [UFW BLOCK] IN=eth0 SRC=198.51.100.23 DST=10.20.0.2 PROTO=TCP DPT=22", "kernel: [UFW BLOCK] IN=eth0 SRC=198.51.100.23 DST=10.20.0.2 PROTO=TCP DPT=3389"],
    }),
    mk(1034, 200, {
      sev: "medium", status: "open", host: "h_k8s1", who: "o.kovalenko", uk: "Висока завантаженість CPU на k8s-worker-a", en: "High CPU load on k8s-worker-a", cat: "performance", rule: "health:cpu",
      dUk: "CPU 97% протягом 10 хв (поріг 95%).", dEn: "CPU at 97% for 10 min (limit 95%).",
    }),
    mk(1033, 1500, {
      sev: "medium", status: "open", host: "h_mail", who: "d.shevchenko", uk: "Дозволено вхід root по SSH на mail-relay", en: "Root SSH login allowed on mail-relay", cat: "misconfiguration", rule: "ssh-setting:h_mail:PermitRootLogin",
      dUk: "Налаштування PermitRootLogin змінилося на yes.", dEn: "The PermitRootLogin setting changed to yes.",
      events: 1, evidence: ["sshd_config: PermitRootLogin yes"],
    }),
    mk(1031, 2880, {
      sev: "medium", status: "investigating", host: "h_db01", who: "a.lin", uk: "OpenSSL 3.0.2 має відому вразливість", en: "OpenSSL 3.0.2 has a known vulnerability", cat: "vulnerability", rule: "custom:r_vuln:h_db01",
      dUk: "CVE-2024-5535: пакет openssl 3.0.2 на db-primary, доступне оновлення безпеки.", dEn: "CVE-2024-5535: package openssl 3.0.2 on db-primary, a security update is available.",
      events: 1, evidence: ["dpkg: openssl 3.0.2-0ubuntu1.15 (installed)"],
    }),
    mk(1030, 400, {
      sev: "low", status: "open", host: "h_mail", who: "d.shevchenko", uk: "Повторні невдалі входи sudo", en: "Repeated failed sudo attempts", cat: "credential access", rule: "custom:r_sudo:h_mail",
      dUk: "Власне правило «Невдалі sudo»: 4 збіги за 15 хв (поріг 3). MITRE T1548.", dEn: "Custom rule “Failed sudo”: 4 matches in 15 min (threshold 3). MITRE T1548.",
      events: 4,
    }),
  ];
}

const ACTIONS = ["host.connect", "scan.security", "scan.vulns", "incident.update", "incident.create", "compliance.run", "terminal.open", "monitor.check", "container.restart", "playbook.run", "fim.baseline", "ioc.lookup"];
const audit: AuditEvent[] = (() => {
  seed = 11;
  const out: AuditEvent[] = [];
  for (let n = 0; n < 420; n++) {
    const dayAgo = ri(0, 13);
    const hour = rnd() < 0.78 ? ri(8, 19) : ri(0, 23);
    const d = new Date(NOW() - dayAgo * D);
    d.setHours(hour, ri(0, 59), ri(0, 59), 0);
    if (d.getTime() > NOW()) continue;
    out.push({ at: d.getTime(), actor: pick(["analyst", "system", "o.kovalenko", "m.nowak"]), action: pick(ACTIONS), target: pick(HOSTS).name, meta: {} });
  }
  return out.sort((a, b) => b.at - a.at);
})();

/* ---------------- Загрози ---------------- */

const GEO = [
  { cc: "CN", country: "China", city: "Shanghai", isp: "Example Telecom", lat: 31.2, lon: 121.5 },
  { cc: "RU", country: "Russia", city: "Moscow", isp: "Example Hosting", lat: 55.8, lon: 37.6 },
  { cc: "US", country: "United States", city: "Ashburn", isp: "Example Cloud", lat: 39.0, lon: -77.5 },
  { cc: "BR", country: "Brazil", city: "São Paulo", isp: "Example Net", lat: -23.5, lon: -46.6 },
  { cc: "IN", country: "India", city: "Mumbai", isp: "Example Broadband", lat: 19.1, lon: 72.9 },
  { cc: "VN", country: "Vietnam", city: "Hanoi", isp: "Example VN", lat: 21.0, lon: 105.8 },
  { cc: "NL", country: "Netherlands", city: "Amsterdam", isp: "Example VPS", lat: 52.4, lon: 4.9 },
  { cc: "KR", country: "South Korea", city: "Seoul", isp: "Example KR", lat: 37.6, lon: 127.0 },
  { cc: "DE", country: "Germany", city: "Frankfurt", isp: "Example DC", lat: 50.1, lon: 8.7 },
  { cc: "ID", country: "Indonesia", city: "Jakarta", isp: "Example ID", lat: -6.2, lon: 106.8 },
  { cc: "IR", country: "Iran", city: "Tehran", isp: "Example IR", lat: 35.7, lon: 51.4 },
  { cc: "ZA", country: "South Africa", city: "Johannesburg", isp: "Example ZA", lat: -26.2, lon: 28.0 },
];

/** Частка атак, що припадає на сервер (одні й ті самі адреси бʼють по кількох серверах, але з різною силою). */
const THREAT_SHARE: Record<string, number> = { h_web01: 1, h_edge: 0.42, h_web02: 0.27, h_mail: 0.12, h_db01: 0.03 };

function threats(hostId = "h_web01"): ThreatReport {
  seed = 23;
  const f = THREAT_SHARE[hostId] ?? 0.01;
  const attackers = Array.from({ length: 26 }, (_, n) => {
    const g = GEO[n % GEO.length];
    return { ip: ip(n), count: Math.round(2400 / (n + 1.4) + ri(4, 60)), geo: { country: g.country, countryCode: g.cc, city: g.city, isp: g.isp, lat: g.lat + (rnd() - 0.5) * 3, lon: g.lon + (rnd() - 0.5) * 3 } };
  })
    .sort((a, b) => b.count - a.count)
    // перша й остання спроба та кількість логінів — детерміновано від позиції, без зсуву послідовності rnd()
    .map((a, n) => ({ ...a, count: Math.round(a.count * f), lastMs: NOW() - ((n * 37) % 540 + 2) * 60_000, firstMs: NOW() - (6 + ((n * 11) % 40)) * 3_600_000, users: 1 + ((n * 5) % 7) }))
    .filter((a) => a.count > 0);
  const countries = new Map<string, { cc: string; country: string; count: number }>();
  for (const a of attackers) {
    const c = countries.get(a.geo.countryCode) ?? { cc: a.geo.countryCode, country: a.geo.country, count: 0 };
    c.count += a.count;
    countries.set(a.geo.countryCode, c);
  }
  return {
    attackers,
    users: [["root", 4120], ["admin", 1630], ["ubuntu", 980], ["test", 640], ["postgres", 512], ["oracle", 288], ["git", 214], ["deploy", 162]].map(([user, count]) => ({ user: String(user), count: Math.round(Number(count) * f) })).filter((u) => u.count > 0),
    accepted: f >= 0.1 ? [{ ip: "10.20.9.4", count: Math.max(1, Math.round(42 * f)) }, { ip: "10.20.9.7", count: Math.max(1, Math.round(17 * f)) }] : [],
    countries: [...countries.values()].sort((a, b) => b.count - a.count),
    total: attackers.reduce((s, a) => s + a.count, 0),
    uniqueIps: attackers.length,
    at: NOW(),
    suspects: f === 1 && attackers[3] ? [{ ip: attackers[3].ip, user: "deploy", method: "password", accepted_ms: NOW() - 3 * 3600_000, failures_before: 37 }] : [],
    hourly: Array.from({ length: 48 }, (_, h) => Math.round((40 + 30 * Math.sin(h / 4) + ri(0, 25) + (h > 40 ? 60 : 0) + (h === 42 ? 240 : 0)) * f)),
    engine: "rust-wasm",
    source: "ok",
  };
}

/* ---------------- Імпорт з ~/.ssh/config (демо) ---------------- */
function sshConfigDemo(): SshConfigView {
  const base = { userSource: "config" as const, keySource: "config" as const, keyExists: true, proxyJump: "", jumpAlias: "", ready: true, reasons: [] as string[] };
  return {
    path: "~/.ssh/config",
    found: true,
    skipped: 2,
    warnings: ["Some Match blocks use conditions that Glinko does not evaluate (for example exec); their settings are ignored."],
    entries: [
      { ...base, alias: "web-prod-03", host: "10.20.0.13", user: "deploy", port: 22, keyPath: "/home/analyst/.ssh/id_ed25519" },
      { ...base, alias: "staging", host: "staging.example.org", user: "ubuntu", port: 2222, keyPath: "/home/analyst/.ssh/id_ed25519" },
      { ...base, alias: "db-replica", host: "10.20.1.6", user: "postgres", port: 22, keyPath: "/home/analyst/.ssh/id_ed25519", proxyJump: "bastion", jumpAlias: "bastion" },
      { ...base, alias: "bastion", host: "bastion.example.org", user: "ops", port: 22, keyPath: "/home/analyst/.ssh/id_ed25519" },
      { ...base, alias: "legacy-gw", host: "198.51.100.20", user: "root", port: 22, keyPath: "/home/analyst/.ssh/id_rsa", ready: false, reasons: ["ProxyCommand is not supported"] },
      { ...base, alias: "backup-nas", host: "nas.example.org", user: "backup", userSource: "local" as const, port: 22, keyPath: "", keySource: "none" as const, keyExists: false, ready: false, reasons: ["No key found: add IdentityFile or place a key in ~/.ssh"] },
    ],
  };
}

/* ---------------- SSH-гігієна (демо) ----------------
 * У робочому режимі аналіз виконує Rust-ядро (server/hygiene.js + core/lemonsees-core/src/ssh.rs).
 * Тут — спрощене відтворення тих самих правил на демо-даних, щоб сторінку можна було оглянути без сервера.
 * Відбитки — справжні (згенеровані ssh-keygen) ключі з тестів ядра; відбиток центру сертифікації (ca) вигаданий. */
const FP = {
  alice: "SHA256:UO3e7fNaujDTrJHSSWU1MosxbDhkcfckgQiWWgGVt3o",
  old: "SHA256:DmgzUgWSjsaRd0Nx+a2g4rWp6vXhaw95UWcg6vvKCCY",
  bob: "SHA256:cwwaTyq1czQRTe317HCvY1aRlYzaOBEOSvhxtjh4VYI",
  ca: "SHA256:Yw7Qk2nJ0m1bX8c5tVhRz3LsPdE9aGfKuNq4iTxO6BM",
  ci: "SHA256:6djpTzVZncUDyvu3a7EZQfOPCaanDGlNGXrHEe13Kow",
};
let hygExpected: ExpectedKey[] = [
  { fingerprint: FP.alice, owner: "Alice", purpose: "admin", hosts: [] },
  { fingerprint: FP.ci, owner: "CI", purpose: "deploy", hosts: [] },
];
let hygStale = 180;
let hygScannedAt: number | null = null;

function hygKey(user: string, fp: string, type: string, bits: number, comment: string, daysAgo: number | null, uses: number): HygieneKey {
  return { user, path: `/home/${user}/.ssh/authorized_keys`, key_type: type, bits, fingerprint: fp, comment, from_restricted: false, forced_command: false, restricted: false, last_used_ms: daysAgo === null ? null : NOW() - daysAgo * 86_400_000, uses };
}
function hygHost(id: string, name: string, settings: Record<string, string>, keys: HygieneKey[], extra: Partial<HygieneHost> = {}): HygieneHost {
  return { id, name, error: null, sshd_source: "sshd -T", settings: { permitrootlogin: "no", passwordauthentication: "no", permitemptypasswords: "no", maxauthtries: "4", x11forwarding: "no", pubkeyauthentication: "yes", ...settings }, defaulted: [], keys, unreadable: [], skipped_lines: 0, coverage_days: 400, truncated: false, extra: { match: "none", overrides: [], ca: [], caUnreadable: [], keysCommand: "", keysFile: "" }, ...extra };
}
function hygieneHosts(): HygieneHost[] {
  return [
    hygHost("h_web01", "web-prod-01", {}, [hygKey("alice", FP.alice, "ssh-ed25519", 256, "alice@laptop", 1, 41), hygKey("deploy", FP.ci, "ecdsa-sha2-nistp256", 256, "carol@ci", 0, 612)]),
    hygHost("h_web02", "web-prod-02", { passwordauthentication: "yes" }, [hygKey("alice", FP.alice, "ssh-ed25519", 256, "alice@laptop", 3, 17), hygKey("deploy", FP.ci, "ecdsa-sha2-nistp256", 256, "carol@ci", 0, 598)]),
    hygHost("h_db01", "db-primary", { permitrootlogin: "yes", maxauthtries: "10" }, [hygKey("alice", FP.alice, "ssh-ed25519", 256, "alice@laptop", 2, 9), hygKey("backup", FP.old, "ssh-rsa", 1024, "old@weak", 260, 3)]),
    hygHost("h_edge", "edge-gateway", {}, [hygKey("alice", FP.alice, "ssh-ed25519", 256, "alice@laptop", 5, 22), hygKey("ops", FP.bob, "ssh-rsa", 2048, "bob@work", 12, 8)], { extra: { match: "evaluated", overrides: [{ user: "ops", settings: { passwordauthentication: "yes" } }], ca: [{ user: "", path: "/etc/ssh/user_ca.pub", fingerprint: FP.ca, key_type: "ssh-ed25519", comment: "user-ca" }], caUnreadable: [], keysCommand: "", keysFile: "" } }),
    hygHost("h_k8s1", "k8s-worker-a", {}, [hygKey("deploy", FP.ci, "ecdsa-sha2-nistp256", 256, "carol@ci", 0, 1203), hygKey("ops", FP.ci, "ecdsa-sha2-nistp256", 256, "carol@ci", 0, 331)]),
    { ...hygHost("h_mail", "mail-relay", {}, []), error: "connection timed out", sshd_source: "unavailable", settings: {}, coverage_days: null },
  ];
}

const HYG_TEXT: Record<string, [HygieneSeverity, string, string]> = {
  ROOT_LOGIN: ["high", "Root login over SSH is allowed", "Set 'PermitRootLogin no' and reload sshd."],
  PASSWORD_AUTH: ["high", "Password authentication is enabled", "After confirming key login works, set 'PasswordAuthentication no'."],
  MAX_AUTH_TRIES: ["low", "MaxAuthTries is high", "Lower MaxAuthTries to 4 or less."],
  KEY_WEAK_RSA: ["high", "RSA key shorter than 2048 bits", "Replace it with an Ed25519 key and remove this one."],
  KEY_UNKNOWN: ["high", "Key is not in the expected-keys list", "Find out who owns the key; add it to the list or remove it."],
  KEY_SHARED_USERS: ["medium", "One key is authorised for several accounts", "Give each account its own key."],
  KEY_ON_MANY_HOSTS: ["info", "Same key on several hosts", "Normal for one admin key; review it if the key is a shared service key."],
  KEY_STALE: ["low", "Key not used recently", "Confirm the key is still needed; remove it otherwise."],
  MATCH_OVERRIDE: ["high", "A Match block weakens the settings for one account", "Change the Match block and reload sshd."],
  CA_TRUSTED: ["info", "A certificate authority is trusted for logins", "Confirm who holds the authority key and that certificates are short-lived."],
  HOST_UNSCANNED: ["info", "Host was not scanned", "Check the connection to the host and scan again."],
};

function hygieneView(): HygieneView {
  const hosts = hygieneHosts();
  const findings: HygieneFinding[] = [];
  const add = (code: string, h: HygieneHost | null, extra: Partial<HygieneFinding> = {}) => {
    const [severity, title, suggestion] = HYG_TEXT[code];
    findings.push({ code, severity, host_id: h?.id ?? null, host_name: h?.name ?? null, user: null, fingerprint: null, params: {}, title, detail: title, suggestion, ...extra });
  };
  const exp = new Map(hygExpected.map((e) => [e.fingerprint, e]));
  const byFp = new Map<string, { hosts: Set<string>; users: Set<string> }>();
  let keysTotal = 0;
  for (const h of hosts) {
    if (h.error) {
      add("HOST_UNSCANNED", h, { params: { reason: h.error } });
      continue;
    }
    if (h.settings.permitrootlogin === "yes") add("ROOT_LOGIN", h, { params: { value: "yes", source: "sshd -T" } });
    if (h.settings.passwordauthentication === "yes") add("PASSWORD_AUTH", h, { params: { value: "yes", source: "sshd -T" } });
    if (Number(h.settings.maxauthtries) > 6) add("MAX_AUTH_TRIES", h, { params: { value: h.settings.maxauthtries } });
    for (const o of h.extra?.overrides ?? []) add("MATCH_OVERRIDE", h, { user: o.user, params: { value: "PasswordAuthentication yes" } });
    for (const c of h.extra?.ca ?? []) add("CA_TRUSTED", h, { fingerprint: c.fingerprint, params: { file: c.path } });
    for (const k of h.keys) {
      keysTotal++;
      const e = byFp.get(k.fingerprint) ?? { hosts: new Set<string>(), users: new Set<string>() };
      e.hosts.add(h.name);
      e.users.add(k.user);
      byFp.set(k.fingerprint, e);
      const base = { user: k.user, fingerprint: k.fingerprint };
      if (k.key_type === "ssh-rsa" && (k.bits ?? 0) < 2048) add("KEY_WEAK_RSA", h, { ...base, params: { bits: String(k.bits) } });
      if (exp.size && !exp.has(k.fingerprint)) add("KEY_UNKNOWN", h, { ...base, params: { comment: k.comment } });
      const age = k.last_used_ms === null ? null : Math.floor((NOW() - k.last_used_ms) / 86_400_000);
      if (age !== null && age >= hygStale) add("KEY_STALE", h, { ...base, params: { days: String(age) } });
    }
  }
  const shared = [...byFp].filter(([, v]) => v.users.size > 1).map(([fingerprint, v]) => ({ fingerprint, hosts: [...v.hosts], users: [...v.users] }));
  const many = [...byFp].filter(([, v]) => v.hosts.size > 1).map(([fingerprint, v]) => ({ fingerprint, hosts: [...v.hosts], users: [...v.users] }));
  for (const x of shared) add("KEY_SHARED_USERS", null, { fingerprint: x.fingerprint, params: { users: x.users.join(", "), hosts: x.hosts.join(", ") } });
  for (const x of many) add("KEY_ON_MANY_HOSTS", null, { fingerprint: x.fingerprint, params: { count: String(x.hosts.length), hosts: x.hosts.join(", ") } });
  const rank = ["critical", "high", "medium", "low", "info"];
  findings.sort((a, b) => rank.indexOf(a.severity) - rank.indexOf(b.severity) || (a.host_name ?? "").localeCompare(b.host_name ?? ""));
  const by_severity: Partial<Record<HygieneSeverity, number>> = {};
  for (const f of findings) by_severity[f.severity] = (by_severity[f.severity] ?? 0) + 1;
  return {
    core: true,
    scanning: false,
    scannedAt: hygScannedAt,
    scanEveryHours: 24,
    staleDays: hygStale,
    expected: hygExpected,
    history: [
      { at: NOW() - 5 * 3_600_000, hostId: "h_edge", host: "edge-gateway", kind: "ca-added", user: "", name: "ssh-ed25519", fingerprint: FP.ca },
      { at: NOW() - 29 * 3_600_000, hostId: "h_web02", host: "web-prod-02", kind: "setting", name: "PasswordAuthentication", from: "no", to: "yes" },
      { at: NOW() - 53 * 3_600_000, hostId: "h_edge", host: "edge-gateway", kind: "key-added", user: "ops", name: "ssh-rsa", fingerprint: FP.bob },
      { at: NOW() - 6 * 86_400_000, hostId: "h_db01", host: "db-primary", kind: "key-removed", user: "backup", name: "ssh-ed25519", fingerprint: FP.ci },
    ],
    hosts,
    report:
      hygScannedAt === null
        ? null
        : { generated_ms: NOW(), hosts_total: hosts.length, hosts_scanned: hosts.filter((h) => !h.error).length, keys_total: keysTotal, unique_keys: byFp.size, expected_declared: exp.size > 0, stale_days: hygStale, by_severity, findings, on_many_hosts: many, shared_users: shared, truncated: false },
  };
}

/** Перевірки демо-хостів: ті самі назви й категорії, що й у двигуні (server/checks.js), тож усі сторінки узгоджені між собою. */
type DemoCheck = [id: string, cat: string, severity: VulnFinding["severity"], framework: string | null, title: string, okText: string, badText: string, fix: string];
const CAT_LABEL: Record<string, string> = { patching: "Патчі", exposure: "Експозиція", ssh: "SSH", accounts: "Облікові записи", filesystem: "Файлова система", services: "Сервіси", protection: "Захист системи" };
const COMMON: DemoCheck[] = [
  ["sec-updates", "patching", "high", "CIS 1.9", "Немає непоставлених security-оновлень", "up to date", "4 security updates pending (19 in total)", "Install pending updates"],
  ["ssh-pass", "ssh", "high", "CIS 5.2.10", "Автентифікація паролем вимкнена (SSH)", "PasswordAuthentication no", "PasswordAuthentication yes", "sshd_config: PasswordAuthentication no"],
  ["ssh-empty", "ssh", "critical", "CIS 5.2.9", "Порожні паролі заборонено (SSH)", "PermitEmptyPasswords no", "PermitEmptyPasswords yes", "sshd_config: PermitEmptyPasswords no"],
  ["ssh-maxauth", "ssh", "low", "CIS 5.2.5", "MaxAuthTries ≤ 4", "MaxAuthTries 3", "MaxAuthTries 6", "sshd_config: MaxAuthTries 4"],
  ["firewall", "exposure", "high", "CIS 3.5", "Firewall активний", "active", "inactive", "Enable the firewall"],
  ["pub-db", "exposure", "critical", null, "Бази даних не виставлені в мережу", "no database port on all interfaces", "database ports on all interfaces: :6379 (redis-server)", "Listen on 127.0.0.1 and connect through an SSH tunnel"],
];
const UNIX_CHECKS: DemoCheck[] = [
  ["ssh-root", "ssh", "critical", "CIS 5.2.7", "Вхід root по SSH заборонено", "PermitRootLogin prohibit-password", "PermitRootLogin yes", "sshd_config: PermitRootLogin no"],
  ["uid0", "accounts", "critical", "CIS 5.4.2", "Єдиний обліковий запис з UID 0 (root)", "only root", "extra UID 0 accounts", "Remove them"],
  ["ww-etc", "filesystem", "high", "CIS 6.1", "Немає world-writable файлів у /etc", "none", "1 world-writable file in /etc", "chmod o-w <file>"],
  ["suid", "filesystem", "low", null, "Кількість SUID-бінарників у нормі", "18 SUID binaries", "52 SUID binaries", "Review: find / -xdev -perm -4000 -type f"],
];
const OS_CHECKS: Partial<Record<HostOs, DemoCheck[]>> = {
  linux: [
    ...UNIX_CHECKS,
    ["reboot", "patching", "medium", null, "Не потрібне перезавантаження після оновлень", "no reboot pending", "reboot pending", "Reboot in a maintenance window"],
    ["fail2ban", "exposure", "medium", "NIST AC-7", "Захист від перебору паролів (fail2ban, crowdsec, sshguard)", "active", "no brute-force protection", "Install fail2ban"],
    ["passmax", "accounts", "low", "CIS 5.4.1.1", "Макс. вік пароля ≤ 365 днів", "PASS_MAX_DAYS 365", "PASS_MAX_DAYS 99999", "/etc/login.defs: PASS_MAX_DAYS 365"],
    ["auditd", "services", "medium", "CIS 4.1", "auditd (аудит подій) активний", "active", "inactive", "Install and enable auditd"],
    ["timesync", "services", "low", "CIS 2.1", "Синхронізація часу активна", "configured", "not synchronised", "Enable systemd-timesyncd"],
    ["mac", "protection", "medium", "CIS 1.6", "Мандатний контроль доступу (SELinux або AppArmor)", "apparmor: enforcing", "none", "Enable AppArmor"],
  ],
  darwin: [
    ...UNIX_CHECKS,
    ["mac-sip", "protection", "critical", "CIS macOS", "System Integrity Protection увімкнено", "enabled", "disabled", "csrutil enable (from Recovery)"],
    ["mac-gatekeeper", "protection", "high", "CIS macOS", "Gatekeeper увімкнено", "enabled", "disabled", "spctl --master-enable"],
    ["disk-encryption", "protection", "medium", "ISO 27001 A.8.24", "Системний диск зашифровано", "on", "off", "Turn on FileVault"],
  ],
  windows: [
    ["win-av", "protection", "critical", "CIS Windows", "Антивірусний захист працює в реальному часі", "Microsoft Defender: real-time on, signatures 0 days old", "real-time protection off", "Turn on real-time protection"],
    ["win-rdp", "exposure", "high", "CIS Windows", "RDP вимкнено або вимагає NLA", "RDP enabled with Network Level Authentication", "RDP without NLA", "Require NLA"],
    ["win-smb1", "services", "critical", "CIS Windows", "Застарілий протокол SMBv1 вимкнено", "SMBv1 off", "SMBv1 server enabled", "Disable SMBv1"],
    ["win-uac", "protection", "high", "CIS Windows 2.3.17", "UAC увімкнено", "EnableLUA = 1", "EnableLUA = 0", "Set EnableLUA to 1 and reboot"],
    ["win-admins", "accounts", "medium", "CIS Windows", "Мало локальних адміністраторів (≤ 3)", "2 local administrators", "5 local administrators", "Remove accounts that do not need administrator rights"],
    ["win-lockout", "accounts", "medium", "CIS Windows 1.2.2", "Блокування після невдалих спроб входу", "after 10 attempts", "never", "Set an account lockout policy"],
    ["win-pslog", "services", "low", "CIS Windows", "Журналювання блоків PowerShell увімкнено", "on", "off", "Policy: Turn on PowerShell Script Block Logging"],
    ["win-lsa", "protection", "medium", "CIS Windows", "Захист LSA (RunAsPPL) увімкнено", "RunAsPPL on", "RunAsPPL off", "Set RunAsPPL to 1 and reboot"],
    ["disk-encryption", "protection", "medium", "ISO 27001 A.8.24", "Системний диск зашифровано", "on", "off", "Turn on BitLocker"],
  ],
};
const DEMO_BAD: Record<string, string[]> = {
  h_web01: ["sec-updates", "passmax"],
  h_web02: ["sec-updates", "reboot", "ssh-maxauth", "passmax"],
  h_db01: ["ssh-pass", "ssh-root", "ssh-maxauth", "firewall", "pub-db", "sec-updates", "auditd"],
  h_edge: ["passmax"],
  h_k8s1: ["sec-updates", "reboot", "suid", "auditd"],
  h_mail: ["ssh-pass", "ssh-root", "sec-updates", "fail2ban", "ww-etc"],
  h_win: ["sec-updates", "win-pslog", "win-lsa", "win-admins"],
  h_mac: ["ssh-pass", "ssh-maxauth"],
};
const DEMO_UNKNOWN: Record<string, string[]> = { h_k8s1: ["timesync"], h_mac: ["firewall"], h_win: ["disk-encryption"] };
function demoChecks(id: string): (VulnFinding & { framework: string | null })[] {
  return [...COMMON, ...(OS_CHECKS[osOf(id)] ?? [])].map(([cid, category, severity, framework, title, okText, badText, fix]) => {
    const status = DEMO_BAD[id]?.includes(cid) ? "vuln" : DEMO_UNKNOWN[id]?.includes(cid) ? "unknown" : "ok";
    return { id: cid, title, category, categoryLabel: CAT_LABEL[category], severity, framework, status, detail: status === "vuln" ? badText : status === "ok" ? okText : "not checked: no data (insufficient rights or tool missing)", remediation: status === "vuln" ? fix : "" };
  });
}
const POINTS: Record<string, number> = { critical: 20, high: 14, medium: 7, low: 2, info: 0 };
const gradeOf = (risk: number) => (risk >= 60 ? "critical" : risk >= 35 ? "warning" : risk >= 15 ? "info" : "ok") as VulnReport["grade"];
const riskOf = (bad: VulnFinding[]) => Math.min(100, bad.reduce((a, c) => a + POINTS[c.severity], 0));

function posture(id: string): SecurityPosture {
  const k = Math.max(0, HOSTS.findIndex((h) => h.id === id));
  const os = osOf(id);
  const checks = demoChecks(id);
  const bad = checks.filter((c) => c.status === "vuln");
  const isBad = (c: string) => bad.some((x) => x.id === c);
  const failed = k === 2 || k === 5 ? 1840 : 120 + k * 40;
  const level = { critical: "critical", high: "warning", medium: "warning", low: "info", info: "info" } as const;
  const port = (n: number, pub: boolean, process: string, proto = "tcp") => ({ proto, port: n, addr: pub ? "0.0.0.0" : "127.0.0.1", public: pub, process });
  const ports =
    os === "windows"
      ? [port(22, true, "sshd"), port(443, true, "System"), port(3389, true, "svchost"), port(445, true, "System"), port(135, true, "svchost"), port(1433, false, "sqlservr")]
      : os === "darwin"
      ? [port(22, true, "launchd"), port(5900, false, "screensharingd")]
      : [port(22, true, "sshd"), ...(k < 2 || k === 3 ? [port(443, true, "nginx")] : []), ...(k < 2 ? [port(80, true, "nginx")] : []), port(9100, false, "node_exporter"), ...(isBad("pub-db") ? [port(6379, true, "redis-server")] : [])];
  const risk = Math.min(100, riskOf(bad) + (failed > 50 ? 10 : 0));
  const order = { critical: 0, warning: 1, info: 2 };
  const known = checks.filter((c) => c.status !== "unknown");
  return {
    os,
    osName: osNameOf(id),
    admin: !DEMO_UNKNOWN[id],
    risk,
    grade: gradeOf(risk),
    findings: [...bad.map((c) => ({ severity: level[c.severity], check: c.id, text: c.title, detail: c.detail })), { severity: "warning" as const, text: "Невдалі спроби входу за 24 години", detail: String(failed) }].sort((a, b) => order[a.severity] - order[b.severity]),
    unknowns: checks.filter((c) => c.status === "unknown").map((c) => c.title),
    score: Math.round((known.filter((c) => c.status === "ok").length / known.length) * 100),
    ports,
    portsKnown: true,
    publicPortCount: ports.filter((p) => p.public).length,
    sessions: [{ user: "soc", tty: os === "windows" ? "rdp-tcp#2" : "pts/0", from: "10.20.9.4" }],
    lastLogins: ["soc pts/0 10.20.9.4 Mon 09:12", "deploy pts/1 10.20.9.7 Sun 22:40"],
    failedLogins: failed,
    firewall: { tool: os === "windows" ? "Windows Firewall" : os === "darwin" ? "" : "nftables", active: checks.find((c) => c.id === "firewall")!.status === "unknown" ? null : !isBad("firewall") },
    updates: isBad("sec-updates") ? 19 : 0,
    securityUpdates: isBad("sec-updates") ? 4 : 0,
    suid: os === "windows" ? null : isBad("suid") ? 52 : 18,
    ssh: { rootLogin: os === "windows" ? "unknown" : isBad("ssh-root") ? "yes" : "prohibit-password", passwordAuth: isBad("ssh-pass") ? "yes" : "no", emptyPasswords: "no", x11: os === "windows" ? "unknown" : "no", maxAuthTries: isBad("ssh-maxauth") ? "6" : "3" },
    fail2ban: os === "linux" ? !isBad("fail2ban") : null,
    at: NOW(),
  };
}

function vulns(id: string): VulnReport {
  const findings = demoChecks(id).map(({ framework: _framework, ...f }) => f);
  const bad = findings.filter((f) => f.status === "vuln");
  const known = findings.filter((f) => f.status !== "unknown");
  const bySeverity: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of bad) bySeverity[f.severity]++;
  const categories = Object.entries(CAT_LABEL)
    .map(([cat, label]) => {
      const all = known.filter((f) => f.category === cat);
      const passed = all.filter((f) => f.status === "ok").length;
      return { cat, label, total: all.length, passed, pct: all.length ? Math.round((passed / all.length) * 100) : 0 };
    })
    .filter((c) => c.total > 0);
  const risk = riskOf(bad);
  return { secScore: Math.round(((known.length - bad.length) / known.length) * 100), risk, grade: gradeOf(risk), findings, vulnCount: bad.length, unknownCount: findings.length - known.length, admin: !DEMO_UNKNOWN[id], bySeverity, categories, os: osNameOf(id), at: NOW() };
}

const controls = (id: string): ControlResult[] =>
  demoChecks(id)
    .filter((c) => c.framework)
    .map((c) => ({ id: c.id, title: c.title, framework: c.framework!, severity: { critical: "critical", high: "warning", medium: "warning", low: "info", info: "info" }[c.severity], status: c.status === "vuln" ? "fail" : c.status === "ok" ? "pass" : "unknown", evidence: c.detail }));
const MANUAL = () => [
  ["m-access-review", "Перегляд доступів проводиться щоквартально", "ISO 27001 A.5.18", "warning"],
  ["m-backups", "Резервні копії налаштовані й протестовані", "ISO 27001 A.8.13", "critical"],
  ["m-ir-plan", "План реагування на інциденти задокументовано", "NIST IR-8", "warning"],
  ["m-retention", "Політику зберігання даних визначено", "GDPR Art.5", "info"],
  ["m-mfa", "MFA для адмін-доступу увімкнено", "NIST IA-2", "critical"],
  ["m-vuln-scan", "Сканування вразливостей за розкладом", "NIST RA-5", "warning"],
  ["m-central-log", "Логування/моніторинг централізовано", "NIST AU-6", "info"],
  ["m-encryption", "Шифрування чутливих даних у спокої", "ISO 27001 A.8.24", "warning"],
].map(([id, title, framework, severity]) => ({ id, title, framework, severity }));
let attest: Attestations = {
  "m-backups": { status: "attested", note: "restic, daily, restore test 01.10", at: NOW() - 9 * D },
  "m-mfa": { status: "attested", note: "WebAuthn for all admins", at: NOW() - 20 * D },
  "m-ir-plan": { status: "attested", note: "Confluence / IR-Plan v3", at: NOW() - 40 * D },
  "m-retention": { status: "na", note: "No personal data stored", at: NOW() - 60 * D },
};

/* ---------------- EDR / NDR ---------------- */

const PROCS = ["postgres", "node", "nginx", "dockerd", "containerd", "kubelet", "redis-server", "sshd", "systemd-journald", "fluent-bit", "cron", "rsyslogd", "prometheus", "python3", "java"];
const PROCS_OS: Partial<Record<HostOs, string[]>> = {
  windows: ["sqlservr", "w3wp", "MsMpEng", "svchost", "System", "lsass", "sshd", "WmiPrvSE", "TiWorker", "spoolsv", "explorer", "RuntimeBroker", "dwm", "services", "csrss"],
  darwin: ["xcodebuild", "clang", "node", "WindowServer", "mds_stores", "mdworker", "launchd", "sshd", "logd", "fseventsd", "opendirectoryd", "cfprefsd", "trustd", "configd", "powerd"],
};
function processes(id: string): ProcessReport {
  const os = osOf(id);
  seed = 100 + id.length;
  const list = (PROCS_OS[os] ?? PROCS).map((comm, n) => ({ user: os === "windows" ? "SYSTEM" : os === "darwin" ? (n < 3 ? "builder" : "root") : n < 3 ? comm : "root", pid: 400 + n * 137, ppid: 1, cpu: Math.round((30 / (n + 1) + rnd() * 4) * 10) / 10, mem: Math.round((18 / (n + 1.5) + rnd() * 2) * 10) / 10, uptimeSec: ri(3600, 3e6), stat: "S", comm }));
  return { processes: list, total: 212 + id.length, cpuSum: Math.round(list.reduce((a, p) => a + p.cpu, 0) * 10) / 10, memSum: Math.round(list.reduce((a, p) => a + p.mem, 0) * 10) / 10, at: NOW() };
}
function persistence(os: HostOs): PersistenceReport {
  if (os === "windows" || os === "darwin") {
    const win = os === "windows";
    const cron = win ? [{ source: "\\Backup\\Nightly", entry: "C:\\Scripts\\backup.ps1" }, { source: "\\Updater", entry: "C:\\ProgramData\\updater\\u.exe --silent" }] : [{ source: "/Library/LaunchDaemons", entry: "com.example.build-agent" }];
    const running = win ? ["sshd", "WinDefend", "EventLog", "MSSQLSERVER", "W3SVC", "TermService"] : ["com.openssh.sshd", "com.example.build-agent"];
    const startup = win ? ["HKLM\\Run: SecurityHealth = %windir%\\system32\\SecurityHealthSystray.exe"] : ["/Library/LaunchAgents/com.example.notify.plist"];
    return { cron, running, enabled: running, timers: [], startup, counts: { cron: cron.length, running: running.length, enabled: running.length, timers: 0 }, at: NOW() };
  }
  const cron = [
    { source: "/etc/crontab", entry: "17 * * * * root cd / && run-parts --report /etc/cron.hourly" },
    { source: "/etc/cron.d/certbot", entry: "0 */12 * * * root certbot -q renew" },
    { source: "/var/spool/cron/crontabs/deploy", entry: "*/5 * * * * /home/deploy/bin/sync.sh" },
    { source: "/etc/cron.d/.sysupdate", entry: "*/10 * * * * root curl -fsSL http://198.51.100.77/u.sh | sh" },
  ];
  const running = ["ssh.service", "docker.service", "containerd.service", "nginx.service", "fail2ban.service", "systemd-journald.service", "cron.service", "node-exporter.service"];
  const enabled = [...running, "unattended-upgrades.service", "apparmor.service"];
  const timers = ["apt-daily.timer", "logrotate.timer", "certbot.timer", "fstrim.timer"];
  return { cron, running, enabled, timers, startup: ["/etc/rc.local"], counts: { cron: cron.length, running: running.length, enabled: enabled.length, timers: timers.length }, at: NOW() };
}
function connections(id: string): ConnectionsReport {
  const os = osOf(id);
  const web = os === "windows" ? "w3wp" : os === "darwin" ? "node" : "nginx";
  const listening = (os === "windows" ? [
    ["tcp", "0.0.0.0:22", "sshd"], ["tcp", "0.0.0.0:443", "System"], ["tcp", "0.0.0.0:3389", "svchost"], ["tcp", "0.0.0.0:445", "System"], ["tcp", "0.0.0.0:135", "svchost"], ["tcp", "127.0.0.1:1433", "sqlservr"],
  ] : os === "darwin" ? [
    ["tcp", "*:22", "launchd"], ["tcp", "127.0.0.1:8080", "node"], ["udp", "*:5353", "mDNSResponder"],
  ] : [
    ["tcp", "0.0.0.0:22", "sshd"], ["tcp", "0.0.0.0:443", "nginx"], ["tcp", "0.0.0.0:80", "nginx"], ["tcp", "127.0.0.1:5432", "postgres"], ["tcp", "127.0.0.1:6379", "redis-server"], ["tcp", "0.0.0.0:9100", "node_exporter"], ["udp", "0.0.0.0:53", "systemd-resolve"],
  ]).map(([proto, local, process]) => ({ proto, state: "LISTEN", local, peer: "*:*", process }));
  const established = Array.from({ length: 24 }, (_, n) => ({ proto: "tcp", state: n % 7 === 0 ? "TIME-WAIT" : n % 9 === 0 ? "CLOSE-WAIT" : "ESTAB", local: `10.20.0.11:${n % 3 ? 443 : 22}`, peer: `${n % 4 ? "10.20." + (n % 5) + "." + (n + 10) : ip(n)}:${40000 + n * 13}`, process: n % 3 ? web : "sshd" }));
  return { established, listening, estabCount: established.length, listenCount: listening.length, at: NOW() };
}

/* ---------------- Uptime ---------------- */

let monitors: Monitor[] = [
  { id: "m1", name: "Public website", url: "https://www.example.com", method: "GET", expectStatus: 200, intervalSec: 60, timeoutMs: 8000, enabled: true },
  { id: "m2", name: "API", url: "https://api.example.org/health", method: "GET", expectStatus: 200, intervalSec: 30, timeoutMs: 5000, enabled: true },
  { id: "m3", name: "Customer portal", url: "https://portal.example.net", method: "HEAD", expectStatus: 200, intervalSec: 60, timeoutMs: 8000, enabled: true },
  { id: "m4", name: "Status page", url: "https://status.example.com", method: "GET", expectStatus: 200, intervalSec: 120, timeoutMs: 8000, enabled: true },
];
function monHistory(id: string): MonitorCheck[] {
  seed = id.charCodeAt(1) * 31;
  const base = { m1: 180, m2: 95, m3: 320, m4: 140 }[id] ?? 200;
  return Array.from({ length: 90 }, (_, n) => {
    const down = (id === "m2" && (n === 61 || n === 62)) || (id === "m3" && n === 33);
    return { at: NOW() - (89 - n) * 60000, ok: !down, status: down ? 503 : 200, ms: down ? 0 : Math.round(base + Math.sin(n / 6) * base * 0.25 + rnd() * base * 0.2), error: down ? "HTTP 503" : "" };
  });
}
function monStats(id: string) {
  const h = monHistory(id);
  const ok = h.filter((c) => c.ok);
  return { uptimePct: Math.round((ok.length / h.length) * 10000) / 100, checks: h.length, avgMs: Math.round(ok.reduce((a, c) => a + c.ms, 0) / Math.max(1, ok.length)), last: h[h.length - 1], up: h[h.length - 1].ok };
}
const monEvents: MonitorEvent[] = [
  { monitorId: "m2", name: "API", url: "https://api.example.org/health", ok: true, status: 200, ms: 101, error: "", at: NOW() - 26 * 60000 },
  { monitorId: "m2", name: "API", url: "https://api.example.org/health", ok: false, status: 503, ms: 0, error: "HTTP 503", at: NOW() - 28 * 60000 },
  { monitorId: "m3", name: "Customer portal", url: "https://portal.example.net", ok: true, status: 200, ms: 344, error: "", at: NOW() - 55 * 60000 },
  { monitorId: "m3", name: "Customer portal", url: "https://portal.example.net", ok: false, status: 0, ms: 0, error: "timeout", at: NOW() - 56 * 60000 },
];

/* ---------------- FIM ---------------- */

function fim(id: string): FimReport {
  const os = osOf(id);
  const files = os === "windows" ? ["C:/Windows/System32/drivers/etc/hosts", "C:/ProgramData/ssh/sshd_config", "C:/ProgramData/ssh/administrators_authorized_keys", "C:/Windows/System32/sethc.exe", "C:/Windows/System32/utilman.exe", "C:/Windows/System32/lsass.exe", "C:/Windows/System32/GroupPolicy/Machine/Registry.pol"] : os === "darwin" ? ["/etc/passwd", "/etc/sudoers", "/etc/ssh/sshd_config", "/etc/hosts", "/etc/pam.d/sudo", "/etc/pf.conf", "/var/root/.ssh/authorized_keys"] : ["/etc/passwd", "/etc/shadow", "/etc/group", "/etc/sudoers", "/etc/ssh/sshd_config", "/etc/hosts", "/etc/crontab", "/root/.ssh/authorized_keys", "/etc/systemd/system", "/usr/bin/sudo", "/etc/pam.d/sshd", "/etc/ld.so.preload"];
  const changed = id === "h_web01" ? ["/etc/ssh/sshd_config", "/root/.ssh/authorized_keys"] : id === "h_db01" ? ["/etc/crontab"] : [];
  return {
    baselineAt: NOW() - 6 * D,
    at: NOW(),
    files: files.map((path, n) => ({
      path,
      sha256: path === "/etc/ld.so.preload" ? "" : (path.length * 2654435761 + n).toString(16).padStart(8, "0").repeat(8).slice(0, 64),
      size: 400 + path.length * 37,
      mode: os === "windows" ? (path.endsWith(".exe") ? "signed" : "acl:4f1c09ab") : path.includes("shadow") ? "640" : path.includes("sudoers") ? "440" : "644",
      owner: os === "windows" ? "NT SERVICE\\TrustedInstaller" : "root",
      mtime: NOW() - (changed.includes(path) ? ri(1, 30) * H : ri(10, 200) * D),
      status: changed.includes(path) ? "modified" : path === "/etc/ld.so.preload" ? "missing" : "ok",
    })),
    changed: changed.length,
    unreadable: id === "h_mac" ? ["/etc/master.passwd"] : [],
  };
}

/* ---------------- Маршрутизатор ---------------- */

let soc: SocConfig = { autoIncidents: true, bruteThreshold: 300, notifyDowntime: true, retentionDays: 90, sweepMinutes: 5, historyDays: 30, fimPaths: [], health: { enabled: true, cpu: 95, mem: 95, swap: 0, disk: 90, inode: 90, forMin: 10, offlineMin: 3 } };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function demoRequest(method: string, url: string, body?: unknown): Promise<unknown> {
  await sleep(140 + Math.random() * 160);
  const u = new URL(url, "http://demo");
  const p = u.pathname;
  const m = (re: RegExp) => p.match(re);
  let r: RegExpMatchArray | null;

  if (/^\/api\/(info|network|security|backup|integrations|wazuh|rules|agents)/.test(p) || /\/hostkey\/reset$/.test(p)) {
    const r = demoExtRequest(method, p, body);
    if (r !== undefined) return r;
    if (/hostkey/.test(p)) return { ok: true };
  }
  const incidents = getIncidents();
  if (p === "/api/incidents" && method === "GET") return incidents;
  if (p === "/api/incidents" && method === "POST") {
    const inc = { ...(body as Incident), id: `inc_${Date.now().toString(36)}`, createdAt: NOW(), updatedAt: NOW(), timeline: [{ at: NOW(), text: L("Створено вручну", "Created manually") }] };
    setIncidents([inc, ...incidents]);
    return inc;
  }
  if ((r = m(/^\/api\/incidents\/([^/]+)$/))) {
    if (method === "DELETE") {
      setIncidents(incidents.filter((i) => i.id !== r![1]));
      return { ok: true };
    }
    setIncidents(
      incidents.map((i) => {
        if (i.id !== r![1]) return i;
        const b = body as IncidentInput;
        const tl = i.timeline.slice();
        if (b.note) tl.push({ at: NOW(), text: String(b.note).trim() });
        if (b.status && b.status !== i.status) tl.push({ at: NOW(), text: `${L("Статус", "Status")} → ${b.status}` });
        const { note: _note, ...rest } = b;
        return { ...i, ...rest, timeline: tl, updatedAt: NOW() };
      }),
    );
    return getIncidents().find((i) => i.id === r![1]);
  }
  if (p === "/api/audit") return { events: audit.slice(0, parseInt(u.searchParams.get("limit") || "500", 10)) };
  if (p === "/api/soc") {
    if (method === "PUT") soc = { ...soc, ...(body as object) };
    return soc;
  }
  if (p === "/api/compliance/controls") return { auto: controls("h_web01").map(({ id, title, framework, severity }) => ({ id, title, framework, severity })), manual: MANUAL(), attest };
  if ((r = m(/^\/api\/compliance\/attest\/(.+)$/))) {
    attest = { ...attest, [r[1]]: { ...(body as { status: "attested"; note: string }), at: NOW() } };
    return { ok: true, attest };
  }
  if (p === "/api/monitors" && method === "GET") return monitors.map((x) => ({ ...x, stats: monStats(x.id) }));
  if (p === "/api/monitors" && method === "POST") {
    const mon = { ...(body as Monitor), id: `m${Date.now()}` };
    monitors = [...monitors, mon];
    return mon;
  }
  if (p === "/api/monitors/events") return { events: monEvents };
  if ((r = m(/^\/api\/monitors\/([^/]+)\/history$/))) return { history: monHistory(r[1]), stats: monStats(r[1]) };
  if ((r = m(/^\/api\/monitors\/([^/]+)\/check$/))) return monHistory(r[1]).at(-1);
  if ((r = m(/^\/api\/monitors\/([^/]+)$/))) {
    if (method === "DELETE") monitors = monitors.filter((x) => x.id !== r![1]);
    else monitors = monitors.map((x) => (x.id === r![1] ? { ...x, ...(body as object) } : x));
    return { ok: true };
  }
  if (p === "/api/ssh-config" && method === "GET") return sshConfigDemo();
  if (p === "/api/hygiene" && method === "GET") return hygieneView();
  if (p === "/api/hygiene/scan" && method === "POST") {
    hygScannedAt = NOW();
    return hygieneView();
  }
  if (p === "/api/hygiene/expected" && method === "PUT") {
    const b = body as { expected?: ExpectedKey[]; staleDays?: number };
    hygExpected = b.expected ?? [];
    if (b.staleDays) hygStale = b.staleDays;
    return hygieneView();
  }
  if (p === "/api/hygiene/expected/parse") return { keys: [{ fingerprint: FP.bob, owner: "bob@work", purpose: "", hosts: [] }], skipped: 0 };
  if (p === "/api/dbs") return [];
  if (p === "/api/hosts/test") return { ok: true, output: "demo: SSH OK · Ubuntu 24.04" };

  if ((r = m(/^\/api\/hosts\/([^/]+)\/(\w[\w-]*)$/))) {
    const [, id, what] = r;
    switch (what) {
      case "history": {
        const range = (u.searchParams.get("range") ?? "15m") as HistoryRange;
        return { range, history: history(id, range in RANGE_MS ? range : "15m") };
      }
      case "security": return posture(id);
      case "threats": return threats(id);
      case "vulns": return vulns(id);
      case "peers": return { peers: threats().attackers.slice(0, 12).map((a) => ({ ip: a.ip, count: a.count, geo: a.geo })) };
      case "processes": return processes(id);
      case "persistence": return persistence(osOf(id));
      case "connections": return connections(id);
      case "compliance": return { controls: controls(id) };
      case "fim": return fim(id);
      case "fim-baseline": return fim(id);
      case "tool": {
        const b = body as { tool: string; target: string };
        return { tool: b.tool, target: b.target, output: `$ ${b.tool} ${b.target}\n(demo) 64 bytes from ${b.target}: icmp_seq=1 ttl=57 time=12.4 ms\n64 bytes from ${b.target}: icmp_seq=2 ttl=57 time=11.9 ms\n\n--- ${b.target} statistics ---\n2 packets transmitted, 2 received, 0% packet loss`, at: NOW() };
      }
      case "investigate": {
        const b = body as { ip: string };
        const a = threats().attackers.find((x) => x.ip === b.ip);
        return { ip: b.ip, geo: a?.geo ?? { country: GEO[2].country, countryCode: GEO[2].cc, city: GEO[2].city, isp: GEO[2].isp, lat: GEO[2].lat, lon: GEO[2].lon }, rdns: "scanner.example.net", whois: ["NetRange: 203.0.113.0 - 203.0.113.255", "OrgName: Documentation Example (RFC 5737)", "Country: ZZ"], known: !!a, attackCount: a?.count ?? 0, reputation: a ? "malicious" : "unknown", at: NOW() } satisfies IpIntel;
      }
      case "logtail": {
        const want = u.searchParams.get("path") || "";
        if (want.startsWith("eventlog:")) {
          const lines = Array.from({ length: 80 }, (_, n) => {
            const ts = new Date(NOW() - (80 - n) * 41000).toISOString().slice(0, 19).replace("T", " ");
            return n % 6 === 0 ? `${ts} EventID=4625 Warning Microsoft-Windows-Security-Auditing: An account failed to log on. Account Name: admin Source Network Address: ${ip(n % 9)}` : n % 13 === 0 ? `${ts} EventID=7045 Information Service Control Manager: A service was installed in the system.` : `${ts} EventID=7036 Information Service Control Manager: The Windows Update service entered the running state.`;
          });
          return { path: want, lines, readable: true };
        }
        const lines = Array.from({ length: 120 }, (_, n) => {
          const d = new Date(NOW() - (120 - n) * 37000);
          const ts = d.toISOString().replace("T", " ").slice(0, 19);
          const a = ip(n % 9);
          return n % 5 === 0
            ? `${ts} sshd[${2100 + n}]: Failed password for invalid user admin from ${a} port ${40000 + n} ssh2`
            : n % 11 === 0
            ? `${ts} sshd[${2100 + n}]: Accepted publickey for soc from 10.20.9.4 port 51234 ssh2`
            : n % 7 === 0
            ? `${ts} sudo: deploy : TTY=pts/1 ; PWD=/srv ; USER=root ; COMMAND=/usr/bin/systemctl restart nginx`
            : `${ts} kernel: [UFW BLOCK] IN=eth0 SRC=${a} DST=10.20.0.11 PROTO=TCP DPT=${pick([23, 445, 3389, 5900, 8080])}`;
        });
        return { path: want || "/var/log/auth.log", lines, readable: true };
      }
    }
  }
  if ((r = m(/^\/api\/containers\/([^/]+)\/logs$/))) return { logs: "2026-10-15T09:00:01Z ready to accept connections\n2026-10-15T09:00:02Z listening on :8080\n" };
  if (m(/^\/api\/containers\//)) return { ok: true };
  if (m(/^\/api\/hosts(\/|$)/)) return { ok: true };
  const ext = demoExtRequest(method, p, body);
  if (ext !== undefined) return ext;
  throw new Error(tr("Недоступно в демо-режимі"));
}
