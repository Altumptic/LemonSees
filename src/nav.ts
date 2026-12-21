import type { ComponentType } from "react";
import {
  LayoutDashboard,
  ScrollText,
  MonitorSmartphone,
  Cpu,
  Cog,
  Shield,
  Bug,
  KeyRound,
  Waypoints,
  Cable,
  Crosshair,
  Search,
  Siren,
  Workflow,
  ShieldCheck,
  FileText,
  Server,
  Boxes,
  Network,
  HardDrive,
  Gauge,
  Globe,
  Activity,
  Wrench,
  Terminal,
  Database,
  Settings as SettingsIcon,
  ChartColumnBig,
  Grid3x3,
  FileLock2,
  Radar,
  Bot,
  ListChecks,
  EyeOff,
  Plug,
  type LucideIcon,
} from "lucide-react";

export type Nav = (path: string) => void;
export type PageProps = { go: Nav };
export type Loader = () => Promise<{ default: ComponentType<PageProps> }>;
export type Tab = { id: string; label: string; icon: LucideIcon; load: Loader; hint?: string };
export type Section = { id: string; label: string; group: string; icon: LucideIcon; tabs: Tab[] };

// Кожна сторінка — окремий чанк: стартує лише потрібне, решта догружається у фоні
export const SECTIONS: Section[] = [
  {
    id: "siem", label: "Пульт · SIEM", group: "Операції", icon: LayoutDashboard,
    tabs: [
      { id: "overview", label: "Огляд", icon: LayoutDashboard, load: () => import("@/pages/Dashboard") },
      { id: "analytics", label: "SOC-аналітика", icon: ChartColumnBig, load: () => import("@/pages/Analytics") },
      { id: "events", label: "Події", icon: ScrollText, load: () => import("@/pages/Events") },
      { id: "wazuh", label: "Wazuh", icon: Radar, load: () => import("@/pages/Wazuh") },
    ],
  },
  {
    id: "edr", label: "Кінцеві точки · EDR", group: "Операції", icon: MonitorSmartphone,
    tabs: [
      { id: "endpoints", label: "Кінцеві точки", icon: MonitorSmartphone, load: () => import("@/pages/Endpoints") },
      { id: "processes", label: "Процеси", icon: Cpu, load: () => import("@/pages/Processes") },
      { id: "persistence", label: "Персистентність", icon: Cog, load: () => import("@/pages/Persistence") },
      { id: "fim", label: "Цілісність файлів", icon: FileLock2, load: () => import("@/pages/Fim") },
      { id: "agents", label: "Агенти", icon: Bot, load: () => import("@/pages/Agents") },
      { id: "posture", label: "Постура", icon: Shield, load: () => import("@/pages/Security") },
      { id: "vulns", label: "Вразливості", icon: Bug, load: () => import("@/pages/Vulnerabilities") },
      { id: "hygiene", label: "SSH-гігієна", icon: KeyRound, load: () => import("@/pages/Hygiene") },
    ],
  },
  {
    id: "ndr", label: "Мережа · NDR", group: "Операції", icon: Waypoints,
    tabs: [
      { id: "traffic", label: "Трафік", icon: Waypoints, load: () => import("@/pages/Traffic") },
      { id: "connections", label: "Зʼєднання", icon: Cable, load: () => import("@/pages/Connections") },
    ],
  },
  {
    id: "cti", label: "Розвідка · CTI", group: "Аналітика", icon: Crosshair,
    tabs: [
      { id: "threats", label: "Загрози", icon: Crosshair, load: () => import("@/pages/Threats") },
      { id: "mitre", label: "MITRE ATT&CK", icon: Grid3x3, load: () => import("@/pages/Mitre") },
      { id: "investigate", label: "Розвідка IP", icon: Search, load: () => import("@/pages/Investigate") },
    ],
  },
  {
    id: "soar", label: "Реагування · SOAR", group: "Аналітика", icon: Siren,
    tabs: [
      { id: "incidents", label: "Інциденти", icon: Siren, load: () => import("@/pages/Incidents") },
      { id: "rules", label: "Правила виявлення", icon: ListChecks, load: () => import("@/pages/Rules") },
      { id: "playbooks", label: "Плейбуки", icon: Workflow, load: () => import("@/pages/Playbooks") },
    ],
  },
  {
    id: "grc", label: "Управління · GRC", group: "Аналітика", icon: ShieldCheck,
    tabs: [
      { id: "compliance", label: "Комплаєнс", icon: ShieldCheck, load: () => import("@/pages/Compliance") },
      { id: "reports", label: "Звіти", icon: FileText, load: () => import("@/pages/Reports") },
      { id: "audit", label: "Аудит", icon: ScrollText, load: () => import("@/pages/Audit") },
    ],
  },
  {
    id: "infra", label: "Інфраструктура", group: "Ресурси", icon: Server,
    tabs: [
      { id: "hosts", label: "Хости", icon: Server, load: () => import("@/pages/Hosts") },
      { id: "metrics", label: "Метрики", icon: Gauge, load: () => import("@/pages/Metrics") },
      { id: "containers", label: "Контейнери", icon: Boxes, load: () => import("@/pages/Containers") },
      { id: "networks", label: "Мережі", icon: Network, load: () => import("@/pages/Networks") },
      { id: "volumes", label: "Томи", icon: HardDrive, load: () => import("@/pages/Volumes") },
    ],
  },
  {
    id: "uptime", label: "Аптайм · Сайти", group: "Ресурси", icon: Globe,
    tabs: [
      { id: "monitors", label: "Монітори", icon: Globe, load: () => import("@/pages/Uptime") },
      { id: "status", label: "Статус-борд", icon: Activity, load: () => import("@/pages/Status") },
    ],
  },
  {
    id: "tools", label: "Утиліти", group: "Ресурси", icon: Wrench,
    tabs: [
      { id: "toolkit", label: "Мережеві інструменти", icon: Wrench, load: () => import("@/pages/Toolkit") },
      { id: "terminal", label: "Термінал", icon: Terminal, load: () => import("@/pages/Terminal") },
      { id: "databases", label: "Бази даних", icon: Database, load: () => import("@/pages/Database") },
    ],
  },
  {
    id: "system", label: "Система", group: "Ресурси", icon: SettingsIcon,
    tabs: [
      { id: "settings", label: "Налаштування", icon: SettingsIcon, load: () => import("@/pages/Settings") },
      { id: "privacy", label: "Безпека та мережа", icon: EyeOff, load: () => import("@/pages/Privacy") },
      { id: "integrations", label: "Інтеграції", icon: Plug, load: () => import("@/pages/Integrations") },
    ],
  },
];

