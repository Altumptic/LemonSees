// Єдиний перелік перевірок стану хоста: постура, вразливості й комплаєнс беруть результати звідси, тож не можуть суперечити одне одному.
//
// Кожна перевірка повертає ok / bad / unknown. unknown означає «не вдалося перевірити» (немає прав, немає команди) і ніколи не
// зараховується ні в плюс, ні в мінус. Назви перекладаються в інтерфейсі; докази (evidence) і виправлення (fix) — технічний текст
// англійською, однаковий для всіх мов: значення параметра, кількість, команда. Glinko цих команд не виконує.

const ok = (evidence) => ({ status: "ok", evidence });
const bad = (evidence, fix = "") => ({ status: "bad", evidence, fix });
const unknown = (evidence = "not checked: no data (insufficient rights or tool missing)") => ({ status: "unknown", evidence });

/** null/undefined → unknown; інакше оцінка. */
const known = (v, fn) => (v === null || v === undefined ? unknown() : fn(v));
const onOff = (v, good, badText, fix) => known(v, (x) => (x ? ok(good) : bad(badText, fix)));

const sshd = (key, fn) => (f) => known(f.sshd?.set?.[key], (v) => fn(v, f));
const restartSsh = (f) => (f.os === "windows" ? "Restart-Service sshd" : f.os === "linux" ? "systemctl reload ssh || systemctl reload sshd" : "restart sshd");
const sshdFile = (f) => (f.os === "windows" ? "%ProgramData%\\ssh\\sshd_config" : "/etc/ssh/sshd_config");
const setSshd = (f, line) => `${sshdFile(f)}: ${line}; then ${restartSsh(f)}`;

const UNIX = ["linux", "darwin", "freebsd", "openbsd", "netbsd"];
const ALL = [...UNIX, "windows"];
const LINUX = ["linux"];
const WIN = ["windows"];
const MAC = ["darwin"];

export const CATEGORIES = {
  patching: "Патчі",
  exposure: "Експозиція",
  ssh: "SSH",
  accounts: "Облікові записи",
  filesystem: "Файлова система",
  services: "Сервіси",
  protection: "Захист системи",
};

// Слабкі алгоритми SSH за переліком CIS (Ubuntu 24.04 / RHEL 9, розділ про sshd): CBC-шифри, 64-бітні й MD5/RIPEMD MAC, обмін ключами на SHA-1
const WEAK_SSH = {
  Ciphers: new Set(["3des-cbc", "aes128-cbc", "aes192-cbc", "aes256-cbc", "blowfish-cbc", "cast128-cbc", "arcfour", "arcfour128", "arcfour256", "rijndael-cbc@lysator.liu.se"]),
  MACs: new Set(["hmac-md5", "hmac-md5-96", "hmac-ripemd160", "hmac-sha1-96", "umac-64@openssh.com", "hmac-md5-etm@openssh.com", "hmac-md5-96-etm@openssh.com", "hmac-ripemd160-etm@openssh.com", "hmac-sha1-96-etm@openssh.com", "umac-64-etm@openssh.com"]),
  KexAlgorithms: new Set(["diffie-hellman-group1-sha1", "diffie-hellman-group14-sha1", "diffie-hellman-group-exchange-sha1"]),
};
const LEGACY_PORTS = { "tcp/23": "telnet", "tcp/21": "ftp", "udp/69": "tftp", "tcp/512": "rexec", "tcp/513": "rlogin", "tcp/514": "rsh" };

/** Що не так з правами одного файлу (null — усе гаразд). Правила CIS 6.1 і 5.2.1-2; власник завжди root. */
export function permProblem({ mode, user, group, path }) {
  const m = mode & 0o7777;
  const o = (s) => `${path} ${m.toString(8).padStart(3, "0")} ${user}:${group}: ${s}`;
  if (user !== "root") return o("owner must be root");
  if (path === "/etc/shadow" || path === "/etc/gshadow") {
    if (m & 0o027 || !["root", "shadow"].includes(group)) return o("want 640 or stricter, group root or shadow");
    return null;
  }
  if (/^\/etc\/ssh\/ssh_host_[a-z0-9]+_key$/.test(path)) {
    // RHEL: 640 з групою ssh_keys — штатно; інакше лише власник
    if (group === "ssh_keys" ? m & 0o037 : m & 0o077) return o("private host key readable by others; want 600 (or 640 with group ssh_keys)");
    return null;
  }
  if (m & 0o022) return o("writable by group or others; want 644 or stricter");
  return null;
}

