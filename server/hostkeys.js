// Перевірка ключа хоста за known_hosts аналітика (формат OpenSSH, sshd(8) "SSH_KNOWN_HOSTS FILE FORMAT").
//
// Навіщо: без цього перше підключення до хоста — довіра наосліп (TOFU). Якщо аналітик уже заходив на сервер
// звичайним `ssh`, його known_hosts знає правильний ключ; Glinko звіряє з ним перший ключ і закріплює лише збіг.
//
// Лише читання: файл ніколи не змінюється. Хешовані записи (`|1|salt|hash`, HashKnownHosts) перевіряються через
// HMAC-SHA1 — це формат OpenSSH, не наш вибір примітиву; ми лише відтворюємо його для порівняння.
// Записи @cert-authority пропускаються (сертифікати хостів тут не перевіряються); @revoked блокує ключ завжди.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_LINE = 16384;
const MAX_LINES = 20000;
const MAX_BYTES = 4 * 1024 * 1024;

/** Тип ключа з сирого блоба SSH (перший рядок: uint32 довжина + назва). Невідоме — "". */
export function keyType(blob) {
  if (!Buffer.isBuffer(blob) || blob.length < 4) return "";
  const n = blob.readUInt32BE(0);
  if (n < 1 || n > 64 || 4 + n > blob.length) return "";
  return blob.subarray(4, 4 + n).toString("latin1");
}

/** Розбір тексту known_hosts. Погані рядки пропускаються; ліміти на довжину й кількість. */
export function parseKnownHosts(text) {
  const out = [];
  const lines = String(text ?? "").split("\n");
  for (let i = 0; i < lines.length && i < MAX_LINES; i++) {
    const raw = lines[i];
    if (raw.length > MAX_LINE) continue;
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    let marker = "";
    if (parts[0].startsWith("@")) marker = parts.shift();
    if (marker && marker !== "@revoked" && marker !== "@cert-authority") continue;
    if (parts.length < 3) continue;
    const [hosts, type, b64] = parts;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) continue;
    const blob = Buffer.from(b64, "base64");
    // Тип у рядку має збігатися з типом усередині блоба: інакше рядок пошкоджений
    if (keyType(blob) !== type) continue;
    out.push({ line: i + 1, marker, hosts, type, blob });
  }
  return out;
}

/** Імʼя хоста так, як його пише OpenSSH: порт 22 — без дужок, інший — `[host]:port`. */
export const knownHostsName = (host, port) => {
  const h = String(host ?? "").toLowerCase();
  return !port || Number(port) === 22 ? h : `[${h}]:${Number(port)}`;
};

// Шаблон OpenSSH: `*` і `?`. Без RegExp (інваріант 2): шаблон приходить із файлу, тож лише лінійне зіставлення з відкатом до останньої `*`.
export function globMatch(pattern, name) {
  const p = pattern.toLowerCase();
  let pi = 0, ni = 0, star = -1, mark = 0;
  while (ni < name.length) {
    if (pi < p.length && (p[pi] === "?" || p[pi] === name[ni])) {
      pi++;
      ni++;
    } else if (pi < p.length && p[pi] === "*") {
      star = pi++;
      mark = ni;
    } else if (star !== -1) {
      pi = star + 1;
      ni = ++mark;
    } else return false;
  }
  while (pi < p.length && p[pi] === "*") pi++;
  return pi === p.length;
}

/** Чи стосується поле hosts цього імені. Хеш: HMAC-SHA1(salt, name). Список: шаблони через кому, `!` — виняток. */
export function hostsMatch(hostsField, name) {
  if (hostsField.startsWith("|1|")) {
    const [, , salt, hash] = hostsField.split("|");
    if (!salt || !hash) return false;
    try {
      const mac = crypto.createHmac("sha1", Buffer.from(salt, "base64")).update(name).digest();
      const want = Buffer.from(hash, "base64");
      return want.length === mac.length && crypto.timingSafeEqual(mac, want);
    } catch {
      return false;
    }
  }
  let hit = false;
  for (const p of hostsField.split(",")) {
    if (!p) continue;
    if (p.startsWith("!")) {
      if (globMatch(p.slice(1), name)) return false;
    } else if (globMatch(p, name)) hit = true;
  }
  return hit;
}

/**
 * Вердикт для ключа, який показав сервер.
 *   revoked  — ключ позначено @revoked: підключення неприпустиме за будь-якого режиму;
 *   match    — є запис для цього хоста з цим самим ключем;
 *   mismatch — для хоста записано ключ того самого типу, але інший (як "REMOTE HOST IDENTIFICATION HAS CHANGED");
 *   unknown  — запису немає або записані лише ключі інших типів.
 */
export function knownHostsVerdict(entries, host, port, blob) {
  const names = [knownHostsName(host, port)];
  const type = keyType(blob);
  // Відкликаний ключ блокується незалежно від того, де у файлі стоїть запис
  for (const e of entries) if (e.marker === "@revoked" && e.blob.equals(blob)) return { status: "revoked", line: e.line, file: e.file };
  let sameType = null;
  for (const e of entries) {
    if (e.marker) continue;
    if (!names.some((n) => hostsMatch(e.hosts, n))) continue;
    if (e.blob.equals(blob)) return { status: "match", line: e.line, file: e.file };
    if (e.type === type && !sameType) sameType = e;
  }
  if (sameType) return { status: "mismatch", line: sameType.line, file: sameType.file };
  return { status: "unknown", line: 0 };
}

/** Файли, які читає OpenSSH за замовчуванням (UserKnownHostsFile і GlobalKnownHostsFile). */
export function defaultKnownHostsFiles(home = os.homedir()) {
  return [path.join(home, ".ssh", "known_hosts"), path.join(home, ".ssh", "known_hosts2"), "/etc/ssh/ssh_known_hosts", "/etc/ssh/ssh_known_hosts2"];
}

/** Прочитати й розібрати файли; відсутній або завеликий файл пропускається. */
export function loadKnownHosts(files = defaultKnownHostsFiles()) {
  const entries = [];
  for (const f of files) {
    try {
      const st = fs.statSync(f);
      if (!st.isFile() || st.size > MAX_BYTES) continue;
      for (const e of parseKnownHosts(fs.readFileSync(f, "utf8"))) entries.push({ ...e, file: f });
    } catch {
      /* немає файлу — немає записів */
    }
  }
  return entries;
}

/** Відбиток, який аналітик ввів сам (`SHA256:…` з `ssh-keygen -lf`). Порожнє — "". Інше — помилка. */
export function normalizeFingerprint(input) {
  const s = String(input ?? "").trim();
  if (!s) return "";
  // Довжину обмежено до будь-якого розбору; хвостові «=» знімаються без регулярного виразу
  if (s.length > 64) throw new Error("Відбиток ключа має вигляд SHA256: і 43 символи base64 (як показує ssh-keygen -lf)");
  let body = s.slice(0, 7).toUpperCase() === "SHA256:" ? s.slice(7) : s;
  while (body.endsWith("=")) body = body.slice(0, -1);
  if (!/^[A-Za-z0-9+/]{43}$/.test(body)) throw new Error("Відбиток ключа має вигляд SHA256: і 43 символи base64 (як показує ssh-keygen -lf)");
  return "SHA256:" + body;
}
