// Верхня панель: пошук із підказкою синтаксису (ip:, host:, user:) і гарячою клавішею «/», період (15 хв … 7 днів),
// «Наживо», тривоги й аватар. Все, що раніше жило на панелі (активний хост, режим приватності, тема, масштаб, мова,
// створення, демо, гарячі клавіші, вихід), зібрано в меню аватара — жодної функції не втрачено.
import type { CSSProperties } from "react";
import {
  Bell,
  Check,
  Eye,
  EyeOff,
  FlaskConical,
  Globe,
  Info,
  Keyboard,
  Languages,
  LogOut,
  Menu,
  Minus,
  Moon,
  Plus,
  Search,
  Server,
  Settings as SettingsIcon,
  ShieldAlert,
  Siren,
  Sun,
} from "lucide-react";
import { api, store, useAppState, useHostSelection } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { usePeriod, PERIODS, type PeriodId } from "@/lib/period";
import { isElectron, useSettings, type Lang } from "@/lib/settings";
import { useEnvironment, useOpenIncidents } from "@/lib/shell";
import { fmtWhen } from "@/lib/types";
import { go } from "@/nav";
import { MenuItem, MenuLabel, MenuSep, Popover } from "@/components/Popover";
import { Segmented, SeverityTag, StatusDot, initialsOf } from "@/components/kit";

const iconBtn =
  "grid h-10 w-10 shrink-0 place-items-center rounded-[var(--r-btn)] border border-[var(--hairline)] bg-[var(--surface)] text-muted-foreground transition-colors hover:bg-[var(--surface-raised)] hover:text-foreground";

/* ---------------- Тривоги ---------------- */

function AlertsBell() {
  const { t } = useI18n();
  const { open, down } = useOpenIncidents();
  const crit = open.filter((i) => i.severity === "critical").length;
  const high = open.filter((i) => i.severity === "high").length;
  const count = open.length;
  return (
    <Popover
      align="right"
      width={380}
      label={t("Тривоги")}
      trigger={(o, toggle) => (
        <button
          onClick={toggle}
          aria-haspopup="dialog"
          aria-expanded={o}
          aria-label={`${t("Тривоги")}${count ? `: ${count} ${t("активних")}` : ""}`}
          title={t("Тривоги")}
          className={`${iconBtn} relative ${o ? "bg-[var(--surface-raised)]" : ""}`}
        >
          <Bell className="h-[18px] w-[18px]" aria-hidden />
          {count > 0 && <span aria-hidden className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full border-2 border-[var(--surface)]" style={{ background: crit ? "var(--sev-critical)" : high ? "var(--sev-high)" : "var(--warning)" }} />}
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="flex items-center justify-between px-3 pb-1 pt-2">
            <span className="text-[15px] font-semibold text-[var(--fg-display)]">{t("Тривоги")}</span>
            <span className="text-[12.5px] text-muted-foreground">
              {count} {t("активних")} · {t("критичні: {c} · високі: {h}").replace("{c}", String(crit)).replace("{h}", String(high))}
            </span>
          </div>
          {count === 0 && down.length === 0 && <div className="px-3 py-6 text-center text-[13.5px] text-muted-foreground">{t("Усе спокійно. Активних тривог немає.")}</div>}
          {open.slice(0, 6).map((i) => (
            <button key={i.id} onClick={() => (close(), go("soar/incidents"))} className="flex min-h-[48px] w-full items-start gap-3 rounded-[var(--r-btn)] px-3 py-2 text-left hover:bg-[var(--hover)]">
              <Siren className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px]">{i.title}</span>
                <span className="block text-[12px] text-muted-foreground">{fmtWhen(i.createdAt)}</span>
              </span>
              <SeverityTag level={i.severity} />
            </button>
          ))}
          {down.length > 0 && (
            <>
              <MenuSep />
              <MenuLabel>{t("Даунтайм")}</MenuLabel>
              {down.slice(0, 3).map((e, n) => (
                <button key={n} onClick={() => (close(), go("uptime/status"))} className="flex min-h-[36px] w-full items-center gap-3 rounded-[var(--r-btn)] px-3 py-1.5 text-left hover:bg-[var(--hover)]">
                  <Globe className="h-4 w-4 shrink-0 text-[var(--danger)]" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">{e.name}</span>
                  <span className="shrink-0 text-[12px] text-muted-foreground">{fmtWhen(e.at)}</span>
                </button>
              ))}
            </>
          )}
          <MenuSep />
          <MenuItem icon={ShieldAlert} onClick={() => (close(), go("soar/incidents"))}>{t("Усі інциденти")}</MenuItem>
        </>
      )}
    </Popover>
  );
}

