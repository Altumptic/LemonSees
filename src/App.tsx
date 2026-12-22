import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { PanelLeftClose, PanelLeftOpen, X, Sun, Moon, FlaskConical, Plus, Keyboard, KeyRound, Search, Crosshair, ScrollText } from "lucide-react";
import { api, setHostSelection, store, useAppState } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { useShellPoller } from "@/lib/shell";
import { Modal, PageSkeleton, PrimaryButton } from "@/components/ui";
import CommandPalette, { type PaletteItem } from "@/components/CommandPalette";
import Topbar from "@/components/Topbar";
import Sidebar from "@/components/Sidebar";
import { SectionNavProvider } from "@/components/SectionNav";
import { BrandMark } from "@/components/Brand";
import PrivacyMask from "@/components/PrivacyMask";
import { SECTIONS, go, parseHash, type Loader, type PageProps } from "@/nav";

const LAZY = new Map<Loader, LazyExoticComponent<ComponentType<PageProps>>>();
function pageOf(load: Loader) {
  let C = LAZY.get(load);
  if (!C) {
    C = lazy(load);
    LAZY.set(load, C);
  }
  return C;
}

function usePath(): [string, string] {
  const [path, set] = useState<[string, string]>(parseHash);
  useEffect(() => {
    const on = () => set(parseHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return path;
}

// «g» + літера — перехід як у Gmail/GitHub
const GOTO: Record<string, string> = {
  o: "siem/overview",
  a: "siem/analytics",
  e: "siem/events",
  h: "infra/hosts",
  i: "soar/incidents",
  m: "cti/mitre",
  t: "cti/threats",
  v: "edr/vulns",
  c: "grc/compliance",
  u: "uptime/monitors",
  s: "system/settings",
};

const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
};

export default function App() {
  const [secId, tabId] = usePath();
  const { hosts, authed, demo } = useAppState();
  useShellPoller(); // один спільний опит інцидентів/даунтайму для сайдбару й дзвіночка
  const { settings, set } = useSettings();
  const { t } = useI18n();
  const [mobileNav, setMobileNav] = useState(false);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);

  const section = SECTIONS.find((s) => s.id === secId) ?? SECTIONS[0];
  const tab = section.tabs.find((x) => x.id === tabId) ?? section.tabs[0];
  const Active = pageOf(tab.load);
  const expanded = settings.sidebar;
  const toggleTheme = () => set({ theme: settings.theme === "dark" ? "light" : "dark" });

  useEffect(() => {
    if (settings.demo) return;
    api.info().then((i) => setAuthEnabled(i.auth)).catch(() => {});
  }, [settings.demo, authed]);

  // Інциденти й сповіщення пише двигун. Поки їхньої мови не задано, вона така, як в інтерфейсі; далі її змінює лише вибір у налаштуваннях
  useEffect(() => {
    if (settings.demo || !authed) return;
    api
      .getSoc()
      .then((soc) => (soc.lang ? null : api.setSoc({ ...soc, lang: settings.lang === "uk" ? "uk" : "en" })))
      .catch(() => {});
  }, [settings.demo, authed, settings.lang]);

  // Гарячі клавіші
  useEffect(() => {
    let gPending = 0;
    const on = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      } else if (mod && k === "b") {
        e.preventDefault();
        set({ sidebar: !expanded });
      } else if (!mod && !e.altKey && !typing(e)) {
        if (e.key === "?") setShortcuts(true);
        else if (e.key === "/") {
          e.preventDefault();
          setPalette(true);
        } else if (k === "g") gPending = Date.now();
        else if (gPending && Date.now() - gPending < 1200 && GOTO[k]) {
          go(GOTO[k]);
          gPending = 0;
        }
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [expanded, set]);

  useEffect(() => setMobileNav(false), [secId, tabId]);

  // Мобільне меню — модальне вікно: фокус іде всередину, Tab не виходить за його межі, Esc закриває, фокус повертається на «гамбургер»
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mobileNav) return;
    const back = document.activeElement as HTMLElement | null;
    const items = () => [...(drawer.current?.querySelectorAll<HTMLElement>("button, [href], input, select, [tabindex]:not([tabindex='-1'])") ?? [])].filter((el) => !el.hasAttribute("disabled"));
    items()[0]?.focus();
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setMobileNav(false);
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (!drawer.current?.contains(document.activeElement)) (e.preventDefault(), first.focus());
      else if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    };
    document.addEventListener("keydown", on);
    return () => {
      document.removeEventListener("keydown", on);
      back?.focus();
    };
  }, [mobileNav]);

  // Після старту тихо догружаємо решту сторінок — переходи стають миттєвими
  useEffect(() => {
    const ric = (window as { requestIdleCallback?: typeof window.requestIdleCallback }).requestIdleCallback;
    const warm = () => SECTIONS.forEach((s) => s.tabs.forEach((x) => x.load().catch(() => {})));
    if (ric) {
      const id = ric(warm, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(id);
  }, []);

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];
    for (const s of SECTIONS)
      for (const x of s.tabs)
        items.push({
          id: `${s.id}/${x.id}`,
          label: t(x.label),
          hint: t(s.label),
          icon: x.icon,
          keywords: `${s.id} ${x.id} ${x.label} ${s.label}`,
          run: () => go(`${s.id}/${x.id}`),
        });
    const action = (id: string, label: string, icon: PaletteItem["icon"], keywords: string, run: () => void) =>
      items.push({ id: `action/${id}`, label, hint: t("Дія"), icon, keywords, run });
    action("new-host", t("Додати хост"), Plus, "add host new ssh", () => go("infra/hosts?new"));
    action("new-incident", t("Новий інцидент"), Plus, "new incident create", () => go("soar/incidents?new"));
    action("new-monitor", t("Додати монітор"), Plus, "new monitor uptime", () => go("uptime/monitors?new"));
    action("theme", settings.theme === "dark" ? t("Світла тема") : t("Темна тема"), settings.theme === "dark" ? Sun : Moon, "theme тема dark light", toggleTheme);
    action("sidebar", expanded ? t("Згорнути меню") : t("Розгорнути меню"), expanded ? PanelLeftClose : PanelLeftOpen, "sidebar menu", () => set({ sidebar: !expanded }));
    action("demo", settings.demo ? t("Вимкнути демо-режим") : t("Увімкнути демо-режим"), FlaskConical, "demo sample data", () => set({ demo: !settings.demo }));
    action("shortcuts", t("Гарячі клавіші"), Keyboard, "keyboard shortcuts hotkeys", () => setShortcuts(true));
    for (const h of hosts)
      items.push({ id: `host/${h.id}`, label: h.name, hint: `${t("Хост")} · ${h.host}`, keywords: `host ${h.host}`, run: () => (set({ hostId: h.id }), go("edr/endpoints")) });
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, settings.theme, settings.demo, expanded, hosts.length]);

  // Пошук із префіксами: ip:185.220.*  host:web-prod  user:root
  const queryItems = (q: string): PaletteItem[] | null => {
    const m = /^\s*(ip|host|user):\s*(.*)$/i.exec(q);
    if (!m) return null;
    const kind = m[1].toLowerCase();
    const v = m[2].trim();
    const note = (label: string): PaletteItem[] => [{ id: "q/note", label, icon: Search, run: () => {} }];
    if (!v) return note(t("Введіть значення після двокрапки, наприклад ip:185.220.101.4"));
    const enc = encodeURIComponent(v);
    if (kind === "ip") {
      const out: PaletteItem[] = [];
      if (!v.includes("*")) out.push({ id: "q/ip-intel", label: `${t("Розвідка IP")}: ${v}`, hint: t("Атаки й загрози"), icon: Crosshair, run: () => go(`cti/investigate?ip=${enc}`) });
      out.push({ id: "q/ip-events", label: `${t("Шукати в журналі подій")}: ip ${v}`, icon: ScrollText, run: () => go(`siem/events?ip=${enc}`) });
      return out;
    }
    if (kind === "host") {
      const needle = v.replace(/\*/g, "").toLowerCase();
      const found = hosts.filter((h) => h.name.toLowerCase().includes(needle) || h.host.toLowerCase().includes(needle));
      if (!found.length) return note(t("Серверів не знайдено"));
      return found.map((h) => ({ id: `q/host/${h.id}`, label: h.name, hint: h.host, keywords: "", run: () => (setHostSelection(h.id), go("edr/endpoints")) }));
    }
    return [{ id: "q/user", label: `${t("Шукати в журналі подій")}: user ${v}`, icon: ScrollText, run: () => go(`siem/events?user=${enc}`) }];
  };

  if (!authed && !demo) return <Login />;

  return (
    <div className="app-bg relative min-h-app">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-[var(--r-btn)] focus:bg-[var(--surface)] focus:px-3 focus:py-2">
        {t("Перейти до вмісту")}
      </a>
      <div className="relative z-10 flex min-h-app">
        <aside
          className={`sticky top-0 hidden h-app shrink-0 flex-col border-r border-[var(--hairline)] bg-[var(--ink)] transition-[width] duration-200 lg:flex ${
            expanded ? "w-[232px]" : "w-[76px]"
          }`}
        >
          <Sidebar compact={!expanded} secId={section.id} tabId={tab.id} onToggle={() => set({ sidebar: !expanded })} />
        </aside>

        {mobileNav && (
          <div className="fixed inset-0 z-40 lg:hidden" style={{ background: "var(--scrim)" }} onClick={() => setMobileNav(false)}>
            <aside
              ref={drawer}
              role="dialog"
              aria-modal="true"
              aria-label={t("Головне меню")}
              className="fade-in flex h-full w-[268px] max-w-[86vw] flex-col border-r border-[var(--hairline)] bg-[var(--ink)]"
              onClick={(e) => e.stopPropagation()}
            >
              <button onClick={() => setMobileNav(false)} aria-label={t("Закрити меню")} className="absolute right-2 top-2.5 z-10 grid h-10 w-10 place-items-center rounded-[var(--r-btn)] text-muted-foreground hover:bg-[var(--hover)]">
                <X className="h-5 w-5" aria-hidden />
              </button>
              <Sidebar compact={false} secId={section.id} tabId={tab.id} onNavigate={() => setMobileNav(false)} />
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onMenu={() => setMobileNav(true)} onSearch={() => setPalette(true)} onShortcuts={() => setShortcuts(true)} authEnabled={authEnabled} />

          <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8">
            <div key={`${section.id}/${tab.id}`} className="fade-in mx-auto w-full max-w-[1680px]">
              <SectionNavProvider secId={section.id} tabId={tab.id}>
                <PageGuard>
                  <Suspense fallback={<PageSkeleton />}>
                    <Active go={go} />
                  </Suspense>
                </PageGuard>
              </SectionNavProvider>
            </div>
          </main>
        </div>
      </div>

      <PrivacyMask />
      {palette && <CommandPalette items={paletteItems} queryItems={queryItems} onClose={() => setPalette(false)} />}
      {shortcuts && <ShortcutsModal onClose={() => setShortcuts(false)} />}
    </div>
  );
}

/* ---------------- Частини оболонки ---------------- */

/** Збій однієї сторінки не гасить усю програму: меню лишається, а помилку видно. Перехід на іншу сторінку починає з чистого стану. */
class PageGuard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? <PageFailed error={this.state.error} /> : this.props.children;
  }
}

