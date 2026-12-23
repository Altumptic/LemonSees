import { settingsStore } from "./settings";

export type HostOs = "linux" | "darwin" | "freebsd" | "openbsd" | "netbsd" | "windows";
/** Пороги сповіщень про стан; 0 — перевірку вимкнено. У хоста — лише поля, що відрізняються від загальних. */
export type HealthLimits = { enabled?: boolean; cpu?: number; mem?: number; swap?: number; disk?: number; inode?: number; forMin?: number; offlineMin?: number };

export type HostStatus = "online" | "connecting" | "offline" | "error";

export type ContainerState = "running" | "restarting" | "paused" | "exited" | "created" | "dead";

export type Metrics = {
  cpu: number | null;
  memTotalMb: number;
  memUsedMb: number;
  memPct: number;
  diskTotalKb: number;
  diskUsedKb: number;
  diskPct: number;
  uptimeSec: number;
  load1: number | null; // у Windows такого показника немає
  swapTotalMb?: number;
  swapUsedMb?: number;
  disks?: { mount: string; fs: string; totalKb: number; usedKb: number; pct: number }[];
  inodePct?: number | null;
  os?: HostOs;
  osName?: string;
  kernel: string;
  cores: number;
  hostname?: string;
  netRxBps?: number;
  netTxBps?: number;
  netRxTotal?: number;
  netTxTotal?: number;
  connections?: number;
};

export type Container = {
  id: string;
  name: string;
  image: string;
  state: ContainerState;
  status: string;
  ports: string;
  cpuPct: number;
  memUsedMb: number;
  memLimitMb: number;
};

export type NetworkItem = { id: string; name: string; driver: string; scope: string };
export type Volume = { name: string; driver: string; scope: string; mountpoint: string };

export type HostState = {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
  authType: "key" | "password";
  keyPath: string;
  interval: number;
  hasPassword: boolean;
  status: HostStatus;
  error: string;
  metrics: Metrics | null;
  containers: Container[];
  networks: NetworkItem[];
  volumes: Volume[];
  dockerVersion: string;
  updatedAt: number;
  jumpHostId?: string;
  proxy?: ProxyPublic;
  hostKey?: string;
  tags?: string[];
  health?: HealthLimits;
  /** Активні тривоги про стан: "cpu", "mem", "disk:/data", "offline"… */
  alerts?: string[];
};

export type HostInput = {
  name: string;
  host: string;
  port: number;
  user: string;
  authType: "key" | "password";
  keyPath: string;
  passphrase: string;
  password: string;
  interval: number;
  jumpHostId?: string;
  proxy?: ProxyInput;
  resetHostKey?: boolean;
  /** Відбиток із `ssh-keygen -lf` на сервері: закріплюється до першого підключення. */
  expectedHostKey?: string;
  tags?: string[];
  health?: HealthLimits;
};

/** Хост із ~/.ssh/config машини, де працює Glinko (імпорт; див. server/sshconfig.js). */
export type SshConfigEntry = {
  alias: string;
  host: string;
  user: string;
  userSource: "config" | "local";
  port: number;
  keyPath: string;
  keySource: "config" | "default" | "none";
  keyExists: boolean;
  proxyJump: string;
  /** Аліас іншого запису, через який іде підключення (бастіон), або порожньо. */
  jumpAlias: string;
  ready: boolean;
  /** Англійські причини, чому хост не можна імпортувати як є. */
  reasons: string[];
};
export type SshConfigView = { path: string; found: boolean; entries: SshConfigEntry[]; skipped: number; warnings: string[] };

/* ---------------- Бази даних ---------------- */

export type DbType = string; // id рушія з реєстру engines.ts

export type DbConn = {
  id: string;
  hostId: string;
  name: string;
  type: DbType;
  dbHost: string;
  dbPort: number;
  user: string;
  database: string;
  dbFile: string;
  hasPassword: boolean;
};

export type DbInput = {
  hostId: string;
  name: string;
  type: DbType;
  dbHost: string;
  dbPort: number;
  user: string;
  database: string;
  dbFile: string;
  password: string;
};

export type DetectedDb = {
  type: DbType;
  dbHost: string;
  dbPort: number;
  dbFile?: string;
  name: string;
  source: string;
};

