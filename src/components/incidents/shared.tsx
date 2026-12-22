// Спільне для частин сторінки «Інциденти»: підписи станів, строк реакції (з перекладом), форма імені аналітика.
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useLivePoll } from "@/lib/period";
import { Button } from "@/components/kit";
import { durationParts, fillTemplate, type Duration } from "./logic";
import type { Incident } from "@/lib/types";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export const STATUSES: Incident["status"][] = ["open", "investigating", "mitigated", "closed"];

/** Підписи станів простими словами (ключі i18n). Двигун зберігає open / investigating / mitigated / closed. */
export const STATUS_LABEL: Record<Incident["status"], string> = {
  open: "Новий",
  investigating: "Розбираємо",
  mitigated: "Стримано",
  closed: "Закрито",
};

/** Колір тексту стану: стримано — зелений (≥ 4.5:1), решта — звичайний текст. Стан завжди ще й словом. */
export const STATUS_COLOR: Record<Incident["status"], string> = {
  open: "var(--foreground)",
  investigating: "var(--foreground)",
  mitigated: "var(--success)",
  closed: "var(--muted-foreground)",
};

/** Поточний час, що оновлюється раз на 30 с і зупиняється, коли «Наживо» вимкнено. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useLivePoll(() => setNow(Date.now()), 30_000);
  return now;
}

/** Форматувальник тривалостей: {unit, n} → «2 хв», «3 год», «5 дн.» мовою інтерфейсу. */
export function useDur() {
  const { t } = useI18n();
  const f = (d: Duration) => fillTemplate(t(d.unit === "m" ? "{n} хв" : d.unit === "h" ? "{n} год" : "{n} дн."), { n: String(d.n) });
  return { dur: (ms: number) => f(durationParts(ms)), fmt: f };
}

/** Перекладає український шаблон і підставляє значення. */
export function useTpl() {
  const { t } = useI18n();
  return (key: string, p?: Record<string, string>) => fillTemplate(t(key), p);
}

/** Форма «Ваше імʼя»: потрібна, щоб призначати інциденти собі й бачити вкладку «Мої». Імʼя лишається лише на цьому ПК. */
export function NameForm({ onSave, cta }: { onSave: (name: string) => void; cta: string }) {
  const { t } = useI18n();
  const [v, setV] = useState("");
  const ok = v.trim().length > 0;
  const submit = () => ok && onSave(v.trim().slice(0, 40));
  return (
    <div className="rounded-[var(--r-btn)] border border-[var(--hairline)] bg-[var(--surface-raised)] p-3">
      <label className="block text-[13px] text-muted-foreground" htmlFor="inc-me-name">
        {t("Ваше імʼя для виконавця. Зберігається лише на цьому ПК.")}
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="inc-me-name"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          maxLength={40}
          autoComplete="off"
          className="min-h-[36px] min-w-0 flex-1 rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] px-3 text-[13.5px]"
        />
        <Button variant="dark" onClick={submit} disabled={!ok}>
          {t(cta)}
        </Button>
      </div>
    </div>
  );
}
