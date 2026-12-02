// JavaScript-близнюк `core/lemonsees-core/src/ssh.rs`: розбір хоста (крок 1) і оцінка парку (крок 2) для SSH-гігієни без Rust-ядра.
//
// Це дзеркало, не друга реалізація «за мотивами»: структура й порядок дій такі самі, як у Rust, а `test/sshfallback.test.js`
// порівнює обидві на згенерованих даних (диференційний тест). Змінюєш правило тут чи в `ssh.rs` — змінюй обидва.
// Свідомо відтворено дрібниці Rust: `lines()` не лишає порожнього хвоста й зрізає `\r`, `to_ascii_lowercase` не чіпає
// не-ASCII, обрізання за БАЙТАМИ без розрізання символу, порядок байтів UTF-8 у сортуванні.
import crypto from "node:crypto";
import { parseLineTime } from "./authfallback.js";

export const MAX_HOSTS = 500;
const MAX_KEYS_PER_HOST = 20_000;
const MAX_KEY_LINE = 16_384;
const MAX_USAGE = 50_000;
const MAX_USAGE_LINES = 1_000_000;
const MAX_FINDINGS = 5_000;
const DEFAULT_STALE_DAYS = 180;
const MAX_COMMENT = 200;
const MAX_VALUE = 200;
const MAX_USER = 64;
const MAX_LINE_BYTES = 4096;
const DAY = 86_400_000;
const U32_MAX = 4_294_967_295;

const SETTINGS = ["permitrootlogin", "passwordauthentication", "permitemptypasswords", "maxauthtries", "x11forwarding", "pubkeyauthentication", "kbdinteractiveauthentication"];
const DEFAULTS = [["permitrootlogin", "prohibit-password"], ["passwordauthentication", "yes"], ["permitemptypasswords", "no"], ["maxauthtries", "6"], ["x11forwarding", "no"], ["pubkeyauthentication", "yes"]];
const KEY_TYPES = ["ssh-rsa", "ssh-dss", "ssh-ed25519", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521", "sk-ssh-ed25519@openssh.com", "sk-ecdsa-sha2-nistp256@openssh.com"];

/* ---------- дрібниці Rust ---------- */

// char::is_whitespace у Rust (Unicode White_Space), на відміну від JS \s: без U+FEFF, з U+0085
const WS = "\\t\\n\\u000b\\u000c\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const WS_RE = new RegExp(`[${WS}]`);
const TRIM_RE = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
const SEP_RE = new RegExp(`[=${WS}]`);
const rtrim = (s) => s.replace(TRIM_RE, "");
const rtrimStart = (s) => s.replace(new RegExp(`^[${WS}]+`), "");
const lower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const blen = (s) => Buffer.byteLength(s);

/** Rust `str::lines()`: розбиття за \n, зрізання одного \r, без порожнього хвоста. */
function lines(text) {
  if (text === "") return [];
  const parts = text.split("\n");
  if (parts[parts.length - 1] === "") parts.pop();
  return parts.map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
}

/** Rust `clip`: не більше `max` байтів, без розрізання символу. */
function clip(s, max) {
  if (blen(s) <= max) return s;
  let out = "";
  let used = 0;
  for (const ch of s) {
    const n = blen(ch);
    if (used + n > max) break;
    out += ch;
    used += n;
  }
  return out;
}

/** Порівняння за байтами UTF-8, як `String::cmp` у Rust. */
const cmp = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
const cmpOpt = (a, b) => (a == null ? (b == null ? 0 : -1) : b == null ? 1 : cmp(a, b));

/* ---------- base64, відбиток, формат ключа ---------- */

function b64Val(c) {
  if (c >= 65 && c <= 90) return c - 65;
  if (c >= 97 && c <= 122) return c - 97 + 26;
  if (c >= 48 && c <= 57) return c - 48 + 52;
  if (c === 43) return 62;
  if (c === 47) return 63;
  return -1;
}

/** Як `b64_decode` у Rust: `=` з кінця знімаються, довжина % 4 == 1 і чужі символи відхиляються; зайві біти ігноруються. */
export function b64Decode(s) {
  s = s.replace(/=+$/, "");
  if (s.length % 4 === 1) return null;
  const out = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const v = code < 128 ? b64Val(code) : -1;
    if (v < 0) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 255);
      acc &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(out);
}

