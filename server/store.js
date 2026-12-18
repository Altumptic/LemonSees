// Надійне зашифроване сховище файлів даних. Три гарантії:
//   1. Запис атомарний: тимчасовий файл → fsync → перейменування. Збій живлення чи повний диск лишає попередню версію цілою.
//   2. Попередня версія лежить поруч (`<файл>.bak`). Якщо основний файл зник або пошкоджений, читається вона.
//   3. Файл, який не вдалося прочитати, НІКОЛИ не перезаписується порожнім: його відкладено в `<файл>.locked-<час>`.
// Усе, що сталося з файлами, потрапляє в storageEvents() і на сторінку «Приватність і безпека».
import fs from "node:fs";
import path from "node:path";
import { sealBlob, openBlob, isSealedBlob, needsReseal } from "./vault.js";

const events = [];
/** Запис про подію зі сховищем. */
export function noteStorage(file, kind, detail = "") {
  events.push({ at: Date.now(), file: path.basename(file), kind, detail: String(detail).slice(0, 200) });
  if (events.length > 50) events.shift();
  console.error(`[storage] ${path.basename(file)}: ${kind}${detail ? ` (${detail})` : ""}`);
}
/** Що сталося з файлами даних від запуску: recovered | locked | write-failed | no-backup. */
export const storageEvents = () => events.slice();

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Антивірус або індексатор Windows може на мить тримати файл: коротко повторюємо, а не вважаємо дані втраченими. */
function retry(fn) {
  for (let i = 0; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (i >= 6 || !["EPERM", "EBUSY", "EACCES", "EMFILE"].includes(e.code)) throw e;
      pause(15 * (i + 1));
    }
  }
}

function writeSynced(file, text) {
  const fd = fs.openSync(file, "w", 0o600);
  try {
    fs.writeFileSync(fd, text, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Атомарний запис. keepBackup — зберегти попередню версію як `.bak`. seedBackup — якщо копії ще немає (перший запис або перехід
 * зі старого формату), покласти поруч копію нового вмісту: інакше файл, збережений лише раз, не було б з чого відновити.
 */
export function writeAtomic(file, text, { keepBackup = true, seedBackup = keepBackup } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp-${process.pid}`;
  const bakTmp = `${file}.bak.tmp-${process.pid}`;
  try {
    writeSynced(tmp, text);
    if (keepBackup && fs.existsSync(file)) {
      retry(() => fs.copyFileSync(file, bakTmp));
      retry(() => fs.renameSync(bakTmp, `${file}.bak`));
    }
    retry(() => fs.renameSync(tmp, file));
  } catch (e) {
    noteStorage(file, "write-failed", e.code || e.message);
    for (const t of [tmp, bakTmp]) {
      try {
        fs.rmSync(t, { force: true });
      } catch {
        /* ignore */
      }
    }
    throw e;
  }
  if (seedBackup && !fs.existsSync(`${file}.bak`)) {
    try {
      writeSynced(bakTmp, text);
      retry(() => fs.renameSync(bakTmp, `${file}.bak`));
    } catch (e) {
      // Основний файл уже збережено: відсутність копії не робить запис невдалим
      fs.rmSync(bakTmp, { force: true });
      noteStorage(file, "no-backup", e.code || e.message);
    }
  }
  // Перейменування теж має дійти до диска (на Windows теку так синхронізувати не можна, там це робить журнал NTFS)
  if (process.platform !== "win32") {
    try {
      const d = fs.openSync(path.dirname(file), "r");
      fs.fsyncSync(d);
      fs.closeSync(d);
    } catch {
      /* не всі файлові системи це вміють */
    }
  }
}

function quarantine(file, why) {
  const to = `${file}.locked-${Date.now()}`;
  try {
    retry(() => fs.renameSync(file, to));
    noteStorage(file, "locked", `${why}; kept as ${path.basename(to)}`);
  } catch (e) {
    // Не змогли відкласти — не маємо права продовжувати: наступний запис знищив би дані
    throw new Error(`${path.basename(file)} cannot be read (${why}) and cannot be set aside: ${e.message}`, { cause: e });
  }
}

/** { text, migrate } або null, якщо файлу немає. Кидає помилку, якщо вміст не розшифрувати або це не JSON. */
function readOne(file, name) {
  let raw;
  try {
    raw = retry(() => fs.readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    e.unreachable = true; // файл є, але система не дає прочитати: це не «даних немає»
    throw e;
  }
  const sealed = isSealedBlob(raw.trimStart());
  const text = sealed ? openBlob(raw.trim(), name) : raw.replace(/^\uFEFF/, "");
  JSON.parse(text);
  return { text, migrate: !sealed || needsReseal(raw.trim(), name) };
}

/** Текст файлу даних (зашифрованого або старого відкритого); за потреби — з `.bak`. null — даних ще немає. */
export function readData(file) {
  const name = path.basename(file);
  let main = null;
  let failed = false;
  try {
    main = readOne(file, name);
  } catch (e) {
    if (e.unreachable) throw new Error(`Не вдалося прочитати ${name}: ${e.code || e.message}. Дані не змінено.`, { cause: e });
    failed = true;
    quarantine(file, e instanceof SyntaxError ? "damaged content" : "cannot be decrypted");
  }
  if (main) {
    if (main.migrate) writeData(file, main.text, { keepBackup: false, seedBackup: true });
    return main.text;
  }
  let bak = null;
  try {
    bak = readOne(`${file}.bak`, name);
  } catch (e) {
    if (e.unreachable) throw new Error(`Не вдалося прочитати ${name}.bak: ${e.code || e.message}`, { cause: e });
    quarantine(`${file}.bak`, "cannot be decrypted");
  }
  if (!bak) return null;
  writeAtomic(file, sealBlob(bak.text, name), { keepBackup: false });
  noteStorage(file, "recovered", failed ? "main copy was damaged, previous version restored" : "main copy was missing, previous version restored");
  return bak.text;
}

export function writeData(file, text, opts) {
  writeAtomic(file, sealBlob(text, path.basename(file)), opts);
}

export function readStore(file, fallback) {
  const t = readData(file);
  return t === null ? fallback : (JSON.parse(t) ?? fallback);
}
export const writeStore = (file, data, opts) => writeData(file, JSON.stringify(data), opts);
