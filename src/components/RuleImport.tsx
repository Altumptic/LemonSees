import { useEffect, useState } from "react";
import { Download, Upload } from "lucide-react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import type { RuleImportResult, RulePack } from "@/lib/types";
import { PickFile } from "@/components/PickFile";
import { GhostButton, Modal, Panel, PrimaryButton, SectionHeader, SeverityBadge } from "@/components/ui";

/** Вбудовані набори локалізовано тут; невідомий набір показує англійський текст із файлу. */
const PACK: Record<string, { title: string; text: string }> = {
  web: { title: "Журнали доступу nginx та Apache", text: "Пошук файлів, які не мають бути публічними, атаки в адресі запиту, підбір паролів. Зміни шлях, якщо сервер пише в інше місце." },
  sudo: { title: "sudo та su", text: "Невдалі й заборонені спроби підвищити права, відкриття оболонки root. Читає системний журнал." },
  auditd: { title: "Журнал аудиту Linux (auditd)", text: "Події, які auditd записує без додаткових правил. Потрібні auditd на хості та акаунт, що може читати /var/log/audit/audit.log." },
};

type Source = { text: string } | { pack: string };

/** Набори правил: вбудовані, імпорт з файлу (YAML LemonSees або Sigma) та експорт. Додається лише те, що підтвердив аналітик. */
export function RuleSharing({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n();
  const { settings } = useSettings();
  const [packs, setPacks] = useState<RulePack[]>([]);
  const [plan, setPlan] = useState<{ src: Source; r: RuleImportResult } | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.rulePacks().then(setPacks).catch(() => {});
  }, [settings.demo]);

  const preview = (src: Source) => {
    setErr("");
    api.importRules(src, false).then((r) => setPlan({ src, r })).catch((e) => setErr(e.message));
  };
  const apply = () =>
    plan &&
    api
      .importRules(plan.src, true)
      .then(() => {
        setPlan(null);
        onChanged();
      })
      .catch((e) => setErr(e.message));

  return (
    <Panel className="mb-6">
      <SectionHeader
        icon={Upload}
        title={t("Набори правил")}
        sub={t("Готові набори й обмін правилами у файлах YAML. Приймаються також правила Sigma, якщо їхній зміст можна зберегти.")}
        right={
          <div className="flex flex-wrap gap-2">
            <PickFile label={t("Імпорт правил")} accept=".yml,.yaml" maxKb={512} onText={(text) => preview({ text })} onError={setErr}>
              <Upload className="h-4 w-4" /> {t("Імпорт правил")}
            </PickFile>
            {!settings.demo && (
              <a href="/api/rules/export" download className="inline-flex items-center gap-2 rounded-xl border border-[var(--hairline)] px-4 py-2 text-[14px] font-medium transition-colors hover:bg-[var(--surface-2)]">
                <Download className="h-4 w-4" /> {t("Експорт правил")}
              </a>
            )}
          </div>
        }
      />
      {err && !plan && <p role="alert" className="mb-3 text-[14px] text-[var(--danger)]">{err}</p>}
      <ul className="divide-y divide-[var(--hairline)]">
        {packs.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-4 py-3.5">
            <div className="min-w-[240px] flex-1">
              <div className="text-[15px] font-medium">{t(PACK[p.id]?.title ?? p.title)} <span className="font-normal text-muted-foreground">· {p.count}</span></div>
              <p className="text-[13.5px] text-muted-foreground">{t(PACK[p.id]?.text ?? p.description)}</p>
            </div>
            <GhostButton onClick={() => preview({ pack: p.id })}>{t("Переглянути")}</GhostButton>
          </li>
        ))}
      </ul>

      {plan && (
        <Modal title={t("Імпорт правил")} onClose={() => setPlan(null)} wide>
          <p className="mb-4 text-[14px] text-muted-foreground">{t("Нові правила додаються до наявних і діють на всіх хостах. Перевір шлях до файлу журналу й поріг.")}</p>
          {plan.r.added.length > 0 && (
            <ul tabIndex={0} aria-label={t("Буде додано")} className="max-h-[40vh] divide-y divide-[var(--hairline)] overflow-y-auto rounded-lg border border-[var(--hairline)]">
              {plan.r.added.map((r, i) => (
                <li key={i} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-medium">{r.name}{r.enabled ? "" : ` (${t("вимкнено")})`}</div>
                    <div className="mono break-all text-[12.5px] text-muted-foreground">
                      {r.source === "journal" ? t("системний журнал") : r.path} · /{r.pattern}/ · ≥{r.threshold} {t("за")} {r.windowMin} {t("хв")}
                    </div>
                  </div>
                  <SeverityBadge level={r.severity} />
                </li>
              ))}
            </ul>
          )}
          {plan.r.duplicates > 0 && <p className="mt-3 text-[13.5px] text-muted-foreground">{t("Вже є серед твоїх правил")}: {plan.r.duplicates}</p>}
          {plan.r.skipped.length > 0 && (
            <details className="mt-3 text-[13.5px]" open>
              <summary className="cursor-pointer font-medium">{t("Не імпортується")}: {plan.r.skipped.length}</summary>
              <ul className="mt-2 max-h-[24vh] space-y-1 overflow-y-auto text-muted-foreground">
                {plan.r.skipped.map((s, i) => (
                  <li key={i}><span className="font-medium text-foreground">{s.name}</span>: {s.reason}</li>
                ))}
              </ul>
            </details>
          )}
          {err && <p role="alert" className="mt-3 text-[14px] text-[var(--danger)]">{err}</p>}
          <div className="mt-5 flex items-center justify-between gap-3">
            <span className="text-[13.5px] text-muted-foreground">{t("Буде додано")}: {plan.r.added.length}</span>
            <span className="flex gap-2">
              <GhostButton onClick={() => setPlan(null)}>{t("Скасувати")}</GhostButton>
              <PrimaryButton onClick={apply} disabled={plan.r.added.length === 0}>{t("Додати правила")}</PrimaryButton>
            </span>
          </div>
        </Modal>
      )}
    </Panel>
  );
}
