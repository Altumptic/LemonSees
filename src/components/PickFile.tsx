import { useRef, type ReactNode } from "react";
import { GhostButton } from "@/components/ui";

/** Кнопка, що відкриває вибір файлу й віддає його текст. Завеликий файл не читається. */
export function PickFile({ label, accept, maxKb, onText, onError, children }: { label: string; accept: string; maxKb: number; onText: (text: string) => void; onError: (message: string) => void; children: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <GhostButton onClick={() => ref.current?.click()}>{children}</GhostButton>
      <input
        ref={ref}
        type="file"
        aria-label={label}
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // той самий файл можна вибрати ще раз
          if (!file) return;
          if (file.size > maxKb * 1024) onError(`${label}: > ${maxKb} KB`);
          else file.text().then(onText, (x) => onError((x as Error).message));
        }}
      />
    </>
  );
}
