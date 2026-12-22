// Спільний стан оболонки: середовище, швидкість подій, відкриті інциденти.
//
//   const env = useEnvironment();            // { name, names, setName, addName, removeName, filtered, hosts }
//   const hosts = env.hosts;                 // хости з урахуванням середовища (див. нижче)
//   publishEventRate(perMinute | null);      // екран, який рахує події за хвилину з реальних даних, повідомляє оболонку
//   const rate = useEventRate();             // number | null (null = невідомо, нічого не показуємо)
//   const inc = useOpenIncidents();          // { open, all, down, loaded } — спільний знімок; опитує лише useShellPoller() в App
//   const rules = useRuleCount();            // number | null
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { api, useAppState } from "@/lib/api";
import { compactNumber } from "@/lib/numfmt";
import { useLivePoll } from "@/lib/period";
import { useSettings } from "@/lib/settings";
import { go } from "@/nav";
import type { HostState, Incident, MonitorEvent } from "@/lib/types";

/* ---------------- Середовище ----------------
   Середовище — це мітка, яку аналітик називає й обирає сам (settings.environment / settings.environments).
   Двигун не має поняття «середовище», але хост може мати теги (HostState.tags). Тому:
   - якщо ХОЧА Б ОДИН хост має тег, що збігається з назвою обраного середовища (без урахування регістру),
     `env.filtered === true` і `env.hosts` містить лише такі хости;
   - інакше це просто збережена мітка (`filtered === false`, `env.hosts` — усі хости). Нічого не вигадуємо. */
export function useEnvironment() {
  const { settings, set } = useSettings();
  const { hosts } = useAppState();
  const name = settings.environment || "Продакшн";
  const names = settings.environments?.length ? settings.environments : [name];
  return useMemo(() => {
    const key = name.trim().toLowerCase();
    const tagged = hosts.filter((h) => (h.tags ?? []).some((t) => t.trim().toLowerCase() === key));
    const filtered = tagged.length > 0;
    const scoped: HostState[] = filtered ? tagged : hosts;
    return {
      name,
      names: names.includes(name) ? names : [name, ...names],
      filtered,
      hosts: scoped,
      setName: (n: string) => set({ environment: n }),
      addName: (n: string) => {
        const v = n.trim().slice(0, 32);
        if (!v) return;
        set({ environment: v, environments: names.includes(v) ? names : [...names, v] });
      },
      removeName: (n: string) => {
        const rest = names.filter((x) => x !== n);
        if (!rest.length) return;
        set({ environments: rest, environment: n === name ? rest[0] : name });
      },
    };
  }, [hosts, name, names, set]);
}

/* ---------------- Швидкість подій ---------------- */

let rate: number | null = null;
const rateListeners = new Set<() => void>();

/** Екран, який справді порахував події за хвилину, викликає це. `null` — невідомо. Нічого не вигадується. */
export function publishEventRate(perMinute: number | null) {
  const v = perMinute != null && Number.isFinite(perMinute) && perMinute >= 0 ? perMinute : null;
  if (v === rate) return;
  rate = v;
  for (const l of rateListeners) l();
}

export function useEventRate(): number | null {
  return useSyncExternalStore(
    (fn) => {
      rateListeners.add(fn);
      return () => rateListeners.delete(fn);
    },
    () => rate,
  );
}

/** «2,1 тис.» / «2.1K» / «840» — для підписів швидкості, мовою інтерфейсу. */
export function fmtRate(perMinute: number): string {
  return compactNumber(perMinute, 1000);
}

/* ---------------- Відкриті інциденти й даунтайм (один опит на всю оболонку) ----------------
   App викликає useShellPoller() РІВНО ОДИН раз; решта (сайдбар, дзвіночок, екрани) лише читають через useOpenIncidents(). */
type IncState = { open: Incident[]; all: Incident[]; down: MonitorEvent[]; loaded: boolean };
let incState: IncState = { open: [], all: [], down: [], loaded: false };
const incListeners = new Set<() => void>();
let seen: Set<string> | null = null;