const DB_PORTS = new Set([5432, 3306, 6379, 27017, 9200, 5984, 8123, 9042, 1433, 11211]);
const LIST = (a, n = 8) => a.slice(0, n).join(", ") + (a.length > n ? `, +${a.length - n}` : "");

/**
 * severity: critical | high | medium | low — вага для вразливостей. framework — орієнтир (не сертифікація); null: у комплаєнс не входить.
 */
export const CHECKS = [
  {
    id: "sec-updates", os: ALL, cat: "patching", severity: "high", framework: "CIS 1.9",
    title: "Немає непоставлених security-оновлень",
    run: (f) => {
      if (f.pkgVuln > 0) return bad(`${f.pkgVuln} installed packages have known vulnerabilities (pkg audit)`, "pkg upgrade");
      const u = f.updates;
      if (!u) return f.os === "windows" && f.lastPatchDays > 45 ? bad(`last update installed ${f.lastPatchDays} days ago`, "Install pending updates in Windows Update") : unknown("update state could not be read");
      const stale = u.ageDays > 14 ? `; package data is ${u.ageDays} days old` : "";
      const fix = { apt: "apt update && apt upgrade", dnf: "dnf upgrade --security", zypper: "zypper patch", pacman: "pacman -Syu", apk: "apk upgrade", pkg: "pkg upgrade", softwareupdate: "softwareupdate -i -r" }[u.tool] ?? "Install pending updates in Windows Update";
      if (u.sec > 0) return bad(`${u.sec} security updates pending (${u.all} in total)${stale}`, fix);
      if (u.sec === null && u.all > 0) return bad(`${u.all} updates pending (${u.tool}; security share unknown)${stale}`, fix);
      if (u.all > 50) return bad(`${u.all} updates pending${stale}`, fix);
      // Давні списки пакетів: «0 оновлень» нічого не доводить
      if (stale) return unknown(`0 updates, but package data is ${u.ageDays} days old: refresh it on the host`);
      return ok(u.all ? `${u.all} ordinary updates` : "up to date");
    },
  },
  { id: "reboot", os: [...LINUX, "windows"], cat: "patching", severity: "medium", framework: null, title: "Не потрібне перезавантаження після оновлень", run: (f) => known(f.reboot, (r) => (r ? bad("reboot pending", "Reboot in a maintenance window") : ok("no reboot pending"))) },
  { id: "auto-updates", os: [...LINUX, ...MAC, "windows"], cat: "patching", severity: "medium", framework: "CIS 1.9", title: "Автоматичні оновлення безпеки увімкнено", run: (f) => onOff(f.autoUpdates, "enabled", "disabled", f.os === "windows" ? "Enable Windows Update (remove NoAutoUpdate, start wuauserv)" : f.os === "darwin" ? "System Settings > General > Software Update > Automatic updates" : "apt install unattended-upgrades, or dnf install dnf-automatic and enable its timer") },

  { id: "ssh-root", os: UNIX, cat: "ssh", severity: "critical", framework: "CIS 5.2.7", title: "Вхід root по SSH заборонено", run: sshd("permitrootlogin", (v, f) => (v === "yes" ? bad(`PermitRootLogin ${v}`, setSshd(f, "PermitRootLogin no")) : ok(`PermitRootLogin ${v}`))) },
  { id: "ssh-pass", os: ALL, cat: "ssh", severity: "high", framework: "CIS 5.2.10", title: "Автентифікація паролем вимкнена (SSH)", run: sshd("passwordauthentication", (v, f) => (v === "no" ? ok(`PasswordAuthentication ${v}`) : bad(`PasswordAuthentication ${v}`, setSshd(f, "PasswordAuthentication no (after confirming key login)")))) },
  { id: "ssh-empty", os: ALL, cat: "ssh", severity: "critical", framework: "CIS 5.2.9", title: "Порожні паролі заборонено (SSH)", run: sshd("permitemptypasswords", (v, f) => (v === "yes" ? bad(`PermitEmptyPasswords ${v}`, setSshd(f, "PermitEmptyPasswords no")) : ok(`PermitEmptyPasswords ${v}`))) },
  { id: "ssh-x11", os: UNIX, cat: "ssh", severity: "low", framework: "CIS 5.2.6", title: "X11 forwarding вимкнено", run: sshd("x11forwarding", (v, f) => (v === "yes" ? bad(`X11Forwarding ${v}`, setSshd(f, "X11Forwarding no")) : ok(`X11Forwarding ${v}`))) },
  { id: "ssh-maxauth", os: ALL, cat: "ssh", severity: "low", framework: "CIS 5.2.5", title: "MaxAuthTries ≤ 4", run: sshd("maxauthtries", (v, f) => (parseInt(v, 10) <= 4 ? ok(`MaxAuthTries ${v}`) : bad(`MaxAuthTries ${v}`, setSshd(f, "MaxAuthTries 4")))) },
  {
    id: "ssh-idle", os: ALL, cat: "ssh", severity: "low", framework: "CIS 5.2.16", title: "SSH idle timeout налаштовано",
    run: sshd("clientaliveinterval", (v, f) => {
      const i = parseInt(v, 10);
      const c = parseInt(f.sshd.set.clientalivecountmax ?? "3", 10);
      return i > 0 && i <= 900 && c <= 3 ? ok(`ClientAliveInterval ${i}, CountMax ${c}`) : bad(`ClientAliveInterval ${i}, CountMax ${c}`, setSshd(f, "ClientAliveInterval 300, ClientAliveCountMax 3"));
    }),
  },

  {
    id: "ssh-crypto", os: ALL, cat: "ssh", severity: "medium", framework: "CIS 5.2.13-15", title: "SSH не пропонує слабких шифрів, MAC і обміну ключами",
    run: (f) => {
      const set = f.sshd?.set ?? {};
      const lists = { Ciphers: set.ciphers, MACs: set.macs, KexAlgorithms: set.kexalgorithms };
      const read = Object.entries(lists).filter(([, v]) => v);
      if (!read.length) return unknown("effective algorithm lists not read (needs sshd -T)");
      const weak = read.flatMap(([k, v]) => v.split(",").filter((a) => WEAK_SSH[k].has(a.trim())).map((a) => `${k}: ${a.trim()}`));
      return weak.length ? bad(`weak algorithms offered: ${LIST(weak)}`, setSshd(f, `remove them, e.g. ${weak.some((w) => w.startsWith("MACs")) ? "MACs -umac-64-etm@openssh.com,umac-64@openssh.com,hmac-sha1-96" : "Ciphers -aes128-cbc,aes192-cbc,aes256-cbc,3des-cbc"}`)) : ok(`no weak algorithms in ${read.map(([k]) => k).join(", ")}`);
    },
  },
  { id: "ssh-loglevel", os: ALL, cat: "ssh", severity: "low", framework: "CIS 5.2.5", title: "Рівень журналу SSH: INFO або VERBOSE", run: sshd("loglevel", (v, f) => (["info", "verbose"].includes(v) ? ok(`LogLevel ${v.toUpperCase()}`) : bad(`LogLevel ${v.toUpperCase()}: logins are not fully logged`, setSshd(f, "LogLevel VERBOSE")))) },
  { id: "ssh-hostbased", os: UNIX, cat: "ssh", severity: "medium", framework: "CIS 5.2.8", title: "Вхід за довірою до хоста (hostbased, rhosts) вимкнено", run: (f) => {
    const hb = f.sshd?.set?.hostbasedauthentication, ir = f.sshd?.set?.ignorerhosts;
    if (hb === undefined && ir === undefined) return unknown();
    const off = [hb === "yes" && "HostbasedAuthentication yes", ir === "no" && "IgnoreRhosts no"].filter(Boolean);
    return off.length ? bad(off.join(", "), setSshd(f, "HostbasedAuthentication no and IgnoreRhosts yes")) : ok([hb && `HostbasedAuthentication ${hb}`, ir && `IgnoreRhosts ${ir}`].filter(Boolean).join(", "));
  } },
  { id: "ssh-grace", os: ALL, cat: "ssh", severity: "low", framework: "CIS 5.2.20", title: "LoginGraceTime ≤ 60 с (SSH)", run: sshd("logingracetime", (v, f) => {
    const n = parseInt(v, 10);
    return n > 0 && n <= 60 ? ok(`LoginGraceTime ${v}`) : bad(`LoginGraceTime ${n === 0 ? "0 (unlimited)" : v}`, setSshd(f, "LoginGraceTime 60"));
  }) },
  { id: "ssh-userenv", os: UNIX, cat: "ssh", severity: "medium", framework: "CIS 5.2.11", title: "Користувачі не можуть задавати змінні середовища sshd", run: sshd("permituserenvironment", (v, f) => (v === "no" ? ok("PermitUserEnvironment no") : bad(`PermitUserEnvironment ${v}`, setSshd(f, "PermitUserEnvironment no")))) },

  { id: "firewall", os: ALL, cat: "exposure", severity: "high", framework: "CIS 3.5", title: "Firewall активний", run: (f) => known(f.firewall, (w) => (w.active ? ok(`${w.tool}: active`) : bad(w.off?.length ? `${w.tool}: off for ${w.off.join(", ")}` : `${w.tool}: inactive`, { windows: "Set-NetFirewallProfile -All -Enabled True", darwin: "System Settings > Network > Firewall", linux: "ufw default deny incoming; ufw allow OpenSSH; ufw enable" }[f.os] ?? "enable pf"))) },
  {
    id: "fw-default", os: [...LINUX, "windows"], cat: "exposure", severity: "medium", framework: "CIS 3.5.1", title: "Вхідний трафік за замовчуванням заборонено",
    run: (f) => (f.os === "windows" ? known(f.fwInboundAllow, (a) => (a.length ? bad(`default inbound Allow: ${a.join(", ")}`, "Set-NetFirewallProfile -All -DefaultInboundAction Block") : ok("default inbound: Block"))) : known(f.fwDefault, (d) => (/deny \(incoming\)|reject \(incoming\)/i.test(d) ? ok(d) : bad(d, "ufw default deny incoming")))),
  },
  { id: "fail2ban", os: UNIX.filter((o) => o !== "darwin"), cat: "exposure", severity: "medium", framework: "NIST AC-7", title: "Захист від перебору паролів (fail2ban, crowdsec, sshguard)", run: (f) => onOff(f.banner, "active", "no brute-force protection service is running", "Install and enable fail2ban, crowdsec or sshguard") },
  {
    id: "pub-ports", os: ALL, cat: "exposure", severity: "medium", framework: null, title: "Мало публічно відкритих портів",
    run: (f) => known(f.ports, (ports) => {
      const tcp = [...new Set(ports.filter((p) => p.public && p.proto === "tcp").map((p) => p.port))];
      // На Windows десятки службових портів RPC слухають завжди; рішення приймає брандмауер, і його перевіряємо окремо
      if (f.os === "windows") return f.firewall?.active ? ok(`${tcp.length} TCP ports listen on all interfaces behind ${f.firewall.tool}`) : bad(`${tcp.length} TCP ports listen on all interfaces without a firewall`, "Enable Windows Firewall");
      return tcp.length > 5 ? bad(`${tcp.length} TCP ports on all interfaces: ${LIST(tcp)}`, "Bind services to 127.0.0.1 or close the ports in the firewall") : ok(`${tcp.length} TCP ports on all interfaces${tcp.length ? `: ${LIST(tcp)}` : ""}`);
    }),
  },
  {
    id: "legacy-plain", os: UNIX, cat: "exposure", severity: "high", framework: "CIS 2.2", title: "Немає відкритих сервісів без шифрування (telnet, FTP, TFTP, r-команди)",
    run: (f) => known(f.ports, (ports) => {
      const hits = [...new Set(ports.filter((p) => p.public && LEGACY_PORTS[`${p.proto}/${p.port}`]).map((p) => `${LEGACY_PORTS[`${p.proto}/${p.port}`]} ${p.proto}/${p.port}${p.process ? ` (${p.process})` : ""}`))];
      return hits.length ? bad(`plaintext services on all interfaces: ${LIST(hits)}`, "Stop and disable them; use SSH, SFTP or HTTPS instead") : ok("none of telnet, FTP, TFTP, rsh, rlogin, rexec listen on all interfaces");
    }),
  },
  {
    id: "docker-api", os: [...UNIX, "windows"], cat: "exposure", severity: "critical", framework: "CIS Docker 2.7", title: "API Docker не відкрито в мережу без шифрування",
    run: (f) => known(f.ports, (ports) => (ports.some((p) => p.public && p.proto === "tcp" && p.port === 2375) ? bad("tcp/2375 listens on all interfaces: anyone who reaches it is root on this host", "Remove -H tcp://0.0.0.0:2375 from dockerd; use SSH (docker -H ssh://host) or TLS with client certificates") : ok("tcp/2375 is not on all interfaces"))),
  },
  {
    id: "pub-db", os: ALL, cat: "exposure", severity: "critical", framework: null, title: "Бази даних не виставлені в мережу",
    run: (f) => {
      const open = (f.ports ?? []).filter((p) => p.public && p.proto === "tcp" && DB_PORTS.has(p.port)).map((p) => `:${p.port}${p.process ? ` (${p.process})` : ""}`);
      const all = [...new Set([...open, ...(f.pubDb ?? []).map((n) => `docker ${n}`)])];
      if (all.length) return bad(`database ports on all interfaces: ${LIST(all)}`, "Listen on 127.0.0.1 and connect through an SSH tunnel");
      return f.ports ? ok("no database port on all interfaces") : unknown();
    },
  },

  { id: "empty-pass", os: LINUX, cat: "accounts", severity: "critical", framework: "CIS 6.2.1", title: "Немає акаунтів з порожнім паролем", run: (f) => known(f.emptyPass, (a) => (a.length ? bad(`accounts without a password: ${LIST(a)}`, "passwd -l <user>, or set a password") : ok("none"))) },
  { id: "uid0", os: UNIX, cat: "accounts", severity: "critical", framework: "CIS 5.4.2", title: "Єдиний обліковий запис з UID 0 (root)", run: (f) => known(f.uid0, (a) => (a.length ? bad(`extra UID 0 accounts: ${LIST(a)}`, "Remove them or change their UID: each one is a hidden root") : ok("only root"))) },
  { id: "passmax", os: LINUX, cat: "accounts", severity: "low", framework: "CIS 5.4.1.1", title: "Макс. вік пароля ≤ 365 днів", run: (f) => known(f.passMax, (n) => (n > 0 && n <= 365 ? ok(`PASS_MAX_DAYS ${n}`) : bad(`PASS_MAX_DAYS ${n}`, "/etc/login.defs: PASS_MAX_DAYS 365"))) },

  { id: "pam-quality", os: LINUX, cat: "accounts", severity: "low", framework: "CIS 5.4.1", title: "Якість нових паролів перевіряється (PAM)", run: (f) => onOff(f.pamQuality, "pam_pwquality or an equivalent is in use", "no password quality module in PAM", "apt install libpam-pwquality, or authselect enable-feature with-pwquality; set minlen = 14 in /etc/security/pwquality.conf") },

  { id: "file-perms", os: LINUX, cat: "filesystem", severity: "high", framework: "CIS 6.1, 5.2.1-2", title: "Права на файли облікових записів і ключі SSH-сервера", run: (f) => known(f.filePerms, (files) => {
    const bad_ = files.map(permProblem).filter(Boolean);
    return bad_.length ? bad(LIST(bad_, 6), "chown root and chmod as shown for each file (stat -c '%a %U %G %n' <file> to check)") : ok(`${files.length} files: owner and mode as expected`);
  }) },
  { id: "sched-perms", os: LINUX, cat: "filesystem", severity: "high", framework: "CIS 5.1, 5.3", title: "Лише root може змінювати cron і sudoers", run: (f) => known(f.schedPerms, (files) => {
    const bad_ = files.map(permProblem).filter(Boolean);
    return bad_.length ? bad(LIST(bad_, 6), "chown root:root <path>; chmod go-w <path>") : ok(`${files.length} files and folders: only root can write`);
  }) },
  { id: "tmp-mounts", os: LINUX, cat: "filesystem", severity: "low", framework: "CIS 1.1.2", title: "Тимчасові каталоги змонтовано з nosuid і nodev", run: (f) => known(f.tmpMounts, (m) => {
    if (!m.length) return bad("/tmp, /var/tmp and /dev/shm are not separate mounts", "Mount /tmp and /dev/shm as tmpfs with nosuid,nodev");
    const weak = m.map((x) => [x.path, ["nosuid", "nodev"].filter((o) => !x.opts.includes(o))]).filter(([, o]) => o.length);
    return weak.length ? bad(weak.map(([p, o]) => `${p} without ${o.join(", ")}`).join("; "), "Add nosuid,nodev to the mount options in /etc/fstab") : ok(`${m.map((x) => x.path).join(", ")}: nosuid, nodev`);
  }) },
  { id: "ww-files", os: LINUX, cat: "filesystem", severity: "medium", framework: null, title: "Немає world-writable файлів", run: (f) => known(f.ww, (n) => (n ? bad(`${n} world-writable files in /etc /usr/local /home /srv /opt`, "chmod o-w <file>") : ok("none"))) },
  { id: "ww-etc", os: UNIX, cat: "filesystem", severity: "high", framework: "CIS 6.1", title: "Немає world-writable файлів у /etc", run: (f) => known(f.wwEtc, (n) => (n ? bad(`${n} world-writable files in /etc`, "chmod o-w <file>") : ok("none"))) },
  { id: "suid", os: UNIX, cat: "filesystem", severity: "low", framework: null, title: "Кількість SUID-бінарників у нормі", run: (f) => known(f.suid, (n) => (n > 40 ? bad(`${n} SUID binaries`, "Review: find / -xdev -perm -4000 -type f") : ok(`${n} SUID binaries`))) },

  { id: "auditd", os: LINUX, cat: "services", severity: "medium", framework: "CIS 4.1", title: "auditd (аудит подій) активний", run: (f) => onOff(f.auditd, "active", "inactive", "Install and enable auditd") },
  { id: "timesync", os: [...LINUX, "windows"], cat: "services", severity: "low", framework: "CIS 2.1", title: "Синхронізація часу активна", run: (f) => onOff(f.timeSync, "configured", "not synchronised", f.os === "windows" ? "Set-Service w32time -StartupType Manual; w32tm /resync" : "systemctl enable --now systemd-timesyncd (or chronyd)") },
  { id: "mac", os: LINUX, cat: "protection", severity: "medium", framework: "CIS 1.6", title: "Мандатний контроль доступу (SELinux або AppArmor)", run: (f) => known(f.mac, (m) => (m.on ? ok(`${m.tool}: enforcing`) : bad(m.tool === "none" ? "neither SELinux nor AppArmor" : `${m.tool}: not enforcing`, "Enable AppArmor, or set SELinux to enforcing"))) },
  {
    id: "sysctl", os: LINUX, cat: "protection", severity: "low", framework: "CIS 3.2", title: "Мережеві й памʼятні захисти ядра увімкнено",
    run: (f) => known(f.sysctl, (s) => {
      const want = { "kernel/randomize_va_space": "2", "net/ipv4/tcp_syncookies": "1", "net/ipv4/conf/all/accept_redirects": "0", "net/ipv4/conf/all/accept_source_route": "0" };
      const seen = Object.entries(want).filter(([k]) => s[k] !== undefined);
      if (!seen.length) return unknown();
      const off = seen.filter(([k, v]) => s[k] !== v).map(([k, v]) => `${k.replaceAll("/", ".")}=${s[k]} (want ${v})`);
      return off.length ? bad(off.join(", "), "Set the values in /etc/sysctl.d/ and run sysctl --system") : ok("kernel protections on");
    }),
  },

  { id: "kernel-leaks", os: LINUX, cat: "protection", severity: "low", framework: "CIS 1.5", title: "Ядро не видає зайвого звичайним користувачам", run: (f) => known(f.sysctl, (s) => {
    const rules = { "kernel/dmesg_restrict": (v) => v >= 1, "kernel/kptr_restrict": (v) => v >= 1, "kernel/yama/ptrace_scope": (v) => v >= 1, "fs/suid_dumpable": (v) => v !== 1 };
    const seen = Object.keys(rules).filter((k) => /^\d+$/.test(s[k] ?? ""));
    if (!seen.length) return unknown();
    const off = seen.filter((k) => !rules[k](Number(s[k]))).map((k) => `${k.replaceAll("/", ".")}=${s[k]}`);
    return off.length ? bad(off.join(", "), "In /etc/sysctl.d/: kernel.dmesg_restrict=1, kernel.kptr_restrict=1, kernel.yama.ptrace_scope=1, fs.suid_dumpable=0; then sysctl --system") : ok(seen.map((k) => `${k.replaceAll("/", ".")}=${s[k]}`).join(", "));
  }) },

  { id: "mac-sip", os: MAC, cat: "protection", severity: "critical", framework: "CIS macOS", title: "System Integrity Protection увімкнено", run: (f) => onOff(f.sip, "enabled", "disabled", "csrutil enable (from Recovery)") },
  { id: "mac-gatekeeper", os: MAC, cat: "protection", severity: "high", framework: "CIS macOS", title: "Gatekeeper увімкнено", run: (f) => onOff(f.gatekeeper, "enabled", "disabled", "spctl --master-enable") },
  { id: "disk-encryption", os: ["darwin", "windows"], cat: "protection", severity: "medium", framework: "ISO 27001 A.8.24", title: "Системний диск зашифровано", run: (f) => onOff(f.diskEnc, "on", "off", f.os === "windows" ? "Turn on BitLocker or device encryption" : "Turn on FileVault") },
  { id: "guest", os: ["darwin", "windows"], cat: "accounts", severity: "medium", framework: "CIS Windows", title: "Гостьовий обліковий запис вимкнено", run: (f) => known(f.guest, (g) => (g ? bad("guest account enabled", "Disable the guest account") : ok("disabled"))) },

  {
    id: "win-av", os: WIN, cat: "protection", severity: "critical", framework: "CIS Windows", title: "Антивірусний захист працює в реальному часі",
    run: (f) => {
      if (f.av?.realtime) return f.av.sigDays > 7 ? bad(`${f.av.name}: signatures are ${f.av.sigDays} days old`, "Update-MpSignature") : ok(`${f.av.name}: real-time on, signatures ${f.av.sigDays} days old`);
      if (f.otherAv?.length) return ok(`registered: ${LIST(f.otherAv)}`);
      return f.av ? bad(`${f.av.name}: real-time protection off`, "Turn on real-time protection in Windows Security") : unknown();
    },
  },
  { id: "win-tamper", os: WIN, cat: "protection", severity: "medium", framework: null, title: "Захист антивірусу від підробки (Tamper Protection)", run: (f) => (f.otherAv?.length && !f.av?.realtime ? unknown("another antivirus is registered") : known(f.av, (a) => (a.tamper ? ok("on") : bad("off", "Windows Security > Virus & threat protection > Tamper Protection")))) },
  { id: "win-rdp", os: WIN, cat: "exposure", severity: "high", framework: "CIS Windows", title: "RDP вимкнено або вимагає NLA", run: (f) => known(f.rdp, (r) => (!r.on ? ok("RDP disabled") : r.nla ? ok("RDP enabled with Network Level Authentication") : r.nla === null ? unknown("RDP enabled, NLA state unknown") : bad("RDP enabled without Network Level Authentication", "Require NLA: UserAuthentication = 1"))) },
  { id: "win-smb1", os: WIN, cat: "services", severity: "critical", framework: "CIS Windows", title: "Застарілий протокол SMBv1 вимкнено", run: (f) => known(f.smb1, (v) => (v ? bad("SMBv1 server enabled", "Set-SmbServerConfiguration -EnableSMB1Protocol $false") : ok("disabled"))) },
  { id: "win-uac", os: WIN, cat: "protection", severity: "high", framework: "CIS Windows 2.3.17", title: "UAC увімкнено", run: (f) => onOff(f.uac, "EnableLUA = 1", "EnableLUA = 0", "Set EnableLUA to 1 and reboot") },
  { id: "win-autologon", os: WIN, cat: "accounts", severity: "high", framework: null, title: "Автоматичний вхід без пароля вимкнено", run: (f) => (f.autologonPlain ? bad("autologon on, password stored in the registry in plain text", "Remove AutoAdminLogon and DefaultPassword") : f.autologon ? bad("autologon on", "Remove AutoAdminLogon") : ok("off")) },
  { id: "win-nopass", os: WIN, cat: "accounts", severity: "high", framework: "CIS Windows", title: "Усім увімкненим акаунтам потрібен пароль", run: (f) => known(f.noPassword, (a) => (a.length ? bad(`password not required: ${LIST(a)}`, "net user <name> /passwordreq:yes") : ok("all enabled accounts"))) },
  { id: "win-admins", os: WIN, cat: "accounts", severity: "medium", framework: "CIS Windows", title: "Мало локальних адміністраторів (≤ 3)", run: (f) => known(f.admins, (a) => (a.length > 3 ? bad(`${a.length} local administrators: ${LIST(a)}`, "Remove accounts that do not need admin rights") : ok(`${a.length} local administrators`))) },
  { id: "win-minpass", os: WIN, cat: "accounts", severity: "medium", framework: "CIS Windows 1.1.4", title: "Мінімальна довжина пароля ≥ 12", run: (f) => known(f.minPass, (n) => (n >= 12 ? ok(`${n} characters`) : bad(`${n} characters`, "net accounts /minpwlen:14"))) },
  { id: "win-lockout", os: WIN, cat: "accounts", severity: "medium", framework: "CIS Windows 1.2.2", title: "Блокування після невдалих спроб входу", run: (f) => known(f.lockout, (n) => (n > 0 && n <= 10 ? ok(`after ${n} attempts`) : bad(n ? `after ${n} attempts` : "never", "net accounts /lockoutthreshold:10"))) },
  { id: "win-pslog", os: WIN, cat: "services", severity: "low", framework: "CIS Windows", title: "Журналювання блоків PowerShell увімкнено", run: (f) => (f.scriptBlockLogging ? ok("on") : bad("off", "Policy: Turn on PowerShell Script Block Logging")) },
  { id: "win-psv2", os: WIN, cat: "services", severity: "medium", framework: "CIS Windows", title: "Застарілий PowerShell 2.0 вимкнено", run: (f) => (f.psv2 ? bad("engine 2.0 installed (bypasses logging)", "Disable the MicrosoftWindowsPowerShellV2 feature") : ok("not installed")) },
  { id: "win-llmnr", os: WIN, cat: "services", severity: "low", framework: "CIS Windows", title: "LLMNR вимкнено", run: (f) => (f.llmnr ? bad("LLMNR on: allows name spoofing on the local network", "Policy: Turn off multicast name resolution") : ok("off")) },
  { id: "win-lsa", os: WIN, cat: "protection", severity: "medium", framework: "CIS Windows", title: "Захист LSA (RunAsPPL) увімкнено", run: (f) => (f.lsaPpl ? ok("RunAsPPL on") : bad("RunAsPPL off", "Set RunAsPPL to 1 and reboot")) },
];

/** Виконує перевірки, що стосуються ОС хоста. Збій однієї перевірки — unknown, а не пропуск. */
export function runChecks(f) {
  return CHECKS.filter((c) => c.os.includes(f.os)).map((c) => {
    let r;
    try {
      r = c.run(f);
    } catch {
      r = unknown("check failed to run");
    }
    return { id: c.id, title: c.title, cat: c.cat, severity: c.severity, framework: c.framework, status: r.status, evidence: r.evidence, fix: r.status === "bad" ? (r.fix ?? "") : "" };
  });
}
