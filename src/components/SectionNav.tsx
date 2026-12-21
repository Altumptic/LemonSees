// «Ще в цьому розділі»: під заголовком сторінки одна стисла кнопка зі списком усіх сторінок пункту меню, щоб другорядні екрани
// (процеси, FIM, SSH-гігієна, контейнери, аптайм, термінал…) не губилися. Показується, лише коли в пункті більше однієї сторінки.
// Заголовок завжди перший на сторінці, тому рядок рендерить сам заголовок (PageTitle / PageHeader), а App лише повідомляє, де ми.
import { createContext, useContext, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { go, menuFor, menuTabs } from "@/nav";
import { Popover } from "@/components/Popover";

const Ctx = createContext<{ secId: string; tabId: string } | null>(null);

export function SectionNavProvider({ secId, tabId, children }: { secId: string; tabId: string; children: ReactNode }) {
  return <Ctx.Provider value={{ secId, tabId }}>{children}</Ctx.Provider>;
}

export default function SectionNav() {
  const { t } = useI18n();
  const at = useContext(Ctx);
  if (!at) return null;
  const item = menuFor(at.secId, at.tabId);
  if (!item) return null;
  const tabs = menuTabs(item);
  if (tabs.length < 2) return null;
  const cur = `${at.secId}/${at.tabId}`;
  return (
    <Popover
      width={260}
      label={t("Ще в цьому розділі")}
      trigger={(o, toggle) => (
        <button
          onClick={toggle}
          aria-haspopup="dialog"
          aria-expanded={o}
          className="mt-2 inline-flex min-h-[34px] items-center gap-1.5 rounded-[var(--r-btn)] px-2 text-[13px] text-muted-foreground transition-colors hover:bg-[var(--hover)] hover:text-[var(--foreground)]"
        >
          {t("Ще в цьому розділі")} · {tabs.length - 1}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <ul className="m-0 list-none p-0">
          {tabs.map(({ path, label }) => {
            const on = path === cur;
            return (
              <li key={path}>
                <button
                  onClick={() => (close(), go(path))}
                  aria-current={on ? "page" : undefined}
                  className={`flex min-h-[36px] w-full items-center rounded-[var(--r-btn)] px-3 text-left text-[13.5px] hover:bg-[var(--hover)] ${on ? "font-semibold text-[var(--fg-display)]" : ""}`}
                >
                  {t(label)}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Popover>
  );
}
