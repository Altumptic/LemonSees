// Файли наборів правил виявлення (lemonsees.rules/v1): експорт, безпечний розбір, перегляд змін перед імпортом.
//
// Безпека (див. AGENTS.md, інваріанти 1-3):
//  * YAML розбирає пакет `yaml` з maxAliasCount: 0 (аліаси заборонені, тож «мільярд сміхів» неможливий), без merge-ключів,
//    схема core (без користувацьких тегів); розмір файлу, кількість правил і довжини полів обмежені ДО обробки;
//  * з розібраного дерева береться лише білий список полів у нові об'єкти; ключі __proto__/constructor/prototype відхиляються;
//  * регулярні вирази перевіряє ЛИШЕ Rust-ядро (лінійний час) і нічого в JS не виконується; без ядра правило недійсне (fail closed);
//  * імпорт нічого не вмикає: правила приходять вимкненими, з id у просторі імен набору;
//  * sha256 у заголовку виявляє пошкодження чи ручне редагування; це НЕ підпис і не доводить походження файлу.
import crypto from "node:crypto";
import { parseDocument, Document } from "yaml";
import { core } from "./core/index.js";

export const API_VERSION = "lemonsees.rules/v1";
export const KIND = "RuleSet";
export const MAX_BYTES = 256 * 1024;
export const MAX_RULES = 100;
export const MAX_STORED_RULES = 200; // стільки ж, скільки Rust-ядро приймає за один набір (core/lemonsees-core/src/rules.rs, MAX_RULES)

const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const SOURCES = ["journal", "file"];
const GROUPS = ["none", "ip", "user"];
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const RULE_KEYS = ["id", "name", "source", "path", "pattern", "threshold", "windowMin", "groupBy", "severity", "technique", "category"];
const META_KEYS = ["name", "author", "version", "created", "sha256", "description"];
const TOP_KEYS = ["apiVersion", "kind", "metadata", "rules"];
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,37}$/;
const MAX_DEPTH = 6;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export class RuleSetError extends Error {}

/** Рекурсивно перевіряє дерево: лише прості об'єкти/масиви/скаляри, без заборонених ключів, обмежена глибина. */
function checkTree(v, depth = 0) {
  if (depth > MAX_DEPTH) throw new RuleSetError("Забагато вкладеності");
  if (Array.isArray(v)) return v.forEach((x) => checkTree(x, depth + 1));
  if (isObj(v)) {
    for (const k of Object.keys(v)) {
      if (FORBIDDEN_KEYS.has(k)) throw new RuleSetError(`Заборонений ключ «${k}»`);
      checkTree(v[k], depth + 1);
    }
    return;
  }
  if (v !== null && !["string", "number", "boolean"].includes(typeof v)) throw new RuleSetError("Непідтримуваний тип значення");
}

function str(v, field, { max, required = false }) {
  if (v === undefined || v === null) {
    if (required) throw new RuleSetError(`Поле «${field}» обов'язкове`);
    return "";
  }
  if (typeof v !== "string") throw new RuleSetError(`Поле «${field}» має бути рядком`);
  if (v.length > max) throw new RuleSetError(`Поле «${field}» задовге (макс. ${max})`);
  if (BAD_CHARS.test(v)) throw new RuleSetError(`Поле «${field}» містить керівні або приховані символи`);
  if (required && v.trim().length < 1) throw new RuleSetError(`Поле «${field}» порожнє`);
  return v;
}

function int(v, field, { def, min, max }) {
  if (v === undefined || v === null) return def;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new RuleSetError(`Поле «${field}» має бути цілим числом ${min}..${max}`);
  return v;
}

function oneOf(v, field, list, def) {
  if (v === undefined || v === null) return def;
  if (typeof v !== "string" || !list.includes(v)) throw new RuleSetError(`Поле «${field}»: допустимо ${list.join(", ")}`);
  return v;
}

