// Форма «Додати сервер / Редагувати сервер» (SSH-хост). Усі поля й можливості попередньої форми збережено:
// ключ або пароль, бастіон, SOCKS5/Tor/HTTP-проксі, теги, власні пороги сповіщень, перевірка зʼєднання, скидання закріпленого ключа.
// Секрети лишаються в сховищі двигуна; тут вони лише вводяться й одразу йдуть у api.addHost/updateHost.
import { useState, type ReactNode } from "react";
import { Plug } from "lucide-react";
import { api } from "@/lib/api";
import { isDefaultKey } from "@/lib/sshimport";
import { useRouteLocked } from "./useRouteLocked";
import { useI18n } from "@/lib/i18n";
import type { HealthLimits, HostInput, HostState } from "@/lib/types";
import { Modal, TextInput } from "@/components/ui";
import { Button } from "@/components/kit";

export const EMPTY_HOST: HostInput = {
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

/** Початкові значення для редагування наявного хоста (паролі не повертаються з двигуна). */
export function hostToInput(h: HostState): HostInput {
  return {
    name: h.name,
    host: h.host,
    port: h.port,
    user: h.user,
    authType: h.authType,
    keyPath: h.keyPath,
    passphrase: "",
    password: "",
    interval: h.interval,
    jumpHostId: h.jumpHostId ?? "",
    proxy: h.proxy ? { type: h.proxy.type, host: h.proxy.host, port: h.proxy.port, user: h.proxy.user, pass: "" } : { type: "none", host: "", port: 0, user: "" },
    tags: h.tags ?? [],
    health: h.health ?? {},
  };
}

const selectCls = "h-10 w-full rounded-[var(--r-btn)] border border-[var(--control-border)] bg-[var(--surface)] px-3 text-[14px] outline-none focus:border-[var(--primary)]";
const toggleCls = "flex min-h-[34px] items-center gap-2 text-left text-[14px] font-medium text-[var(--link)]";

export default function HostForm({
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
  const routeLocked = useRouteLocked();
  const [error, setError] = useState("");

  const set = <K extends keyof HostInput>(k: K, v: HostInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      if (editingId) await api.updateHost(editingId, form);
      else await api.addHost(form);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setError("");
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
    <Modal title={editingId ? t("Редагувати сервер") : t("Додати сервер")} onClose={onClose}>
      <form
        className="grid gap-[var(--gap)]"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void submit();
        }}
      >
        <div className="grid grid-cols-2 gap-[var(--gap)]">
          <TextInput label={t("Назва (як показувати)")} value={form.name} onChange={(v) => set("name", v)} placeholder="vps-01" />
          <TextInput label={t("Адреса (IP або домен)")} value={form.host} onChange={(v) => set("host", v)} placeholder="203.0.113.10" />
        </div>
        <div className="grid grid-cols-3 gap-[var(--gap)]">
          <TextInput label={t("Порт")} value={String(form.port)} onChange={(v) => set("port", parseInt(v, 10) || 22)} />
          <TextInput label={t("Користувач")} value={form.user} onChange={(v) => set("user", v)} placeholder="root" />
          <TextInput label={t("Інтервал, с")} value={String(form.interval)} onChange={(v) => set("interval", parseInt(v, 10) || 5)} />
        </div>

        <div>
          <div className="mb-2 text-[13.5px] font-medium text-[var(--foreground)]">{t("Автентифікація")}</div>
          <div className="flex gap-2">
            <FilterButtonLike active={form.authType === "key"} onClick={() => set("authType", "key")}>
              {t("SSH-ключ (радимо)")}
            </FilterButtonLike>
            <FilterButtonLike active={form.authType === "password"} onClick={() => set("authType", "password")}>
              {t("Пароль")}
            </FilterButtonLike>
          </div>
        </div>

        {form.authType === "key" ? (
          <div className="grid gap-[var(--gap)]">
            <div>
              <TextInput label={t("Шлях до приватного ключа")} value={form.keyPath} onChange={(v) => set("keyPath", v)} placeholder="~/.ssh/id_ed25519" />
              {isDefaultKey(form.keyPath) && <p className="mt-1.5 text-[12.5px] text-muted-foreground">{t("Це типовий особистий ключ: за ним сервери можна повʼязати між собою й з тобою. Для Glinko краще окремий ключ.")}</p>}
            </div>
            <TextInput label={t("Пароль ключа (якщо є)")} type="password" value={form.passphrase} onChange={(v) => set("passphrase", v)} />
          </div>
        ) : (
          <TextInput label={editingId ? t("Пароль (порожньо — лишити старий)") : t("Пароль")} type="password" value={form.password} onChange={(v) => set("password", v)} />
        )}

        <TextInput label={t("Теги (через кому)")} value={(form.tags ?? []).join(", ")} onChange={(v) => set("tags", v.split(",").map((x) => x.trim()).filter(Boolean))} placeholder="prod, web, eu-west" />

        <button type="button" onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced} className={toggleCls}>
          {advanced ? "−" : "+"} {t("Маршрут і приватність (бастіон, проксі, Tor)")}
        </button>
        {advanced && (
          <div className="grid gap-[var(--gap)] rounded-[var(--r-card)] bg-[var(--surface-raised)] p-4">
            <label className="block">
              <div className="mb-1.5 text-[13.5px] font-medium text-[var(--foreground)]">{t("Бастіон (jump host)")}</div>
              <select value={form.jumpHostId ?? ""} onChange={(e) => set("jumpHostId", e.target.value)} className={selectCls}>
                <option value="">{t("Без бастіону")}</option>
                {otherHosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </label>
            {!form.jumpHostId && (
              <>
                <div className="flex flex-wrap gap-2">
                  {(["none", "socks5", "http"] as const).map((ty) => (
                    <FilterButtonLike
                      key={ty}
                      active={proxy.type === ty}
                      onClick={() => setProxy({ type: ty, port: ty === "socks5" ? proxy.port || 9050 : ty === "http" ? proxy.port || 8080 : 0, host: ty === "none" ? "" : proxy.host || "127.0.0.1" })}
                    >
                      {ty === "none" ? t("Глобальний маршрут") : ty === "socks5" ? "SOCKS5 / Tor" : "HTTP CONNECT"}
                    </FilterButtonLike>
                  ))}
                </div>
                {proxy.type !== "none" && (
                  <p className="text-[12.5px] text-muted-foreground">
                    {routeLocked ? t("Маршрут задано змінною GLINKO_SOCKS5: проксі окремого сервера не застосовується.") : t("Проксі сервера веде лише SSH: перевірки сайтів і гео-IP ідуть загальним маршрутом.")}
                  </p>
                )}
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
            <div>
              <TextInput label={t("Очікуваний відбиток ключа сервера (необовʼязково)")} value={form.expectedHostKey ?? ""} onChange={(v) => set("expectedHostKey", v)} placeholder="SHA256:…" />
              <p className="mt-1.5 text-[12.5px] text-muted-foreground">{t("Виконай на сервері ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub. Без відбитка перше підключення звіряється з твоїм known_hosts, а якщо запису немає — ключ закріплюється при першому контакті.")}</p>
            </div>
            {hostKey && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="text-muted-foreground">
                  {t("Закріплений ключ")}: <span className="font-mono text-[var(--foreground)]">{hostKey}</span>
                </span>
                <label className="flex min-h-[34px] items-center gap-2">
                  <input type="checkbox" checked={!!form.resetHostKey} onChange={(e) => set("resetHostKey", e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
                  {t("Скинути (сервер перевстановлено)")}
                </label>
              </div>
            )}
          </div>
        )}

        <button type="button" onClick={() => setAlerts((v) => !v)} aria-expanded={alerts} className={toggleCls}>
          {alerts ? "−" : "+"} {t("Власні пороги сповіщень")}
        </button>
        {alerts && (
          <div className="grid gap-[var(--gap)] rounded-[var(--r-card)] bg-[var(--surface-raised)] p-4">
            <label className="flex min-h-[34px] items-center gap-2 text-[14px]">
              <input
                type="checkbox"
                checked={health.enabled === false}
                onChange={(e) =>
                  setForm((f) => {
                    const { enabled: _old, ...rest } = health;
                    return { ...f, health: e.target.checked ? { ...rest, enabled: false } : rest };
                  })
                }
                className="h-4 w-4 accent-[var(--primary)]"
              />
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

        {testResult && <div className="rounded-[var(--r-mid)] border border-[var(--hairline)] px-3 py-2 font-mono text-[12.5px] text-muted-foreground">{testResult}</div>}
        {error && (
          <div role="alert" className="rounded-[var(--r-mid)] border border-[var(--alert-crit-border)] bg-[var(--alert-crit-bg)] px-3 py-2 text-[13.5px] text-[var(--foreground)]">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hairline)] pt-4">
          <Button icon={Plug} onClick={test} disabled={busy}>
            {t("Перевірити з'єднання")}
          </Button>
          <div className="flex gap-2">
            <Button onClick={onClose}>{t("Скасувати")}</Button>
            <Button variant="primary" type="submit" disabled={busy}>
              {editingId ? t("Зберегти") : t("Додати")}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** Перемикач-кнопка для вибору одного з варіантів у формі (без випадайки). */
function FilterButtonLike({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex min-h-[36px] items-center rounded-[var(--r-btn)] border px-3.5 text-[13.5px] transition-colors ${
        active ? "border-[var(--primary)] bg-[var(--row-selected)] font-semibold text-[var(--primary)]" : "border-[var(--control-border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-raised)]"
      }`}
    >
      {children}
    </button>
  );
}
