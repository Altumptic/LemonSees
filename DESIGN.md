# Glinko by Altumptic — Design Spec

Single source of truth for the UI. Three themes over one set of tokens: **Glass** (dark, default), **Calm** (dark, muted) and **Editorial**
(light, like print). One primary action per screen; readable by a non-specialist: within 5 seconds it is clear whether everything is OK, what is
on fire and what to click. No emoji, no identical meaningless tiles, no decorative icons.

Tokens live in `src/styles.css`. The theme is `data-theme` on `<html>` (`glass`, `calm`, `editorial`); `data-eco="on"` is economy mode.
A theme changes only variables.

## 1. Themes

| Token | Glass | Calm | Editorial |
|---|---|---|---|
| Text `--foreground` | white 96 % (secondary 72, captions 56) | white 90 % | #1F2220 at 97 % (76, 68) |
| Button `--cta` / text on it | #F07E3A / #1C0E06 | #E29668 / #1C0E06 | #C2480E / #FFFAF4 |
| Accent in text `--primary` | #FFA566 | #ECA678 | #A83E0B |
| Good / bad | #9FD6AC / #F69680 | #A8C8AA / #E29C8A | #2C7046 / #B03820 |
| Card `--surface` | #1E2E34 at 52 %, blur 26px | #222D2F at 74 %, blur 18px | #FAF7F0 at 86 % |
| Menus `--modal-bg` | #1C2A30 at 82 % | #222D2F at 95 % | #FCFAF5 at 98 % |
| Border / divider | white 13 % / 9 % | white 7 % | text 16 % / 12 % |
| Background | #1B2A2E, picture blurred 5px, tint .34 | blurred 46px, tint .62 | #E9E4D8, soft gradient, tint .78 |

Charts `--c1…--c8`: Glass and Calm `#338CED #E76624 #00A888 #D28E05 #E24D8B #0AAC23 #9887EF #EB6263`; Editorial
`#257DE0 #F47230 #00B894 #F2A600 #EE7FAC #008A17 #6A4CE2 #EC4647`.

Three values differ from the first specification, to keep WCAG 2.2 AA: the accent in *text* is lighter (dark themes) or darker (Editorial) than
the button fill; Editorial captions are 68 % instead of 64 %; the landscape is a dusk picture (`public/wallpaper.svg`, original work), because
text sits directly on it. `test/contrast.test.js` composites every pair over the brightest and darkest point of the background.

Economy mode: no blur or shadows, cards 88 % opaque, menus opaque.

## 2. Typography (self-hosted via @fontsource-variable, no CDN; works offline in Electron)

- Interface: **Inter** (fallback Segoe UI, system-ui), 13.5px base (`--ui-size`), line 1.45, tabular numbers.
- Page headings (`.page-title`): 36px, weight 350, tracking -0.035em, the keyword (last word) 550. Editorial: **Cambria** (fallback Times New Roman), 400, -0.015em.
- IPs, hosts, IDs, logs, terminal: **JetBrains Mono**. Never for labels.
- Labels (`.eyebrow`) are sentence case, 12.5px, medium weight.

## 3. Scale and shape

Default UI scale is **100 %** = 13.5px Inter (presets 90 / 100 / 115 / 130 in Settings, slider 80-150). Scale is CSS `zoom` on `body`; the root stays 16px so
rem utilities do not shift; shell heights use `.h-app` / `.min-h-app` (`100dvh / --zoom`).
Radii: cards 22px (`--r-card`), middle 14px (`--r-mid`), small 10px (`--r-sm`); buttons and switches are pills (`--r-btn`); multi-line blocks use `--r-mid`. Gap between cards 14px (`--gap`), padding 20px (`--pad`). Hit targets >= 34px (buttons 36px). Mock-up width 1440px.

## 4. Components