/** Рядок правила з файлу → нормалізоване правило (або RuleSetError з причиною). Невідомі поля — помилка. */
export function normalizeRule(raw) {
  if (!isObj(raw)) throw new RuleSetError("Правило має бути об'єктом");
  for (const k of Object.keys(raw)) if (!RULE_KEYS.includes(k)) throw new RuleSetError(`Невідоме поле «${k}»`);
  const id = str(raw.id, "id", { max: 38, required: true });
  if (!ID_RE.test(id)) throw new RuleSetError("id: малі латинські літери, цифри, . _ - (1..38, починається з літери чи цифри)");
  const source = oneOf(raw.source, "source", SOURCES, "journal");
  const path = str(raw.path, "path", { max: 300 }).trim();
  if (source === "file" && !path.startsWith("/")) throw new RuleSetError("Для source: file потрібен абсолютний шлях (path)");
  if (source === "journal" && path) throw new RuleSetError("path дозволено лише для source: file");
  return {
    id,
    name: str(raw.name, "name", { max: 120, required: true }).trim(),
    source,
    path,
    pattern: str(raw.pattern, "pattern", { max: 500, required: true }),
    threshold: int(raw.threshold, "threshold", { def: 1, min: 1, max: 1_000_000 }),
    windowMin: int(raw.windowMin, "windowMin", { def: 15, min: 1, max: 1440 }),
    groupBy: oneOf(raw.groupBy, "groupBy", GROUPS, "none"),
    severity: oneOf(raw.severity, "severity", SEVERITIES, "medium"),
    technique: str(raw.technique, "technique", { max: 16 }).trim(),
    category: str(raw.category, "category", { max: 60 }).trim(),
  };
}

/** Регулярку перевіряє Rust-ядро (лінійні вирази). Повертає текст причини або "" якщо все гаразд. Без ядра — відмова. */
export function corePatternProblem(rule) {
  if (!core.available()) return "Rust-ядро недоступне: шаблон не можна перевірити (імпорт без ядра заборонено)";
  const t = core.rules("", [{ id: "check", pattern: rule.pattern, threshold: rule.threshold, window_min: rule.windowMin, group_by: rule.groupBy }]);
  if (t === null) return "Rust-ядро не відповіло: шаблон не перевірено";
  if (t.error) return "Шаблон не підтримується рушієм (лінійні регулярні вирази): " + String(t.error.message).split("\n").pop();
  return "";
}

/** Канонічне тіло: нормалізовані правила в фіксованому порядку полів → JSON. Від нього рахується sha256. */
export function canonicalBody(rules) {
  return JSON.stringify(rules.map((r) => RULE_KEYS.map((k) => r[k])));
}
export const bodyHash = (rules) => crypto.createHash("sha256").update(canonicalBody(rules)).digest("hex");

const slug = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/g, "");

/** Простір імен id: з імені набору (латиницею), інакше «import». */
export const namespaceOf = (meta) => slug(meta?.name) || "import";

/* ---------------- Експорт ---------------- */

