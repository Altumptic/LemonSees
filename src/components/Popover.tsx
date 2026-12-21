// Випадаючі панелі оболонки (верхня панель, сайдбар): role="dialog" з назвою, фокус переходить на перший елемент панелі,
// клік поза межами й Esc закривають, а фокус повертається на тригер. Тригер оголошує aria-haspopup="dialog".
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Check, type LucideIcon } from "lucide-react";

export function Popover({
  trigger,
  children,
  align = "left",
  width = 280,
  direction = "down",
  label,
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  width?: number;
  direction?: "down" | "up";
  /** Назва панелі для скрінрідера. */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const was = useRef(false);
  const focusTrigger = () => ref.current?.querySelector<HTMLElement>("button, [href], input, select")?.focus();
  useEffect(() => {
    if (open) {
      was.current = true;
      // фокус — на перший елемент панелі (поле, кнопка чи посилання)
      panel.current?.querySelector<HTMLElement>("input, button, [href], select, [tabindex]:not([tabindex='-1'])")?.focus();
    } else if (was.current) {
      was.current = false;
      // повернення фокуса на тригер, якщо він лишився всередині закритої панелі (або на <body>)
      if (!document.activeElement || document.activeElement === document.body || ref.current?.contains(document.activeElement)) focusTrigger();
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="no-drag relative min-w-0">
      {trigger(open, () => setOpen((v) => !v))}
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label={label}
          className={`pop-in absolute z-40 max-h-[72vh] overflow-y-auto rounded-[var(--r-card)] border border-[var(--hairline)] p-1.5 shadow-[var(--shadow-raised)] ${
            direction === "up" ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+8px)]"
          } ${align === "right" ? "right-0" : "left-0"}`}
          style={{ width, maxWidth: "calc(100vw - 24px)", background: "var(--modal-bg)" }}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  icon: Icon,
  children,
  hint,
  active,
  onClick,
  ...rest
}: {
  icon?: LucideIcon;
  children: ReactNode;
  hint?: ReactNode;
  active?: boolean;
  onClick: () => void;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "children">) {
  return (
    <button
      {...rest}
      onClick={onClick}
      className={`flex min-h-[36px] w-full items-center gap-3 rounded-[var(--r-btn)] px-3 py-1.5 text-left text-[13.5px] transition-colors hover:bg-[var(--hover)] ${active ? "font-medium text-[var(--primary)]" : ""}`}
    >
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="shrink-0 text-[12px] text-muted-foreground">{hint}</span>}
      {active && <Check className="h-4 w-4 shrink-0" aria-hidden />}
    </button>
  );
}

export const MenuLabel = ({ children }: { children: ReactNode }) => <div className="px-3 pb-1 pt-2 text-[12px] font-medium text-muted-foreground">{children}</div>;
export const MenuSep = () => <div className="my-1.5 h-px bg-[var(--hairline)]" />;
