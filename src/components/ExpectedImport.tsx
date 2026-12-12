import { useRef, useState } from "react";
import { FileKey2 } from "lucide-react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { ExpectedImportResult, HygieneView } from "@/lib/types";
import { GhostButton, Modal, Pill, PrimaryButton } from "@/components/ui";

/** Файл надсилається як текст у запиті; сервер усе одно перевіряє розмір, тут це лише швидка відмова. */
const MAX_BYTES = 262144;

const REJECTED: Record<string, string> = {
  "private-key": "Файл схожий на приватний ключ. LemonSees не приймає й не зберігає приватні ключі: потрібен лише публічний ключ (.pub, authorized_keys) або відбитки.",
  "too-large": "Файл завеликий (максимум 256 КіБ).",
  "too-many-lines": "У файлі забагато рядків (максимум 5000).",
  binary: "Файл не є текстовим.",
  "not-text": "Файл не є текстовим.",
};

const LINE_ERRORS: Record<string, string> = {
  duplicate: "відбиток повторюється",
  "bad-fingerprint": "відбиток має вигляд SHA256:… (43 символи base64)",
  "unsupported-fingerprint-format": "MD5-відбитки не підтримуються: потрібен SHA256",
  "unsupported-certificate": "сертифікати OpenSSH не підтримуються",
  "unknown-key-type": "невідомий тип ключа",
  "bad-base64": "ключ не є коректним base64",
  "bad-key": "ключ пошкоджений або завеликий",
  "key-too-large": "ключ завеликий",
  "type-mismatch": "тип ключа не збігається з його вмістом",
  "unbalanced-quotes": "незакриті лапки в опціях",
  "line-too-long": "рядок задовгий",
  "too-many-keys": "перевищено ліміт ключів (2000)",
  unrecognised: "рядок не схожий ні на ключ, ні на відбиток",
};

export function ExpectedImport({ onClose, onDone }: { onClose: () => void; onDone: (v: HygieneView) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [res, setRes] = useState<ExpectedImportResult | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const preview = async (body: string, m: "merge" | "replace") => {
    setBusy(true);
    setErr("");
    try {
      const r = await api.hygieneImport(body, m, false);
      setRes(r);
      if (r.error && !r.rejected) setErr(r.error);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setRes(null);
    setErr("");
    if (file.size > MAX_BYTES) {
      setText(null);
      setName(file.name);
      setErr(t(REJECTED["too-large"]));
      return;
    }
    const body = await file.text();
    setText(body);
    setName(file.name);
    await preview(body, mode);
  };

  const apply = async () => {
    if (text === null) return;
    setBusy(true);
    setErr("");
    try {
      const r = await api.hygieneImport(text, mode, true);
      if (r.applied && r.view) {
        onDone(r.view);
        return;
      }
      setRes(r);
      setErr(r.error ?? "");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changeMode = (m: "merge" | "replace") => {
    setMode(m);
    if (text !== null) void preview(text, m);
  };

  const rejected = res?.rejected ? t(REJECTED[res.rejected] ?? "Файл відхилено.") : "";
  const blocked = mode === "replace" && (res?.errorCount ?? 0) > 0;
  const can = !!res && !res.rejected && (res.entries ?? 0) > 0 && !blocked && !busy;

  return (
    <Modal title={t("Імпорт очікуваних ключів з файлу")} onClose={onClose} wide>
      <p className="mb-4 text-[14px] text-muted-foreground">
        {t("Файл у форматі authorized_keys (можна з опціями перед ключем) або по одному відбитку SHA256:… на рядок. Відбитки рахуються SHA-256. Приватні ключі не приймаються. Файл не залишає цей ПК.")}
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input ref={input} type="file" className="sr-only" aria-label={t("Обрати файл")} onChange={(e) => void pick(e.target.files?.[0])} />
        <GhostButton onClick={() => input.current?.click()}>
          <FileKey2 className="h-4 w-4" /> {t("Обрати файл")}
        </GhostButton>
        {name && <span className="mono text-[13px] text-muted-foreground">{name}</span>}
      </div>

      <fieldset className="mb-4">
        <legend className="mb-1 text-[13px] font-medium">{t("Режим")}</legend>
        <label className="mr-6 inline-flex items-center gap-2 text-[13.5px]">
          <input type="radio" name="imp-mode" checked={mode === "merge"} onChange={() => changeMode("merge")} /> {t("Додати до списку")}
        </label>
        <label className="inline-flex items-center gap-2 text-[13.5px]">
          <input type="radio" name="imp-mode" checked={mode === "replace"} onChange={() => changeMode("replace")} /> {t("Замінити список")}
        </label>
      </fieldset>

      {err && <div role="alert" className="mb-3 rounded-xl border border-[var(--danger)]/30 px-4 py-3 text-[14px] text-[var(--danger)]">{err}</div>}
      {rejected && <div role="alert" className="mb-3 rounded-xl border border-[var(--danger)]/30 px-4 py-3 text-[14px] text-[var(--danger)]">{rejected}</div>}

      {res && !res.rejected && (
        <div className="mb-3">
          <div className="mb-2 flex flex-wrap gap-2 text-[13.5px]">
            <Pill color="var(--success)">{res.added ?? 0} {t("нових")}</Pill>
            <Pill color="var(--info)">{res.kept ?? 0} {t("вже є")}</Pill>
            {mode === "replace" && <Pill color="var(--warning)">{res.removed ?? 0} {t("буде вилучено зі списку")}</Pill>}
            <Pill color={res.errorCount ? "var(--danger)" : "var(--text-disabled)"}>{res.errorCount} {t("з помилками")}</Pill>
          </div>
          {res.errorCount > 0 && (
            <>
              <p className="mb-1 text-[13px] text-muted-foreground">
                {mode === "replace" ? t("У режимі заміни файл із помилками не застосовується: виправ їх або обери «Додати до списку».") : t("Рядки з помилками буде пропущено; решта додасться.")}
              </p>
              <ul className="max-h-[22vh] divide-y divide-[var(--hairline)] overflow-y-auto rounded-lg border border-[var(--hairline)] text-[13px]">
                {res.errors.map((e, i) => (
                  <li key={`${e.line}-${i}`} className="px-3 py-1.5">
                    <span className="mono text-muted-foreground">{t("Рядок")} {e.line}:</span> {t(LINE_ERRORS[e.code] ?? "рядок не вдалося розібрати")}
                  </li>
                ))}
              </ul>
              {res.errorCount > res.errors.length && <p className="mt-1 text-[12.5px] text-muted-foreground">{t("Показано перші")} {res.errors.length}.</p>}
            </>
          )}
          {(res.preview?.length ?? 0) > 0 && (
            <ul className="mt-3 max-h-[22vh] divide-y divide-[var(--hairline)] overflow-y-auto rounded-lg border border-[var(--hairline)]">
              {res.preview!.map((p) => (
                <li key={p.fingerprint} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span className="mono truncate text-[12.5px] text-muted-foreground" title={p.fingerprint}>{p.fingerprint}</span>
                  <span className="shrink-0 text-[13px]">{p.owner || "—"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <GhostButton onClick={onClose}>{t("Скасувати")}</GhostButton>
        <PrimaryButton onClick={() => void apply()} disabled={!can}>
          {busy ? t("Зачекай…") : t("Застосувати")}
        </PrimaryButton>
      </div>
    </Modal>
  );
}
