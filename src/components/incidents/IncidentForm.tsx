// Форма створення / редагування інциденту (ті самі поля, що й раніше: назва, важливість, стан, сервер, категорія, виконавець, опис).
import { useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { Incident, IncidentInput } from "@/lib/types";
import { Modal, TextInput } from "@/components/ui";
import { Button, SEVERITIES, sevLabel } from "@/components/kit";
import { STATUSES, STATUS_LABEL } from "./shared";

export const EMPTY_INCIDENT: IncidentInput = { title: "", severity: "medium", status: "open", hostId: "", assignee: "", detail: "", category: "" };

export const toInput = (i: Incident): IncidentInput => ({ title: i.title, severity: i.severity, status: i.status, hostId: i.hostId, assignee: i.assignee, detail: i.detail, category: i.category });

const field = "min-h-[40px] w-full rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] px-3 text-[14px]";

export function IncidentForm({ hosts, initial, editId, onClose }: { hosts: { id: string; name: string }[]; initial: IncidentInput; editId: string | null; onClose: (changed: boolean) => void }) {
  const { t } = useI18n();
  const [f, setF] = useState<IncidentInput>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof IncidentInput>(k: K, v: IncidentInput[K]) => setF((p) => ({ ...p, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      if (editId) await api.updateIncident(editId, f);
      else await api.addIncident(f);
      onClose(true);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={editId ? t("Редагувати інцидент") : t("Новий інцидент")} onClose={() => onClose(false)}>
      <div className="grid gap-[var(--gap)]">
        <TextInput label={t("Назва")} value={f.title} onChange={(v) => set("title", v)} placeholder={t("Напр.: підозра на брутфорс SSH")} />
        <div className="grid grid-cols-2 gap-[var(--gap)]">
          <label className="block">
            <span className="mb-1.5 block text-[13.5px] font-medium">{t("Важливість")}</span>
            <select value={f.severity} onChange={(e) => set("severity", e.target.value as IncidentInput["severity"])} className={field}>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {t(sevLabel(s))}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13.5px] font-medium">{t("Стан")}</span>
            <select value={f.status} onChange={(e) => set("status", e.target.value as IncidentInput["status"])} className={field}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(STATUS_LABEL[s])}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-[var(--gap)]">
          <label className="block">
            <span className="mb-1.5 block text-[13.5px] font-medium">{t("Сервер")}</span>
            <select value={f.hostId} onChange={(e) => set("hostId", e.target.value)} className={field}>
              <option value="">{t("— не привʼязано —")}</option>
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
          <TextInput label={t("Категорія")} value={f.category} onChange={(v) => set("category", v)} placeholder="brute-force, malware…" />
        </div>
        <TextInput label={t("Виконавець")} value={f.assignee} onChange={(v) => set("assignee", v)} />
        <label className="block">
          <span className="mb-1.5 block text-[13.5px] font-medium">{t("Опис")}</span>
          <textarea value={f.detail} onChange={(e) => set("detail", e.target.value)} rows={3} className={`${field} resize-y py-2`} />
        </label>
        {err && (
          <p role="alert" className="text-[13.5px] text-[var(--danger)]">
            {err}
          </p>
        )}
        <div className="flex justify-end gap-2 border-t border-[var(--hairline)] pt-4">
          <Button onClick={() => onClose(false)}>{t("Скасувати")}</Button>
          <Button variant="primary" onClick={submit} disabled={busy || !f.title.trim()}>
            {editId ? t("Зберегти") : t("Створити")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
