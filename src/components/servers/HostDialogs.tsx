// Спільні діалоги керування серверами для екранів «Сервери й агенти» та «Хости»:
// додати, імпортувати з ~/.ssh/config, редагувати, прибрати з моніторингу.
//   const d = useHostDialogs(hosts);
//   <Button onClick={d.add}>…</Button>  {d.dialogs}
// Хеш-наміри #/…?new і #/…?import (верхня панель, палітра) теж відкривають діалоги.
import { useCallback, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useIntent } from "@/lib/intent";
import { useI18n } from "@/lib/i18n";
import type { HostState } from "@/lib/types";
import { SshConfigImport } from "@/components/SshConfigImport";
import HostForm, { EMPTY_HOST, hostToInput } from "@/components/servers/HostForm";

export function useHostDialogs(hosts: HostState[], opts: { intents?: boolean } = {}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<HostState | null>(null);
  const [error, setError] = useState("");

  const add = useCallback(() => setAdding(true), []);
  const importSsh = useCallback(() => setImporting(true), []);
  const edit = useCallback((h: HostState) => setEditing(h), []);
  const remove = useCallback(
    (h: HostState) => {
      if (!confirm(`${t("Прибрати хост")} «${h.name}» ${t("з моніторингу?")}`)) return;
      setError("");
      api.deleteHost(h.id).catch((e: Error) => setError(e.message));
    },
    [t],
  );

  useIntent("new", () => opts.intents !== false && setAdding(true));
  useIntent("import", () => opts.intents !== false && setImporting(true));

  const dialogs: ReactNode = (
    <>
      {error && (
        <div role="alert" className="fixed bottom-5 right-5 z-40 max-w-sm rounded-[var(--r-card)] border border-[var(--alert-crit-border)] bg-[var(--alert-crit-bg)] px-4 py-3 text-[13.5px] text-[var(--foreground)] shadow-[var(--shadow-raised)]">
          <div className="flex items-start justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => setError("")} aria-label={t("Закрити")} className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[var(--r-btn)] hover:bg-[var(--hover)]">
              ✕
            </button>
          </div>
        </div>
      )}
      {importing && <SshConfigImport onClose={() => setImporting(false)} />}
      {(adding || editing) && (
        <HostForm
          initial={editing ? hostToInput(editing) : EMPTY_HOST}
          editingId={editing?.id ?? null}
          hostKey={editing?.hostKey}
          otherHosts={hosts.filter((h) => h.id !== editing?.id).map((h) => ({ id: h.id, name: h.name }))}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
        />
      )}
    </>
  );

  return { add, importSsh, edit, remove, dialogs };
}