/** Вибрані правила → текст YAML. Без hosts/enabled/lastHit: це локальний стан, а не частина набору. */
export function exportRuleSet(rules, { name = "LemonSees rules", author = "", version = "1", now = new Date() } = {}) {
  if (!Array.isArray(rules) || rules.length === 0) throw new RuleSetError("Нічого експортувати");
  if (rules.length > MAX_RULES) throw new RuleSetError(`Забагато правил (макс. ${MAX_RULES})`);
  const seen = new Set();
  const out = rules.map((r, i) => {
    // id у файлі: id правила без простору імен, що вже є (ns.id → id); унікальність гарантуємо суфіксом
    let id = String(r.id || "").toLowerCase();
    if (id.includes(".")) id = id.slice(id.indexOf(".") + 1);
    id = id.replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 38);
    if (!ID_RE.test(id)) id = slug(r.name).slice(0, 30) || `rule-${i + 1}`;
    const base = id;
    let n = 1;
    while (seen.has(id)) id = `${base.slice(0, 34)}-${++n}`;
    seen.add(id);
    return normalizeRule({ id, name: r.name, source: r.source, path: r.source === "file" ? r.path : "", pattern: r.pattern, threshold: r.threshold, windowMin: r.windowMin, groupBy: r.groupBy, severity: r.severity, technique: r.technique, category: r.category });
  });
  const metadata = { name: str(name, "name", { max: 120, required: true }).trim(), version: str(String(version), "version", { max: 32, required: true }), created: now.toISOString() };
  const a = str(author, "author", { max: 120 }).trim();
  if (a) metadata.author = a;
  metadata.sha256 = bodyHash(out);
  const body = out.map((r) => {
    const o = {};
    for (const k of RULE_KEYS) {
      if (k === "path" && r.source !== "file") continue;
      if ((k === "technique" || k === "category") && !r[k]) continue;
      o[k] = r[k];
    }
    return o;
  });
  const doc = new Document({ apiVersion: API_VERSION, kind: KIND, metadata, rules: body });
  doc.commentBefore = " LemonSees detection rule set (lemonsees.rules/v1).\n The sha256 covers the rules only; it detects accidental changes, it is not a signature.\n Imported rules arrive DISABLED; review every pattern before enabling.";
  return doc.toString({ lineWidth: 0 });
}

/* ---------------- Розбір ---------------- */

/** Текст → { meta, rules:[{index, rule|null, error|null}], checksum:{present,ok} }. Структурні помилки — RuleSetError. */
export function parseRuleSet(text) {
  if (typeof text !== "string") throw new RuleSetError("Очікується текст файлу");
  if (Buffer.byteLength(text, "utf8") > MAX_BYTES) throw new RuleSetError(`Файл завеликий (макс. ${MAX_BYTES / 1024} КіБ)`);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  let data;
  try {
    const doc = parseDocument(text, { maxAliasCount: 0, merge: false, schema: "core", version: "1.2", uniqueKeys: true, prettyErrors: false });
    if (doc.errors.length) throw new RuleSetError("YAML: " + String(doc.errors[0].message).split("\n")[0].slice(0, 160));
    if (doc.warnings.length) throw new RuleSetError("YAML: " + String(doc.warnings[0].message).split("\n")[0].slice(0, 160));
    data = doc.toJS({ maxAliasCount: 0, mapAsMap: false });
  } catch (e) {
    if (e instanceof RuleSetError) throw e;
    // у т.ч. RangeError глибокої вкладеності та заборонені аліаси
    throw new RuleSetError("YAML не розібрано: " + String(e?.message || "помилка").split("\n")[0].slice(0, 160));
  }
  checkTree(data);
  if (!isObj(data)) throw new RuleSetError("Корінь файлу має бути відображенням (apiVersion, kind, metadata, rules)");
  for (const k of Object.keys(data)) if (!TOP_KEYS.includes(k)) throw new RuleSetError(`Невідоме поле верхнього рівня «${k}»`);
  if (data.apiVersion !== API_VERSION) throw new RuleSetError(`Непідтримувана apiVersion (очікується ${API_VERSION})`);
  if (data.kind !== KIND) throw new RuleSetError(`Непідтримуваний kind (очікується ${KIND})`);
  const m = data.metadata ?? {};
  if (!isObj(m)) throw new RuleSetError("metadata має бути відображенням");
  for (const k of Object.keys(m)) if (!META_KEYS.includes(k)) throw new RuleSetError(`Невідоме поле metadata «${k}»`);
  const meta = {
    name: str(m.name, "metadata.name", { max: 120 }).trim(),
    author: str(m.author, "metadata.author", { max: 120 }).trim(),
    version: str(m.version, "metadata.version", { max: 32 }),
    created: str(m.created, "metadata.created", { max: 40 }),
    description: str(m.description, "metadata.description", { max: 300 }),
    sha256: str(m.sha256, "metadata.sha256", { max: 64 }).toLowerCase(),
  };
  if (meta.created && !/^\d{4}-\d{2}-\d{2}(T[0-9:.]+Z)?$/.test(meta.created)) throw new RuleSetError("metadata.created: очікується дата ISO 8601");
  if (meta.sha256 && !/^[0-9a-f]{64}$/.test(meta.sha256)) throw new RuleSetError("metadata.sha256: очікується 64 hex-символи");
  if (!Array.isArray(data.rules)) throw new RuleSetError("rules має бути списком");
  if (data.rules.length === 0) throw new RuleSetError("Набір порожній");
  if (data.rules.length > MAX_RULES) throw new RuleSetError(`Забагато правил (макс. ${MAX_RULES})`);
  const seen = new Set();
  const rules = data.rules.map((raw, index) => {
    try {
      const rule = normalizeRule(raw);
      if (seen.has(rule.id)) throw new RuleSetError(`Повторний id «${rule.id}» у файлі`);
      seen.add(rule.id);
      return { index, rule, error: null };
    } catch (e) {
      if (!(e instanceof RuleSetError)) throw e;
      return { index, rule: null, error: e.message };
    }
  });
  const valid = rules.filter((r) => r.rule).map((r) => r.rule);
  const checksum = { present: !!meta.sha256, ok: meta.sha256 ? rules.every((r) => r.rule) && meta.sha256 === bodyHash(valid) : null };
  return { meta, rules, checksum };
}