/* ---------------- Наживо ---------------- */

/** «Наживо» справді керує оновленням: вимкнено — живий стан серверів (WebSocket) не застосовується, а опитування інцидентів
 *  і сторінок, що користуються useLivePoll, стоїть на паузі; увімкнули — застосовується останній отриманий стан. */
function LiveToggle() {
  const { t } = useI18n();
  const { settings, set } = useSettings();
  const { connected, demo } = useAppState();
  const live = settings.live !== false;
  const label = live ? t("Наживо") : t("Пауза");
  const title = !live
    ? t("Автооновлення на паузі. Натисніть, щоб відновити.")
    : connected || demo
      ? t("Дані оновлюються автоматично. Натисніть, щоб поставити на паузу.")
      : t("Немає зв'язку з двигуном");
  return (
    <button
      onClick={() => set({ live: !live })}
      aria-pressed={live}
      title={title}
      className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--r-btn)] border px-3.5 text-[13.5px] font-medium transition-colors"
      style={
        live && (connected || demo)
          ? { background: "var(--live-bg)", borderColor: "var(--live-border)", color: "var(--success)" }
          : { background: "var(--surface)", borderColor: "var(--hairline-strong)", color: "var(--muted-foreground)" }
      }
    >
      <StatusDot tone={live ? (connected || demo ? "ok" : "bad") : "idle"} pulse={live && (connected || demo)} />
      {label}
    </button>
  );
}

/* ---------------- Меню аватара ---------------- */

const LANGS: [Lang, string][] = [
  ["uk", "Українська"],
  ["en", "English"],
  ["ru", "Русский"],
  ["pl", "Polski"],
  ["de", "Deutsch"],
  ["fr", "Français"],
  ["zh", "中文"],
];