export type DbColumn = { name: string; type: string; pk: boolean };
export type DbTable = { schema: string; name: string; columns: DbColumn[] };
export type RedisKey = { key: string; type: string };

export type DbSchema =
  | { kind: "sql"; tables: DbTable[] }
  | { kind: "redis"; dbsize: number; keys: RedisKey[]; info: Record<string, string> }
  | { kind: "http"; hints: string[] };

export type QueryResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  command: string;
};

export type TableResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  total: number;
};

/* ---------------- SOC / GRC ---------------- */

export type Finding = { severity: "critical" | "warning" | "info"; text: string; detail?: string; check?: string };

export type SecurityPosture = {
  risk: number;
  grade: "ok" | "info" | "warning" | "critical";
  os?: HostOs;
  osName?: string;
  admin?: boolean; // чи мав обліковий запис права, щоб перевірити все
  score?: number;
  unknowns?: string[]; // перевірки, які не вдалося виконати
  findings: Finding[];
  ports: { proto: string; port: number; addr: string; public: boolean; process?: string }[];
  portsKnown?: boolean;
  publicPortCount: number;
  sessions: { user: string; tty: string; from: string }[];
  lastLogins: string[];
  // null — не вдалося дізнатися (немає прав або команди): це не 0 і не «вимкнено»
  failedLogins: number | null;
  firewall: { tool: string; active: boolean | null };
  updates: number | null;
  securityUpdates?: number | null;
  suid: number | null;
  ssh: { rootLogin: string; passwordAuth: string; emptyPasswords: string; x11: string; maxAuthTries: string };
  fail2ban: boolean | null;
  at: number;
};

export type ControlDef = { id: string; title: string; framework: string; severity: string };
export type ControlResult = ControlDef & { status: "pass" | "fail" | "unknown"; evidence: string };
export type Attestation = { status: "attested" | "na" | "failed"; note: string; at: number };
export type Attestations = Record<string, Attestation>;

export type Incident = {
  id: string;
  title: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  status: "open" | "investigating" | "mitigated" | "closed";
  hostId: string;
  assignee: string;
  detail: string;
  category: string;
  createdAt: number;
  updatedAt: number;
  timeline: { at: number; text: string }[];
  /** Ключ правила, що створило автоінцидент ("ssh-bruteforce", "ssh-suspect:хост:ip:user", "health:cpu"…); порожній у ручних. */
  rule?: string;
  auto?: boolean;
  /** Необовʼязково: двигун поки їх не заповнює (демо так). Без них сторінка бере адреси, число невдалих входів і техніку з тексту. */
  events?: number;
  ips?: string[];
  technique?: string;
  /** Рядки журналу, що підтверджують інцидент. */
  evidence?: string[];
};

export type IncidentInput = {
  title: string;
  severity: Incident["severity"];
  status: Incident["status"];
  hostId: string;
  assignee: string;
  detail: string;
  category: string;
  note?: string;
};

export type AuditEvent = { at: number; actor: string; action: string; target: string; meta: Record<string, unknown> };

export type Geo = { country: string; countryCode: string; city: string; isp: string; lat?: number; lon?: number };
export type Attacker = { ip: string; count: number; geo: Geo | null; firstMs?: number | null; lastMs?: number | null; users?: number; private?: boolean };
export type Suspect = { ip: string; user: string; method: string; accepted_ms: number | null; failures_before: number };
export type ThreatReport = {
  attackers: Attacker[];
  users: { user: string; count: number }[];
  accepted: { ip: string; count: number; user?: string; method?: string; private?: boolean }[];
  countries: { cc: string; country: string; count: number }[];
  total: number;
  uniqueIps: number;
  at: number;
  /** Успішний вхід після серії невдалих з тієї ж адреси (лише коли працює Rust-ядро). */
  suspects?: Suspect[];
  /** Спроб на годину за 48 год, від найстарішої до найновішої. */
  hourly?: number[];
  engine?: "rust-wasm" | "js";
  /** Чи бачимо журнал входів: denied — немає прав, partial — лише частину джерел. */
  source?: "ok" | "partial" | "denied";
  truncated?: boolean;
};
export type SocConfig = {
  autoIncidents: boolean;
  bruteThreshold: number;
  suspectAllow?: string[]; // адреси й мережі (CIDR), для яких не створюються інциденти про підозрілий вхід
  hygieneHours?: number; // як часто (год) двигун сам скануватиме SSH-гігієну; 0 — вимкнено
  suspectThreshold?: number; // скільки невдалих спроб з однієї адреси перед успішним входом робить його підозрілим
  notifyDowntime?: boolean; // desktop-сповіщення про даунтайм моніторів
  retentionDays?: number; // скільки днів тримати аудит
  incidentRetentionDays?: number; // через скільки днів видаляти закриті інциденти; 0 — не видаляти
  sweepMinutes?: number; // як часто перевіряти брутфорс
  lang?: "uk" | "en"; // мова інцидентів і сповіщень
  historyDays?: number; // скільки днів зберігати історію метрик
  fimPaths?: string[]; // власні файли під контролем цілісності
  health?: HealthLimits;
};

