// «Хости» (#/infra/hosts): керування списком серверів — адреса, спосіб входу, маршрут, теги; додати, імпортувати, редагувати, прибрати.
// Моніторинг (стан, інциденти, навантаження) — на екрані «Сервери й агенти»; тут лише підключення.
import { FileKey2, Pencil, Plus, Trash2 } from "lucide-react";
import { useAppState } from "@/lib/api";
import { pluralIdxFor } from "@/lib/threatsUi";
import { useI18n } from "@/lib/i18n";
import { fmtUptime, fmtWhen, type HostState } from "@/lib/types";
import { alertText } from "@/lib/health";
import { Button, EntityTag, PageTitle, StatusLabel, TextLink, Widget, tableCls, tdCls, thCls, trCls } from "@/components/kit";
import { useHostDialogs } from "@/components/servers/HostDialogs";
import { loadValues, osLabel, routeKind } from "@/components/servers/logic.js";
import { useRouteLocked } from "@/components/servers/useRouteLocked";
import { LoadBar } from "@/components/servers/parts";


export default function Hosts() {
  const { hosts } = useAppState();
  const { t, lang } = useI18n();
  const dlg = useHostDialogs(hosts);
  const routeLocked = useRouteLocked();
  const forms = [t("сервер"), t("сервери"), t("серверів")];
  const byId = new Map(hosts.map((h) => [h.id, h]));
  const online = hosts.filter((h) => h.status === "online").length;

  const route = (h: HostState) => {
    const k = routeKind(h, routeLocked);
    if (k === "bastion") return `${t("Через бастіон")} ${byId.get(h.jumpHostId ?? "")?.name ?? ""}`.trim();
    if (k === "proxy") return `${t("Через проксі")} ${h.proxy?.type ?? ""}`.trim();
    return t("Глобальний маршрут"); // власного проксі чи бастіону немає: діє те, що задано в налаштуваннях
  };

  return (
    <>
      <PageTitle
        title="Хости"
        subtitle={hosts.length ? `${hosts.length} ${forms[pluralIdxFor(lang, hosts.length)]} · ${online} ${t("на звʼязку")} · ${t("ключ або пароль лишаються тільки на цьому ПК")}` : t("Кожен сервер, доступний по SSH. Ключ або пароль — дані лишаються тільки на цьому ПК.")}
        actions={
          <>
            <Button icon={FileKey2} onClick={dlg.importSsh}>{t("Імпорт з ~/.ssh/config")}</Button>
            <Button variant="primary" icon={Plus} onClick={dlg.add}>{t("Додати сервер")}</Button>
          </>
        }
      />

      <Widget title="Інвентар серверів" caption="Як Glinko підключається до кожного сервера" more={{ label: "Стан серверів", to: "edr/endpoints" }} flush>
        {hosts.length === 0 ? (
          <div className="px-5 pb-8 pt-4 text-center text-[14px] text-muted-foreground">
            <p>{t("Поки що порожньо. Натисни «Додати сервер» і вкажи адресу сервера.")}</p>
            <p className="mb-4 mt-1">{t("Якщо ти вже заходиш на сервери через ssh, список можна взяти з ~/.ssh/config.")}</p>
            <Button icon={FileKey2} onClick={dlg.importSsh}>{t("Імпорт з ~/.ssh/config")}</Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableCls}>
              <thead>
                <tr>
                  <th scope="col" className={`${thCls} pl-5`}>{t("Хост")}</th>
                  <th scope="col" className={thCls}>{t("Звʼязок")}</th>
                  <th scope="col" className={thCls}>{t("Навантаження")}</th>
                  <th scope="col" className={thCls}>{t("Підключення")}</th>
                  <th scope="col" className={thCls}>{t("Контейнери · аптайм")}</th>
                  <th scope="col" className={`${thCls} pr-5 text-right`}>{t("Дії")}</th>
                </tr>
              </thead>
              <tbody>
                {hosts.map((h) => {
                  const load = loadValues(h);
                  const alerts = (h.alerts ?? []).map((a) => alertText(a, t));
                  const running = h.containers.filter((c) => c.state === "running").length;
                  return (
                    <tr key={h.id} className={trCls(false, false)}>
                      <td className={`${tdCls} pl-5`}>
                        <div className="max-w-[230px]">
                          <div className="truncate font-mono text-[13.5px] font-semibold text-[var(--fg-display)]">{h.name}</div>
                          <div className="truncate font-mono text-[12px] text-muted-foreground">
                            {h.user}@{h.host}:{h.port}
                          </div>
                          <div className="truncate text-[12px] text-muted-foreground">{osLabel(h) ?? t("ОС невідома")}</div>
                          {!!h.tags?.length && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {h.tags.map((tg) => (
                                <EntityTag key={tg}>{tg}</EntityTag>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className={`${tdCls} whitespace-nowrap`}>
                        {h.status === "online" ? (
                          <StatusLabel tone="ok">{t("На звʼязку")}</StatusLabel>
                        ) : h.status === "connecting" ? (
                          <StatusLabel tone="idle">{t("Підключення")}</StatusLabel>
                        ) : (
                          <StatusLabel tone="bad">{t("Немає звʼязку")}</StatusLabel>
                        )}
                        <div className="mt-0.5 text-[12px] text-muted-foreground">{h.updatedAt ? fmtWhen(h.updatedAt) : "—"}</div>
                        {alerts.length > 0 && (
                          <div className="mt-0.5 max-w-[170px] truncate text-[12px] font-medium text-[var(--warning)]" title={alerts.join(", ")}>
                            {alerts.join(", ")}
                          </div>
                        )}
                        {h.status !== "online" && h.error && (
                          <div className="mt-0.5 max-w-[170px] truncate text-[12px] text-muted-foreground" title={t(h.error)}>
                            {t(h.error)}
                          </div>
                        )}
                      </td>
                      <td className={tdCls}>
                        <div className="flex w-[190px] gap-3">
                          <LoadBar label="CPU" kind="cpu" value={load.cpu} />
                          <LoadBar label="RAM" kind="mem" value={load.mem} />
                          <LoadBar label={t("Диск")} kind="disk" value={load.disk} />
                        </div>
                      </td>
                      <td className={`${tdCls} text-[13px]`}>
                        <div>{h.authType === "key" ? t("SSH-ключ") : t("Пароль")}</div>
                        <div className="text-[12px] text-muted-foreground">
                          {route(h)} · {h.interval} {t("с")}
                        </div>
                        <div className="text-[12px] text-muted-foreground">{h.hostKey ? t("ключ сервера закріплено") : t("ключ сервера ще не закріплено")}</div>
                      </td>
                      <td className={`${tdCls} text-[13px] tabular-nums`}>
                        <div>
                          {h.status === "online" && h.containers.length > 0 ? (
                            <>
                              {running}
                              <span className="text-muted-foreground"> / {h.containers.length}</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </div>
                        <div className="text-[12px] text-muted-foreground">{h.metrics && h.status === "online" ? fmtUptime(h.metrics.uptimeSec) : "—"}</div>
                      </td>
                      <td className={`${tdCls} pr-5`}>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button icon={Pencil} onClick={() => dlg.edit(h)} aria-label={`${t("Редагувати")} ${h.name}`}>
                            {t("Редагувати")}
                          </Button>
                          <Button icon={Trash2} onClick={() => dlg.remove(h)} aria-label={`${t("Видалити")} ${h.name}`} title={t("Видалити")} className="!px-2.5" />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Widget>
      <div className="mt-3 text-[12.5px] text-muted-foreground">
        {t("Агенти на серверах необовʼязкові.")} <TextLink to="edr/agents">{t("Агенти")}</TextLink>
      </div>

      {dlg.dialogs}
    </>
  );
}