export const fingerprint = (blob) => `SHA256:${crypto.createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`;

function wireStr(buf, pos) {
  if (pos.p + 4 > buf.length) return null;
  const len = ((buf[pos.p] << 24) >>> 0) + (buf[pos.p + 1] << 16) + (buf[pos.p + 2] << 8) + buf[pos.p + 3];
  pos.p += 4;
  const end = pos.p + len;
  if (end > buf.length) return null;
  const s = buf.subarray(pos.p, end);
  pos.p = end;
  return s;
}

function mpintBits(n) {
  let i = 0;
  while (i < n.length && n[i] === 0) i++;
  if (i === n.length) return 0;
  const m = n.subarray(i);
  return (m.length - 1) * 8 + (32 - Math.clz32(m[0]));
}

function keyBits(ktype, blob) {
  const pos = { p: 0 };
  switch (ktype) {
    case "ssh-rsa": {
      if (!wireStr(blob, pos) || !wireStr(blob, pos)) return null;
      const n = wireStr(blob, pos);
      return n ? mpintBits(n) : null;
    }
    case "ssh-dss": {
      if (!wireStr(blob, pos)) return null;
      const n = wireStr(blob, pos);
      return n ? mpintBits(n) : null;
    }
    case "ssh-ed25519":
    case "sk-ssh-ed25519@openssh.com":
    case "ecdsa-sha2-nistp256":
    case "sk-ecdsa-sha2-nistp256@openssh.com":
      return 256;
    case "ecdsa-sha2-nistp384":
      return 384;
    case "ecdsa-sha2-nistp521":
      return 521;
    default:
      return null;
  }
}

/** Перший токен рядка з повагою до лапок. */
function splitFirstToken(s) {
  let i = 0;
  let inQ = false;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\" && inQ) {
      i += 2;
      continue;
    }
    if (c === '"') inQ = !inQ;
    else if ((c === " " || c === "\t") && !inQ) break;
    i++;
  }
  i = Math.min(i, s.length);
  return [s.slice(0, i), rtrimStart(s.slice(i))];
}

function optionNames(opts) {
  const names = [];
  let start = 0;
  let inQ = false;
  let i = 0;
  while (i <= opts.length) {
    const end = i === opts.length;
    if (!end) {
      const c = opts[i];
      if (c === "\\" && inQ) {
        i += 2;
        continue;
      }
      if (c === '"') inQ = !inQ;
    }
    if (end || (opts[i] === "," && !inQ)) {
      const part = opts.slice(start, Math.min(i, opts.length));
      const name = lower(rtrim(part.split("=")[0]));
      if (name) names.push(name);
      start = i + 1;
    }
    i++;
  }
  return names;
}

/** null — порожній рядок чи коментар; false — некоректний; інакше розібраний ключ. */
function parseKeyLine(line) {
  line = rtrim(line);
  if (line === "" || line.startsWith("#")) return null;
  const [first, rest] = splitFirstToken(line);
  let opts, ktype, after;
  if (KEY_TYPES.includes(first)) {
    opts = "";
    ktype = first;
    after = rest;
  } else {
    const [t, a] = splitFirstToken(rest);
    if (!KEY_TYPES.includes(t)) return false;
    opts = first;
    ktype = t;
    after = a;
  }
  const [b64, comment] = splitFirstToken(after);
  const blob = b64Decode(b64);
  if (!blob) return false;
  const pos = { p: 0 };
  const declared = wireStr(blob, pos);
  if (!declared || Buffer.compare(Buffer.from(declared), Buffer.from(ktype)) !== 0) return false;
  const names = optionNames(opts);
  return {
    key_type: ktype,
    bits: keyBits(ktype, blob),
    fingerprint: fingerprint(blob),
    comment: clip(rtrim(comment), MAX_COMMENT),
    from: names.includes("from"),
    command: names.includes("command"),
    restrict: names.includes("restrict"),
  };
}