export const GROUPS = ["Операції", "Аналітика", "Ресурси"];

export const go: Nav = (path) => {
  location.hash = `#/${path}`;
};

export function parseHash(): [string, string] {
  const raw = location.hash.replace(/^#\/?/, "").split("?")[0];
  const [sec, tab] = raw.split("/");
  const section = SECTIONS.find((s) => s.id === sec) ?? SECTIONS[0];
  const t = section.tabs.find((x) => x.id === tab) ?? section.tabs[0];
  return [section.id, t.id];
}

/* ---------------- Меню (232px сайдбар) ----------------
   SECTIONS вище — це таблиця маршрутів (шляхи #/siem/overview тощо не змінюються: їх використовують render.cjs, тести й посилання).
   MENU — те, що бачить людина: 11 пунктів простою мовою в трьох групах. Кожна сторінка з SECTIONS належить РІВНО одному пункту
   (`owns`): пункт підсвічується на всіх «своїх» сторінках, а під заголовком сторінки показується стисла кнопка «Ще в цьому розділі · N»
   зі списком усіх сторінок пункту, тож другорядні екрани (процеси, FIM, гігієна, контейнери, аптайм, термінал…) не губляться.
   test/nav.test.js перевіряє, що жодна сторінка не осиротіла і жодна не належить двом пунктам. */
export type MenuBadge = "incidents" | "servers" | "rules" | "events";
export type MenuItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Куди веде пункт: "секція/вкладка". */
  path: string;
  /** Усі сторінки пункту ("секція/вкладка"), першою — path. */
  owns: string[];
  /** Малий сірий підпис праворуч (скорочення), якщо немає лічильника. */
  abbr?: string;
  /** Лічильник праворуч: джерело даних (null, якщо невідомо, — тоді нічого не показуємо). */
  badge?: MenuBadge;
};
export type MenuGroup = { id: string; label: string; items: MenuItem[] };

