// Лівий сайдбар Glinko (232px): знак і «by Altumptic», перемикач середовища, меню простою мовою у трьох групах,
// лічильники й скорочення (EDR, NDR, SOAR, GRC) дрібним сірим праворуч, внизу — стан збору даних.
// Згорнутий режим (72px, лише іконки) і мобільна шухляда використовують той самий компонент.
import { useState, type ReactNode } from "react";
import { ChevronsUpDown, PanelLeftClose, PanelLeftOpen, Plus, X, Check } from "lucide-react";
import { useAppState } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { isElectron, useSettings } from "@/lib/settings";
import { pluralIdxFor } from "@/lib/threatsUi";
import { fmtRateShort, useEnvironment, useEventRate, fmtRate, useOpenIncidents, useRuleCount } from "@/lib/shell";
import { MENU, SECTIONS, go, menuFor, type MenuItem } from "@/nav";
import { BrandMark } from "@/components/Brand";
import { MenuLabel, MenuSep, Popover } from "@/components/Popover";

export function Brand({ compact, toggle }: { compact: boolean; toggle?: ReactNode }) {
  return (
    <div className={`flex h-[60px] shrink-0 items-center gap-3 ${compact ? "justify-center px-0" : "pl-5 pr-2"} ${isElectron ? "drag-region" : ""}`}>
      <BrandMark className="h-9 w-9 shrink-0" />
      {!compact && (
        <div className="min-w-0 flex-1 leading-tight">
          <div className="brand-word text-[19px] text-[var(--fg-display)]">Glinko</div>
          <div className="text-[12.5px] text-muted-foreground">by Altumptic</div>
        </div>
      )}
      {!compact && toggle}
    </div>
  );
}

/* Середовище — мітка, яку аналітик називає й обирає сам (settings.environment). Двигун не має поняття «середовище»:
   фільтр за ним діє лише якщо хости мають тег з такою самою назвою (див. useEnvironment у lib/shell.ts); інакше це просто збережена мітка. */
