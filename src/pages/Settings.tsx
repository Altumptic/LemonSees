import { useEffect, useRef, useState, type ReactNode } from "react";
import { Activity,
  Languages,
  Palette,
  SlidersHorizontal,
  RotateCcw,
  ShieldAlert,
  Bell,
  FlaskConical,
  DatabaseBackup,
  Info,
  Download,
  Upload,
  ExternalLink,
  KeyRound,
  Timer,
  Trash2,
  RefreshCw,
  Mail,
} from "lucide-react";
import { PageHeader, Panel, GhostButton, PrimaryButton } from "@/components/ui";
import { BrandMark } from "@/components/Brand";
import { useSettings, isElectron, DEFAULTS, type AppSettings, type Lang, type ThemeId } from "@/lib/settings";
import { THEME_IDS, THEME_LABEL } from "@/lib/themes";
import { THEME_HINT } from "@/components/ThemeSwitch";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/api";
import { useIntent } from "@/lib/intent";
import type { HealthLimits, SocConfig } from "@/lib/types";

const LANGS: ReadonlyArray<readonly [Lang, string]> = [
  ["uk", "Українська"],
  ["en", "English"],
  ["ru", "Русский · частичный перевод"],
  ["pl", "Polski"],
  ["de", "Deutsch"],
  ["fr", "Français"],
  ["zh", "中文 · 部分翻译"],
];

const SCALES: ReadonlyArray<readonly [number, string]> = [
  [90, "Компактний"],
  [100, "Комфортний"],
  [115, "Великий"],
  [130, "Дуже великий"],
];

const REFRESH: ReadonlyArray<readonly [number, string]> = [
  [0, "Вручну"],
  [30, "30 с"],
  [60, "1 хв"],
  [300, "5 хв"],
];

