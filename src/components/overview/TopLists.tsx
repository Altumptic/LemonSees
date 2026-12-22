// Три топ-списки: «Звідки атакують», «Найактивніші IP», «Що намагаються зламати».
// Джерело: журнал входів серверів (він тримає 48 годин) і інциденти. Країни з'являються лише за увімкненої геолокації IP (opt-in).
import { useMemo } from "react";
import { BarRow, TextLink, Widget, fmtNumber } from "@/components/kit";
import { useI18n } from "@/lib/i18n";
import type { Model } from "./model";

/** Простою мовою: що означає техніка MITRE ATT&CK. Ключі — українські рядки для i18n. */
export const TECH_PLAIN: Record<string, string> = {
  T1110: "Підбір пароля для входу",
  T1003: "Крадіжка облікових даних",
  T1595: "Сканування портів і сервісів",
  T1190: "Атака на відкриті сервіси",
  T1566: "Фішингові листи",
  T1204: "Шкідливі програми й майнери",
  T1059: "Запуск команд і скриптів",
  T1053: "Закріплення в системі",
  T1068: "Підвищення прав",
  T1562: "Вимкнення захисту",
  T1565: "Зміна файлів і даних",
  T1021: "Рух між серверами",
  T1046: "Розвідка мережевих сервісів",
  T1560: "Збір і архівація даних",
  T1071: "Зв'язок із сервером атакуючого",
  T1048: "Витік даних",
  T1499: "Відмова в обслуговуванні",
  T1486: "Шифрування даних (вимагач)",
};

const NOTE = "text-[13px] leading-snug text-muted-foreground";

function useCountryName() {
  const { lang } = useI18n();
  return useMemo(() => {
    try {
      const dn = new Intl.DisplayNames([lang === "zh" ? "zh-CN" : lang], { type: "region" });
      return (cc: string, fallback: string) => dn.of(cc.toUpperCase()) ?? fallback;
    } catch {
      return (_cc: string, fallback: string) => fallback;
    }
  }, [lang]);
}

export function GeoList({ m, hasData }: { m: Model; hasData: boolean }) {
  const { t } = useI18n();
  const name = useCountryName();
  const rows = m.countries.slice(0, 5);
  const max = rows[0]?.count ?? 1;
  return (
    <Widget title="Звідки атакують" caption="Країни за кількістю невдалих входів, за 48 год" more={{ label: "Мапа", to: "cti/threats" }}>
      {rows.length > 0 ? (
        <div>
          {rows.map((c) => (
            <BarRow key={c.cc} prefix={c.cc} label={name(c.cc, c.country)} value={c.count} max={max} />
          ))}
        </div>
      ) : !hasData ? (
        <p className={NOTE}>{t("Журнал входів недоступний або ще читається.")}</p>
      ) : (
        <div className="space-y-2">
          <p className={NOTE}>{t("Країни невідомі: геолокація IP вимкнена. Вона робить запит до зовнішньої служби, тому вмикається окремо.")}</p>
          <TextLink to="system/settings">{t("Відкрити налаштування")}</TextLink>
        </div>
      )}
    </Widget>
  );
}

export function IpList({ m, hasData }: { m: Model; hasData: boolean }) {
  const { t } = useI18n();
  const total = m.ipsTotal;
  return (
    <Widget
      title="Найактивніші IP"
      caption="Адреси, з яких найбільше невдалих входів, за 48 год"
      more={{ label: total == null ? "Усі" : `${t("Усі")} ${fmtNumber(total)}`, to: "cti/threats" }}
    >
      {m.ips.length === 0 ? (
        <p className={NOTE}>{hasData ? t("Невдалих входів не зафіксовано.") : t("Журнал входів недоступний або ще читається.")}</p>
      ) : (
        <ul>
          {m.ips.map((r) => (
            <li key={r.ip} className="flex min-h-[40px] items-center justify-between gap-3 border-b border-[var(--hairline-soft)] last:border-b-0">
              <span className="font-mono text-[13px] text-[var(--foreground)]">{r.ip}</span>
              <span className="flex items-baseline gap-3">
                <span className="text-[13px] tabular-nums text-muted-foreground">{fmtNumber(r.count)}</span>
                <span className="min-w-[96px] text-right text-[13px] font-semibold" style={{ color: r.state === "logged-in" ? "var(--danger)" : "var(--warning)" }}>
                  {r.state === "logged-in" ? t("Увійшов") : t("Спостерігаємо")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

export function TechniqueList({ m }: { m: Model }) {
  // Без журналу входів «прийомів не виявлено» сказати не можна: невідомо ≠ нуль (інваріант 7)
  const { t } = useI18n();
  return (
    <Widget title="Що намагаються зламати" caption="Прийоми атак простою мовою й код MITRE ATT&CK" more={{ label: "MITRE", to: "cti/mitre" }}>
      {m.techniques.length === 0 ? (
        <p className={NOTE}>{m.attemptsKnown ? t("За цей період прийомів атак не виявлено.") : t("Журнал входів недоступний або ще читається.")}</p>
      ) : (
        <ul>
          {m.techniques.map((r) => {
            return (
              <li key={r.id} className="flex min-h-[40px] items-center justify-between gap-3 border-b border-[var(--hairline-soft)] last:border-b-0">
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-[var(--foreground)]">{t(TECH_PLAIN[r.id] ?? r.id)}</span>
                <span className="font-mono text-[12px] text-muted-foreground">{r.id}</span>
                <span className="min-w-[88px] text-right text-[13.5px] font-semibold tabular-nums text-[var(--foreground)]">
                  {fmtNumber(r.count)} <span className="text-[12px] font-normal text-muted-foreground">{r.unit === "attempts" ? t("спроб") : t("інц.")}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Widget>
  );
}
