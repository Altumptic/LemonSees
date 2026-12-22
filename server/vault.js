// Сховище секретів: AES-256-GCM для паролів, passphrase, токенів інтеграцій у конфігу.
// Джерело ключа (за пріоритетом):
//   1) GLINKO_MASTER_KEY (або старе LEMONSEES_MASTER_KEY) — парольна фраза (scrypt N=2^17, випадкова сіль у <config>/.vault.salt) — зручно для серверів/Docker;
//   2) GLINKO_VAULT_KEY (LEMONSEES_VAULT_KEY) — 64 hex (передає Electron, ключ захищений ОС через safeStorage);
//   3) файл <config>/.vault.key (32 випадкові байти, права 0600) — створюється автоматично.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { envVar } from "./env.js";

const PREFIX = "enc:v1:";
let KEY = null;
let SOURCE = "file";
let legacyKey = null; // лише читання даних, записаних до появи випадкової солі (функція: scrypt рахується за потреби)
const LEGACY_SALT = "lemonsees-vault-v1";
const KDF = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

const lazy = (fn) => {
  let v;
  return () => (v ??= fn());
};

/** Створює файл лише якщо його ще немає (`wx`) і доводить запис до диска: ключ без fsync може зникнути після збою живлення. */
function writeNew(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    fs.writeSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Читає файл ключа або солі; створює новий ЛИШЕ коли файлу немає. Раніше будь-яка помилка читання (немає прав, файл зайнятий,
 * обрізаний) перезаписувала ключ новим, і всі збережені паролі втрачались назавжди.
 */
function loadOrCreate(file, size, what) {
  let bytes;
  try {
    bytes = fs.readFileSync(file);
  } catch (e) {
    if (e.code !== "ENOENT") throw new Error(`Не вдалося прочитати ${what} ${file}: ${e.code}. Дані не змінено.`, { cause: e });
    bytes = crypto.randomBytes(size);
    writeNew(file, bytes);
  }
  if (bytes.length !== size) throw new Error(`${file}: ${what} пошкоджено (байтів: ${bytes.length}, має бути ${size}). Віднови файл із копії; дані не змінено.`);
  return bytes;
}

export function initVault(configDir) {
  if (envVar("MASTER_KEY")) {
    const phrase = envVar("MASTER_KEY");
    // Сіль не таємна, але своя в кожної інсталяції: той самий пароль на двох серверах дає різні ключі
    KEY = crypto.scryptSync(phrase, loadOrCreate(path.join(configDir, ".vault.salt"), 16, "сіль"), 32, KDF);
    legacyKey = lazy(() => crypto.scryptSync(phrase, LEGACY_SALT, 32));
    SOURCE = "passphrase";
    return;
  }
  if (/^[0-9a-f]{64}$/i.test(envVar("VAULT_KEY") || "")) {
    KEY = Buffer.from(envVar("VAULT_KEY"), "hex");
    SOURCE = "os-keychain";
    return;
  }
  KEY = loadOrCreate(path.join(configDir, ".vault.key"), 32, "ключ сховища");
  SOURCE = "file";
}

const gcmOpen = (key, raw, aad) => {
  const d = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12), { authTagLength: 16 });
  if (aad !== null) d.setAAD(Buffer.from(String(aad), "utf8"));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
};

/** Поточний ключ, а для даних зі старою спільною сіллю — попередній. */
function decrypt(raw, aad) {
  if (raw.length < 28) throw new Error("truncated");
  try {
    return gcmOpen(KEY, raw, aad);
  } catch (e) {
    if (!legacyKey) throw e;
    return gcmOpen(legacyKey(), raw, aad);
  }
}

export const vaultInfo = () => ({ algorithm: "AES-256-GCM", keySource: SOURCE });

export function seal(plain) {
  if (!plain || typeof plain !== "string" || plain.startsWith(PREFIX)) return plain || "";
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}

export function open(value) {
  if (!value || typeof value !== "string" || !value.startsWith(PREFIX)) return value || "";
  try {
    return decrypt(Buffer.from(value.slice(PREFIX.length), "base64"), null);
  } catch {
    return ""; // інший ключ — секрет недоступний, користувач введе заново
  }
}

/* ---------------- Шифрування файлів у спокої (PSB §2.3, формат LSENC2) ---------------- */
// Усі файли даних і налаштувань шифруються тим самим ключем сховища: AES-256-GCM,
// випадковий 96-бітний nonce на КОЖЕН запис, назва файлу — як додаткові автентифіковані дані (AAD), тож файл не можна підмінити
// іншим файлом того ж каталогу. Формат: `LSENC2:` + base64(nonce[12] | тег[16] | шифртекст). Рядок без нового рядка, тому
// годиться і для JSONL. Чесно: захист настільки сильний, наскільки захищений ключ (див. шапку файлу: ключ у файлі лежить поруч із даними).
export const SEALED_PREFIX = "LSENC2:";

export const isSealedBlob = (s) => typeof s === "string" && s.startsWith(SEALED_PREFIX);

export function sealBlob(text, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  c.setAAD(Buffer.from(String(aad), "utf8"));
  const enc = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return SEALED_PREFIX + Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}

/** Розшифровує LSENC2; кидає помилку, якщо ключ інший, дані змінено або AAD не збігається. */
export function openBlob(value, aad) {
  if (!isSealedBlob(value)) throw new Error("not a sealed blob");
  return decrypt(Buffer.from(value.slice(SEALED_PREFIX.length).trim(), "base64"), aad);
}

/** Чи зашифровано блоб попереднім ключем (стара спільна сіль): такий файл треба переписати поточним. */
export function needsReseal(value, aad) {
  if (!legacyKey) return false;
  try {
    gcmOpen(KEY, Buffer.from(value.slice(SEALED_PREFIX.length).trim(), "base64"), aad);
    return false;
  } catch {
    return true;
  }
}

/** Шифрує / розшифровує вказані поля обʼєкта. */
export const sealFields = (obj, keys) => {
  const o = { ...obj };
  for (const k of keys) if (o[k]) o[k] = seal(o[k]);
  return o;
};
export const openFields = (obj, keys) => {
  const o = { ...obj };
  for (const k of keys) if (o[k]) o[k] = open(o[k]);
  return o;
};

/* ---------------- Шифрований бекап (PSB §2.2) ---------------- */
// scrypt (N=2^15, r=8, p=1) → AES-256-GCM. Формат версіонований.
const BK = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function encryptBackup(obj, passphrase) {
  if (!passphrase || passphrase.length < 10) throw new Error("Пароль бекапу — щонайменше 10 символів");
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32, BK);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return { format: "lemonsees-backup", version: 1, kdf: { name: "scrypt", N: BK.N, r: BK.r, p: BK.p, salt: salt.toString("base64") }, cipher: "aes-256-gcm", iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
}

export function decryptBackup(blob, passphrase) {
  if (blob?.format !== "lemonsees-backup" || blob.version !== 1 || blob.kdf?.name !== "scrypt" || blob.cipher !== "aes-256-gcm") throw new Error("Невідомий формат бекапу");
  const key = crypto.scryptSync(passphrase || "", Buffer.from(blob.kdf.salt, "base64"), 32, { N: blob.kdf.N, r: blob.kdf.r, p: blob.kdf.p, maxmem: BK.maxmem });
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "base64"));
    d.setAuthTag(Buffer.from(blob.tag, "base64"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(blob.data, "base64")), d.final()]).toString("utf8"));
  } catch {
    throw new Error("Невірний пароль або пошкоджений файл");
  }
}
