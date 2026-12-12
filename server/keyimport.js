// Імпорт списку очікуваних ключів з файлу (docs/features/ssh-hygiene.md).
//
// Приймає текст у форматі authorized_keys (з необовʼязковими опціями перед ключем) або по одному відбитку SHA256:… на рядок
// (після відбитка може стояти власник). Модуль чистий: нічого не читає з диска і не пише; текст надсилає інтерфейс.
//
// Принципи:
//   * приватні ключі НЕ приймаються: якщо файл містить блок приватного ключа (OpenSSH, PEM, PuTTY), весь файл відхиляється,
//     нічого не розбирається і не зберігається;
//   * кожен ключ перевіряється суворо: base64 без сміття, довжина, перше поле blob збігається з типом ключа;
//     відбиток рахується SHA-256 від blob (так само, як `ssh-keygen -lf`);
//   * обмеження: розмір файлу, кількість рядків, довжина рядка, розмір ключа;
//   * некоректний рядок не губиться мовчки: він потрапляє в `errors` (номер рядка й код причини). Текст рядка в помилці
//     не повторюється ніколи, щоб секрет, що випадково опинився в файлі, не потрапив у відповідь чи журнал.
import crypto from "node:crypto";

export const MAX_BYTES = 262144;
export const MAX_LINES = 5000;
export const MAX_LINE = 8192;
export const MAX_BLOB = 4096; // байт після декодування base64; ключ RSA на 16384 біт займає близько 2,1 КіБ
export const MAX_KEYS = 2000; // як і MAX_EXPECTED у hygiene.js

const KEY_TYPES = new Set([
  "ssh-ed25519",
  "ssh-rsa",
  "ssh-dss",
  "ecdsa-sha2-nistp256",
  "ecdsa-sha2-nistp384",
  "ecdsa-sha2-nistp521",
  "sk-ssh-ed25519@openssh.com",
  "sk-ecdsa-sha2-nistp256@openssh.com",
]);
const FP_RE = /^SHA256:[A-Za-z0-9+/]{43}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
// Ознаки приватного ключа: заголовки PEM/OpenSSH/PuTTY. Перевіряється кожен рядок, а не лише початок файлу.
const PRIVATE_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|^\s*PuTTY-User-Key-File-\d+:|^\s*Private-Lines:|openssh-key-v1/i;