function AvatarMenu({ onShortcuts, authEnabled }: { onShortcuts: () => void; authEnabled: boolean }) {
  const { t } = useI18n();
  const { settings, set } = useSettings();
  const { hosts } = useAppState();
  const [sel, setSel] = useHostSelection();
  const env = useEnvironment();
  const dark = settings.theme === "dark";
  const initials = initialsOf(settings.profileName) || "А";
  const active = hosts.find((h) => h.id === sel);
  return (
    <Popover
      align="right"
      width={312}
      label={t("Меню користувача")}
      trigger={(o, toggle) => (
        <button
          onClick={toggle}
          aria-haspopup="dialog"
          aria-expanded={o}
          aria-label={t("Меню користувача")}
          title={t("Меню користувача")}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--cta)] text-[14px] font-semibold text-[var(--cta-foreground)] transition-colors hover:bg-[var(--cta-hover)]"
        >
          {initials}
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-3 pb-2 pt-2">
            <label className="block text-[12px] font-medium text-muted-foreground" htmlFor="profile-name">
              {t("Імʼя для аватара")}
            </label>
            <input
              id="profile-name"
              value={settings.profileName}
              maxLength={40}
              onChange={(e) => set({ profileName: e.target.value })}
              placeholder={t("Необовʼязково, зберігається лише тут")}
              className="mt-1 h-9 w-full rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] px-2.5 text-[13.5px] outline-none focus:border-[var(--primary)]"
            />
          </div>

          <MenuSep />
          <MenuLabel>{t("Активний хост для сторінок зі скануванням")}</MenuLabel>
          {hosts.length === 0 && <div className="px-3 py-1.5 text-[13px] text-muted-foreground">{t("Ще немає підключених хостів.")}</div>}
          <div className="max-h-[168px] overflow-y-auto">
            {hosts.map((h) => (
              <button
                key={h.id}
                onClick={() => (setSel(h.id), close())}
                aria-pressed={active?.id === h.id}
                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-[var(--r-btn)] px-3 py-1 text-left hover:bg-[var(--hover)]"
              >
                <StatusDot tone={h.status === "online" ? "ok" : h.status === "connecting" ? "warn" : "bad"} label={h.status} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{h.name}</span>
                  <span className="block truncate font-mono text-[12px] text-muted-foreground">{h.host}</span>
                </span>
                {typeof h.metrics?.cpu === "number" && <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">CPU {Math.round(h.metrics.cpu)}%</span>}
                {active?.id === h.id && <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden />}
              </button>
            ))}
          </div>
          <MenuItem icon={Server} onClick={() => (close(), go("infra/hosts"))}>{t("Керувати хостами")}</MenuItem>

          <MenuSep />
          <MenuLabel>{t("Створити")}</MenuLabel>
          <MenuItem icon={Plus} onClick={() => (close(), go("infra/hosts?new"))}>{t("Хост (SSH)")}</MenuItem>
          <MenuItem icon={Siren} onClick={() => (close(), go("soar/incidents?new"))}>{t("Інцидент")}</MenuItem>
          <MenuItem icon={Globe} onClick={() => (close(), go("uptime/monitors?new"))}>{t("Монітор сайту")}</MenuItem>
          <MenuLabel>{t("Запустити")}</MenuLabel>
          <MenuItem icon={ShieldAlert} onClick={() => (close(), go("edr/vulns"))}>{t("Сканування вразливостей")}</MenuItem>
          <MenuItem icon={Check} onClick={() => (close(), go("grc/compliance"))}>{t("Перевірку комплаєнсу")}</MenuItem>

          <MenuSep />
          <MenuLabel>{t("Вигляд")}</MenuLabel>
          <MenuItem icon={dark ? Sun : Moon} onClick={() => set({ theme: dark ? "light" : "dark" })}>{dark ? t("Світла тема") : t("Темна тема")}</MenuItem>
          <MenuItem icon={settings.privacyMode ? EyeOff : Eye} active={settings.privacyMode} aria-pressed={settings.privacyMode} aria-label={t("Режим приватності")} onClick={() => set({ privacyMode: !settings.privacyMode })}>
            {t("Режим приватності")}
          </MenuItem>
          <div className="flex min-h-[40px] items-center gap-2 px-3">
            <span className="min-w-0 flex-1 text-[13.5px]">{t("Масштаб інтерфейсу")}</span>
            <button
              onClick={() => set({ scale: Math.max(80, settings.scale - 5) })}
              aria-label={t("Зменшити масштаб")}
              className="grid h-9 w-9 place-items-center rounded-[var(--r-btn)] border border-[var(--control-border)] hover:bg-[var(--hover)]"
            >
              <Minus className="h-4 w-4" aria-hidden />
            </button>
            <span className="w-11 text-center text-[13px] tabular-nums" aria-live="polite">{settings.scale}%</span>
            <button
              onClick={() => set({ scale: Math.min(150, settings.scale + 5) })}
              aria-label={t("Збільшити масштаб")}
              className="grid h-9 w-9 place-items-center rounded-[var(--r-btn)] border border-[var(--control-border)] hover:bg-[var(--hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <MenuItem icon={FlaskConical} active={settings.demo} onClick={() => set({ demo: !settings.demo })}>{t("Демо-режим")}</MenuItem>

          <MenuSep />
          <MenuLabel>
            <span className="inline-flex items-center gap-1.5"><Languages className="h-3.5 w-3.5" aria-hidden /> {t("Мова")}</span>
          </MenuLabel>
          <div className="grid grid-cols-2 gap-x-1">
            {LANGS.map(([code, label]) => (
              <MenuItem key={code} active={settings.lang === code} onClick={() => set({ lang: code })}>
                {label}
              </MenuItem>
            ))}
          </div>

          <MenuSep />
          <MenuItem icon={SettingsIcon} onClick={() => (close(), go("system/settings"))}>{t("Налаштування")}</MenuItem>
          <MenuItem icon={Keyboard} hint="?" onClick={() => (close(), onShortcuts())}>{t("Гарячі клавіші")}</MenuItem>
          <MenuItem icon={Info} onClick={() => (close(), go("system/settings?about"))}>{t("Про Glinko")}</MenuItem>
          {authEnabled && (
            <MenuItem icon={LogOut} onClick={() => api.logout().finally(() => store.setAuth(false))}>
              {t("Вийти")}
            </MenuItem>
          )}
          <div className="px-3 pb-1.5 pt-1 text-[12px] text-muted-foreground">
            {t("Середовище")}: {t(env.name)}
          </div>
        </>
      )}
    </Popover>
  );
}