function setInc(patch: Partial<IncState>) {
  const all = patch.all ?? incState.all;
  incState = {
    all,
    // «відкритий» = будь-який, крім закритого (разом зі «Стримано»): те саме означення, що на екрані «Інциденти»
    open: all.filter((i) => i.status !== "closed"),
    down: patch.down ?? incState.down,
    // «завантажено» лише коли справді прийшов список інцидентів; відповідь монітора не робить порожній список відомим нулем
    loaded: patch.all !== undefined ? true : incState.loaded,
  };
  for (const l of incListeners) l();
}

/** Спільний знімок: відкриті інциденти (усі, крім закритих), недавній даунтайм. */
export function useOpenIncidents(): IncState {
  return useSyncExternalStore(
    (fn) => {
      incListeners.add(fn);
      return () => incListeners.delete(fn);
    },
    () => incState,
  );
}

/** Опитує двигун раз на 30 с, поки «Наживо» увімкнено; показує системне сповіщення про нові критичні/високі інциденти. */
export function useShellPoller() {
  const { connected, demo } = useAppState();
  const { settings } = useSettings();
  const notify = settings.notify;
  const nref = useRef(notify);
  nref.current = notify;
  useRuleCountLoader();
  useEffect(() => {
    seen = null; // перше завантаження після зміни режиму лише запамʼятовує
  }, [connected, demo]);
  useLivePoll(
    () => {
      api
        .listIncidents()
        .then((list) => {
          if (seen && nref.current && typeof Notification !== "undefined" && Notification.permission === "granted") {
            for (const i of list) {
              if (!seen.has(i.id) && i.status === "open" && (i.severity === "critical" || i.severity === "high")) {
                const n = new Notification(`Glinko · ${i.severity.toUpperCase()}`, { body: i.title, icon: "/logo.svg", tag: i.id });
                n.onclick = () => {
                  window.focus();
                  go("soar/incidents");
                };
              }
            }
          }
          seen = new Set(list.map((i) => i.id));
          setInc({ all: list });
        })
        .catch(() => {});
      api.monitorEvents().then((r) => setInc({ down: r.events.filter((e) => !e.ok).slice(0, 5) })).catch(() => {});
    },
    30_000,
    [connected, demo],
  );
}

/* ---------------- Кількість правил виявлення ---------------- */

let ruleCount: number | null = null;
const ruleListeners = new Set<() => void>();
const setRuleCount = (v: number | null) => {
  if (v === ruleCount) return;
  ruleCount = v;
  for (const l of ruleListeners) l();
};

/** Кількість правил (null — невідомо) — лише читає спільне значення; завантажує його один раз useShellPoller() (рядки меню запитів не роблять). */
export function useRuleCount(): number | null {
  return useSyncExternalStore(
    (fn) => {
      ruleListeners.add(fn);
      return () => ruleListeners.delete(fn);
    },
    () => ruleCount,
  );
}

/** Один запит правил на всю оболонку: при старті й при зміні режиму двигуна/демо. */
function useRuleCountLoader() {
  const { connected, demo } = useAppState();
  useEffect(() => {
    let dead = false;
    api
      .rules()
      .then((r) => !dead && setRuleCount(r.rules.length))
      .catch(() => !dead && setRuleCount(null));
    return () => {
      dead = true;
    };
  }, [connected, demo]);
}

/** Індекс форми множини для uk/pl: 0 — «1 сервер», 1 — «2 сервери», 2 — «5 серверів». */
export function pluralIdx(n: number): 0 | 1 | 2 {
  const a = Math.abs(Math.trunc(n));
  const m10 = a % 10;
  const m100 = a % 100;
  if (m10 === 1 && m100 !== 11) return 0;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
  return 2;
}

/** «2,1 тис.» / «840» — коротко для лічильника в меню. */
export function fmtRateShort(perMinute: number): string {
  return compactNumber(perMinute, 1000);
}
