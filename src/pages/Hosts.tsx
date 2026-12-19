import { useState } from "react";
import { useIntent } from "@/lib/intent";
import { SshConfigImport } from "@/components/SshConfigImport";
import { Cpu, HardDrive, MemoryStick, Server, Pencil, Trash2, Plug } from "lucide-react";
import { api, useAppState } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fmtUptime, type HealthLimits, type HostInput, type HostState } from "@/lib/types";
import { alertText } from "@/lib/health";
import {
  PageHeader,
  Panel,
  StatusDot,
  Bar,
  GhostButton,
  PrimaryButton,
  IconBtn,
  TextInput,
  Modal,
  STATUS_LABEL,
} from "@/components/ui";

const EMPTY: HostInput = {
  name: "",
  host: "",
  port: 22,
  user: "root",
  authType: "key",
  keyPath: "",
  passphrase: "",
  password: "",
  interval: 5,
};

const ROW_TINT = "hover:bg-[color-mix(in_oklab,var(--foreground)_3%,transparent)]";
const HEAD_TINT = "bg-[color-mix(in_oklab,var(--foreground)_3%,transparent)]";

export default function Hosts() {
  const { hosts } = useAppState();
  const { t } = useI18n();
  const [editing, setEditing] = useState<HostState | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  useIntent("new", () => setAdding(true));
  useIntent("import", () => setImporting(true));

  return (
    <>
      <PageHeader
        eyebrow={t("Флот")}
        title={t("Хости")}
        lede={t("Кожен сервер, доступний по SSH. Ключ або пароль — дані лишаються тільки на цьому ПК.")}
        action={
          <span className="flex flex-wrap gap-2">
            <GhostButton onClick={() => setImporting(true)}>{t("Імпорт з ~/.ssh/config")}</GhostButton>
            <PrimaryButton onClick={() => setAdding(true)}>{t("Додати хост")}</PrimaryButton>
          </span>
        }
      />

      <Panel eyebrow={`${hosts.length} ${t("серверів")}`} title={t("Інвентар флоту")}>
        {hosts.length === 0 ? (
          <div className="py-12 text-center text-[14.5px] text-muted-foreground">
            <p>{t("Поки що порожньо. Натисни «Додати хост» і вкажи адресу сервера.")}</p>
            <p className="mb-4 mt-1">{t("Якщо ти вже заходиш на сервери через ssh, список можна взяти з ~/.ssh/config.")}</p>
            <GhostButton onClick={() => setImporting(true)}>{t("Імпорт з ~/.ssh/config")}</GhostButton>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[var(--hairline)]">
            <div className={`mono grid grid-cols-12 gap-3 border-b border-[var(--hairline)] ${HEAD_TINT} px-4 py-2.5 text-[12px] text-muted-foreground font-medium`}>
              <div className="col-span-3">{t("Хост")}</div>
              <div className="col-span-2">{t("Статус")}</div>
              <div className="col-span-3">{t("CPU / RAM / Диск")}</div>
              <div className="col-span-1 text-right">{t("Ктнр")}</div>
              <div className="col-span-1 text-right">{t("Аптайм")}</div>
              <div className="col-span-2 text-right">{t("Дії")}</div>
            </div>

            {hosts.map((h) => (
              <div
                key={h.id}
                className={`grid grid-cols-12 items-center gap-3 border-b border-[var(--hairline)] px-4 py-3 last:border-b-0 ${ROW_TINT}`}
              >
                <div className="col-span-3 min-w-0">
                  <div className="flex items-center gap-2">
                    <Server className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="truncate text-[14.5px] font-medium">{h.name}</span>
                  </div>
                  <div className="mono truncate text-[12.5px] text-muted-foreground">
                    {h.user}@{h.host}:{h.port}
                  </div>
                  {h.metrics?.osName && <div className="truncate text-[12px] text-muted-foreground">{h.metrics.osName}</div>}
                </div>
                <div className="col-span-2 min-w-0">
                  <div className="flex items-center gap-2">
                    <StatusDot status={h.status} />
                    <span className="text-[12px] text-muted-foreground font-medium">
                      {t(STATUS_LABEL[h.status])}
                    </span>
                  </div>
                  {!!h.alerts?.length && <div className="mt-0.5 truncate text-[12px] font-medium text-[var(--warning)]" title={h.alerts.map((a) => alertText(a, t)).join(", ")}>{h.alerts.map((a) => alertText(a, t)).join(", ")}</div>}
                  {h.status !== "online" && h.error && <div className="mt-0.5 truncate text-[12px] text-muted-foreground" title={h.error}>{h.error}</div>}
                </div>
                <div className="col-span-3 grid grid-cols-3 gap-3">
                  <MiniStat icon={Cpu} value={h.metrics?.cpu ?? null} />
                  <MiniStat icon={MemoryStick} value={h.metrics?.memPct ?? null} />
                  <MiniStat icon={HardDrive} value={h.metrics?.diskPct ?? null} />
                </div>
                <div className="num col-span-1 text-right text-[14.5px]">
                  {h.containers.filter((c) => c.state === "running").length}
                  <span className="text-muted-foreground">/{h.containers.length}</span>
                </div>
                <div className="mono col-span-1 text-right text-[13px] text-muted-foreground">
                  {h.metrics ? fmtUptime(h.metrics.uptimeSec) : "—"}
                </div>
                <div className="col-span-2 flex items-center justify-end gap-1">
                  <IconBtn title={t("Редагувати")} onClick={() => setEditing(h)}>
                    <Pencil className="h-3 w-3" />
                  </IconBtn>
                  <IconBtn
                    title={t("Видалити")}
                    danger
                    onClick={() => {
                      if (confirm(`${t("Прибрати хост")} «${h.name}» ${t("з моніторингу?")}`)) {
                        api.deleteHost(h.id).catch((e) => alert(e.message));
                      }
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </IconBtn>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {importing && <SshConfigImport onClose={() => setImporting(false)} />}

      {(adding || editing) && (
        <HostForm
          initial={
            editing
              ? {
                  name: editing.name,
                  host: editing.host,
                  port: editing.port,
                  user: editing.user,
                  authType: editing.authType,
                  keyPath: editing.keyPath,
                  passphrase: "",
                  password: "",
                  interval: editing.interval,
                  jumpHostId: editing.jumpHostId ?? "",
                  proxy: editing.proxy ? { type: editing.proxy.type, host: editing.proxy.host, port: editing.proxy.port, user: editing.proxy.user, pass: "" } : { type: "none", host: "", port: 0, user: "" },
                  tags: editing.tags ?? [],
                  health: editing.health ?? {},
                }
              : EMPTY
          }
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
}

function MiniStat({ icon: Icon, value }: { icon: typeof Cpu; value: number | null }) {
  return (
    <div>
      <div className="flex items-center justify-between text-[12px] text-muted-foreground">
        <Icon className="h-3 w-3" />
        <span className="num">{value === null ? "—" : `${Math.round(value)}%`}</span>
      </div>
      <div className="mt-1">
        <Bar value={value ?? 0} />
      </div>
    </div>
  );
}

function HostForm({
  initial,
  editingId,
  onClose,
  hostKey,
  otherHosts,
}: {
  initial: HostInput;
  editingId: string | null;
  onClose: () => void;
  hostKey?: string;
  otherHosts: { id: string; name: string }[];
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<HostInput>(initial);
  const [advanced, setAdvanced] = useState(!!(initial.jumpHostId || (initial.proxy && initial.proxy.type !== "none")));
  const proxy = form.proxy ?? { type: "none" as const, host: "", port: 0, user: "" };
  const setProxy = (p: Partial<NonNullable<HostInput["proxy"]>>) => setForm((f) => ({ ...f, proxy: { ...proxy, ...p } }));
  const [alerts, setAlerts] = useState(Object.keys(initial.health ?? {}).length > 0);
  const health: HealthLimits = form.health ?? {};
  const setLimit = (k: Exclude<keyof HealthLimits, "enabled">, v: string) => {
    const next = { ...health };
    const n = parseInt(v, 10);
    if (Number.isFinite(n)) next[k] = n;
    else delete next[k]; // порожнє поле — діє загальне налаштування
    setForm((f) => ({ ...f, health: next }));
  };
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<string>("");

  const set = <K extends keyof HostInput>(k: K, v: HostInput[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    try {
      if (editingId) await api.updateHost(editingId, form);
      else await api.addHost(form);
      onClose();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setTestResult(t("Перевіряю з'єднання…"));
    try {
      const r = await api.testHost(form);
      setTestResult(r.ok ? `✓ ${t("З'єднання ОК")} · ${r.output.split("\n").pop()}` : t("Не вдалося виконати команду"));
    } catch (e) {
      setTestResult(`✗ ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={editingId ? t("Редагувати хост") : t("Додати хост")} onClose={onClose}>
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-4">
          <TextInput label={t("Назва (як показувати)")} value={form.name} onChange={(v) => set("name", v)} placeholder="vps-01" />
          <TextInput label={t("Адреса (IP або домен)")} value={form.host} onChange={(v) => set("host", v)} placeholder="203.0.113.10" />
        </div>
        <div className="grid grid-cols-3 gap-4">
          <TextInput label={t("Порт")} value={String(form.port)} onChange={(v) => set("port", parseInt(v, 10) || 22)} />
          <TextInput label={t("Користувач")} value={form.user} onChange={(v) => set("user", v)} placeholder="root" />
          <TextInput
            label={t("Інтервал, с")}
            value={String(form.interval)}
            onChange={(v) => set("interval", parseInt(v, 10) || 5)}
          />
        </div>

        <div>
          <div className="eyebrow mb-2">{t("Автентифікація")}</div>
          <div className="flex gap-2">
            <GhostButton active={form.authType === "key"} onClick={() => set("authType", "key")}>
              {t("SSH-ключ (радимо)")}
            </GhostButton>
            <GhostButton active={form.authType === "password"} onClick={() => set("authType", "password")}>
              {t("Пароль")}
            </GhostButton>
          </div>
        </div>

        {form.authType === "key" ? (
          <div className="grid gap-4">
            <TextInput
              label={t("Шлях до приватного ключа")}
              value={form.keyPath}
              onChange={(v) => set("keyPath", v)}
              placeholder="C:\Users\User\.ssh\id_ed25519"
            />
            <TextInput
              label={t("Пароль ключа (якщо є)")}
              type="password"
              value={form.passphrase}
              onChange={(v) => set("passphrase", v)}
            />
          </div>
        ) : (
          <TextInput
            label={editingId ? t("Пароль (порожньо — лишити старий)") : t("Пароль")}
            type="password"
            value={form.password}
            onChange={(v) => set("password", v)}
          />
        )}

        <TextInput label={t("Теги (через кому)")} value={(form.tags ?? []).join(", ")} onChange={(v) => set("tags", v.split(",").map((x) => x.trim()).filter(Boolean))} placeholder="prod, web, eu-west" />

        <button type="button" onClick={() => setAdvanced((v) => !v)} className="flex items-center gap-2 text-left text-[14px] font-medium text-[var(--primary)]">
          {advanced ? "−" : "+"} {t("Маршрут і приватність (бастіон, проксі, Tor)")}
        </button>
        {advanced && (
          <div className="grid gap-4 rounded-2xl bg-[var(--surface-raised)] p-4">
            <label className="block">
              <div className="mb-1.5 text-[13.5px] font-medium text-foreground/85">{t("Бастіон (jump host)")}</div>
              <select value={form.jumpHostId ?? ""} onChange={(e) => set("jumpHostId", e.target.value)} className="h-10 w-full rounded-xl border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[14.5px] outline-none">
                <option value="">{t("Без бастіону")}</option>
                {otherHosts.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
            </label>
            {!form.jumpHostId && (
              <>
                <div className="flex flex-wrap gap-2">
                  {(["none", "socks5", "http"] as const).map((ty) => (
                    <GhostButton key={ty} active={proxy.type === ty} onClick={() => setProxy({ type: ty, port: ty === "socks5" ? proxy.port || 9050 : ty === "http" ? proxy.port || 8080 : 0, host: ty === "none" ? "" : proxy.host || "127.0.0.1" })}>
                      {ty === "none" ? t("Глобальний маршрут") : ty === "socks5" ? "SOCKS5 / Tor" : "HTTP CONNECT"}
                    </GhostButton>
                  ))}
                </div>
                {proxy.type !== "none" && (
                  <div className="grid grid-cols-3 gap-3">
                    <TextInput label={t("Адреса проксі")} value={proxy.host} onChange={(v) => setProxy({ host: v })} />
                    <TextInput label={t("Порт")} value={String(proxy.port || "")} onChange={(v) => setProxy({ port: parseInt(v, 10) || 0 })} />
                    <TextInput label={t("Користувач")} value={proxy.user} onChange={(v) => setProxy({ user: v })} />
                    <div className="col-span-3">
                      <TextInput label={t("Пароль проксі (порожньо — лишити)")} type="password" value={proxy.pass ?? ""} onChange={(v) => setProxy({ pass: v })} />
                    </div>
                  </div>
                )}
              </>
            )}
            {hostKey && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="text-muted-foreground">
                  {t("Закріплений ключ")}: <span className="mono text-foreground">{hostKey}</span>
                </span>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={!!form.resetHostKey} onChange={(e) => set("resetHostKey", e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
                  {t("Скинути (сервер перевстановлено)")}
                </label>
              </div>
            )}
          </div>
        )}

        <button type="button" onClick={() => setAlerts((v) => !v)} aria-expanded={alerts} className="flex items-center gap-2 text-left text-[14px] font-medium text-[var(--primary)]">
          {alerts ? "−" : "+"} {t("Власні пороги сповіщень")}
        </button>
        {alerts && (
          <div className="grid gap-4 rounded-2xl bg-[var(--surface-raised)] p-4">
            <label className="flex items-center gap-2 text-[14px]">
              <input type="checkbox" checked={health.enabled === false} onChange={(e) => setForm((f) => { const { enabled: _old, ...rest } = health; return { ...f, health: e.target.checked ? { ...rest, enabled: false } : rest }; })} className="h-4 w-4 accent-[var(--primary)]" />
              {t("Не сповіщати про стан цього хоста")}
            </label>
            {health.enabled !== false && (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {([["cpu", "CPU, %"], ["mem", `${t("Памʼять")}, %`], ["swap", "Swap, %"], ["disk", `${t("Диск")}, %`], ["inode", "Inode, %"], ["forMin", t("Довше ніж, хв")], ["offlineMin", t("Без звʼязку, хв")]] as const).map(([k, label]) => (
                    <TextInput key={k} label={label} value={health[k] === undefined ? "" : String(health[k])} onChange={(v) => setLimit(k, v)} />
                  ))}
                </div>
                <p className="text-[13px] leading-snug text-muted-foreground">{t("Порожнє поле — діє загальне значення з налаштувань. 0 — цю перевірку вимкнено.")}</p>
              </>
            )}
          </div>
        )}

        {testResult && (
          <div className="mono rounded-md border border-[var(--hairline)] px-3 py-2 text-[12.5px] text-muted-foreground">
            {testResult}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-[var(--hairline)] pt-4">
          <GhostButton onClick={test} disabled={busy}>
            <Plug className="h-3 w-3" /> {t("Перевірити з'єднання")}
          </GhostButton>
          <div className="flex gap-2">
            <GhostButton onClick={onClose}>{t("Скасувати")}</GhostButton>
            <PrimaryButton onClick={submit} disabled={busy}>
              {editingId ? t("Зберегти") : t("Додати")}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}