/* ---------------- Сама панель ---------------- */

export default function Topbar({ onMenu, onSearch, onShortcuts, authEnabled }: { onMenu: () => void; onSearch: () => void; onShortcuts: () => void; authEnabled: boolean }) {
  const { t } = useI18n();
  const { settings, set } = useSettings();
  const { demo } = useAppState();
  const period = usePeriod();
  const periods = PERIODS.map((p) => ({ id: p.id, label: p.short }));
  return (
    <header
      className={`sticky top-0 z-30 flex h-[60px] items-center gap-2.5 border-b border-[var(--hairline)] px-3 sm:px-5 lg:px-7 ${isElectron ? "drag-region" : ""}`}
      style={{ background: "var(--topbar-bg)", paddingRight: isElectron ? 150 : undefined } as CSSProperties}
    >
      <button onClick={onMenu} aria-label={t("Відкрити меню")} className={`${iconBtn} no-drag lg:hidden`}>
        <Menu className="h-5 w-5" aria-hidden />
      </button>

      <button
        onClick={onSearch}
        aria-label={t("Пошук")}
        aria-keyshortcuts="/"
        className="no-drag flex h-10 min-w-0 max-w-[520px] flex-1 items-center gap-2.5 rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] pl-3 pr-2 text-left text-[13.5px] text-muted-foreground transition-colors hover:text-foreground"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t("Пошук: ip:185.220.* або host:web-prod-01")}</span>
        <kbd className="grid h-6 min-w-[24px] place-items-center rounded-[6px] border border-[var(--hairline)] bg-[var(--surface-raised)] px-1.5 font-mono text-[12px]">/</kbd>
      </button>

      <div className="no-drag ml-auto flex shrink-0 items-center gap-2">
        {demo && (
          <button
            onClick={() => set({ demo: false })}
            title={t("Вимкнути демо-режим")}
            className="hidden h-10 items-center gap-1.5 whitespace-nowrap rounded-[var(--r-btn)] bg-[var(--accent-subtle)] px-3 text-[13px] font-medium text-[var(--primary)] sm:inline-flex"
          >
            <FlaskConical className="h-3.5 w-3.5" aria-hidden /> {t("Демо")}
          </button>
        )}
        <div className="hidden md:block">
          <Segmented items={periods} value={period.id} onChange={(id) => period.setPeriod(id as PeriodId)} ariaLabel="Період" />
        </div>
        <select
          aria-label={t("Період")}
          value={period.id}
          onChange={(e) => period.setPeriod(e.target.value as PeriodId)}
          className="h-10 rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] px-2 text-[13.5px] md:hidden"
        >
          {periods.map((p) => (
            <option key={p.id} value={p.id}>
              {t(p.label)}
            </option>
          ))}
        </select>
        <LiveToggle />
        <AlertsBell />
        <AvatarMenu onShortcuts={onShortcuts} authEnabled={authEnabled} />
      </div>
    </header>
  );
}
