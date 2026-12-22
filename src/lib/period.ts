// Період і режим «Наживо» верхньої панелі — спільні для всіх екранів.
//
//   const { id, ms, label, prevLabel } = usePeriod();   // id: "15m" | "1h" | "24h" | "7d"
//   const live = useLive();                              // false → автооновлення на паузі
//   useLivePoll(load, 30_000, [host]);                   // опитування, яке мовчить, коли «Наживо» вимкнено
//
// Період зберігається в налаштуваннях (settings.period). Екран сам вирішує, як відфільтрувати дані за `ms`
// (двигун віддає події з часовими мітками); `since(ms)` і `window` дають межі поточного та попереднього вікна для порівнянь.
import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { useSettings, type PeriodId } from "@/lib/settings";

export type { PeriodId };

export type PeriodDef = {
  id: PeriodId;
  ms: number;
  /** Підпис на кнопці: «15 хв», «1 год», «24 год», «7 днів». */
  short: string;
  /** Фраза для підзаголовка: «Останні 24 години». */
  long: string;
  /** Фраза порівняння: «проти попередніх 24 годин». */
  prev: string;
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Рядки — ключі i18n (українська). Додано EN, PL, DE, FR у src/lib/i18n.ts.
export const PERIODS: readonly PeriodDef[] = [
  { id: "15m", ms: 15 * MIN, short: "15 хв", long: "Останні 15 хвилин", prev: "проти попередніх 15 хвилин" },
  { id: "1h", ms: HOUR, short: "1 год", long: "Остання година", prev: "проти попередньої години" },
  { id: "24h", ms: DAY, short: "24 год", long: "Останні 24 години", prev: "проти попередніх 24 годин" },
  { id: "7d", ms: 7 * DAY, short: "7 днів", long: "Останні 7 днів", prev: "проти попередніх 7 днів" },
];

function periodDef(id: string | undefined): PeriodDef {
  return PERIODS.find((p) => p.id === id) ?? PERIODS[2];
}

/** Межі вікон у мс від епохи: поточне [from, to] і попереднє [prevFrom, from] такої самої довжини. */
function periodWindow(ms: number, now = Date.now()) {
  return { from: now - ms, to: now, prevFrom: now - 2 * ms };
}

export function usePeriod() {
  const { settings, set } = useSettings();
  const { t } = useI18n();
  const p = periodDef(settings.period);
  return {
    id: p.id,
    ms: p.ms,
    label: t(p.long),
    prevLabel: t(p.prev),
    short: t(p.short),
    setPeriod: (id: PeriodId) => set({ period: id }),
  };
}

/** `true`, поки «Наживо» увімкнено. Коли вимкнено, живий стан хостів і автоопитування призупиняються. */
export function useLive(): boolean {
  return useSettings().settings.live !== false;
}

/**
 * Періодичний виклик `fn` (одразу й потім кожні `ms`), який поважає перемикач «Наживо».
 * Вимкнено — таймер не працює; при повторному вмиканні виклик відбувається одразу.
 */
export function useLivePoll(fn: () => void, ms: number, deps: readonly unknown[] = []) {
  const live = useLive();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!live) return;
    ref.current();
    const id = window.setInterval(() => ref.current(), ms);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, ms, ...deps]);
}
