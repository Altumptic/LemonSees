# Glinko by Altumptic — Design Spec

Single source of truth for the UI. The interface is a calm "clay" theme of the Altumptic brand: warm paper, an editorial
serif for page headings, one terracotta action per screen. Level and logic like Cloudflare Security, Datadog and Wazuh, but
readable by a non-specialist: within 5 seconds it is clear whether everything is OK, what is on fire and what to click.
No gradient cards, no neon, no emoji, no identical meaningless tiles, no decorative icons.

Tokens live in `src/styles.css` (`:root` = Clay light, default; `[data-theme="dark"]` = Clay Dark). Token names are stable:
unredesigned pages keep working and simply pick up the new values.

## 1. Color (Altumptic clay palette)

| Role | Token | Light |
|---|---|---|
| Page | `--background` | #F5F1EA |
| Sidebar | `--ink` | #EDE7DD |
| Top bar | `--topbar-bg` | #F8F5EF |
| Cards | `--surface` | #FFFFFF |
| Border | `--hairline` | #E6DFD4 |
| Inner lines | `--hairline-soft` | #F2ECE3 |
| Text / secondary | `--foreground` / `--muted-foreground` | #241D18 / #6E655C |
| Primary action (ONE per screen) | `--cta` | #C4643A (the brand terracotta, owner's decision), white bold text; hover #B35832 |
| Important secondary action | `--dark-action` | #241D18, white text |
| Links, small accent text, active states | `--primary` = `--link` | #A9502B |
| Severity | `--sev-critical` (white text), `--sev-high-bg/-fg`, `--sev-med-bg/-fg`, `--sev-low-*`, `--sev-info-*` | #B3402A · #F6DCC8/#7A3A14 · #EDE6DB/#4A3F35 |
| Charts | `--chart-normal` `--chart-suspicious` `--chart-blocked` `--chart-good` `--chart-good-soft` | #D8CDBF · #D9884F · #B3402A · #4E8A49 · #9DBE97 |
| Dark log block | `--log-bg` / `--log-fg` | #241D18 / #F3ECE1 |
| Alert strip, selected row, live | `--alert-crit-*`, `--alert-warn-*`, `--row-selected`, `--live-*` | warm tints |

- **Accepted exception (owner's decision, 22 Dec 2026):** white bold 13.5 px text on the brand #C4643A is about 4.0:1, below the 4.5:1 AA threshold for normal text (it passes 3:1). It applies to the one primary button per screen and the avatar only; hover is #B35832 (4.6:1). A darker fill (#B65830, 4.7:1) would remove the exception.
- Chart fills `--chart-suspicious` (#D9884F, about 2.8:1 on white) and `--chart-normal` are below 3:1 as non-text contrast; every bar value is also printed as a number or listed in text, so no information depends on the colour alone. A future change should darken these fills.
  Every text colour on a surface (links, success/warning/danger, muted) is >= 4.5:1. `test/contrast.test.js` computes the pairs for both themes from the tokens.
- `--success`, `--warning`, `--danger`, `--info` are the text-safe semantic colours; chart fills use `--chart-*` and the categorical `--c1..c6`.
- Rule: colour carries meaning. Neutral is warm grey; only status/risk uses red/orange/green. Severity colours are identical on every screen.
- Clay Dark mirrors the same roles on warm charcoal (`#1B1713` page, `#241E19` cards) with lighter clay for text.

## 2. Typography (self-hosted via @fontsource-variable, no CDN; works offline in Electron)

- Interface: **Inter**, 13.5px base (`--ui-size`).
- Page headings and the wordmark: **Source Serif 4**, weight 600 (`--font-serif`, `.serif`, `h1`).
- IPs, hosts, IDs, logs, terminal: **JetBrains Mono**. Never for labels.
- Labels (`.eyebrow`) are sentence case, 12.5px, medium weight.

## 3. Scale and shape

Default UI scale is **100 %** = 13.5px Inter (presets 90 / 100 / 115 / 130 in Settings, slider 80-150). Scale is CSS `zoom` on `body`; the root stays 16px so
rem utilities do not shift; shell heights use `.h-app` / `.min-h-app` (`100dvh / --zoom`).
Radii: buttons 9px (`--r-btn`), cards 14px (`--r-card`), tags 6px (`--r-tag`). Hit targets >= 34px (buttons 36px). Mock-up width 1440px.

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
series from `--c1…--c6` (theme-aware). Rendered at real pixel width for crisp labels.

## 7. Brand

Mark: the clay bowl (`public/logo.svg`, `BrandMark`; `npm run assets` regenerates PNGs). Wordmark: "Glinko" in Source Serif 4 600 + "by Altumptic". Never recolour the mark outside the clay/ink pair.

## 8. Performance

- Every page is a lazy chunk; nav hover prefetches, and all chunks warm up on idle after start.
- Heavy libs split (`xterm`, `sql.js`, `icons`, `react`).
- Live state via `useSyncExternalStore`; identical WebSocket frames are dropped (no re-render).
- Stable translator function per language.

## 9. Motion

160–220ms ease-out fades; `live-dot` pulse for live status. Respects `data-motion="reduced"`.

## 10. Accessibility

Text contrast ≥ WCAG AA on both themes. Status never by color alone (dot + label).
Visible `:focus-visible` ring in clay. Dialogs have `role="dialog"` + Esc.