function PageFailed({ error }: { error: Error }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="rounded-[var(--r-card)] border border-[var(--hairline)] bg-[var(--surface)] p-6">
      <h1 className="serif text-[22px] font-semibold">{t("Цю сторінку не вдалося показати")}</h1>
      <p className="mt-2 text-[14px] text-muted-foreground">{t("Збір даних триває, інші сторінки працюють. Якщо помилка повторюється, повідом про неї разом із цим текстом:")}</p>
      <pre className="mt-3 overflow-x-auto rounded-[var(--r-btn)] bg-[var(--code-bg)] p-3 font-mono text-[12.5px]">{String(error)}</pre>
      <div className="mt-4">
        <PrimaryButton onClick={() => location.reload()}>{t("Перезавантажити")}</PrimaryButton>
      </div>
    </div>
  );
}

function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const rows: [string, string][] = [
    ["Ctrl K  /  /", t("Пошук і палітра команд")],
    ["Ctrl B", t("Згорнути / розгорнути меню")],
    ["?", t("Гарячі клавіші")],
    ["g o", t("Огляд")],
    ["g a", t("SOC-аналітика")],
    ["g e", t("Події")],
    ["g i", t("Інциденти")],
    ["g m", "MITRE ATT&CK"],
    ["g t", t("Загрози")],
    ["g v", t("Вразливості")],
    ["g c", t("Комплаєнс")],
    ["g h", t("Хости")],
    ["g u", t("Монітори")],
    ["g s", t("Налаштування")],
    ["Esc", t("Закрити вікно")],
  ];
  return (
    <Modal title={t("Гарячі клавіші")} onClose={onClose}>
      <ul className="divide-y divide-[var(--hairline)]">
        {rows.map(([k, d]) => (
          <li key={k} className="flex items-center justify-between gap-4 py-2.5 text-[14.5px]">
            <span>{d}</span>
            <span className="flex gap-1">
              {k.split("  ").map((part) => (
                <kbd key={part} className="rounded-md border border-[var(--hairline-strong)] bg-[var(--surface-raised)] px-2 py-0.5 text-[12.5px]">
                  {part}
                </kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function Login() {
  const { t } = useI18n();
  const { set } = useSettings();
  const [token, setToken] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      await api.login(token.trim());
      store.setAuth(true);
    } catch {
      setErr(t("Невірний токен доступу."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="app-bg grid min-h-app place-items-center px-4">
      <div className="glass relative z-10 w-full max-w-[420px] rounded-3xl p-8">
        <BrandMark className="mb-6 h-12 w-12" />
        <h1 className="serif text-[30px] font-medium leading-tight">{t("Вхід до Glinko")}</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">{t("Цей сервер захищено токеном доступу. Його задає адміністратор у GLINKO_TOKEN (LEMONSEES_TOKEN).")}</p>
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="block">
            <div className="mb-1.5 text-[13.5px] font-medium">{t("Токен доступу")}</div>
            <div className="flex items-center gap-2 rounded-xl border border-[var(--hairline-strong)] bg-[var(--surface)] px-3.5 focus-within:border-[var(--primary)]">
              <KeyRound className="h-4 w-4 text-muted-foreground" />
              <input autoFocus type="password" value={token} onChange={(e) => setToken(e.target.value)} className="h-11 w-full bg-transparent text-[15px] outline-none" />
            </div>
          </label>
          {err && <div className="text-[14px] text-[var(--danger)]">{err}</div>}
          <PrimaryButton type="submit" disabled={busy || !token.trim()}>
            {t("Увійти")}
          </PrimaryButton>
        </form>
        <button onClick={() => set({ demo: true })} className="mt-6 text-[14px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          {t("Або переглянути демо без входу")}
        </button>
        <div className="mt-8 text-[12.5px] text-muted-foreground">Glinko · by Altumptic</div>
      </div>
    </div>
  );
}