/** Розбиває рядок на слова з урахуванням лапок (в опціях authorized_keys можуть бути пробіли всередині лапок). */
function tokens(line) {
  const out = [];
  let cur = "";
  let q = false;
  let esc = false;
  for (const ch of line) {
    if (esc) {
      cur += ch;
      esc = false;
    } else if (q && ch === "\\") {
      cur += ch;
      esc = true;
    } else if (ch === '"') {
      q = !q;
      cur += ch;
    } else if (!q && (ch === " " || ch === "\t")) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (q) return null; // незакриті лапки
  if (cur) out.push(cur);
  return out;
}

/** Перевіряє blob відкритого ключа і повертає відбиток SHA256:… або кидає код причини (рядок). */
function fingerprintOf(type, b64) {
  if (!B64_RE.test(b64)) throw "bad-base64";
  if (b64.length > Math.ceil((MAX_BLOB * 4) / 3) + 4) throw "key-too-large";
  const blob = Buffer.from(b64, "base64");
  if (blob.toString("base64") !== b64) throw "bad-base64"; // зайві біти, неправильне вирівнювання
  if (blob.length < 8 || blob.length > MAX_BLOB) throw "bad-key";
  const n = blob.readUInt32BE(0);
  if (n !== type.length || 4 + n > blob.length || blob.subarray(4, 4 + n).toString("latin1") !== type) throw "type-mismatch";
  return "SHA256:" + crypto.createHash("sha256").update(blob).digest("base64").replace(/=+$/, "");
}

const cleanText = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/**
 * Розбирає текст. Повертає:
 *   { ok, rejected, entries:[{fingerprint, owner, purpose, hosts:[], source}], errors:[{line, code}], errorCount, skipped, lines }
 * `rejected` — причина відхилення всього файлу ("private-key", "too-large", "binary", "too-many-lines", "not-text"), тоді entries порожній.
 * Коди помилок рядка: unsupported-certificate, unsupported-fingerprint-format, unknown-key-type, bad-base64, bad-key, key-too-large,
 * type-mismatch, bad-fingerprint, unbalanced-quotes, line-too-long, duplicate, too-many-keys, unrecognised.
 */
export function parseExpectedFile(text) {
  const empty = { ok: false, rejected: null, entries: [], errors: [], errorCount: 0, skipped: 0, lines: 0 };
  if (typeof text !== "string") return { ...empty, rejected: "not-text" };
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) return { ...empty, rejected: "too-large" };
  if (text.includes("\u0000")) return { ...empty, rejected: "binary" };
  const lines = text.split(/\r\n|\n|\r/);
  if (lines.length > MAX_LINES) return { ...empty, rejected: "too-many-lines" };
  if (lines.some((l) => PRIVATE_RE.test(l))) return { ...empty, rejected: "private-key", lines: lines.length };

  const entries = [];
  const errors = [];
  const seen = new Set();
  let skipped = 0;
  const bad = (line, code) => errors.push({ line, code });

  lines.forEach((raw, idx) => {
    const no = idx + 1;
    const line = raw.trim();
    if (!line || line.startsWith("#")) {
      skipped++;
      return;
    }
    if (raw.length > MAX_LINE) return bad(no, "line-too-long");

    let fingerprint;
    let owner = "";
    let source;
    try {
      if (/^SHA256:/i.test(line)) {
        // Лише відбиток: «SHA256:… [власник]»
        const m = /^(\S+)(?:\s+(.*))?$/.exec(line);
        fingerprint = m[1];
        if (!FP_RE.test(fingerprint)) throw "bad-fingerprint";
        owner = cleanText(m[2], 80);
        source = "fingerprint";
      } else if (/^(MD5:|[0-9a-f]{2}(:[0-9a-f]{2}){15}\b)/i.test(line)) {
        throw "unsupported-fingerprint-format"; // MD5 не приймаємо: колізії, і ssh-keygen давно друкує SHA256
      } else {
        const tk = tokens(line);
        if (!tk) throw "unbalanced-quotes";
        // Тип ключа — перше слово, що є відомим типом. Опції стоять до нього й можуть мати лапки.
        const at = tk.findIndex((w) => KEY_TYPES.has(w) || /-cert-v01@openssh\.com$/.test(w));
        if (at < 0) throw tk.some((w) => /^(ssh-|ecdsa-|sk-)/.test(w)) ? "unknown-key-type" : "unrecognised";
        const type = tk[at];
        if (!KEY_TYPES.has(type)) throw "unsupported-certificate";
        if (!tk[at + 1]) throw "bad-key";
        fingerprint = fingerprintOf(type, tk[at + 1]);
        owner = cleanText(tk.slice(at + 2).join(" "), 80);
        source = "key";
      }
    } catch (e) {
      return bad(no, typeof e === "string" ? e : "unrecognised");
    }
    if (seen.has(fingerprint)) return bad(no, "duplicate");
    if (entries.length >= MAX_KEYS) return bad(no, "too-many-keys");
    seen.add(fingerprint);
    entries.push({ fingerprint, owner, purpose: "", hosts: [], source });
  });

  return { ok: errors.length === 0, rejected: null, entries, errors: errors.slice(0, 200), errorCount: errors.length, skipped, lines: lines.length };
}

/**
 * Зливає імпортовані записи з наявним списком. `merge`: наявні лишаються як є (власник, призначення, хости), додаються лише нові.
 * `replace`: список стає тим, що в файлі. Повертає { list, added, kept, removed } або кидає помилку, якщо вийшло б понад ліміт.
 */
export function mergeExpected(existing, imported, mode = "merge") {
  const clean = imported.map(({ fingerprint, owner, purpose, hosts }) => ({ fingerprint, owner, purpose, hosts: hosts ?? [] }));
  const have = new Set(existing.map((e) => e.fingerprint));
  if (mode === "replace") {
    const now = new Set(clean.map((e) => e.fingerprint));
    // Запис, що вже був, зберігає свої власника, призначення й хости: файл лише каже, які відбитки лишаються.
    const prev = new Map(existing.map((e) => [e.fingerprint, e]));
    const list = clean.map((e) => prev.get(e.fingerprint) ?? e);
    return { list, added: clean.filter((e) => !have.has(e.fingerprint)).length, kept: clean.filter((e) => have.has(e.fingerprint)).length, removed: existing.filter((e) => !now.has(e.fingerprint)).length };
  }
  const add = clean.filter((e) => !have.has(e.fingerprint));
  if (existing.length + add.length > MAX_KEYS) throw new Error(`Забагато ключів (максимум ${MAX_KEYS})`);
  return { list: [...existing, ...add], added: add.length, kept: clean.length - add.length, removed: 0 };
}
