// Змінні середовища: GLINKO_* — основні, LEMONSEES_* — старі імена, що працюють і далі.
// Якщо задано обидві, GLINKO_* має пріоритет. Порожнє значення вважається незаданим
// (так само, як раніше `process.env.LEMONSEES_X || ...`), тож порожній GLINKO_X не затирає LEMONSEES_X.
export const ENV_PREFIX = "GLINKO_";
export const LEGACY_ENV_PREFIX = "LEMONSEES_";

/** envVar("TOKEN") -> значення GLINKO_TOKEN, інакше LEMONSEES_TOKEN, інакше undefined. */
export function envVar(name, env = process.env) {
  for (const p of [ENV_PREFIX, LEGACY_ENV_PREFIX]) {
    const v = env[p + name];
    if (typeof v === "string" && v !== "") return v;
  }
  return undefined;
}

/** Задати змінну для дочірнього процесу/поточного: пишемо під новим іменем і прибираємо старе, щоб не було розбіжності. */
export function setEnvVar(name, value, env = process.env) {
  env[ENV_PREFIX + name] = value;
  delete env[LEGACY_ENV_PREFIX + name];
}
