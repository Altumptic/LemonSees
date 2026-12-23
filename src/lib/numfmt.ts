// Числа з одиницями мовою інтерфейсу (інваріант 8): «1,2 млн» / «1.2M» / «1,2 Mio.» без вбудованих українських слів.
import { settingsStore } from "@/lib/settings";

const cache = new Map<string, Intl.NumberFormat>();
const nf = (lang: string, compact: boolean, digits = 0) => {
  const k = `${lang}:${compact}:${digits}`;
  let f = cache.get(k);
  if (!f) {
    const opts: Intl.NumberFormatOptions = compact ? { notation: "compact", maximumFractionDigits: 1 } : { maximumFractionDigits: digits };
    try {
      f = new Intl.NumberFormat(lang, opts);
    } catch {
      f = new Intl.NumberFormat("uk-UA", opts);
    }
    cache.set(k, f);
  }
  return f;
};

/** Повне число з роздільниками мови інтерфейсу: «8 824» (uk, fr, pl), «8,824» (en), «8.824» (de). */
export function fullNumber(n: number, digits = 0, lang: string = settingsStore.value.lang): string {
  return nf(lang, false, digits).format(n);
}

/** Компактне число у мові інтерфейсу: від `from` — з одиницею (тис./млн чи K/M), нижче — повне. */
export function compactNumber(n: number, from = 10_000, lang: string = settingsStore.value.lang): string {
  return nf(lang, Math.abs(n) >= from).format(n);
}