/* ---------------- FIM (контроль цілісності файлів) ---------------- */

export type FimFile = {
  path: string;
  sha256: string;
  size: number;
  mode: string;
  owner: string;
  mtime: number;
  status: "ok" | "modified" | "added" | "missing" | "new";
};
export type FimReport = { baselineAt: number | null; at: number; files: FimFile[]; changed: number; unreadable?: string[] };

/* ---------------- SSH-гігієна парку ---------------- */

export type HygieneSeverity = "critical" | "high" | "medium" | "low" | "info";
export type HygieneFinding = {
  code: string;
  severity: HygieneSeverity;
  host_id: string | null;
  host_name: string | null;
  user: string | null;
  fingerprint: string | null;
  /** Змінні частини (значення, кількості, списки) для локалізації. */
  params: Record<string, string>;
  /** Англійський текст для експортів; в інтерфейсі показується локалізований за `code`. */
  title: string;
  detail: string;
  suggestion: string;
};
export type HygieneKey = {
  user: string;
  path: string;
  key_type: string;
  bits: number | null;
  fingerprint: string;
  comment: string;
  from_restricted: boolean;
  forced_command: boolean;
  restricted: boolean;
  last_used_ms: number | null;
  uses: number;
};
export type HygieneHost = {
  id: string;
  name: string;
  error: string | null;
  sshd_source: string;
  settings: Record<string, string>;
  defaulted: string[];
  keys: HygieneKey[];
  unreadable: string[];
  skipped_lines: number;
  coverage_days: number | null;
  truncated: boolean;
  /** null — скан зроблено версією без цих даних або хост недоступний. */
  extra?: {
    match: "none" | "evaluated" | "unevaluated";
    overrides: { user: string; settings: Record<string, string> }[];
    ca: { user: string; path: string; fingerprint: string; key_type: string; comment: string }[];
    caUnreadable: string[];
    keysCommand: string;
    keysFile: string;
  } | null;
};
export type HygieneChange = { at: number; hostId: string; host: string; kind: "key-added" | "key-removed" | "ca-added" | "ca-removed" | "setting"; name: string; user?: string; fingerprint?: string; from?: string; to?: string };
export type ExpectedKey = { fingerprint: string; owner: string; purpose: string; hosts: string[] };
export type HygieneShared = { fingerprint: string; hosts: string[]; users: string[] };
export type HygieneReport = {
  generated_ms: number;
  hosts_total: number;
  hosts_scanned: number;
  keys_total: number;
  unique_keys: number;
  expected_declared: boolean;
  stale_days: number;
  by_severity: Partial<Record<HygieneSeverity, number>>;
  findings: HygieneFinding[];
  on_many_hosts: HygieneShared[];
  shared_users: HygieneShared[];
  truncated: boolean;
};
export type HygieneView = {
  /** Завжди true: аналіз виконує ядро або його JS-дзеркало (див. `engine`). Поле лишилось для сумісності. */
  core: boolean;
  engine?: "rust-wasm" | "js";
  scanning: boolean;
  scannedAt: number | null;
  staleDays: number;
  /** Інтервал планового скану, години; 0 — вимкнено. */
  scanEveryHours: number;
  expected: ExpectedKey[];
  report: HygieneReport | null;
  /** Зміни між сканами, новіші першими. */
  history?: HygieneChange[];
  hosts: HygieneHost[];
};