export default function SettingsPage() {
  const { settings, set, reset } = useSettings();
  const { t } = useI18n();
  const [soc, setSoc] = useState<SocConfig>({ autoIncidents: true, bruteThreshold: 300, notifyDowntime: true, retentionDays: 90, sweepMinutes: 5 });
  const [info, setInfo] = useState<{ version: string; commit?: string; channel?: string; auth: boolean; platform: string; web: boolean } | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  const [msg, setMsg] = useState("");
  const aboutRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [backupPass, setBackupPass] = useState("");
  const [backupFull, setBackupFull] = useState(false);
  const [eraseText, setEraseText] = useState("");
  const [eraseMsg, setEraseMsg] = useState("");
  const [update, setUpdate] = useState<{ state: "idle" | "busy" | "done" | "error"; text?: string; url?: string }>({ state: "idle" });

  // Ручна перевірка оновлень: лише за натисканням, через мережеву політику двигуна (проксі, kill switch)
  const checkUpdates = async () => {
    setUpdate({ state: "busy" });
    try {
      const r = await api.checkUpdates();
      if (!r.latest) setUpdate({ state: "done", text: t("Опублікованих релізів для твого каналу не знайдено.") });
      else if (r.newer) setUpdate({ state: "done", text: `${t("Доступна нова версія")}: ${r.latest.version}${r.latest.prerelease ? ` (${t("попередній реліз")})` : ""}`, url: r.latest.url });
      else setUpdate({ state: "done", text: t("У тебе остання версія для твого каналу.") });
    } catch (e) {
      setUpdate({ state: "error", text: `${t("Не вдалося перевірити оновлення")}: ${(e as Error).message}` });
    }
  };

  const ERASE_PHRASE = "ERASE ALL DATA";
  const eraseAll = async () => {
    if (eraseText !== ERASE_PHRASE) return;
    try {
      const r = await api.eraseAllData(eraseText);
      // Імʼя профілю та інше, що памʼятає сторінка, стирається разом із даними двигуна; з памʼяті теж,
      // щоб наступна зміна налаштування не записала його назад
      set({ profileName: "" });
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {
        /* сховище браузера вимкнене: стирати нема чого */
      }
      setEraseMsg(r.restarting ? t("Дані стерто. Glinko перезапускається з чистого стану.") : t("Дані стерто. Двигун зупинено: запусти його знову, щоб почати з чистого стану."));
    } catch (e) {
      setEraseMsg((e as Error).message);
    }
  };

  useEffect(() => {
    api.getSoc().then((s) => setSoc((p) => ({ ...p, ...s }))).catch(() => {});
    api.info().then(setInfo).catch(() => {});
  }, [settings.demo]);

  useIntent("about", () => setTimeout(() => aboutRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120));

  const health: HealthLimits = soc.health ?? {};
  const setHealth = (patch: HealthLimits) => updateSoc({ health: { ...health, ...patch } });

  // Інциденти й сповіщення пише двигун, тож мову він має знати сам. Є два варіанти: українська або англійська.
  const setLang = (lang: typeof settings.lang) => {
    set({ lang });
    updateSoc({ lang: lang === "uk" ? "uk" : "en" });
  };

  const updateSoc = (patch: Partial<SocConfig>) => {
    const next = { ...soc, ...patch };
    setSoc(next);
    api.setSoc(next).then((s) => setSoc((p) => ({ ...p, ...s }))).catch(() => {});
  };

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(""), 3500);
  };

  // Бекап шифрується на двигуні: scrypt → AES-256-GCM (PSB §2.2). Секрети в нього не потрапляють.
  const exportBackup = async () => {
    if (backupPass.length < 10) return flash(t("Пароль бекапу — щонайменше 10 символів"));
    try {
      const blob = await api.backupExport(settings, backupPass, backupFull);
      const file = new Blob([JSON.stringify(blob, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = `glinko-${backupFull ? "full-" : ""}backup-${new Date().toISOString().slice(0, 10)}.lsbackup.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      flash(t("Зашифровану резервну копію збережено. Без пароля її не відкрити."));
    } catch (e) {
      flash((e as Error).message);
    }
  };

  const importSettings = async (file: File) => {
    try {
      const blob = JSON.parse(await file.text());
      let data = await api.backupImport(blob, backupPass);
      const n = data.summary;
      const what = [n.full ? `${t("хостів")}: ${n.hosts}` : "", n.full ? `${t("баз даних")}: ${n.dbs}` : "", `${t("інцидентів")}: ${n.incidents}`, `${t("моніторів")}: ${n.monitors}`, `${t("правил")}: ${n.rules}`].filter(Boolean).join(", ");
      if (!confirm(`${t("Замінити поточні дані даними з копії?")}\n${what}\n${t("Копію створено")}: ${new Date(data.exportedAt).toLocaleString()}`)) return;
      data = await api.backupImport(blob, backupPass, true);
      if (data.settings) {
        const allowed = Object.keys(DEFAULTS) as (keyof AppSettings)[];
        const patch: Partial<AppSettings> = {};
        for (const k of allowed) if (k in data.settings && k !== "hostId") (patch as Record<string, unknown>)[k] = (data.settings as Record<string, unknown>)[k];
        set(patch);
      }
      if (data.soc) setSoc((p) => ({ ...p, ...data.soc }));
      const restored = data.skipped ? `${t("Дані відновлено. Непридатних записів пропущено")}: ${data.skipped}` : t("Дані відновлено.");
      flash(data.routeKept ? `${restored} ${t("Маршрут із копії не застосовано: тут уже налаштовано проксі.")}` : restored);
    } catch (e) {
      flash((e as Error).message || t("Не вдалося прочитати файл резервної копії."));
    }
  };

  const askNotify = async () => {
    if (typeof Notification === "undefined") return;
    const p = await Notification.requestPermission();
    setPerm(p);
    if (p === "granted") new Notification("Glinko", { body: t("Сповіщення увімкнено."), icon: "/logo.svg" });
  };

  return (
    <>
      <PageHeader
        eyebrow={t("Застосунок")}
        title={t("Налаштування")}
        lede={t("Вигляд, поведінка й параметри SOC-двигуна. Налаштування інтерфейсу зберігаються на цьому пристрої, параметри SOC — у двигуні.")}
        action={
          <GhostButton onClick={reset}>
            <RotateCcw className="h-4 w-4" /> {t("Скинути інтерфейс")}
          </GhostButton>
        }
      />

      {msg && <div className="fade-in mb-5 rounded-xl bg-[var(--accent-subtle)] px-4 py-3 text-[14.5px] text-[var(--primary)]">{msg}</div>}

      <div className="grid grid-cols-1 gap-[var(--gap)] xl:grid-cols-2">
        {/* Тема */}
        <Panel title={<Title icon={Palette}>{t("Тема")}</Title>}>
          <div className="grid grid-cols-1 gap-[var(--gap)] sm:grid-cols-3">
            {THEME_IDS.map((id) => {
              const active = settings.theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => set({ theme: id })}
                  className={`flex flex-col gap-3 rounded-2xl border p-3 text-left transition-colors ${active ? "border-[var(--primary)] bg-[var(--accent-subtle)]" : "border-[var(--hairline)] hover:border-[var(--hairline-strong)]"}`}
                >
                  <ThemePreview id={id} />
                  <span className="px-1">
                    <span className="flex items-center justify-between text-[15px] font-medium">
                      {THEME_LABEL[id]}
                      {active && <span aria-hidden className="text-[13px] text-[var(--primary)]">✓</span>}
                    </span>
                    <span className="block text-[12.5px] leading-snug text-muted-foreground">{t(THEME_HINT[id])}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Toggle label={t("Економний режим")} desc={t("Без розмиття й тіней, щільніші картки, непрозорі меню. Для слабких компʼютерів.")} on={settings.eco} onChange={(v) => set({ eco: v })} />
            <Toggle label={t("Менше анімацій")} desc={t("Без пульсації та переходів.")} on={settings.reduceMotion} onChange={(v) => set({ reduceMotion: v })} />
          </div>
        </Panel>

        {/* Масштаб */}
        <Panel title={<Title icon={SlidersHorizontal}>{t("Масштаб інтерфейсу")}</Title>}>
          <p className="mb-4 text-[14.5px] text-muted-foreground">{t("Розмір усього інтерфейсу — для великих моніторів, ноутбуків і презентацій.")}</p>
          <div className="flex items-center gap-4">
            <input type="range" aria-label={t("Масштаб інтерфейсу")} min={80} max={150} step={5} value={settings.scale} onChange={(e) => set({ scale: parseInt(e.target.value, 10) })} className="shok-range w-full" />
            <span className="num w-14 text-right text-[15px]">{settings.scale}%</span>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {SCALES.map(([v, label]) => (
              <GhostButton key={v} active={settings.scale === v} onClick={() => set({ scale: v })}>
                {t(label)} <span className="num text-[12px]">{v}%</span>
              </GhostButton>
            ))}
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Toggle label={t("Розгорнуте меню")} desc={t("Бокова панель з підписами (Ctrl B).")} on={settings.sidebar} onChange={(v) => set({ sidebar: v })} />
            <Toggle label={t("24-годинний час")} desc={t("Формат часу в журналах і таблицях.")} on={settings.clock24} onChange={(v) => set({ clock24: v })} />
          </div>
        </Panel>

        {/* Мова */}
        <Panel title={<Title icon={Languages}>{t("Мова інтерфейсу")}</Title>}>
          <div className="flex flex-wrap gap-2">
            {LANGS.map(([code, label]) => (
              <GhostButton key={code} active={settings.lang === code} onClick={() => setLang(code)}>
                <span className="mono text-[11.5px] uppercase">{code}</span> {label}
              </GhostButton>
            ))}
          </div>
        </Panel>

        {/* Робота */}
        <Panel title={<Title icon={Timer}>{t("Робочий процес")}</Title>}>
          <div className="mb-4">
            <div className="mb-2 text-[14.5px] font-medium">{t("Автооновлення сканів")}</div>
            <div className="mb-3 text-[13.5px] text-muted-foreground">{t("Процеси, зʼєднання, постура, FIM та інші сторінки з вибором хоста оновлюються самі.")}</div>
            <div className="flex flex-wrap gap-2">
              {REFRESH.map(([v, label]) => (
                <GhostButton key={v} active={settings.refreshSec === v} onClick={() => set({ refreshSec: v })}>
                  {t(label)}
                </GhostButton>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Toggle label={t("Режим приватності")} desc={t("Ховає IP, імена хостів і користувачів на екрані та розмиває термінал: для скриншотів. Лише відображення: текст лишається на сторінці й у копіюванні.")} on={settings.privacyMode} onChange={(v) => set({ privacyMode: v })} />
            <Toggle label={t("Підтверджувати небезпечне")} desc={t("Питати перед видаленням і зупинкою.")} on={settings.confirmDestructive} onChange={(v) => set({ confirmDestructive: v })} />
            <Toggle label={t("Сповіщення про інциденти")} desc={t("Системне сповіщення, коли зʼявляється новий критичний інцидент.")} on={settings.notify} onChange={(v) => set({ notify: v })} />
          </div>
          {settings.notify && perm !== "granted" && perm !== "unsupported" && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[var(--surface-raised)] px-4 py-3 text-[14px]">
              <span className="text-muted-foreground">{t("Браузер ще не дозволив сповіщення.")}</span>
              <GhostButton onClick={askNotify}>
                <Bell className="h-4 w-4" /> {t("Дозволити")}
              </GhostButton>
            </div>
          )}
        </Panel>

        {/* SOC */}
        <Panel title={<Title icon={ShieldAlert}>{t("SOC-двигун")}</Title>} className="xl:col-span-2">
          <div className="grid gap-[var(--gap)] md:grid-cols-2 xl:grid-cols-3">
            <Toggle label={t("Автоінциденти")} desc={t("Брутфорс SSH, підозрілі входи, зміни SSH-гігієни та критичних файлів (FIM) стають інцидентами автоматично.")} on={soc.autoIncidents} onChange={(v) => updateSoc({ autoIncidents: v })} />
            <Toggle label={t("Сповіщення про даунтайм")} desc={t("Десктоп-сповіщення, коли монітор сайту падає чи відновлюється.")} on={soc.notifyDowntime !== false} onChange={(v) => updateSoc({ notifyDowntime: v })} />
            <Toggle label={t("Гео-IP збагачення (opt-in)")} desc={t("Країна та провайдер атакуючих. Надсилає лише публічні IP атакуючих у ipwho.is по HTTPS (через проксі, якщо налаштовано). За замовчуванням вимкнено.")} on={settings.geoip} onChange={(v) => set({ geoip: v })} />
            <Slider label={t("Поріг брутфорсу (за 24 год)")} desc={t("Скільки невдалих логінів запускає інцидент.")} min={50} max={5000} step={50} value={soc.bruteThreshold} onChange={(v) => updateSoc({ bruteThreshold: v })} />
            <Slider label={t("Поріг підозрілого входу")} desc={t("Скільки невдалих спроб з однієї адреси перед успішним входом створює інцидент. Менше — чутливіше, але більше хибних тривог (наприклад, спільна адреса офісу).")} min={3} max={100} step={1} value={soc.suspectThreshold ?? 10} unit={t("спроб")} onChange={(v) => updateSoc({ suspectThreshold: v })} />
            <AddressList label={t("Не сповіщати про входи з адрес")} desc={t("Адреси чи мережі (10.0.0.0/8, 203.0.113.7), з яких вдалий вхід після помилок не створює інцидент: спільна адреса офісу, автоматизація. Журнал і сторінка загроз усе одно їх показують. Некоректні записи відкидаються.")} value={soc.suspectAllow ?? []} onChange={(v) => updateSoc({ suspectAllow: v })} />
            <Slider label={t("Планова перевірка SSH-гігієни")} desc={t("Як часто двигун сам сканує ключі й налаштування sshd. Новий ключ чи погіршення налаштувань стають інцидентами. 0 — вимкнено.")} min={0} max={168} step={1} value={soc.hygieneHours ?? 24} unit={t("год")} onChange={(v) => updateSoc({ hygieneHours: v })} />
            <Slider label={t("Перевірка загроз")} desc={t("Як часто двигун сканує журнали хостів.")} min={1} max={60} step={1} value={soc.sweepMinutes ?? 5} unit={t("хв")} onChange={(v) => updateSoc({ sweepMinutes: v })} />
            <Slider label={t("Зберігати аудит")} desc={t("Старіші записи журналу дій видаляються.")} min={7} max={730} step={7} value={soc.retentionDays ?? 90} unit={t("днів")} onChange={(v) => updateSoc({ retentionDays: v })} />
            <Slider label={t("Зберігати закриті інциденти")} desc={t("Закриті інциденти, старші за цей строк, видаляються (принцип обмеження зберігання GDPR). 0 — не видаляти. Відкриті й у роботі не видаляються ніколи.")} min={0} max={730} step={30} value={soc.incidentRetentionDays ?? 0} unit={t("днів")} onChange={(v) => updateSoc({ incidentRetentionDays: v })} />
          </div>
        </Panel>

        {/* Стан хостів */}
        <Panel title={<Title icon={Activity}>{t("Сповіщення про стан хостів")}</Title>} className="xl:col-span-2">
          <p className="mb-4 max-w-3xl text-[14.5px] text-muted-foreground">{t("Перевищення порога стає інцидентом, лише якщо тримається вказаний час, і закривається саме, коли стан відновився. Окремі пороги для хоста задаються в його картці.")}</p>
          <div className="grid gap-[var(--gap)] md:grid-cols-2 xl:grid-cols-3">
            <Toggle label={t("Стежити за станом")} desc={t("Процесор, памʼять, кожен диск, inode і втрата звʼязку.")} on={health.enabled !== false} onChange={(v) => setHealth({ enabled: v })} />
            {health.enabled !== false && (
              <>
                <Slider label={t("Процесор")} desc={t("0 — не перевіряти.")} min={0} max={100} step={1} value={health.cpu ?? 95} unit="%" onChange={(v) => setHealth({ cpu: v })} />
                <Slider label={t("Памʼять")} desc={t("0 — не перевіряти.")} min={0} max={100} step={1} value={health.mem ?? 95} unit="%" onChange={(v) => setHealth({ mem: v })} />
                <Slider label={t("Диск")} desc={t("Кожен диск окремо. Спрацьовує за хвилину, без очікування.")} min={0} max={100} step={1} value={health.disk ?? 90} unit="%" onChange={(v) => setHealth({ disk: v })} />
                <Slider label="Inode" desc={t("Файлова система може закінчити inode раніше за місце. Лише Unix.")} min={0} max={100} step={1} value={health.inode ?? 90} unit="%" onChange={(v) => setHealth({ inode: v })} />
                <Slider label="Swap" desc={t("0 — не перевіряти.")} min={0} max={100} step={1} value={health.swap ?? 0} unit="%" onChange={(v) => setHealth({ swap: v })} />
                <Slider label={t("Скільки має триматися")} desc={t("Короткі піки процесора й памʼяті не рахуються.")} min={1} max={120} step={1} value={health.forMin ?? 10} unit={t("хв")} onChange={(v) => setHealth({ forMin: v })} />
                <Slider label={t("Втрата звʼязку")} desc={t("Через скільки хвилин без відповіді створити інцидент. 0 — не перевіряти.")} min={0} max={120} step={1} value={health.offlineMin ?? 3} unit={t("хв")} onChange={(v) => setHealth({ offlineMin: v })} />
              </>
            )}
            <Slider label={t("Історія метрик")} desc={t("Скільки днів зберігати графіки навантаження.")} min={1} max={90} step={1} value={soc.historyDays ?? 30} unit={t("днів")} onChange={(v) => updateSoc({ historyDays: v })} />
            <AddressList id="fim-paths" label={t("Додаткові файли під контролем")} desc={t("Повні шляхи, по одному в рядку, до 50. Додаються до стандартного списку на всіх хостах. Після зміни онови базову лінію.")} value={soc.fimPaths ?? []} onChange={(v) => updateSoc({ fimPaths: v })} placeholder={"/opt/app/config.yml\nC:/app/web.config"} split={/\r?\n/} />
          </div>
        </Panel>

        {/* Демо */}
        <Panel title={<Title icon={FlaskConical}>{t("Демо-режим")}</Title>}>
          <p className="mb-4 text-[14.5px] text-muted-foreground">
            {t("Правдоподібні дані 8 хостів, інцидентів, атак і комплаєнсу — без підключення до серверів. Для знайомства з продуктом і презентацій.")}
          </p>
          <Toggle label={t("Увімкнути демо-дані")} desc={t("Живий двигун призупиняється, поки демо активне.")} on={settings.demo} onChange={(v) => set({ demo: v })} />
        </Panel>

        {/* Дані */}
        <Panel title={<Title icon={DatabaseBackup}>{t("Резервна копія")}</Title>}>
          <p className="mb-4 text-[14.5px] text-muted-foreground">{t("Файл шифрується твоїм паролем (scrypt + AES-256-GCM). Без пароля його не відкрити, і відновити пароль неможливо.")}</p>
          <label className="mb-4 block">
            <div className="mb-1.5 text-[13.5px] font-medium">{t("Пароль бекапу (мін. 10 символів)")}</div>
            <input type="password" value={backupPass} onChange={(e) => setBackupPass(e.target.value)} autoComplete="new-password" className="h-10 w-full rounded-xl border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[14.5px] outline-none focus:border-[var(--primary)]" />
          </label>
          <div className="mb-4">
            <Toggle label={t("Повна копія для перенесення")} desc={t("Хости й бази з паролями, ключі інтеграцій, базові лінії, очікувані SSH-ключі. Без цього у файлі лише налаштування, інциденти, монітори й правила, без секретів. Файли приватних SSH-ключів не копіюються ніколи.")} on={backupFull} onChange={setBackupFull} />
          </div>
          <div className="flex flex-wrap gap-2">
            <PrimaryButton onClick={exportBackup}>
              <Download className="h-4 w-4" /> {t("Експортувати")}
            </PrimaryButton>
            <GhostButton onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" /> {t("Відновити з копії")}
            </GhostButton>
            <input ref={fileRef} type="file" aria-label={t("Відновити з копії")} accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && importSettings(e.target.files[0])} />
          </div>

          <div className="mt-6 rounded-2xl border border-[color-mix(in_oklab,var(--danger)_35%,transparent)] p-4">
            <div className="mb-1 flex items-center gap-2 text-[15px] font-semibold text-[var(--danger)]">
              <Trash2 className="h-4 w-4" aria-hidden="true" /> {t("Стерти всі дані")}
            </div>
            <p className="mb-3 text-[13.5px] leading-snug text-muted-foreground">
              {t("Видаляє хости, інциденти, журнал аудиту, базові лінії, налаштування й ключ сховища з цього комп'ютера. Скасувати не можна: спершу зроби резервну копію, якщо вона потрібна. На серверах нічого не змінюється.")}
            </p>
            <label className="block">
              <span className="mb-1.5 block text-[13.5px] font-medium">
                {t("Для підтвердження введи")} <span className="mono">{ERASE_PHRASE}</span>
              </span>
              <input value={eraseText} onChange={(e) => setEraseText(e.target.value)} autoComplete="off" spellCheck={false} className="mono h-10 w-full rounded-xl border border-[var(--hairline-strong)] bg-[var(--surface)] px-3 text-[14px] outline-none focus:border-[var(--danger)]" />
            </label>
            <button type="button" onClick={eraseAll} disabled={eraseText !== ERASE_PHRASE} className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--danger)] px-4 text-[14px] font-medium text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40">
              <Trash2 className="h-4 w-4" aria-hidden="true" /> {t("Стерти назавжди")}
            </button>
            {eraseMsg && (
              <p role="status" className="mt-3 text-[13.5px]">
                {eraseMsg}
              </p>
            )}
          </div>
        </Panel>

        {/* Про продукт */}
        <div ref={aboutRef} className="scroll-mt-24 xl:col-span-2">
          <Panel title={<Title icon={Info}>{t("Про Glinko")}</Title>}>
            <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr] [&>*]:min-w-0">
              <div className="flex gap-5">
                <BrandMark className="h-16 w-16 shrink-0" />
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <div className="brand-word text-[26px] leading-tight text-[var(--fg-display)]">Glinko</div>
                  <div className="text-[14.5px] text-muted-foreground">
                    {t("Агентлес SOC-платформа")} · {t("версія")} <span className="num">{info?.version ?? "—"}</span>
                    {info?.commit ? (
                      <>
                        {" "}· {t("коміт")} <span className="num">{info.commit}</span>
                      </>
                    ) : null}
                  </div>
                  <div className="mt-1 text-[14.5px]">
                    by{" "}
                    <a href="https://altumptic.com" target="_blank" rel="noreferrer" className="font-medium text-[var(--primary)] hover:underline">
                      Altumptic
                    </a>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-[13px] text-muted-foreground">
                    <Chip>{isElectron ? t("Десктоп") : t("Веб")}</Chip>
                    {info && <Chip>{info.platform}</Chip>}
                    {info?.auth && <Chip>{t("доступ за токеном")}</Chip>}
                    {settings.demo && <Chip>{t("демо")}</Chip>}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[14px]">
                    <ExtLink href="https://github.com/Altumptic/Glinko">GitHub</ExtLink>
                    <ExtLink href="https://altumptic.com">altumptic.com</ExtLink>
                    <ExtLink href="https://github.com/Altumptic/Glinko/issues">{t("Повідомити про проблему")}</ExtLink>
                    <ExtLink href="https://github.com/Altumptic/Glinko/blob/main/docs/compliance/README.md">{t("Стандарти й регуляції")}</ExtLink>
                  </div>
                  <a href="mailto:contact@altumptic.com" className="mt-3 inline-flex items-center gap-2 text-[14px] font-medium text-[var(--primary)] hover:underline">
                    <Mail className="h-4 w-4" aria-hidden="true" /> contact@altumptic.com
                  </a>
                  <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{t("Підтримка, результати тестування, повідомлення про вразливості. Ми ніколи не просимо паролі, ключі чи оплату листом.")}</p>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <GhostButton onClick={checkUpdates} disabled={update.state === "busy"}>
                      <RefreshCw className={`h-4 w-4 ${update.state === "busy" ? "animate-spin" : ""}`} aria-hidden="true" /> {t("Перевірити оновлення")}
                    </GhostButton>
                    {update.text && (
                      <span role="status" className={`text-[13.5px] ${update.state === "error" ? "text-[var(--danger)]" : ""}`}>
                        {update.text}
                        {update.url && (
                          <>
                            {" "}· <ExtLink href={update.url}>{t("сторінка релізу")}</ExtLink>
                          </>
                        )}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[12.5px] text-muted-foreground">{t("Лише за натисканням: запит до GitHub через твої мережеві налаштування. Нічого не завантажується й не встановлюється автоматично.")}</p>
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--surface-raised)] p-5">
                <div className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
                  <KeyRound className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" /> {t("Безпека та розкриття вразливостей")}
                </div>
                <dl className="grid grid-cols-[110px_1fr] gap-x-4 gap-y-2 text-[14px]">
                  <dt className="text-muted-foreground">PGP key</dt>
                  <dd>
                    <ExtLink href="https://altumptic.com/.well-known/pgp-key.txt">/.well-known/pgp-key.txt</ExtLink>
                  </dd>
                  <dt className="text-muted-foreground">Fingerprint</dt>
                  <dd className="mono break-all text-[13px]">117B A978 F332 80B5 12EE 84B5 D278 3C4F DE43 0CA6</dd>
                  <dt className="text-muted-foreground">Key type</dt>
                  <dd>Ed25519 / Cv25519 · expires 13 Oct 2028</dd>
                  <dt className="text-muted-foreground">E-mail</dt>
                  <dd>
                    <ExtLink href="mailto:security@altumptic.com">security@altumptic.com</ExtLink>
                  </dd>
                  <dt className="text-muted-foreground">Machine-readable</dt>
                  <dd>
                    <ExtLink href="/.well-known/security.txt">/.well-known/security.txt</ExtLink>
                  </dd>
                </dl>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

// Мініатюра теми: блок з власним data-theme бере її справжні токени, тож власних кольорів тут немає.
function ThemePreview({ id }: { id: ThemeId }) {
  return (
    <span aria-hidden data-theme={id} className="relative flex h-24 w-full overflow-hidden rounded-xl" style={{ background: "var(--bg-color) var(--bg-image) center / cover" }}>
      <span className="absolute inset-0" style={{ background: "var(--bg-tint)" }} />
      <span className="relative m-2.5 flex flex-1 flex-col justify-between rounded-[10px] border border-[var(--hairline)] p-2" style={{ background: "var(--surface)" }}>
        <span className="h-2 w-1/2 rounded-full" style={{ background: "var(--fg-display)" }} />
        <span className="h-1.5 w-3/4 rounded-full" style={{ background: "var(--caption)" }} />
        <span className="h-4 w-12 rounded-full" style={{ background: "var(--cta)" }} />
      </span>
    </span>
  );
}

// The heading carries no decorative icon (Glinko design: an icon only where it says something); `icon` is kept so call sites stay short.
function Title({ children }: { icon?: typeof Info; children: ReactNode }) {
  return <span>{children}</span>;
}

const Chip = ({ children }: { children: ReactNode }) => <span className="rounded-full border border-[var(--hairline-strong)] px-2.5 py-0.5">{children}</span>;

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[var(--primary)] hover:underline">
      {children} <ExternalLink className="h-3.5 w-3.5" />
    </a>
  );
}

function Toggle({ label, desc, on, onChange }: { label: string; desc: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-start justify-between gap-4 rounded-2xl border border-[var(--hairline)] p-4 text-left transition-colors hover:border-[var(--hairline-strong)]"
    >
      <span>
        <span className="block text-[14.5px] font-medium">{label}</span>
        <span className="mt-0.5 block text-[13.5px] leading-snug text-muted-foreground">{desc}</span>
      </span>
      <span className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-[var(--primary)]" : "bg-[var(--hairline-strong)]"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${on ? "left-[calc(100%-1.375rem)]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

function AddressList({ label, desc, value, onChange, id = "suspect-allow", placeholder = "10.0.0.0/8", split = /[\s,;]+/ }: { label: string; desc: string; value: string[]; onChange: (v: string[]) => void; id?: string; placeholder?: string; split?: RegExp }) {
  const [text, setText] = useState(value.join("\n"));
  useEffect(() => setText(value.join("\n")), [value]);
  return (
    <div className="rounded-2xl border border-[var(--hairline)] p-4">
      <label className="text-[14.5px] font-medium" htmlFor={id}>
        {label}
      </label>
      <div className="mb-3 mt-0.5 text-[13.5px] leading-snug text-muted-foreground">{desc}</div>
      <textarea
        id={id}
        rows={3}
        spellCheck={false}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onChange(text.split(split).map((x) => x.trim()).filter(Boolean))}
        className="num w-full resize-y rounded-xl border border-[var(--hairline)] bg-transparent p-2 text-[13.5px]"
      />
    </div>
  );
}

function Slider({ label, desc, min, max, step, value, unit, onChange }: { label: string; desc: string; min: number; max: number; step: number; value: number; unit?: string; onChange: (v: number) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <div className="rounded-2xl border border-[var(--hairline)] p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[14.5px] font-medium">{label}</span>
        <span className="num text-[15px]">
          {v}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>
      <div className="mb-3 mt-0.5 text-[13.5px] leading-snug text-muted-foreground">{desc}</div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={v}
        onChange={(e) => setV(parseInt(e.target.value, 10))}
        onPointerUp={() => v !== value && onChange(v)}
        onKeyUp={() => v !== value && onChange(v)}
        className="shok-range w-full"
      />
    </div>
  );
}
