// Мова першого запуску: перша з мов браузера, яку Glinko має; інакше англійська. Далі діє вибір користувача в налаштуваннях.
export type Lang = "uk" | "en" | "ru" | "pl" | "de" | "fr" | "zh";

const LANGS: readonly Lang[] = ["uk", "en", "ru", "pl", "de", "fr", "zh"];

export function detectLang(preferred: readonly string[]): Lang {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    const lang = LANGS.find((l) => l === base);
    if (lang) return lang;
  }
  return "en";
}