/* ---------------- Перегляд змін ---------------- */

const sameContent = (a, b) => RULE_KEYS.filter((k) => k !== "id" && k !== "name").every((k) => (a[k] ?? "") === (b[k] ?? ""));
const FIELDS_SHOWN = ["name", "source", "path", "pattern", "threshold", "windowMin", "groupBy", "severity", "technique", "category"];

/**
 * Файл + наявні правила → план: що нове / змінене / дублікат / недійсне. Нічого не зберігає.
 * `problem(rule)` — перевірка шаблону (за замовчуванням Rust-ядро), підміняється лише в тестах.
 */
export function previewRuleSet(text, existing = [], { problem = corePatternProblem } = {}) {
  const { meta, rules, checksum } = parseRuleSet(text);
  const ns = namespaceOf(meta);
  const items = rules.map(({ index, rule, error }) => {
    if (!rule) return { index, status: "invalid", reason: error, id: "", rule: null };
    const id = `${ns}.${rule.id}`;
    const full = { ...rule, id };
    const bad = problem(rule);
    if (bad) return { index, status: "invalid", reason: bad, id, rule: full };
    const same = existing.find((e) => e.id === id);
    if (same) {
      if (sameContent(same, full) && same.name === full.name) return { index, status: "duplicate", reason: "Таке правило вже є", id, rule: full };
      const changed = FIELDS_SHOWN.filter((k) => (same[k] ?? "") !== full[k]);
      return { index, status: "changed", reason: "", id, rule: full, changedFields: changed, current: Object.fromEntries(changed.map((k) => [k, same[k] ?? ""])) };
    }
    const twin = existing.find((e) => sameContent(e, full));
    if (twin) return { index, status: "duplicate", reason: `Те саме виявлення вже є: «${twin.name}»`, id, rule: full };
    return { index, status: "new", reason: "", id, rule: full };
  });
  const count = (s) => items.filter((i) => i.status === s).length;
  const importable = items.filter((i) => i.status === "new" || i.status === "changed").length;
  const warnings = [];
  if (checksum.present && !checksum.ok) warnings.push("checksum");
  if (!checksum.present) warnings.push("no-checksum");
  if (existing.length + count("new") > MAX_STORED_RULES) warnings.push("too-many");
  return { meta: { name: meta.name, author: meta.author, version: meta.version, created: meta.created, description: meta.description }, namespace: ns, checksum, warnings, items, counts: { new: count("new"), changed: count("changed"), duplicate: count("duplicate"), invalid: count("invalid"), importable } };
}