/* ---------- sshd ---------- */

function parseSshd(text, fromFile) {
  const out = new Map();
  for (const raw of lines(text).slice(0, 20_000)) {
    const line = clip(rtrim(raw), 1024);
    if (line === "" || line.startsWith("#")) continue;
    const m = SEP_RE.exec(line);
    const key = lower(m ? line.slice(0, m.index) : line);
    const restRaw = m ? line.slice(m.index + m[0].length) : "";
    if (fromFile && key === "match") break;
    if (!SETTINGS.includes(key) || out.has(key)) continue;
    let val = rtrim(restRaw.replace(new RegExp(`^[=${WS}]+`), ""));
    val = lower(val.replace(/^"+|"+$/g, ""));
    if (val === "without-password") val = "prohibit-password";
    out.set(key, clip(val, MAX_VALUE));
  }
  const defaulted = [];
  if (fromFile) {
    for (const [k, v] of DEFAULTS) {
      if (!out.has(k)) {
        out.set(k, v);
        defaulted.push(k);
      }
    }
  }
  const settings = {};
  for (const k of [...out.keys()].sort(cmp)) settings[k] = out.get(k);
  return { settings, defaulted };
}

/* ---------- крок 1: розбір хоста ---------- */

function parseUsage(text, ctx) {
  const m = new Map();
  let n = 0;
  const marker = "Accepted publickey for ";
  for (const raw of lines(text).slice(0, MAX_USAGE_LINES)) {
    const line = clip(raw, MAX_LINE_BYTES);
    const pos = line.indexOf(marker);
    if (pos < 0) continue;
    const rest = line.slice(pos + marker.length);
    const user = rest.split(" from ")[0];
    const fpAt = rest.indexOf("SHA256:");
    if (fpAt < 0) continue;
    const fp = rest.slice(fpAt).split(new RegExp(`[${WS}]+`)).find((x) => x !== "") ?? "";
    const ts = parseLineTime(line, ctx);
    if (ts === null || ts === undefined) continue;
    const key = `${clip(user, MAX_USER)}\0${fp}`;
    if (!m.has(key) && m.size >= MAX_USAGE) continue;
    const e = m.get(key) ?? [ts, 0];
    e[0] = Math.max(e[0], ts);
    e[1] = Math.min(e[1] + 1, U32_MAX);
    m.set(key, e);
    n++;
  }
  return { usage: m, lines: n };
}