`src/components/kit.tsx` is the primitive set of the new screens (read its header comment): `PageTitle`, `Widget` (title + one-line caption + "детальніше" link),
`StatTile` + `Delta` + `Sparkline`/`MiniBars`, `SeverityTag`, `AlertStrip` (only when something is on fire), `Avatar`, `CountTabs`, `Segmented`, `FilterButton`/`FilterSelect`,
`StatusDot`/`StatusLabel`, `EntityTag`, `CodeBlock`, `Checklist`, `BarRow`, `Button` (primary / dark / ghost), table classes.
Every widget has a title, a short "what this is" caption and a "more" link. Every number has context ("з 26 IP, 12 країн", "ціль: до 1 год"). Unknown is "—", never 0 or "ok".

Older pages still use `src/components/ui.tsx` (`Panel`, `PageHeader`, `PrimaryButton` now uses `--cta`, `SeverityBadge` renders the kit tag). `Modal`/`Drawer`, `CommandPalette` (Ctrl/⌘+K or `/`; prefixes `ip:`, `host:`, `user:`).

## 5. Shell

- Sidebar 232px (collapsible to a 76px icon rail, Ctrl/⌘+B, remembered; below `lg` a slide-in drawer): logo + "by Altumptic", environment switcher, three groups in plain language
  (Моніторинг: Огляд, Інциденти, Журнал подій, Атаки й загрози · Захист: Сервери й агенти, Мережа, Правила виявлення, Автоматичні дії · Відповідність: Вразливості, Стандарти, Налаштування),
  abbreviations (EDR, NDR, SOAR, GRC) as small grey text on the right, counters from real data, status footer ("Збір даних працює · N серверів · X тис. подій/хв", only what is known).
- Routes (`SECTIONS` in `src/nav.ts`, `#/section/tab`) never change; `MENU` maps each menu item to the pages it owns. Every page belongs to exactly one item; the other pages of the item are the
  "Ще в цьому розділі" row at the top of the page content (`SectionNav`). `test/nav.test.js` fails if a page is orphaned.
- Top bar (`Topbar.tsx`): search with the syntax hint and `/` hotkey, period 15 хв / 1 год / 24 год / 7 днів (`usePeriod()`, stored in settings), "Наживо" (really pauses the live host state and polling), alerts bell, avatar menu
  (active host, create, theme, privacy mode, scale, demo, language, settings, shortcuts, sign out).
- Environment is a label the analyst names and picks; it filters hosts only if they carry a tag with the same name.
- Content centred, `max-w-[1680px]`, gutters 16 / 24 / 32px.

## 6. Charts (`src/components/charts.tsx`)

Dependency-free SVG: `LineChart` (multi-series, crosshair tooltip), `StackedBars`, `Donut` (hover legend),
`Heatmap`, `Radar`, `MiniTrend` (inside `Kpi`); `charts2.tsx`: `Sankey`, `Treemap`, `Funnel`, `CalendarHeatmap`, `Gauge`. Severity tag colours come from the `--sev-*` tokens (`SeverityTag`), chart severity colours from `SEV_COLOR`, categorical
series from `--c1…--c8` (theme-aware). Rendered at real pixel width for crisp labels.

## 7. Brand

Mark: the clay bowl (`public/logo.svg`, `BrandMark`; `npm run assets` regenerates PNGs). Wordmark: "Glinko" in the heading font, 600 + "by Altumptic". Never recolour the mark outside the clay/ink pair.

## 8. Performance

- Every page is a lazy chunk; nav hover prefetches, and all chunks warm up on idle after start.
- Heavy libs split (`xterm`, `sql.js`, `icons`, `react`).
- Live state via `useSyncExternalStore`; identical WebSocket frames are dropped (no re-render).
- Stable translator function per language.

## 9. Motion

0.16s and 0.32s, `cubic-bezier(.22, 1, .36, 1)`; `live-dot` pulse for live status. Respects `data-motion="reduced"`.

## 10. Accessibility

Text contrast ≥ WCAG AA on all three themes. Status never by color alone (dot + label).
Visible `:focus-visible` ring in the accent. Dialogs have `role="dialog"` + Esc.
