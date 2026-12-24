import { useSyncExternalStore } from "react";
import { toTheme, type ThemeId } from "./themes";

export type { ThemeId };
import { detectLang, type Lang } from "./lang";

export type { Lang };

export type PeriodId = "15m" | "1h" | "24h" | "7d";

export type AppSettings = {
  lang: Lang;
  theme: ThemeId;
  scale: number; // 80..150 масштаб UI; 100 = 13.5px Inter (базовий розмір дизайну)
  eco: boolean; // економний режим: без розмиття й тіней, щільніші картки, непрозорі меню
  sidebar: boolean; // розгорнутий сайдбар
  reduceMotion: boolean;
  confirmDestructive: boolean;
  geoip: boolean; // гео-IP збагачення атакуючих (зовнішній запит)
  demo: boolean; // демо-режим: локальні правдоподібні дані замість двигуна
  hostId: string | null; // глобально вибраний хост (верхня панель)
  clock24: boolean; // 24-годинний формат часу
  refreshSec: number; // автооновлення сторінок зі сканами (0 — вручну)
  notify: boolean; // сповіщення в застосунку про нові інциденти
  privacyMode: boolean; // приховує IP, імена хостів і користувачів на екрані (для скриншотів; лише відображення)
  hiddenWidgets?: string[]; // приховані віджети огляду
  period: PeriodId; // період, який показують екрани (верхня панель)
  live: boolean; // «Наживо»: false ставить автооновлення на паузу
  environment: string; // назва середовища (мітка аналітика; фільтра за ним немає, поки двигун не підтримує теги)
  environments: string[]; // збережені назви середовищ
  profileName: string; // імʼя для аватара (необовʼязково, лише локально)
  v?: number; // версія схеми налаштувань
};

const VERSION = 6;

const KEY = "shok.settings";

export const DEFAULTS: AppSettings = {
  lang: detectLang(navigator.languages),
  theme: "glass",
  scale: 100,
  eco: false,
  sidebar: true,
  reduceMotion: false,
  confirmDestructive: true,
  geoip: false, // opt-in (PSB P2): зовнішній запит лише за згодою
  demo: false,
  hostId: null,
  clock24: true,
  refreshSec: 0,
  notify: true,
  privacyMode: false,
  period: "24h",
  live: true,
  environment: "Продакшн",
  environments: ["Продакшн", "Стейджинг", "Розробка"],
  profileName: "",
  v: VERSION,
};

type Listener = () => void;

class SettingsStore {
  value: AppSettings;
  private listeners = new Set<Listener>();

  constructor() {
    let v = DEFAULTS;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<AppSettings>;
      // Міграція на v3: кремова тема + комфортний масштаб за замовчуванням
      if ((saved.v ?? 0) < 3) {
        delete saved.theme;
        delete saved.scale;
      }
      // v4: гео-IP стає opt-in — вимикаємо, користувач увімкне свідомо
      if ((saved.v ?? 0) < 4) saved.geoip = false;
      // v5: новий дизайн — базовий розмір 13.5px при 100%, тож комфортний масштаб скидається один раз
      if ((saved.v ?? 0) < 5) delete saved.scale;
      // v6: три теми замість двох — темна стає Glass, світла Editorial; «фонове сяйво» замінив економний режим
      if (saved.theme !== undefined) saved.theme = toTheme(saved.theme);
      delete (saved as { effects?: boolean }).effects;
      v = { ...DEFAULTS, ...saved, v: VERSION };
    } catch {
      /* ignore */
    }
    this.value = v;
    this.apply();
  }

  set(patch: Partial<AppSettings>) {
    this.value = { ...this.value, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* ignore */
    }
    this.apply();
    for (const l of this.listeners) l();
  }

  reset() {
    this.set({ ...DEFAULTS });
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  apply() {
    const root = document.documentElement;
    const v = this.value;
    root.lang = v.lang; // WCAG 3.1.1: екранний читач бере вимову звідси
    root.dataset.theme = toTheme(v.theme); // toTheme: резервна копія може принести старе значення
    root.dataset.eco = v.eco ? "on" : "off";
    root.dataset.motion = v.reduceMotion ? "reduced" : "full";
    root.dataset.privacy = v.privacyMode ? "on" : "off";

    // Чистимо будь-які старі inline-акценти
    root.style.removeProperty("--primary");
    root.style.removeProperty("--accent");
    root.style.removeProperty("--ring");

    const zoom = Math.max(80, Math.min(150, v.scale)) / 100;
    root.style.setProperty("--zoom", String(zoom));
    document.body.style.zoom = String(zoom);
  }
}

export const settingsStore = new SettingsStore();

const subscribe = (fn: Listener) => settingsStore.subscribe(fn);
const snapshot = () => settingsStore.value;
const setSettings = (p: Partial<AppSettings>) => settingsStore.set(p);
const resetSettings = () => settingsStore.reset();

export function useSettings() {
  const settings = useSyncExternalStore(subscribe, snapshot);
  return { settings, set: setSettings, reset: resetSettings };
}

export const isElectron = navigator.userAgent.includes("Electron");
