// Обмін наборами правил (lemonsees.rules/v1): експорт у файл і імпорт з переглядом. Імпорт нічого не вмикає.
import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { DetectionRule, RuleImportItem, RuleImportPreview } from "@/lib/types";
import { GhostButton, Modal, Pill, PrimaryButton } from "@/components/ui";

const MAX_BYTES = 256 * 1024; // як на сервері
const inputCls = "h-10 w-full rounded-xl border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[14.5px] outline-none focus:border-[var(--primary)]";
const STATUS: Record<RuleImportItem["status"], { label: string; color: string }> = {
  new: { label: "нове", color: "var(--c3)" },
  changed: { label: "змінене", color: "var(--warning)" },
  duplicate: { label: "дублікат", color: "var(--muted-foreground)" },
  invalid: { label: "недійсне", color: "var(--danger)" },
};

function save(text: string, filename: string) {
  const blob = new Blob([text], { type: "text/yaml" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function ExportRulesModal({ rules, onClose }: { rules: DetectionRule[]; onClose: () => void }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<Set<string>>(new Set(rules.map((r) => r.id)));
  const [name, setName] = useState("LemonSees rules");
  const [author, setAuthor] = useState("");
  const [err, setErr] = useState("");
  const toggle = (id: string) => setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)));

  const run = async () => {
    setErr("");
    try {
      const r = await api.exportRules([...picked], { name, author });
      save(r.text, r.filename);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <Modal title={t("Експорт правил")} onClose={onClose} wide>
      <p className="mb-4 text-[14px] text-muted-foreground">{t("У файл потрапляють лише вибрані правила: назва, шаблон, поріг, вікно, серйозність. Хости, стан «увімкнено» й час спрацювань не експортуються.")}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <div className="mb-1.5 text-[13.5px] font-medium">{t("Назва набору")}</div>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={inputCls} />
        </label>
        <label className="block">
          <div className="mb-1.5 text-[13.5px] font-medium">{t("Автор (необов'язково)")}</div>
          <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={120} className={inputCls} />
        </label>
      </div>
      <ul className="mt-4 max-h-64 divide-y divide-[var(--hairline)] overflow-auto">
        {rules.map((r) => (
          <li key={r.id}>
            <label className="flex cursor-pointer items-center gap-3 py-2.5">
              <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} className="h-4 w-4 accent-[var(--primary)]" />
              <span className="text-[14.5px]">{t(r.name)}</span>
              <span className="mono truncate text-[12.5px] text-muted-foreground">/{r.pattern}/</span>
            </label>
          </li>
        ))}
      </ul>
      {err && <div role="alert" className="mt-3 text-[14px] text-[var(--danger)]">{err}</div>}
      <div className="mt-5 flex justify-end gap-2">
        <GhostButton onClick={onClose}>{t("Скасувати")}</GhostButton>
        <PrimaryButton onClick={run} disabled={picked.size === 0 || !name.trim()}>
          <Download className="h-4 w-4" /> {t("Завантажити файл")}
        </PrimaryButton>
      </div>
    </Modal>
  );
}