export type VulnFinding = {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  status: "vuln" | "ok" | "unknown";
  detail: string;
  remediation: string;
};
export type VulnCategory = { cat: string; label: string; total: number; passed: number; pct: number };
export type VulnReport = {
  secScore: number;
  risk: number;
  grade: "ok" | "info" | "warning" | "critical";
  findings: VulnFinding[];
  vulnCount: number;
  unknownCount?: number;
  admin?: boolean;
  bySeverity: Record<string, number>;
  categories: VulnCategory[];
  os: string;
  at: number;
};

export type Peer = { ip: string; count: number; geo: Geo | null };

type SampleKey = "cpu" | "memPct" | "diskPct" | "rx" | "tx" | "conn";
/** Для інтервалів (довгі діапазони) поля …Max — найбільше значення всередині інтервалу. */
export type MetricSample = { at: number } & Record<SampleKey, number | null> & Partial<Record<`${SampleKey}Max`, number | null>>;
export type HistoryRange = "15m" | "1h" | "6h" | "24h" | "7d" | "30d" | "90d";

export type MonitorCheck = { at: number; ok: boolean; status: number; ms: number; error: string };
export type MonitorStats = { uptimePct: number | null; checks: number; avgMs: number; last: MonitorCheck | null; up: boolean };
export type Monitor = {
  id: string;
  name: string;
  url: string;
  method: string;
  expectStatus: number;
  intervalSec: number;
  timeoutMs: number;
  enabled: boolean;
  stats?: MonitorStats;
};
export type MonitorInput = {
  name: string;
  url: string;
  method: string;
  expectStatus: number;
  intervalSec: number;
  timeoutMs: number;
  enabled: boolean;
};
export type MonitorEvent = { monitorId: string; name: string; url: string; ok: boolean; status: number; ms: number; error: string; at: number };

/* ---------------- EDR / NDR / CTI / утиліти ---------------- */

export type Process = {
  user: string;
  pid: number;
  ppid: number;
  cpu: number;
  mem: number;
  uptimeSec: number;
  stat: string;
  comm: string;
};
export type ProcessReport = { processes: Process[]; total: number; cpuSum: number; memSum: number; at: number };

export type CronEntry = { source: string; entry: string };
export type PersistenceReport = {
  cron: CronEntry[];
  running: string[];
  enabled: string[];
  timers: string[];
  startup: string[];
  counts: { cron: number; running: number; enabled: number; timers: number };
  at: number;
};

export type Connection = { proto: string; state: string; local: string; peer: string; process: string };
export type ConnectionsReport = {
  established: Connection[];
  listening: Connection[];
  estabCount: number;
  listenCount: number;
  at: number;
};

export type ToolResult = { tool: string; target: string; output: string; at: number };

export type IpIntel = {
  ip: string;
  geo: Geo | null;
  rdns: string;
  whois: string[];
  known: boolean;
  attackCount: number;
  reputation: string;
  at: number;
};

export function fmtBps(bps: number): string {
  if (!bps || bps < 0) return "0 B/s";
  const u = ["B/s", "KB/s", "MB/s", "GB/s"];
  let i = 0;
  let v = bps;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export function fmtWhen(ts: number): string {
  if (!ts) return "—";
  const d = new Date(ts);
  const hour12 = !settingsStore.value.clock24;
  const now = Date.now();
  const diff = Math.floor((now - ts) / 1000);
  const lang = settingsStore.value.lang;
  if (diff < 60) return { uk: "щойно", en: "just now", ru: "только что", pl: "przed chwilą", de: "gerade eben", fr: "à l'instant", zh: "刚刚" }[lang] ?? "just now";
  const ago = (n: number, unit: "minute" | "hour") => new Intl.RelativeTimeFormat(lang, { numeric: "always", style: "short" }).format(-n, unit);
  if (diff < 3600) return ago(Math.floor(diff / 60), "minute");
  if (diff < 86400) return ago(Math.floor(diff / 3600), "hour");
  return d.toLocaleString(lang, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12 });
}