/** Крок 1: сирі дані хоста + рядки `Accepted publickey` → ParsedHost (та сама форма, що повертає ядро). */
export function parseHost(input, usageText = "") {
  const ctx = { nowMs: Number(input.now_ms) || 0, tzOffsetMin: Number(input.tz_offset_min) || 0 };
  const source = String(input.sshd_source ?? "");
  const host = { sshd_source: source, settings: {}, defaulted: [], keys: [], unreadable: [], skipped_lines: 0, usage_lines: 0, coverage_days: null, truncated: false };
  if (source === "sshd -T" || source === "file") {
    const r = parseSshd(String(input.sshd_text ?? ""), source === "file");
    host.settings = r.settings;
    host.defaulted = r.defaulted;
  } else {
    host.sshd_source = "unavailable";
  }
  const { usage, lines: usageLines } = parseUsage(String(usageText ?? ""), ctx);
  host.usage_lines = usageLines;
  const oldest = parseLineTime(clip(String(input.oldest_line ?? ""), MAX_LINE_BYTES), ctx);
  host.coverage_days = oldest === null || oldest === undefined ? null : Math.max(0, Math.trunc((ctx.nowMs - oldest) / DAY));

  for (const f of Array.isArray(input.keys) ? input.keys : []) {
    const user = clip(String(f?.user ?? ""), MAX_USER);
    const path = String(f?.path ?? "");
    if (f?.unreadable) {
      host.unreadable.push(`${user}:${clip(path, 300)}`);
      continue;
    }
    host.truncated = host.truncated || !!f?.truncated;
    for (const raw of lines(String(f?.text ?? ""))) {
      if (blen(raw) > MAX_KEY_LINE) {
        host.skipped_lines++;
        continue;
      }
      const k = parseKeyLine(raw);
      if (k === null) continue;
      if (k === false) {
        host.skipped_lines++;
        continue;
      }
      if (host.keys.length >= MAX_KEYS_PER_HOST) {
        host.truncated = true;
        break;
      }
      const used = usage.get(`${user}\0${k.fingerprint}`);
      host.keys.push({
        user,
        path: clip(path, 300),
        key_type: k.key_type,
        bits: k.bits,
        fingerprint: k.fingerprint,
        comment: k.comment,
        from_restricted: k.from,
        forced_command: k.command,
        restricted: k.restrict,
        last_used_ms: used ? used[0] : null,
        uses: used ? used[1] : 0,
      });
    }
  }
  return host;
}

/* ---------- крок 2: оцінка парку ---------- */

const RANK = { critical: 0, high: 1, medium: 2, low: 3 };
const rank = (s) => RANK[s] ?? 4;

function sortedObject(pairs) {
  const o = {};
  for (const [k, v] of [...pairs].sort((a, b) => cmp(a[0], b[0]))) o[k] = v;
  return o;
}

function judgeSshd(add, h, name) {
  if (h.sshd_source === "unavailable") {
    add("SSHD_UNAVAILABLE", "info", null, null, [], "sshd configuration could not be read", `Neither \`sshd -T\` nor the sshd_config files could be read on ${name}.`, "Run the scan with an account that may read the sshd configuration (root or sudo without a password), or accept the gap.");
    return;
  }
  const defaulted = h.defaulted ?? [];
  const src = (k) => (defaulted.includes(k) ? "default" : h.sshd_source);
  const s = h.settings ?? {};
  if (s.permitrootlogin === "yes")
    add("ROOT_LOGIN", "high", null, null, [["value", "yes"], ["source", src("permitrootlogin")]], "Root login over SSH is allowed", `PermitRootLogin is 'yes' on ${name}.`, "Set 'PermitRootLogin no' (or 'prohibit-password' if key-based root access is required) and reload sshd.");
  if (s.passwordauthentication === "yes")
    add("PASSWORD_AUTH", "high", null, null, [["value", "yes"], ["source", src("passwordauthentication")]], "Password authentication is enabled", `PasswordAuthentication is 'yes' on ${name}.`, "After confirming that key login works for every account, set 'PasswordAuthentication no' and reload sshd.");
  if (s.permitemptypasswords === "yes")
    add("EMPTY_PASSWORDS", "critical", null, null, [["value", "yes"]], "Empty passwords are allowed", `PermitEmptyPasswords is 'yes' on ${name}.`, "Set 'PermitEmptyPasswords no' and reload sshd.");
  const mat = s.maxauthtries;
  if (typeof mat === "string" && /^\+?\d+$/.test(mat) && Number(mat) <= U32_MAX) {
    const n = Number(mat);
    if (n > 6) add("MAX_AUTH_TRIES", "low", null, null, [["value", String(n)]], "MaxAuthTries is high", `MaxAuthTries is ${n} on ${name}.`, "Lower MaxAuthTries to 4 or less.");
  }
  if (s.x11forwarding === "yes")
    add("X11_FORWARDING", "info", null, null, [["value", "yes"]], "X11 forwarding is enabled", `X11Forwarding is 'yes' on ${name}.`, "Set 'X11Forwarding no' unless graphical forwarding is needed.");
}