export function ImportRulesModal({ onClose, onDone }: { onClose: () => void; onDone: (rules: DetectionRule[]) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [plan, setPlan] = useState<RuleImportPreview | null>(null);
  const [accept, setAccept] = useState<Set<string>>(new Set());
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const onFile = async (f: File | undefined) => {
    setErr("");
    setPlan(null);
    if (!f) return;
    if (f.size > MAX_BYTES) return setErr(t("Файл завеликий (макс. 256 КіБ)"));
    setBusy(true);
    try {
      const body = await f.text();
      const p = await api.previewRuleImport(body);
      setText(body);
      setPlan(p);
      // за замовчуванням позначені лише нові правила; змінені (перезапис наявних) аналітик вибирає свідомо
      setAccept(new Set(p.items.filter((i) => i.status === "new").map((i) => i.id)));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => setAccept((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)));

  const apply = async () => {
    setErr("");
    setBusy(true);
    try {
      const r = await api.applyRuleImport(text, [...accept]);
      onDone(r.rules);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t("Імпорт набору правил")} onClose={onClose} wide>
      <p className="mb-4 text-[14px] text-muted-foreground">{t("Спочатку перегляд: нічого не зберігається, доки ти не підтвердиш. Імпортовані правила приходять вимкненими, а їхні id мають префікс набору.")}</p>
      <label className="block">
        <div className="mb-1.5 text-[13.5px] font-medium">{t("Файл набору (.yaml)")}</div>
        <input type="file" accept=".yaml,.yml,text/yaml" onChange={(e) => onFile(e.target.files?.[0])} className="block w-full text-[14px]" />
      </label>
      {busy && !plan && <div className="mt-3 text-[14px] text-muted-foreground">{t("Перевіряю…")}</div>}
      {err && <div role="alert" className="mt-3 text-[14px] text-[var(--danger)]">{err}</div>}
      {plan && (
        <>
          <div className="mt-4 text-[14px]">
            <span className="font-medium">{plan.meta.name || t("Без назви")}</span>
            {plan.meta.version && <span className="text-muted-foreground"> · v{plan.meta.version}</span>}
            {plan.meta.author && <span className="text-muted-foreground"> · {plan.meta.author}</span>}
            {plan.meta.created && <span className="text-muted-foreground"> · {plan.meta.created.slice(0, 10)}</span>}
          </div>
          <div className="mt-1 text-[13.5px] text-muted-foreground">
            {plan.counts.new} {t("нових")} · {plan.counts.changed} {t("змінених")} · {plan.counts.duplicate} {t("дублікатів")} · {plan.counts.invalid} {t("недійсних")}
          </div>
          {plan.warnings.includes("checksum") && <div role="alert" className="mt-2 text-[13.5px] text-[var(--warning)]">{t("Контрольна сума не збігається: файл змінено після експорту або пошкоджено. Це не підпис: походження файлу вона не доводить.")}</div>}
          {plan.warnings.includes("no-checksum") && <div className="mt-2 text-[13.5px] text-muted-foreground">{t("У файлі немає контрольної суми. Уважно прочитай кожен шаблон.")}</div>}
          {plan.warnings.includes("too-many") && <div role="alert" className="mt-2 text-[13.5px] text-[var(--warning)]">{t("Забагато правил: разом із наявними вони перевищать ліміт 200.")}</div>}
          <ul className="mt-3 max-h-80 divide-y divide-[var(--hairline)] overflow-auto">
            {plan.items.map((i) => {
              const can = i.status === "new" || i.status === "changed";
              return (
                <li key={`${i.index}-${i.id}`} className="py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="checkbox"
                      disabled={!can}
                      checked={can && accept.has(i.id)}
                      onChange={() => toggle(i.id)}
                      aria-label={`${t("Імпортувати")}: ${i.rule?.name || i.id || `#${i.index + 1}`}`}
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                    <span className="min-w-[180px] flex-1 text-[14.5px] font-medium">{i.rule?.name || `#${i.index + 1}`}</span>
                    <Pill color={STATUS[i.status].color}>{t(STATUS[i.status].label)}</Pill>
                  </div>
                  {i.rule && (
                    <div className="mono mt-1 pl-7 text-[12.5px] text-muted-foreground">
                      {i.id} · /{i.rule.pattern}/ · ≥{i.rule.threshold} {t("за")} {i.rule.windowMin} {t("хв")}
                    </div>
                  )}
                  {i.status === "changed" && i.changedFields && i.current && (
                    <div className="mt-1 pl-7 text-[13px] text-muted-foreground">
                      {t("Зміниться")}: {i.changedFields.map((k) => `${k}: ${String(i.current![k] || "∅")} → ${String((i.rule as unknown as Record<string, unknown>)[k] || "∅")}`).join("; ")}. {t("Правило буде вимкнено.")}
                    </div>
                  )}
                  {i.reason && <div className="mt-1 pl-7 text-[13px] text-muted-foreground">{i.reason}</div>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <GhostButton onClick={onClose}>{t("Скасувати")}</GhostButton>
        <PrimaryButton onClick={apply} disabled={busy || accept.size === 0}>
          <Upload className="h-4 w-4" /> {t("Імпортувати вимкненими")} ({accept.size})
        </PrimaryButton>
      </div>
    </Modal>
  );
}
