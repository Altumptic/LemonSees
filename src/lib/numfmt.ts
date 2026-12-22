// Числа з одиницями мовою інтерфейсу (інваріант 8): «1,2 млн» / «1.2M» / «1,2 Mio.» без вбудованих українських слів.
import { settingsStore } from "@/lib/settings";

const cache = new Map<string, Intl.NumberFormat>();
const nf = (lang: string, compact: boolean) => {
  const k = `${lang}:${compact}`;
  let f = cache.get(k);
  if (!f) {
    try {
      f = new Intl.NumberFormat(lang, compact ? { notation: "compact", maximumFractionDigits: 1 } : { maximumFractionDigits: 0 });
    } catch {
      f = new Intl.NumberFormat("uk-UA", compact ? { notation: "compact", maximumFractionDigits: 1 } : { maximumFractionDigits: 0 });
    }
    cache.set(k, f);
  }
  return f;
};

/** Компактне число у мові інтерфейсу: від `from` — з одиницею (тис./млн чи K/M), нижче — повне. */
export function compactNumber(n: number, from = 10_000, lang: string = settingsStore.value.lang): string {
  return nf(lang, Math.abs(n) >= from).format(n);
}