function judgeKeys(add, h, name, hostId, expected, staleDays, nowMs) {
  for (const f of h.unreadable ?? []) {
    add("AUTHKEYS_UNREADABLE", "info", f.split(":")[0], null, [["file", f]], "authorized_keys could not be read", `${f} on ${name} could not be checked: the file, or the home directory that holds it, is not readable by the scanning account.`, "Grant read access to the scanning account (or use one that may use sudo without a password), or accept the gap.");
  }
  const keys = h.keys ?? [];
  const cov = h.coverage_days ?? null;
  const coverageOk = cov !== null && cov >= staleDays;
  if (keys.length > 0 && !coverageOk) {
    add("LOG_COVERAGE_SHORT", "info", null, null, [["coverage_days", cov === null ? "unknown" : String(cov)], ["stale_days", String(staleDays)]], "Log history is shorter than the stale-key threshold", `Logs on ${name} cover ${cov === null ? "an unknown number of" : cov} day(s); keys unused for ${staleDays} days cannot be judged.`, "Keep SSH logs longer (journald retention or logrotate) if you want stale keys detected.");
  }
  for (const k of keys) {
    const u = k.user;
    const fp = k.fingerprint;
    const bits = k.bits ?? null;
    if (k.key_type === "ssh-dss") add("KEY_DSA", "high", u, fp, [["key_type", k.key_type]], "DSA key (deprecated)", `${k.user} has a DSA key authorised on ${name}.`, "Replace it with an Ed25519 key (ssh-keygen -t ed25519) and remove this one.");
    if (k.key_type === "ssh-rsa" && bits !== null && bits < 2048) add("KEY_WEAK_RSA", "high", u, fp, [["bits", String(bits)]], "RSA key shorter than 2048 bits", `${k.user} has a ${bits}-bit RSA key authorised on ${name}.`, "Replace it with an Ed25519 key (ssh-keygen -t ed25519) and remove this one.");
    if (k.comment === "") add("KEY_NO_COMMENT", "info", u, fp, [], "Key has no comment", `A key for ${k.user} on ${name} has no comment, so its owner cannot be told from the file.`, "Re-add the key with a comment that names its owner and purpose.");
    if (expected.size > 0) {
      const e = expected.get(fp);
      if (e === undefined) add("KEY_UNKNOWN", "high", u, fp, [["comment", k.comment]], "Key is not in the expected-keys list", `A key for ${k.user} on ${name} is not on the list of expected keys.`, "Find out who owns the key. Add it to the expected list if it is legitimate; remove it otherwise.");
      else if (e.hosts.length > 0 && !e.hosts.includes(hostId))
        add("KEY_WRONG_HOST", "high", u, fp, [["owner", e.owner]], "Key is not allowed on this host", `The key of ${e.owner} is authorised for ${k.user} on ${name}, but is not allowed on this host by the expected list.`, "Remove the key from this host, or widen its allowed hosts if the access is intended.");
    }
    if (coverageOk) {
      const last = k.last_used_ms ?? null;
      const age = last === null ? null : Math.max(0, Math.trunc((nowMs - last) / DAY));
      if (age === null)
        add("KEY_STALE", "low", u, fp, [["days", String(cov ?? 0)], ["never_seen", "true"]], "Key not seen in the logs", `The key of ${k.user} on ${name} does not appear in the available logs (${cov ?? 0} days).`, "Confirm the key is still needed; remove it otherwise. Absence from logs is not proof of non-use.");
      else if (age >= staleDays) add("KEY_STALE", "low", u, fp, [["days", String(age)]], "Key not used recently", `The key of ${k.user} on ${name} was last used ${age} days ago.`, "Confirm the key is still needed; remove it otherwise.");
    }
  }
}

const uniqSorted = (set) => [...set].sort(cmp);