export const MENU: MenuGroup[] = [
  {
    id: "monitor", label: "Моніторинг",
    items: [
      { id: "overview", label: "Огляд", icon: LayoutDashboard, path: "siem/overview", owns: ["siem/overview", "siem/analytics"] },
      { id: "incidents", label: "Інциденти", icon: Siren, path: "soar/incidents", owns: ["soar/incidents"], badge: "incidents" },
      { id: "events", label: "Журнал подій", icon: ScrollText, path: "siem/events", owns: ["siem/events", "siem/wazuh", "grc/audit"], badge: "events" },
      { id: "threats", label: "Атаки й загрози", icon: Crosshair, path: "cti/threats", owns: ["cti/threats", "cti/mitre", "cti/investigate"] },
    ],
  },
  {
    id: "protect", label: "Захист",
    items: [
      {
        id: "servers", label: "Сервери й агенти", icon: Server, path: "edr/endpoints", abbr: "EDR", badge: "servers",
        owns: [
          "edr/endpoints", "infra/hosts", "edr/agents", "edr/processes", "edr/persistence", "edr/fim", "edr/hygiene",
          "infra/metrics", "infra/containers", "infra/networks", "infra/volumes", "tools/terminal", "tools/databases",
        ],
      },
      { id: "network", label: "Мережа", icon: Waypoints, path: "ndr/traffic", abbr: "NDR", owns: ["ndr/traffic", "ndr/connections", "tools/toolkit", "uptime/monitors", "uptime/status"] },
      { id: "rules", label: "Правила виявлення", icon: ListChecks, path: "soar/rules", owns: ["soar/rules"], badge: "rules" },
      { id: "automation", label: "Автоматичні дії", icon: Workflow, path: "soar/playbooks", abbr: "SOAR", owns: ["soar/playbooks", "system/integrations"] },
    ],
  },
  {
    id: "compliance", label: "Відповідність",
    items: [
      { id: "vulns", label: "Вразливості", icon: Bug, path: "edr/vulns", owns: ["edr/vulns", "edr/posture"] },
      { id: "standards", label: "Стандарти", icon: ShieldCheck, path: "grc/compliance", abbr: "GRC", owns: ["grc/compliance", "grc/reports"] },
      { id: "settings", label: "Налаштування", icon: SettingsIcon, path: "system/settings", owns: ["system/settings", "system/privacy"] },
    ],
  },
];

export const MENU_ITEMS: MenuItem[] = MENU.flatMap((g) => g.items);

/** Пункт меню, якому належить сторінка секція/вкладка. */
export function menuFor(secId: string, tabId: string): MenuItem | undefined {
  const p = `${secId}/${tabId}`;
  return MENU_ITEMS.find((m) => m.owns.includes(p));
}

/** Підписи сторінок, що збігаються із заголовком на самій сторінці (а не зі старою назвою вкладки). Решта беруть назву пункту меню або вкладки. */
const PAGE_LABEL: Record<string, string> = { "siem/overview": "Огляд безпеки", "cti/mitre": "Матриця атак" };

/** Сторінки пункту меню (для списку «Ще в цьому розділі») у порядку owns; label — простими словами, як у меню й заголовку сторінки. */
export function menuTabs(item: MenuItem): { path: string; label: string; section: Section; tab: Tab }[] {
  const out: { path: string; label: string; section: Section; tab: Tab }[] = [];
  for (const p of item.owns) {
    const [s, t] = p.split("/");
    const section = SECTIONS.find((x) => x.id === s);
    const tab = section?.tabs.find((x) => x.id === t);
    if (section && tab) out.push({ path: p, label: PAGE_LABEL[p] ?? (p === item.path ? item.label : tab.label), section, tab });
  }
  return out;
}

/** Параметр із хвоста хеша: #/cti/investigate?ip=1.2.3.4 → hashParam("ip"). */
export function hashParam(name: string): string {
  const q = location.hash.split("?")[1] ?? "";
  return new URLSearchParams(q).get(name) ?? "";
}
