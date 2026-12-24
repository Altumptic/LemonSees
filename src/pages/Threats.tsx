// «Атаки й загрози»: карта джерел, профіль атак (що підбирають, коли, кого) і таблиця атакуючих.
// Дані — з журналів входу серверів за 48 год (api.threats). Нічого не вигадується: чого двигун не знає (порти, спосіб входу,
// «заблоковано»), на екрані немає. Невідоме — «—».
import { useEffect, useMemo, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { useEnvironment } from "@/lib/shell";
import { fmtWhen, type SocConfig } from "@/lib/types";
import { go } from "@/nav";
import {
  AlertStrip,
  BarRow,
  Button,
  Delta,
  EntityTag,
  FilterSelect,
  MiniBars,
  PageTitle,
  StatTile,
  StatusLabel,
  TextLink,
  Unknown,
  Widget,
  fmtNumber,
  tableCls,
  tdCls,
  thCls,
  trCls,
  type Tone,
} from "@/components/kit";
import AttackMap, { MapLegend } from "@/components/threats/AttackMap";
import { useThreats } from "@/components/threats/useThreats";
import {
  attackerState,
  attackersCsv,
  busiestHourOfDay,
  filterByCountry,
  hourOfDay,
  peakHour,
  pluralIdxFor,
  regionName,
  sharePct,
  trend24,
  type AttackerState,
  type MergedAttacker,
} from "@/lib/threatsUi";

const TOP_ROWS = 10;
const TOP_COUNTRIES = 8;

const STATE_TONE: Record<AttackerState, Tone> = { suspect: "bad", trusted: "ok", watching: "warn" };
const STATE_TEXT: Record<AttackerState, string> = { suspect: "Підозрілий вхід", trusted: "Довірений", watching: "Спостерігаємо" };

const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

export default function ThreatsPage() {
  const { t, lang } = useI18n();
  const { settings } = useSettings();
  const env = useEnvironment();
  const hosts = env.hosts;

  const [scope, setScope] = useState("all");
  const [cc, setCc] = useState<string | null>(null);
  const [selIp, setSelIp] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [allCountries, setAllCountries] = useState(false);
  const [allow, setAllow] = useState<string[]>([]);
  const [confirmIp, setConfirmIp] = useState<string | null>(null);
  const [allowMsg, setAllowMsg] = useState("");
  const [saving, setSaving] = useState(false);

  // якщо вибраного сервера вже немає (змінили середовище), повертаємось до «усі»
  useEffect(() => {
    if (scope !== "all" && !hosts.some((h) => h.id === scope)) setScope("all");
  }, [hosts, scope]);

  const th = useThreats(hosts, scope, settings.geoip);
  const m = th.merged;

  useEffect(() => {
    api.getSoc().then((s) => setAllow(s.suspectAllow ?? [])).catch(() => {});
  }, []);

  // форми: [1 · 21, 2–4, 5+] (ключі перекладено: перший — однина, інші — множина; див. pluralIdxFor)
  const pl = (n: number, forms: [string, string, string]) => t(forms[pluralIdxFor(lang, n)]);

  const suspectIps = useMemo(() => new Set(m.suspects.map((s) => s.ip)), [m.suspects]);
  const stateOf = (ip: string) => attackerState(ip, suspectIps, allow);

  const list = useMemo(() => filterByCountry(m.attackers, cc), [m.attackers, cc]);
  const rows = showAll ? list : list.slice(0, TOP_ROWS);
  const selected: MergedAttacker | null = list.find((a) => a.ip === selIp) ?? list[0] ?? null;
  const hasGeo = m.attackers.some((a) => a.geo);

  // Жоден читабельний журнал: нуль нижче не означає, що атак немає (інваріант 7)
  // Так само, якщо жоден сервер не віддав звіт (усі поза мережею або запити не вдалися): це «невідомо», а не «0 спроб».
  const blind = th.parts.length === 0 || (m.source === "denied" && m.total === 0);
  const total = blind ? null : m.total;

  const maxAttempts = m.attackers[0]?.count ?? 1;
  const topUser = m.users[0];
  const usersSum = m.users.reduce((s, u) => s + u.count, 0);
  const trend = trend24(m.hourly);
  const peak = peakHour(m.hourly, m.at);
  const byHour = useMemo(() => hourOfDay(m.hourly, m.at), [m.hourly, m.at]);
  const busiest = busiestHourOfDay(byHour);
  const top3 = m.attackers.slice(0, 3).reduce((s, a) => s + a.count, 0);
  const acceptedTotal = m.accepted.reduce((s, a) => s + a.count, 0);
  const topTarget = m.targets[0] && m.targets[0].count > 0 ? m.targets[0] : null;
  const last24 = m.hourly.slice(-24);

  const problems = th.parts.filter((p) => (p.report.source ?? "ok") !== "ok");
  const hasWindows = (names: string[]) => hosts.some((h) => names.includes(h.name) && h.metrics?.os === "windows");
  const hasUnix = (names: string[]) => hosts.some((h) => names.includes(h.name) && h.metrics?.os !== "windows");

  const exportCsv = () => {
    const blob = new Blob([attackersCsv(list, stateOf)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "glinko-attackers.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const addToAllow = async (ip: string) => {
    setSaving(true);
    setAllowMsg("");
    try {
      const cfg: SocConfig = await api.getSoc();
      const cur = cfg.suspectAllow ?? [];
      const next = cur.includes(ip) ? cur : [...cur, ip];
      const saved = await api.setSoc({ ...cfg, suspectAllow: next });
      setAllow(saved.suspectAllow ?? next);
      setConfirmIp(null);
    } catch (e) {
      setAllowMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  /* ---------- порожні стани ---------- */
  if (hosts.length === 0) {
    return (
      <>
        <PageTitle title="Атаки й загрози" subtitle="Звідки атакують, що підбирають і хто найактивніший." />
        <Widget title="Немає серверів" caption="Додайте сервер, щоб бачити атаки на нього.">
          <Button variant="primary" onClick={() => go("infra/hosts")}>{t("Додати сервер")}</Button>
        </Widget>
      </>
    );
  }

  const subtitle = !th.loaded
    ? t("Збираю дані з журналів входу…")
    : [
        `${blind ? "—" : fmtNumber(m.uniqueIps)} IP${m.countries.length ? ` ${t("з")} ${fmtNumber(m.countries.length)} ${pl(m.countries.length, ["країни", "країн", "країн"])}` : ""}`,
        total == null ? `${t("спроб входу")}: —` : `${fmtNumber(total)} ${pl(total, ["спроба входу", "спроби входу", "спроб входу"])} ${t("за 48 год")}`,
        topTarget ? `${t("найактивніша ціль")}: ${topTarget.name}` : "",
      ]
        .filter(Boolean)
        .join(" · ");

  const serverOptions = [{ id: "all", label: "усі" }, ...hosts.map((h) => ({ id: h.id, label: h.name }))];

  return (
    <>
      <PageTitle
        title="Атаки й загрози"
        subtitle={subtitle}
        actions={
          <>
            {hosts.length > 1 && <FilterSelect label="Сервер" value={scope} options={serverOptions} onChange={setScope} />}
            <Button icon={Download} onClick={exportCsv} disabled={list.length === 0}>{t("Експорт CSV")}</Button>
            <Button icon={RefreshCw} onClick={() => void th.refresh()} disabled={th.busy} aria-label={t("Оновити")}>
              {th.busy ? t("Сканую…") : t("Оновити")}
            </Button>
          </>
        }
      />

      {m.suspects.length > 0 && (
        <AlertStrip
          title="Є успішний вхід після серії невдалих спроб"
          action={<Button variant="dark" onClick={() => go(`cti/investigate?ip=${encodeURIComponent(m.suspects[0].ip)}`)}>{t("Розібрати")}</Button>}
        >
          <span className="font-mono text-[13px]">{m.suspects[0].user}@{m.suspects[0].ip}</span> · {fmtNumber(m.suspects[0].failures_before)} {t("невдалих до входу")} · {m.suspects[0].hostName}
          {m.suspects.length > 1 && <> · +{fmtNumber(m.suspects.length - 1)}</>}. {t("Перевірте негайно: чи це ви?")}
        </AlertStrip>
      )}

      {problems.length > 0 && (
        <AlertStrip tone="warning" title={problems.some((p) => p.report.source === "denied") ? "Журнал входів недоступний" : "Видно лише частину журналів входу"}>
          <span className="font-mono text-[13px]">{problems.map((p) => p.hostName).join(", ")}</span>.{" "}
          {hasWindows(problems.map((p) => p.hostName)) && <>{t("Щоб бачити спроби входу, обліковий запис має входити до групи «Читачі журналу подій» (Event Log Readers) або бути адміністратором. Нуль нижче не означає, що атак немає.")} </>}
          {hasUnix(problems.map((p) => p.hostName)) && t("Щоб бачити спроби входу, обліковий запис має входити до групи adm чи systemd-journal або мати sudo без пароля. Нуль нижче не означає, що атак немає.")}
        </AlertStrip>
      )}

      {th.failures.length > 0 && (
        <AlertStrip tone="warning" title="Не вдалося отримати дані з частини серверів">
          <span className="font-mono text-[13px]">{th.failures.map((f) => f.name).join(", ")}</span>. {t("Вони не враховані в цифрах нижче.")}
          {th.failures.find((f) => f.message)?.message && <span className="ml-1 font-mono text-[12.5px] text-muted-foreground">{th.failures.find((f) => f.message)!.message}</span>}
        </AlertStrip>
      )}

      {!th.loaded ? (
        <Widget title="Збираю дані" caption="Читаю журнали входу на серверах. Це може тривати кілька секунд.">
          <div className="h-40" aria-busy="true" />
        </Widget>
      ) : (
        <div className="space-y-4">
          {/* 1. Чотири різні показники */}
          <div className="grid grid-cols-1 gap-[var(--gap)] sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              label="Спроб входу за 48 год"
              value={total == null ? <Unknown /> : fmtNumber(total)}
              delta={trend != null ? <Delta value={trend} unit="%" good="down" /> : undefined}
              chart={last24.length > 1 ? <MiniBars data={last24} height={30} color={(v) => (peak && v === peak.count ? "var(--chart-blocked)" : v >= (peak?.count ?? 1) * 0.6 ? "var(--chart-suspicious)" : "var(--chart-normal)")} label={t("Спроб за останні 24 години по годинах")} /> : undefined}
              caption={trend != null ? t("остання доба проти попередньої") : peak ? `${t("пік")}: ${hh(new Date(peak.startMs).getHours())} · ${fmtNumber(peak.count)} ${t("за годину")}` : t("динаміки за добу ще немає")}
            />
            <StatTile
              label="Джерел атак"
              value={blind ? <Unknown /> : fmtNumber(m.uniqueIps)}
              unit="IP"
              chart={m.attackers.length > 1 ? <MiniBars data={m.attackers.slice(0, 16).map((a) => a.count)} height={30} color="var(--chart-suspicious)" label={t("Спроб від найактивніших адрес")} /> : undefined}
              caption={
                m.countries.length > 0
                  ? `${t("з")} ${fmtNumber(m.countries.length)} ${pl(m.countries.length, ["країни", "країн", "країн"])}${top3 > 0 && m.total > 0 ? ` · ${t("три найактивніші дають")} ${sharePct(top3, m.total)}%` : ""}`
                  : t("країни невідомі: гео-IP вимкнено")
              }
            />
            <StatTile
              label="Найчастіше підбирають логін"
              value={topUser ? <span className="font-mono text-[24px]">{topUser.user}</span> : <Unknown />}
              chart={m.users.length > 1 ? <MiniBars data={m.users.slice(0, 8).map((u) => u.count)} height={30} color="var(--chart-suspicious)" label={t("Спроб за логінами")} /> : undefined}
              caption={topUser ? `${sharePct(topUser.count, usersSum)}% ${t("спроб")} · ${t("усього логінів")}: ${fmtNumber(m.users.length)}` : t("логінів у журналі немає")}
            />
            <StatTile
              label="Успішні входи"
              value={blind ? <Unknown /> : fmtNumber(acceptedTotal)}
              delta={m.suspects.length > 0 ? <span className="text-[12.5px] font-semibold text-[var(--danger)]">{t("підозрілих")}: {fmtNumber(m.suspects.length)}</span> : undefined}
              caption={blind ? t("журнал входів недоступний") : `${t("з")} ${fmtNumber(m.accepted.length)} ${pl(m.accepted.length, ["адреси", "адрес", "адрес"])}${m.suspects.length === 0 ? ` · ${t("підозрілих немає")}` : ""}`}
            />
          </div>

          {/* 2. Карта і країни */}
          <div className="grid grid-cols-1 gap-[var(--gap)] xl:grid-cols-3">
            <Widget
              className="xl:col-span-2"
              title="Звідки атакують"
              caption="Одна кружка — країна. Натисніть її, щоб показати лише ці адреси в таблиці нижче."
              right={cc ? <button type="button" onClick={() => setCc(null)} className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[var(--r-tag)] bg-[var(--code-bg)] px-2.5 text-[13px] text-[var(--foreground)] hover:bg-[var(--hairline)]" aria-label={`${t("Скинути фільтр країни")}: ${regionName(cc, lang)}`}>{regionName(cc, lang)} <span aria-hidden>×</span></button> : undefined}
            >
              {hasGeo ? (
                <>
                  <AttackMap attackers={m.attackers} selected={cc} onSelect={setCc} />
                  <div className="mt-3"><MapLegend /></div>
                </>
              ) : (
                <div className="rounded-[var(--r-btn)] border border-dashed border-[var(--hairline-strong)] px-5 py-10 text-center">
                  <div className="text-[14px] font-medium text-[var(--fg-display)]">{t("Країни атакуючих невідомі")}</div>
                  <p className="mx-auto mt-1 max-w-[420px] text-[13px] text-muted-foreground">{t("Гео-IP вимкнено. Увімкніть його в Налаштуваннях: тоді публічні IP атакуючих (лише вони) надсилатимуться в сервіс геолокації.")}</p>
                  <div className="mt-3"><Button onClick={() => go("system/settings")}>{t("Відкрити налаштування")}</Button></div>
                </div>
              )}
            </Widget>

            <Widget
              title="Країни"
              caption="За кількістю спроб входу"
              more={m.countries.length > TOP_COUNTRIES ? { label: allCountries ? "Менше" : `${t("Усі")} ${m.countries.length}`, onClick: () => setAllCountries((v) => !v) } : undefined}
            >
              {m.countries.length === 0 ? (
                <p className="py-6 text-center text-[13.5px] text-muted-foreground">{hasGeo ? t("Немає даних") : t("Увімкніть гео-IP")}</p>
              ) : (
                <ul>
                  {(allCountries ? m.countries : m.countries.slice(0, TOP_COUNTRIES)).map((c) => {
                    const on = cc === c.cc;
                    return (
                      <li key={c.cc}>
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => setCc(on ? null : c.cc)}
                          className={cx("block w-full rounded-[var(--r-mid)] px-2 text-left hover:bg-[var(--hover)]", on && "bg-[var(--row-selected)] hover:bg-[var(--row-selected)]")}
                        >
                          <BarRow prefix={c.cc} label={regionName(c.cc, lang, c.country)} sub={c.ips ? `${c.ips} IP` : undefined} value={c.count} max={m.countries[0].count} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Widget>
          </div>

          {/* 3. Атакуючі: таблиця й картка вибраного */}
          <div className="grid grid-cols-1 gap-[var(--gap)] xl:grid-cols-3">
            <Widget
              className="xl:col-span-2"
              flush
              title="Хто атакує"
              caption={cc ? `${t("Адреси з країни")}: ${regionName(cc, lang)}. ${t("Натисніть адресу, щоб побачити подробиці.")}` : "Адреси, з яких найчастіше підбирають вхід. Натисніть адресу, щоб побачити подробиці."}
              right={<span className="text-[12.5px] text-muted-foreground">{t("оновлено")} {fmtWhen(m.at)}</span>}
            >
              {list.length === 0 ? (
                <p className="px-5 pb-6 pt-2 text-[13.5px] text-muted-foreground">{blind ? t("Журнал входів недоступний, тому не можна сказати, чи були атаки.") : cc ? t("З цієї країни атак не зафіксовано.") : t("Атак не зафіксовано.")}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className={tableCls}>
                    <caption className="sr-only">{t("Адреси, з яких підбирають вхід")}</caption>
                    <thead>
                      <tr>
                        <th scope="col" className={cx(thCls, "pl-5")}>{t("Адреса")}</th>
                        <th scope="col" className={thCls}>{t("Спроб")}</th>
                        <th scope="col" className={thCls}>{t("Логінів")}</th>
                        <th scope="col" className={thCls}>{t("Стан")}</th>
                        <th scope="col" className={cx(thCls, "pr-5")}>{t("Остання спроба")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((a) => {
                        const on = selected?.ip === a.ip;
                        const st = stateOf(a.ip);
                        return (
                          <tr key={a.ip} className={trCls(on)} onClick={() => setSelIp(a.ip)}>
                            <td className={cx(tdCls, "pl-5")}>
                              <button type="button" aria-pressed={on} onClick={(e) => { e.stopPropagation(); setSelIp(a.ip); }} className="block min-h-[34px] text-left font-mono text-[13.5px] font-medium text-[var(--fg-display)]">
                                {a.ip}
                              </button>
                              <div className="text-[12.5px] text-muted-foreground">{a.geo?.countryCode ? regionName(a.geo.countryCode, lang, a.geo.country) : a.private ? t("внутрішня адреса") : "—"}{a.geo?.city ? `, ${a.geo.city}` : ""}</div>
                            </td>
                            <td className={tdCls}>
                              <div className="font-semibold tabular-nums">{fmtNumber(a.count)}</div>
                              <div className="mt-1 h-[4px] w-24 overflow-hidden rounded-full bg-[var(--hairline-soft)]" aria-hidden>
                                <div className="h-full rounded-full" style={{ width: `${Math.max(3, (a.count / maxAttempts) * 100)}%`, background: "var(--chart-suspicious)" }} />
                              </div>
                            </td>
                            <td className={cx(tdCls, "tabular-nums")}>{a.users != null ? fmtNumber(a.users) : <Unknown />}</td>
                            <td className={tdCls}><StatusLabel tone={STATE_TONE[st]}>{STATE_TEXT[st]}</StatusLabel></td>
                            <td className={cx(tdCls, "pr-5 text-muted-foreground")}>{a.lastMs ? fmtWhen(a.lastMs) : <Unknown />}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {list.length > TOP_ROWS && (
                <div className="border-t border-[var(--hairline-soft)] px-5 py-1.5">
                  <TextLink onClick={() => setShowAll((v) => !v)}>{showAll ? "Показати лише топ" : `${t("Показати всі")} ${list.length}`}</TextLink>
                </div>
              )}
              {m.truncated && <p className="px-5 pb-3 text-[12.5px] text-muted-foreground">{t("Журнал обрізано: показано найбільші джерела.")}</p>}
            </Widget>

            <Widget title={selected ? selected.ip : "Адреса"} caption={selected ? undefined : "Оберіть адресу в таблиці"}>
              {selected ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusLabel tone={STATE_TONE[stateOf(selected.ip)]}>{STATE_TEXT[stateOf(selected.ip)]}</StatusLabel>
                    {selected.geo?.countryCode && <EntityTag>{selected.geo.countryCode}</EntityTag>}
                    {selected.private && <EntityTag>{t("внутрішня")}</EntityTag>}
                  </div>
                  <p className="text-[13.5px] leading-snug text-[var(--foreground)]">
                    {fmtNumber(selected.count)} {pl(selected.count, ["невдала спроба входу", "невдалі спроби входу", "невдалих спроб входу"])}
                    {selected.users != null && <>, {fmtNumber(selected.users)} {pl(selected.users, ["логін", "логіни", "логінів"])}</>}
                    {selected.geo && (selected.geo.country || selected.geo.isp) && <span className="text-muted-foreground"> · {[selected.geo.city, selected.geo.country].filter(Boolean).join(", ")}{selected.geo.isp ? ` · ${selected.geo.isp}` : ""}</span>}
                  </p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
                    <div><dt className="text-muted-foreground">{t("Перша спроба")}</dt><dd className="mt-0.5">{selected.firstMs ? fmtWhen(selected.firstMs) : <Unknown />}</dd></div>
                    <div><dt className="text-muted-foreground">{t("Остання спроба")}</dt><dd className="mt-0.5">{selected.lastMs ? fmtWhen(selected.lastMs) : <Unknown />}</dd></div>
                  </dl>
                  {selected.hosts.length > 0 && (
                    <div>
                      <div className="mb-1 text-[13px] text-muted-foreground">{t("Які сервери атакує")}</div>
                      {[...selected.hosts].sort((x, y) => y.count - x.count).map((h, _i, all) => (
                        <BarRow key={h.id} mono label={h.name} value={h.count} max={all[0].count || 1} />
                      ))}
                    </div>
                  )}
                  <div className="space-y-2">
                    <Button variant="dark" block onClick={() => go(`cti/investigate?ip=${encodeURIComponent(selected.ip)}`)}>{t("Розслідувати IP")}</Button>
                    {stateOf(selected.ip) === "trusted" ? (
                      <p className="text-[12.5px] text-muted-foreground">{t("Адреса в списку «Не сповіщати про входи з адрес»: інцидент про підозрілий вхід з неї не створюється.")}</p>
                    ) : confirmIp === selected.ip ? (
                      <div className="rounded-[var(--r-btn)] border border-[var(--hairline)] bg-[var(--surface-raised)] p-3">
                        <p className="text-[12.5px] text-[var(--foreground)]">{t("Інциденти про підозрілий вхід з цієї адреси більше не створюватимуться. Атаки лишаться в журналі. Список можна змінити в Налаштуваннях.")}</p>
                        <div className="mt-2 flex gap-2">
                          <Button variant="dark" disabled={saving} onClick={() => void addToAllow(selected.ip)}>{t("Підтвердити")}</Button>
                          <Button onClick={() => setConfirmIp(null)}>{t("Скасувати")}</Button>
                        </div>
                        {allowMsg && <p role="alert" className="mt-2 font-mono text-[12.5px] text-[var(--danger)]">{allowMsg}</p>}
                      </div>
                    ) : (
                      <Button block onClick={() => { setConfirmIp(selected.ip); setAllowMsg(""); }}>{t("Не сповіщати про цю адресу")}</Button>
                    )}
                  </div>
                </div>
              ) : null}
            </Widget>
          </div>

          {/* 4. Профіль атак */}
          <Widget
            title="Профіль атак"
            caption="Що саме підбирають, коли й кого. Журнал входів за 48 годин, не залежить від періоду зверху."
          >
            {m.total === 0 && m.users.length === 0 ? (
              <p className="py-4 text-[13.5px] text-muted-foreground">{blind ? t("Журнал входів недоступний, профіль збудувати не можна.") : t("Атак не зафіксовано: профіль зʼявиться, щойно будуть спроби.")}</p>
            ) : (
              <>
                <p className="mb-4 text-[13.5px] text-[var(--foreground)]">
                  {[
                    topUser ? `${t("Найчастіше підбирають логін")} «${topUser.user}» (${sharePct(topUser.count, usersSum)}%)` : "",
                    busiest != null ? `${t("найактивніша година доби")}: ${hh(busiest)}` : "",
                    topTarget ? `${t("головна ціль")}: ${topTarget.name}` : "",
                  ]
                    .filter(Boolean)
                    .join("; ")}
                  .
                </p>
                <div className="grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-3">
                  <section aria-labelledby="prof-users">
                    <h3 id="prof-users" className="text-[13.5px] font-semibold text-[var(--fg-display)]">{t("Які логіни підбирають")}</h3>
                    <p className="mb-1 text-[12.5px] text-muted-foreground">{t("Імена користувачів у невдалих спробах")}</p>
                    {m.users.length === 0 ? <Unknown /> : m.users.slice(0, 6).map((u) => <BarRow key={u.user} mono label={u.user} value={u.count} max={m.users[0].count} />)}
                  </section>

                  <section aria-labelledby="prof-time">
                    <h3 id="prof-time" className="text-[13.5px] font-semibold text-[var(--fg-display)]">{t("Коли атакують")}</h3>
                    <p className="mb-2 text-[12.5px] text-muted-foreground">
                      {peak ? `${t("Пік")}: ${new Date(peak.startMs).toLocaleString(lang, { weekday: "short", hour: "2-digit", minute: "2-digit" })} · ${fmtNumber(peak.count)} ${t("за годину")}` : t("Спроб по годинах за 48 год")}
                    </p>
                    {m.hourly.length > 1 ? (
                      <>
                        <MiniBars data={m.hourly} height={84} gap={2} color={(v) => (peak && v === peak.count ? "var(--chart-blocked)" : peak && v >= peak.count * 0.6 ? "var(--chart-suspicious)" : "var(--chart-normal)")} label={t("Спроб по годинах за 48 годин")} />
                        <div className="mt-1 flex justify-between text-[12px] text-muted-foreground" aria-hidden><span>−48 {t("год")}</span><span>−24 {t("год")}</span><span>{t("зараз")}</span></div>
                      </>
                    ) : (
                      <Unknown />
                    )}
                  </section>

                  <section aria-labelledby="prof-hosts">
                    <h3 id="prof-hosts" className="text-[13.5px] font-semibold text-[var(--fg-display)]">{t("Які сервери під ударом")}</h3>
                    <p className="mb-1 text-[12.5px] text-muted-foreground">{t("Невдалих спроб входу на сервері")}</p>
                    {m.targets.length === 0 ? <Unknown /> : m.targets.slice(0, 6).map((h) => <BarRow key={h.id} mono label={h.name} value={h.count} max={m.targets[0].count || 1} />)}
                  </section>
                </div>
              </>
            )}
          </Widget>

          {/* 5. Успішні й підозрілі входи */}
          <div className={cx("grid grid-cols-1 gap-[var(--gap)]", m.suspects.length > 0 && "xl:grid-cols-2")}>
            {m.suspects.length > 0 && (
              <Widget title="Підозрілі входи" caption="Успішний вхід після серії невдалих спроб з тієї ж адреси. Перевірте негайно." flush>
                <ul className="px-5 pb-3">
                  {m.suspects.map((s) => (
                    <li key={`${s.hostName}|${s.ip}|${s.user}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-[var(--hairline-soft)] py-2 last:border-0">
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[13.5px]">{s.user}@{s.ip}</div>
                        <div className="text-[12.5px] text-muted-foreground">{s.method} · {fmtNumber(s.failures_before)} {t("невдалих до входу")} · {s.hostName}{s.accepted_ms ? ` · ${fmtWhen(s.accepted_ms)}` : ""}</div>
                      </div>
                      <TextLink onClick={() => go(`cti/investigate?ip=${encodeURIComponent(s.ip)}`)}>{t("Розслідувати")}</TextLink>
                    </li>
                  ))}
                </ul>
              </Widget>
            )}
            <Widget title="Успішні входи" caption="Звідки реально заходили. Перевірте, чи адреси вам знайомі." flush>
              {m.accepted.length === 0 ? (
                <p className="px-5 pb-5 text-[13.5px] text-muted-foreground">{blind ? t("Журнал входів недоступний.") : t("Успішних входів у журналі немає.")}</p>
              ) : (
                <ul className="px-5 pb-3">
                  {m.accepted.slice(0, 8).map((a) => (
                    <li key={`${a.ip}|${a.user ?? ""}|${a.method ?? ""}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-[var(--hairline-soft)] py-1.5 last:border-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <EntityTag kind="ip" onClick={() => go(`cti/investigate?ip=${encodeURIComponent(a.ip)}`)}>{a.ip}</EntityTag>
                        <span className="truncate text-[13px] text-muted-foreground">{a.user ? `${a.user}` : ""}{a.method ? ` · ${a.method}` : ""}{a.private ? ` · ${t("внутрішня адреса")}` : ""}</span>
                      </div>
                      <span className="text-[13px] tabular-nums text-[var(--foreground)]">{fmtNumber(a.count)} {t("входів")}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Widget>
          </div>

          <p className="pb-2 text-[12.5px] text-muted-foreground">
            {t("Автоінциденти вмикаються в Налаштуваннях. Гео-IP надсилає лише публічні IP атакуючих у сервіс геолокації.")}
          </p>
        </div>
      )}
    </>
  );
}