/** Крок 2: оцінює парк (та сама форма, що повертає ядро). */
export function judge(input) {
  const sd = Number(input.stale_days) || 0;
  const staleDays = sd === 0 ? DEFAULT_STALE_DAYS : Math.min(3650, Math.max(7, sd));
  const allHosts = Array.isArray(input.hosts) ? input.hosts : [];
  const hosts = allHosts.slice(0, MAX_HOSTS);
  const expected = new Map();
  for (const e of (Array.isArray(input.expected) ? input.expected : []).slice(0, 10_000)) {
    expected.set(String(e?.fingerprint ?? ""), { owner: String(e?.owner ?? ""), hosts: Array.isArray(e?.hosts) ? e.hosts.map(String) : [] });
  }
  const nowMs = Number(input.now_ms) || 0;
  const rep = { generated_ms: nowMs, hosts_total: hosts.length, hosts_scanned: 0, keys_total: 0, unique_keys: 0, expected_declared: expected.size > 0, stale_days: staleDays, by_severity: {}, findings: [], on_many_hosts: [], shared_users: [], truncated: allHosts.length > MAX_HOSTS };
  const findings = [];
  let truncated = false;
  const adder = (host) => (code, severity, user, fp, params, title, detail, suggestion) => {
    if (findings.length >= MAX_FINDINGS) {
      truncated = true;
      return;
    }
    findings.push({ code, severity, host_id: host ? host.id : null, host_name: host ? host.name : null, user, fingerprint: fp, params: sortedObject(params), title, detail, suggestion });
  };
  const byFp = new Map();
  for (const raw of hosts) {
    const h = { id: String(raw?.id ?? ""), name: String(raw?.name ?? ""), error: raw?.error ?? null, host: raw?.host ?? {} };
    const add = adder(h);
    if (h.error !== null) {
      const reason = clip(String(h.error), 200);
      add("HOST_UNSCANNED", "info", null, null, [["reason", reason]], "Host was not scanned", `${h.name} could not be scanned: ${reason}`, "Check the connection to the host and scan again.");
      continue;
    }
    rep.hosts_scanned++;
    judgeSshd(add, h.host, h.name);
    judgeKeys(add, h.host, h.name, h.id, expected, staleDays, nowMs);
    for (const k of h.host.keys ?? []) {
      rep.keys_total++;
      const e = byFp.get(k.fingerprint) ?? { hosts: new Set(), users: new Set() };
      e.hosts.add(h.name);
      e.users.add(k.user);
      byFp.set(k.fingerprint, e);
    }
  }
  rep.unique_keys = byFp.size;
  const add = adder(null);
  for (const fp of [...byFp.keys()].sort(cmp)) {
    const { hosts: hs, users: us } = byFp.get(fp);
    const H = uniqSorted(hs);
    const U = uniqSorted(us);
    if (us.size > 1) {
      rep.shared_users.push({ fingerprint: fp, hosts: H, users: U });
      add("KEY_SHARED_USERS", "medium", null, fp, [["users", U.join(", ")], ["hosts", H.join(", ")]], "One key is authorised for several accounts", `The same key is authorised for ${us.size} different accounts (${U.join(", ")}).`, "Give each account its own key so that logins can be attributed to a person.");
    }
    if (hs.size > 1) {
      rep.on_many_hosts.push({ fingerprint: fp, hosts: H, users: U });
      add("KEY_ON_MANY_HOSTS", "info", null, fp, [["count", String(hs.size)], ["hosts", H.join(", ")]], "Same key on several hosts", `The same key is authorised on ${hs.size} hosts.`, "This is normal for one person's admin key. Review it if the key is a shared service or deploy key.");
    }
  }
  findings.sort((a, b) => rank(a.severity) - rank(b.severity) || cmpOpt(a.host_name, b.host_name) || cmp(a.code, b.code) || cmpOpt(a.fingerprint, b.fingerprint));
  const bySev = new Map();
  for (const f of findings) bySev.set(f.severity, (bySev.get(f.severity) ?? 0) + 1);
  rep.by_severity = sortedObject([...bySev]);
  rep.truncated = rep.truncated || truncated;
  rep.findings = findings;
  return rep;
}
