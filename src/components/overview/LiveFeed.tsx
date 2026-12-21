// «Події наживо»: останні записи з усіх серверів із кольоровою смужкою важливості, сервером і часом.
import { SeverityStripe, Widget } from "@/components/kit";
import { useI18n } from "@/lib/i18n";
import { fill } from "@/lib/overviewCore";
import { fmtWhen } from "@/lib/types";
import { AUDIT_TEXT, type FeedItem } from "./model";

const ROUTE: Record<FeedItem["kind"], string> = {
  incident: "soar/incidents",
  suspect: "cti/threats",
  bruteforce: "cti/threats",
  down: "uptime/monitors",
  audit: "grc/audit",
};

export default function LiveFeed({ items, go }: { items: FeedItem[]; go: (path: string) => void }) {
  const { t } = useI18n();
  const text = (it: FeedItem): string => {
    const p = it.params ?? {};
    switch (it.kind) {
      case "suspect":
        return fill(t("Вхід {user} з {ip} після невдалих спроб"), p);
      case "bruteforce":
        return fill(t("Підбір входу з {ip}"), p);
      case "down":
        return fill(t("Недоступний сервіс {name}"), p);
      case "audit":
        return t(AUDIT_TEXT[it.title]?.text ?? it.title);
      default:
        return it.title;
    }
  };
  return (
    <Widget className="flex flex-col" bodyClassName="flex-1" title="Події наживо" caption="Останні записи з усіх серверів: що сталося і де" more={{ label: "Журнал", to: "siem/events" }}>
      {items.length === 0 ? (
        <p className="py-8 text-center text-[13.5px] text-muted-foreground">{t("Подій поки немає")}</p>
      ) : (
        <ul aria-live="polite" aria-relevant="additions">
          {items.map((it) => (
            <li key={it.id} className="border-b border-[var(--hairline-soft)] last:border-b-0">
              <button type="button" onClick={() => go(ROUTE[it.kind])} className="flex w-full min-h-[44px] items-stretch gap-3 rounded-[var(--r-btn)] py-2.5 text-left hover:bg-[var(--hover)]">
                <SeverityStripe level={it.severity} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium leading-snug text-[var(--foreground)]">{text(it)}</span>
                  <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground">
                    {it.host && <span className="font-mono text-[12px]">{it.host}</span>}
                    {it.host && " · "}
                    {fmtWhen(it.at)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}