export function fmtUptime(sec: number): string {
  if (!sec) return "—";
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const [D, H, M] = { uk: ["д", "г", "хв"], ru: ["д", "ч", "мин"], pl: ["d", "g", "min"] }[settingsStore.value.lang as "uk" | "ru" | "pl"] ?? ["d", "h", "m"];
  if (d > 0) return `${d}${D} ${String(h).padStart(2, "0")}${H}`;
  if (h > 0) return `${h}${H} ${String(m).padStart(2, "0")}${M}`;
  return `${m}${M}`;
}

export function fmtGb(kb: number): string {
  return (kb / 1024 / 1024).toFixed(1) + " GB";
}

/* ---------------- 3.1: приватність, інтеграції, агенти, правила ---------------- */

export type ProxyType = "none" | "socks5" | "http";
export type ProxyPublic = { type: ProxyType; host: string; port: number; user: string; hasPass: boolean };
export type ProxyInput = { type: ProxyType; host: string; port: number; user: string; pass?: string };

export type NetworkConfig = {
  proxy: ProxyPublic;
  applySsh: boolean;
  applyOutbound: boolean;
  killSwitch: boolean;
  requireProxy: boolean;
  isolateStreams?: boolean;
  lockedByEnv?: boolean;
  hardenedCrypto: boolean;
  strictHostKeys: boolean;
};

export type SecurityStatus = {
  vault: { algorithm: string; keySource: "file" | "passphrase" | "os-keychain" };
  tls: boolean;
  auth: boolean;
  proxy: { type: string; host: string; port: number } | null;
  killSwitch: boolean;
  hardenedCrypto: boolean;
  strictHostKeys: boolean;
  pinnedHosts: number;
  totalHosts: number;
  bastionHosts: number;
  storage?: { events: { at: number; file: string; kind: "recovered" | "locked" | "write-failed" | "no-backup"; detail: string }[]; auditFailures: number };
};

export type IntegrationType = "datadog" | "slack" | "teams" | "telegram" | "webhook" | "splunk" | "elastic" | "syslog" | "pagerduty" | "ntfy" | "matrix" | "wazuh";
export type IntegrationCatalog = Record<IntegrationType, { label: string; dir: "in" | "out"; fields: string[] }>;
export type Integration = {
  id: string;
  type: IntegrationType;
  name: string;
  enabled: boolean;
  minSeverity: "critical" | "high" | "medium" | "low" | "info";
  events: ("incident" | "downtime" | "fim")[];
  config: Record<string, string | boolean>;
  lastStatus: { ok: boolean; error?: string; info?: string; ms?: number; at: number } | null;
};

export type WazuhAgent = { id: string; name: string; ip: string; status: string; os: string; version: string; lastKeepAlive: string; group: string; source: string };
export type WazuhAlert = { id: string; at: number; level: number; severity: Incident["severity"]; rule: string; ruleId: string; mitre: string[]; tactic: string[]; agent: string; srcip: string; log: string; source: string };
export type WazuhData = { connected: boolean; agents: WazuhAgent[]; alerts: WazuhAlert[] };

export type DetectionRule = {
  id: string;
  name: string;
  enabled: boolean;
  source: "journal" | "file" | "eventlog";
  blind?: { host: string; reason: string }[]; // хости, де журнал недоступний: правило там нічого не бачить
  path: string;
  pattern: string;
  ignoreCase?: boolean;
  threshold: number;
  windowMin: number;
  /** Рахувати збіги окремо по IP або користувачу (потребує Rust-ядра). */
  groupBy?: "none" | "ip" | "user";
  severity: Incident["severity"];
  technique: string;
  category: string;
  hosts: string[];
  lastHit: number | null;
};

export type RulePack = { id: string; title: string; description: string; count: number };
export type RuleImportResult = { applied: boolean; added: Omit<DetectionRule, "id">[]; duplicates: number; skipped: { name: string; reason: string }[] };

export type AgentSample = { at: number; cpu: number; mem: number; disk: number; load: number; fails: number; listen: number; procs: number; fim: string };
export type AgentView = { hostId: string; host: string; mode: "pull" | "push"; interval: number; installedAt: number; version: string; lastSeen: number | null; samples: AgentSample[] };
