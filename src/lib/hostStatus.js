// Стан сервера простими словами — ОДНА функція для всіх екранів (Огляд, Сервери й агенти, Інциденти).
// Чиста логіка без залежностей: її перевіряє test/servers-ui.test.js. Типи — у hostStatus.d.ts.
//
// Правила (від найважливішого):
//   attack         — є відкритий (ще нікому не призначений у роботу) інцидент БЕЗПЕКИ «критичний» або «високий» (службові —
//                    «немає звʼязку», «диск повний» — не рахуються, це не атака)                                  → «Під атакою»
//   offline        — двигун не має звʼязку з хостом (offline / error)                                        → «Немає звʼязку»
//   investigating  — є інциденти в роботі або відкриті середні/низькі                                        → «Розслідуємо»
//   connecting     — двигун ще підключається                                                                  → «Підключення»
//   unknown        — список інцидентів ще не завантажено: не кажемо «усе добре» без даних (інваріант 7)       → «Перевіряємо»
//   ok             — звʼязок є, інцидентів немає                                                              → «Усе добре»
// Інциденти зі статусом mitigated/closed не враховуються.

export const HOST_STATUS_LABEL = {
  attack: "Під атакою",
  offline: "Немає звʼязку",
  investigating: "Розслідуємо",
  unknown: "Перевіряємо",
  connecting: "Підключення",
  ok: "Усе добре",
};

/** Тон для StatusDot/StatusLabel з kit. */
export const HOST_STATUS_TONE = {
  attack: "bad",
  offline: "idle",
  investigating: "warn",
  unknown: "idle",
  connecting: "idle",
  ok: "ok",
};

/** Порядок «що горить першим». */
export const HOST_STATUS_ORDER = ["attack", "offline", "investigating", "unknown", "connecting", "ok"];

const SEV_RANK = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

/** Відкриті = ще не закриті й не стримані. */
export function isOpenIncident(i) {
  return i.status === "open" || i.status === "investigating";
}

/**
 * Інцидент безпеки — не службовий. Двигун сам створює інциденти про стан хоста (немає звʼязку, диск повний: ключ «health:…»,
 * категорії availability / resources). Це не атака, і «Під атакою» для них писати не можна.
 */
export function isSecurityIncident(i) {
  if (String(i.rule ?? "").startsWith("health:")) return false;
  return i.category !== "availability" && i.category !== "resources";
}

/**
 * @param host  { id, status }   status: online | connecting | offline | error
 * @param incidents  масив інцидентів (будь-яких, фільтр за hostId робиться тут) або null, якщо ще не завантажено
 */
export function hostStatus(host, incidents) {
  const mine = incidents ? incidents.filter((i) => i.hostId === host.id && isOpenIncident(i)) : [];
  const serious = mine.filter((i) => i.status === "open" && (i.severity === "critical" || i.severity === "high") && isSecurityIncident(i));
  let id;
  if (serious.length) id = "attack";
  else if (host.status === "offline" || host.status === "error") id = "offline";
  else if (mine.length) id = "investigating";
  else if (host.status === "connecting") id = "connecting";
  else if (incidents == null) id = "unknown";
  else id = "ok";
  let worst = null;
  for (const i of mine) if (worst == null || (SEV_RANK[i.severity] ?? 0) > (SEV_RANK[worst] ?? 0)) worst = i.severity;
  return { id, label: HOST_STATUS_LABEL[id], tone: HOST_STATUS_TONE[id], open: mine.length, serious: serious.length, worst };
}

/** Статуси всіх хостів: Map<hostId, результат hostStatus>. */
export function statusMap(hosts, incidents) {
  const m = new Map();
  for (const h of hosts) m.set(h.id, hostStatus(h, incidents));
  return m;
}

/** Скільки хостів у кожному стані. */
export function countStatuses(hosts, incidents) {
  const counts = { attack: 0, offline: 0, investigating: 0, unknown: 0, connecting: 0, ok: 0 };
  for (const h of hosts) counts[hostStatus(h, incidents).id]++;
  return counts;
}
