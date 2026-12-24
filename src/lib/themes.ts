// Три теми інтерфейсу. Кольори й розміри живуть у src/styles.css (data-theme); тут лише список і міграція старих значень.
export const THEME_IDS = ["glass", "calm", "editorial"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const THEME_LABEL: Record<ThemeId, string> = {
  glass: "Glass",
  calm: "Calm",
  editorial: "Editorial",
};

/** Старі значення ("light"/"dark" з налаштувань і резервних копій) та сміття → чинна тема. */
export function toTheme(v: unknown): ThemeId {
  if ((THEME_IDS as readonly unknown[]).includes(v)) return v as ThemeId;
  return v === "light" ? "editorial" : "glass";
}

export const nextTheme = (v: ThemeId): ThemeId => THEME_IDS[(THEME_IDS.indexOf(v) + 1) % THEME_IDS.length];