function EnvSwitcher({ compact }: { compact: boolean }) {
  const { t } = useI18n();
  const env = useEnvironment();
  const [draft, setDraft] = useState("");
  return (
    <div className={compact ? "px-3 pb-2" : "px-3.5 pb-3"}>
      <Popover
        width={248}
        label={t("Середовище")}
        trigger={(open, toggle) =>
          compact ? (
            <button
              onClick={toggle}
              aria-haspopup="dialog"
              aria-expanded={open}
              title={`${t("Середовище")}: ${t(env.name)}`}
              aria-label={`${t("Середовище")}: ${t(env.name)}`}
              className="mx-auto grid h-11 w-11 place-items-center rounded-[var(--r-mid)] border border-[var(--hairline)] bg-[var(--surface-raised)] text-[14px] font-semibold"
            >
              {[...env.name][0]?.toUpperCase()}
            </button>
          ) : (
            <button
              onClick={toggle}
              aria-haspopup="dialog"
              aria-expanded={open}
              className="flex min-h-[52px] w-full items-center gap-2 rounded-[var(--r-mid)] border border-[var(--hairline)] bg-[var(--surface-raised)] px-3 py-1.5 text-left transition-colors hover:bg-[var(--surface)]"
            >
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block text-[12px] text-muted-foreground">{t("Середовище")}</span>
                <span className="block truncate text-[14px] font-semibold text-[var(--fg-display)]">{t(env.name)}</span>
              </span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          )
        }
      >
        {(close) => (
          <div>
            <MenuLabel>{t("Середовище")}</MenuLabel>
            {env.names.map((n) => (
              <div key={n} className="flex items-center gap-1">
                <button
                  aria-pressed={n === env.name}
                  onClick={() => (env.setName(n), close())}
                  className="flex min-h-[36px] min-w-0 flex-1 items-center gap-2 rounded-[var(--r-btn)] px-3 text-left text-[13.5px] hover:bg-[var(--hover)]"
                >
                  <span className="min-w-0 flex-1 truncate">{t(n)}</span>
                  {n === env.name && <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden />}
                </button>
                {n !== env.name && env.names.length > 1 && (
                  <button onClick={() => env.removeName(n)} aria-label={`${t("Видалити")}: ${n}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-[var(--r-btn)] text-muted-foreground hover:bg-[var(--hover)]">
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </div>
            ))}
            <MenuSep />
            <form
              className="flex items-center gap-1.5 px-1.5 pb-1"
              onSubmit={(e) => {
                e.preventDefault();
                env.addName(draft);
                setDraft("");
                close();
              }}
            >
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={32}
                aria-label={t("Назва нового середовища")}
                placeholder={t("Нове середовище")}
                className="h-9 min-w-0 flex-1 rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] px-2.5 text-[13.5px] outline-none focus:border-[var(--primary)]"
              />
              <button type="submit" disabled={!draft.trim()} aria-label={t("Додати середовище")} className="grid h-9 w-9 shrink-0 place-items-center rounded-[var(--r-btn)] bg-[var(--dark-action)] text-[var(--dark-action-foreground)] disabled:opacity-40">
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </form>
            <p className="px-3 pb-2 pt-1 text-[12px] leading-snug text-muted-foreground">
              {env.filtered ? t("Показано лише сервери з цим тегом.") : t("Це лише мітка: щоб відфільтрувати сервери, додайте їм тег із такою самою назвою.")}
            </p>
          </div>
        )}
      </Popover>
    </div>
  );
}

function useBadge(item: MenuItem): { text: string; kind: "alert" | "plain" } | null {
  const inc = useOpenIncidents();
  const env = useEnvironment();
  const rules = useRuleCount();
  const rate = useEventRate();
  const { t } = useI18n();
  switch (item.badge) {
    case "incidents":
      return inc.loaded && inc.open.length > 0 ? { text: String(inc.open.length), kind: "alert" } : null;
    case "servers":
      return env.hosts.length > 0 ? { text: String(env.hosts.length), kind: "plain" } : null;
    case "rules":
      return rules != null ? { text: String(rules), kind: "plain" } : null;
    case "events":
      return rate != null ? { text: `${fmtRateShort(rate)}/${t("хв")}`, kind: "plain" } : null;
    default:
      return null;
  }
}

function MenuRow({ item, on, compact, onGo }: { item: MenuItem; on: boolean; compact: boolean; onGo: () => void }) {
  const { t } = useI18n();
  const badge = useBadge(item);
  const Icon = item.icon;
  const prefetch = () =>
    item.owns.forEach((p) => {
      const [s, x] = p.split("/");
      SECTIONS.find((q) => q.id === s)?.tabs.find((q) => q.id === x)?.load().catch(() => {});
    });
  const alertLabel = badge?.kind === "alert" ? `${badge.text} ${t("відкритих")}` : undefined;
  return (
    <button
      onClick={onGo}
      onMouseEnter={prefetch}
      onFocus={prefetch}
      title={compact ? t(item.label) : undefined}
      aria-label={compact ? `${t(item.label)}${badge ? ` (${badge.text})` : ""}` : undefined}
      aria-current={on ? "page" : undefined}
      className={`relative flex w-full items-center rounded-[var(--r-btn)] text-left text-[14px] transition-colors ${compact ? "h-11 justify-center" : "min-h-[40px] gap-2 px-3"} ${
        on ? "bg-[var(--surface)] font-semibold text-[var(--fg-display)] shadow-[var(--shadow-card)]" : "text-[var(--foreground)] hover:bg-[var(--hover)]"
      }`}
    >
      {compact ? (
        <>
          <Icon className="h-[18px] w-[18px]" style={on ? { color: "var(--primary)" } : undefined} aria-hidden />
          {badge?.kind === "alert" && <span aria-hidden className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--sev-critical)]" />}
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>
          {badge ? (
            badge.kind === "alert" ? (
              <span aria-label={alertLabel} className="grid h-5 min-w-[24px] place-items-center rounded-full bg-[var(--sev-critical)] px-1.5 text-[12px] font-semibold tabular-nums text-[var(--sev-critical-fg)]">
                {badge.text}
              </span>
            ) : (
              <span className="shrink-0 text-[12.5px] font-normal tabular-nums text-muted-foreground">{badge.text}</span>
            )
          ) : item.abbr ? (
            <span className="shrink-0 text-[12px] font-normal text-muted-foreground">{item.abbr}</span>
          ) : null}
        </>
      )}
    </button>
  );
}

function Status({ compact }: { compact: boolean }) {
  const { t, lang } = useI18n();
  const { connected, demo } = useAppState();
  const { settings } = useSettings();
  const env = useEnvironment();
  const rate = useEventRate();
  const total = env.hosts.length;
  const online = env.hosts.filter((h) => h.status === "online").length;
  const live = settings.live !== false;

  const head = demo ? t("Демо-режим") : !connected ? t("Немає зв'язку з двигуном") : !live ? t("Автооновлення на паузі") : online > 0 ? t("Збір даних працює") : t("Немає серверів на зв'язку");
  const dot = demo ? "var(--primary)" : connected && live && online > 0 ? "var(--chart-good)" : connected ? "var(--chart-suspicious)" : "var(--danger)";
  const forms = [t("сервер"), t("сервери"), t("серверів")];
  const parts: string[] = [];
  if (demo) parts.push(t("дані вигадані"));
  if (total > 0) parts.push(online < total ? `${online} ${t("з")} ${total} ${forms[pluralIdxFor(lang, total)]} ${t("на зв'язку")}` : `${total} ${forms[pluralIdxFor(lang, total)]}`);
  if (rate != null) parts.push(`${fmtRate(rate)} ${t("подій безпеки/хв")}`);

  if (compact)
    return <span title={[head, ...parts].join(" · ")} role="img" aria-label={[head, ...parts].join(" · ")} className="h-2.5 w-2.5 rounded-full" style={{ background: dot }} />;
  return (
    <div className="min-w-0 flex-1 rounded-[var(--r-mid)] border border-[var(--hairline)] bg-[var(--surface-raised)] px-3 py-2.5 leading-snug" role="status">
      <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--fg-display)]">
        <span className={`h-2 w-2 shrink-0 rounded-full ${connected && live && !demo && online > 0 ? "live-dot" : ""}`} style={{ background: dot }} aria-hidden />
        <span className="truncate">{head}</span>
      </div>
      {parts.length > 0 && <div className="mt-0.5 pl-4 text-[12.5px] text-muted-foreground">{parts.join(" · ")}</div>}
    </div>
  );
}

export default function Sidebar({
  compact,
  secId,
  tabId,
  onToggle,
  onNavigate,
}: {
  compact: boolean;
  secId: string;
  tabId: string;
  onToggle?: () => void;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const current = menuFor(secId, tabId);
  const toggle = onToggle && (
    <button
      onClick={onToggle}
      aria-label={compact ? t("Розгорнути меню") : t("Згорнути меню")}
      title={`${compact ? t("Розгорнути меню") : t("Згорнути меню")} (Ctrl B)`}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-[var(--r-btn)] text-muted-foreground transition-colors hover:bg-[var(--hover)] hover:text-foreground"
    >
      {compact ? <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden /> : <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden />}
    </button>
  );
  return (
    <>
      <Brand compact={compact} toggle={toggle} />
      <EnvSwitcher compact={compact} />
      <nav aria-label={t("Головне меню")} className={`flex-1 overflow-y-auto pb-4 ${compact ? "px-3" : "px-3.5"}`}>
        {MENU.map((g, gi) => (
          <div key={g.id} className={gi === 0 ? "" : compact ? "mt-3 border-t border-[var(--hairline)] pt-3" : "mt-4"}>
            {!compact && <div className="px-3 pb-1 pt-1 text-[12px] font-medium text-muted-foreground">{t(g.label)}</div>}
            <div className="flex flex-col gap-0.5">
              {g.items.map((it) => (
                <MenuRow
                  key={it.id}
                  item={it}
                  compact={compact}
                  on={current?.id === it.id}
                  onGo={() => {
                    go(it.path);
                    onNavigate?.();
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className={`flex shrink-0 gap-2 pb-3 pt-2 ${compact ? "flex-col items-center px-2" : "items-end px-3.5"}`}>
        <Status compact={compact} />
        {compact && toggle}
      </div>
    </>
  );
}
