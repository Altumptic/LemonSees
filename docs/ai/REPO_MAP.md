# Repo map (generated — do not edit)

Regenerate: `npm run docs:map`. CI fails if this file is stale. For meaning and invariants read [AGENTS.md](../../AGENTS.md) and [ARCHITECTURE.md](../ARCHITECTURE.md).

| File | What it is |
|---|---|
| `.github/workflows/ci.yml` | A newer push to the same pull request makes the older run useless; runs on main are never cancelled. |
| `.github/workflows/codeql.yml` |  |
| `.github/workflows/installers.yml` | Installs every desktop build on a clean machine, starts it, restarts it and removes it (scripts/smoke-desktop.mjs). |
| `.github/workflows/packages.yml` | The Homebrew cask, the AUR package and the Scoop manifest in this repository really install and start the published release; |
| `.github/workflows/release.yml` | Тег v* → портативні збірки Windows/Linux + веб-архів, а також докази автентичності (Altumptic PSB §3): |
| `.github/workflows/tor.yml` | The real engine through the real Tor network, with a firewall that counts every packet that tries to go past Tor |
| `AGENTS.md` | AGENTS.md — Glinko (read this first, then stop exploring) |
| `CHANGELOG.md` | Changelog |
| `CHANGELOG.md` | Changelog |
| `CHANGELOG.md` | Changelog |
| `CLAUDE.md` |  |
| `CONTRIBUTING.md` | Contributing to Glinko |
| `CONTRIBUTORS.md` | Contributors |
| `DESIGN.md` | Glinko by Altumptic — Design Spec |
| `README.md` | Glinko |
| `SECURITY.md` | Security Policy |
| `SUPPORT.md` | Getting help with Glinko |
| `bench/compare/lab.mjs` | Comparison lab: Glinko against the tools people use for the same jobs on one Linux server. |
| `bench/compare/results/2026-12-23-lynis-report.dat` | Lynis Report |
| `bench/compare/results/2026-12-23.json` |  |
| `bench/core.bench.mjs` | Бенчмарк гарячих шляхів. Запуск: npm run bench  (потрібен зібраний .wasm: npm run build:core) |
| `core/fuzz/Cargo.toml` |  |
| `core/lemonsees-core/Cargo.toml` |  |
| `core/lemonsees-core/src/auth.rs` | Аналіз журналів SSH-автентифікації (journald / auth.log / secure). |
| `core/lemonsees-core/src/fim.rs` | Контроль цілісності файлів: порівняння знімка з базовою лінією. |
| `core/lemonsees-core/src/hash.rs` | HashMap із сидованим хешером. |
| `core/lemonsees-core/src/ip.rs` | Розбір та класифікація IP-адрес у рядках журналів. |
| `core/lemonsees-core/src/lib.rs` | Glinko core — гарячі шляхи двигуна, написані на безпечному Rust. |
| `core/lemonsees-core/src/rules.rs` | Рушій правил виявлення. |
| `core/lemonsees-core/src/ssh.rs` | SSH-гігієна парку: розбір `sshd -T`, `authorized_keys`, використання ключів у журналі та оцінка по всьому парку. |
| `core/lemonsees-core/src/time.rs` | Розбір часових міток рядків журналів без зовнішніх залежностей. |
| `core/lemonsees-wasm/Cargo.toml` |  |
| `core/lemonsees-wasm/src/lib.rs` | WebAssembly-обгортка над `lemonsees-core`. |
| `docs/ARCHITECTURE.md` | Architecture |
| `docs/COMPARISON.md` | Glinko compared with Lynis, AIDE, fail2ban, Wazuh and OpenSCAP |
| `docs/DEVELOPMENT.md` | Development |
| `docs/FIRST-SERVER.md` | Monitor your first Linux server |
| `docs/GUIDE.md` | Your first hour with Glinko |
| `docs/INSTALL.md` | Install Glinko |
| `docs/OPEN-ITEMS.md` | Open items: what a person has to do |
| `docs/PERFORMANCE.md` | Performance (measured, reproducible) |
| `docs/README.md` | Glinko documentation |
| `docs/RELEASE.md` | Release process |
| `docs/ROADMAP.md` | Roadmap |
| `docs/TESTING.md` | Help us test Glinko (beta) |
| `docs/VALIDATION.md` | Validation on real servers |
| `docs/compliance/ACCESSIBILITY.md` | Accessibility (WCAG 2.2, EN 301 549) |
| `docs/compliance/CRA.md` | Cyber Resilience Act (Regulation (EU) 2024/2847): readiness of Glinko |
| `docs/compliance/GDPR.md` | GDPR (Regulation (EU) 2016/679): using Glinko with personal data |
| `docs/compliance/ISO27001.md` | ISO/IEC 27001:2022 Annex A: alignment table |
| `docs/compliance/NIS2.md` | NIS2 (Directive (EU) 2022/2555): what Glinko can support |
| `docs/compliance/README.md` | Standards and regulations: where Glinko stands |
| `docs/compliance/SOURCES.md` | Sources used by the compliance pages |
| `docs/compliance/STRATA.md` | Strata 1.1: where Glinko stands |
| `docs/deploy/WEB.md` | Deploying Glinko in web mode |
| `docs/features/integrations.md` | Integrations |
| `docs/features/rules.md` | Detection rules and rule files |
| `docs/features/ssh-hygiene.md` | SSH hygiene across the fleet |
| `docs/legal/PRIVACY.md` | Privacy |
| `docs/legal/TRADEMARKS.md` | Names and logos |
| `docs/rename/GLINKO.md` | Rename: LemonSees → Glinko |
| `docs/rename/homebrew-tap/Casks/glinko@beta.rb` | The release files keep the LemonSees-<version>-* names for now (see docs/rename/GLINKO.md). |
| `docs/rename/homebrew-tap/README.md` | Altumptic Homebrew Tap |
| `docs/security/RELEASE-NOTES-FOOTER.md` | ## Verify this release |
| `docs/security/SECURITY-NOTES.md` | Glinko — Security design notes |
| `docs/security/THREAT-MODEL.md` | Glinko — Threat model (short) |
| `docs/security/TOR.md` | Tor, concealment and network privacy |
| `docs/security/VERIFY.md` | Verify a Glinko release (formerly LemonSees) |
| `docs/site/glinko.md` | Site kit: Glinko (state of 2026-12-24) |
| `electron/main.js` | Glinko by Altumptic — десктопна SOC-оболонка для Windows і Linux. |
| `electron/migrate.js` | Перенесення конфігу зі старого імені застосунку (ШОК), щоб оновлення не втрачало хости. Після «Стерти всі дані» |
| `package.json` |  |
| `scripts/build-core.mjs` | Збірка Rust-ядра у WebAssembly → server/core/lemonsees_core.wasm (+ .sha256). |
| `scripts/build-info.mjs` | Пише server/build-info.json (коміт і час збірки) перед пакуванням. Викликається в CI; локально не потрібен |
| `scripts/check-version.mjs` | Strata 1.1: one version number across tag, package, lockfile and changelog; the build fails if they differ. |
| `scripts/ci-sshd.ps1` | Prepares OpenSSH Server and two accounts on a THROW-AWAY Windows CI machine for scripts/validate-ssh.mjs. |
| `scripts/ci-sshd.sh` | Prepares sshd and two accounts on a THROW-AWAY Linux or macOS CI machine for scripts/validate-ssh.mjs. |
| `scripts/gen-packages.mjs` | Homebrew cask, AUR PKGBUILD, маніфести Scoop і winget для опублікованого релізу: node scripts/gen-packages.mjs v3.9.0-rc.1 |
| `scripts/gen-repo-map.mjs` | Генерує docs/ai/REPO_MAP.md: файл → однорядковий опис (перший коментар/doc-рядок) + розмір. |
| `scripts/gen-third-party.mjs` | Перелік сторонніх ліцензій. |
| `scripts/lab.mjs` | A small fleet of real servers on your own computer, to try Glinko on something other than the demo data (docs/GUIDE.md). |
| `scripts/promo-overlay.js` | Оверлей «режисера» для промо-ролику Glinko by Altumptic. |
| `scripts/promo.cjs` | Glinko by Altumptic — промо-ролик із ЖИВОГО застосунку (демо-режим), без монтажу картинок. |
| `scripts/render.cjs` | Glinko by Altumptic — генератор графіки через офскрін-рендер Electron. |
| `scripts/smoke-desktop.mjs` | Starts an INSTALLED desktop build the way a user does and checks that it really works: the window draws, the engine and |
| `scripts/smoke-docker.sh` | Starts the Docker image the way docker-compose.yml does (read-only, no capabilities) and checks that it works. |
| `scripts/smoke-tor.sh` | Starts the strict Tor setup from the compose files and checks that the engine has no way out except the Tor container. |
| `scripts/validate-distros.mjs` | The whole engine against a real sshd on one Linux distribution, over the network, with real failed logins. |
| `scripts/validate-host.mjs` | Runs the REAL collectors against a real system and compares their answers with independent sources. No SSH and no mocks: |
| `scripts/validate-ssh.mjs` | End-to-end validation: the real engine, a real sshd, real failed logins. Nothing is mocked. |
| `scripts/validate-tor.mjs` | The real engine through the real Tor network, with a firewall that counts every packet the engine tries to send past Tor. |
| `scripts/world-dots.mjs` | Генерує src/lib/worldDots.ts — крапкову маску суші (equirectangular) для карти атак. |
| `server/agent.js` | Опційний агент Glinko: легкий POSIX-sh колектор (лише читання, без root, без демонів). |
| `server/alertlang.js` | Мова текстів, які двигун пише сам: інциденти, їхні подробиці й сповіщення в інтеграції (Slack, Telegram, пошта чергового). |
| `server/allowlist.js` | Білий список адрес для сповіщень про підозрілі входи: окрема адреса або мережа (CIDR), IPv4 чи IPv6. |
| `server/auth.js` | Доступ у веб-режимі. Якщо задано GLINKO_TOKEN (або старе LEMONSEES_TOKEN) — усі /api та /ws вимагають сесії. |
| `server/authfallback.js` | Запасний пошук підозрілих входів на JavaScript — коли Rust-ядро недоступне (немає .wasm, LEMONSEES_CORE=off, збій модуля). |
| `server/buildinfo.js` | Версія збірки (PSB versioning §1.4–1.5): одна правда для `--version`, `/api/info` і екрана «Про програму». |
| `server/checks.js` | Єдиний перелік перевірок стану хоста: постура, вразливості й комплаєнс беруть результати звідси, тож не можуть суперечити одне одному. |
| `server/cli.js` | Командний рядок: `lemonsees <команда>` і `lemonsees-check <host/all>` (те саме, що `lemonsees check`) для cron, CI та термінала. |
| `server/collector.js` | Збирач метрик: один exec на цикл. Linux, macOS, BSD — sh; Windows — PowerShell (див. platform.js). |
| `server/compliance.js` | Комплаєнс: автоматичні контролі (CIS-подібні) перевіряються по SSH, ручні (governance) атестує аналітик, стан зберігається локально. |
| `server/config.js` | Дані й налаштування Glinko у каталозі конфігурації: усі файли зашифровані й записуються атомарно (server/store.js). |
| `server/core/index.js` | Фасад Rust-ядра (WebAssembly). Усі гарячі шляхи (аналіз auth-журналів, правила, FIM-diff) викликаються звідси. |
| `server/db.js` | Робота з базами даних через SSH-тунель (local port forwarding). |
| `server/edr.js` | EDR: телеметрія кінцевої точки по SSH — процеси та механізми автозапуску (персистентності). Linux, macOS, BSD, Windows. |
| `server/engines.js` | Реєстр рушіїв БД. family визначає, який адаптер використовує сервер: |
| `server/env.js` | Змінні середовища: GLINKO_* — основні, LEMONSEES_* — старі імена, що працюють і далі. |
| `server/extensions.js` | Розширення двигуна Glinko 3.1: мережа/приватність, інтеграції (у т.ч. Wazuh), агенти, власні правила. |
| `server/facts.js` | Факти про стан безпеки хоста: один збір для постури, вразливостей і комплаєнсу. Лише читання. |
| `server/fim.js` | FIM — контроль цілісності критичних файлів по SSH (як syscheck у Wazuh, але без агента). Linux, macOS, BSD, Windows. |
| `server/geoip.js` | Гео-IP збагачення адрес атакуючих — OPT-IN (PSB P2 «least data»). |
| `server/guard.js` | Захист периметра двигуна (PSB §5.1, §5.3): |
| `server/health.js` | Сповіщення про стан хоста: процесор, памʼять, диск, inode, swap і втрата звʼязку. Чиста логіка без вводу-виводу (test/health.test.js). |
| `server/history.js` | Історія метрик: останні виміри як є, далі хвилинні й 15-хвилинні інтервали. Для інтервалу зберігаються середнє і МАКСИМУМ: |
| `server/hostkeys.js` | Перевірка ключа хоста за known_hosts аналітика (формат OpenSSH, sshd(8) "SSH_KNOWN_HOSTS FILE FORMAT"). |
| `server/hygiene.js` | SSH-гігієна парку (docs/features/ssh-hygiene.md): ефективні налаштування sshd, ключі в authorized_keys з відбитками, |
| `server/hygienealerts.js` | Сповіщення про ЗМІНИ SSH-гігієни: новий ключ в authorized_keys і погіршення налаштувань sshd між двома сканами одного хоста. |
| `server/hygieneextra.js` | SSH-гігієна: те, чого не видно з глобальних налаштувань — перевизначення з блоків `Match` для окремих акаунтів, центри сертифікації, |
| `server/index.js` | Glinko by Altumptic — двигун SOC-платформи. |
| `server/integrations.js` | Інтеграції Glinko — повністю опційні: без них продукт працює автономно. |
| `server/lemonsees.js` | `lemonsees <команда>`: стан, хости, інциденти, правила, перевірка журналу аудиту. Уся логіка — у cli.js. |
| `server/logs.js` | Журнали хоста: перегляд хвоста (сторінка «Події») і рядки для власних правил виявлення. Лише читання. |
| `server/netops.js` | NDR та утиліти аналітика: активні зʼєднання, мережеві інструменти (dig/whois/ping/…), |
| `server/netproxy.js` | Мережевий шар приватності: SOCKS5 / HTTP CONNECT проксі (VPN-шлюз, Tor, корпоративний проксі) |
| `server/platform.js` | Платформний шар: яка ОС на хості та як безпечно виконати там скрипт лише для читання. |
| `server/rulefile.js` | Правила виявлення у файлах: власний формат YAML (експорт, імпорт, спільні набори) та імпорт підмножини Sigma. |
| `server/rulepacks/auditd.yml` |  |
| `server/rulepacks/sudo.yml` |  |
| `server/rulepacks/web.yml` |  |
| `server/security.js` | Постура безпеки хоста по SSH (агентлес): порти, сесії, невдалі входи, брандмауер, оновлення, sshd. |
| `server/ssh.js` | SSH-пул: одне тривале з'єднання на хост (multiplexing), |
| `server/sshconfig.js` | Імпорт хостів з ~/.ssh/config (лише читання, лише на запит аналітика). |
| `server/sshfallback.js` | JavaScript-близнюк `core/lemonsees-core/src/ssh.rs`: розбір хоста (крок 1) і оцінка парку (крок 2) для SSH-гігієни без Rust-ядра. |
| `server/store.js` | Надійне зашифроване сховище файлів даних. Три гарантії: |
| `server/suspects.js` | Автоматичні інциденти про «підозрілий вхід»: успішний вхід з адреси, яка перед тим багато разів невдало намагалась. |
| `server/terminal.js` | Інтерактивний термінал (/ws/term): міст між WebSocket і SSH-shell. |
| `server/threats.js` | Threat intelligence: невдалі й успішні входи на хост (sshd у journald, auth.log, unified log; RDP, SMB і OpenSSH на Windows). |
| `server/tls.js` | HTTPS для веб-режиму: власний сертифікат (GLINKO_TLS_CERT / GLINKO_TLS_KEY; старі LEMONSEES_* теж діють) |
| `server/updates.js` | Ручна перевірка оновлень (CRA Annex I 2(c): користувача можна повідомити про оновлення безпеки). |
| `server/uptime.js` | Uptime-моніторинг сайтів/ендпоінтів. HTTP-перевірки з двигуна (fetch), |
| `server/vault.js` | Сховище секретів: AES-256-GCM для паролів, passphrase, токенів інтеграцій у конфігу. |
| `server/vulns.js` | Аналіз вразливостей: конфігурація, експозиція та стан патчів хоста (у стилі легкого Lynis). Linux, macOS, BSD, Windows. |
| `src/App.tsx` |  |
| `src/components/Brand.tsx` | Знак Glinko (by Altumptic): глиняна піала, що читається і як око, яке дивиться вниз. |
| `src/components/CommandPalette.tsx` |  |
| `src/components/PickFile.tsx` | Кнопка, що відкриває вибір файлу й віддає його текст. Завеликий файл не читається. |
| `src/components/Popover.tsx` | Випадаючі панелі оболонки (верхня панель, сайдбар): role="dialog" з назвою, фокус переходить на перший елемент панелі, |
| `src/components/PrivacyMask.tsx` | Вмикає режим приватності: поки він увімкнений, маскує на екрані імена, адреси й користувачів хостів та IP-адреси. |
| `src/components/RuleImport.tsx` | Вбудовані набори локалізовано тут; невідомий набір показує англійський текст із файлу. |
| `src/components/SectionNav.tsx` | «Ще в цьому розділі»: під заголовком сторінки одна стисла кнопка зі списком усіх сторінок пункту меню, щоб другорядні екрани |
| `src/components/Sidebar.tsx` | Лівий сайдбар Glinko (232px): знак і «by Altumptic», перемикач середовища, меню простою мовою у трьох групах, |
| `src/components/SshConfigImport.tsx` | Причини й попередження приходять із сервера англійською: тут вони відповідають локалізованим рядкам. |
| `src/components/ThemeSwitch.tsx` | Перемикач тем: Glass, Calm, Editorial. Кнопка верхньої панелі з меню; той самий список на сторінці налаштувань. |
| `src/components/TitleText.tsx` | Заголовок сторінки: тонкий, з жирнішим ключовим словом (останнє слово назви; у назві з одного слова — вона вся). |
| `src/components/Topbar.tsx` | Верхня панель: пошук із підказкою синтаксису (ip:, host:, user:) і гарячою клавішею «/», період (15 хв … 7 днів), |
| `src/components/charts.tsx` | Легка SVG-бібліотека графіків без залежностей: лінійні, стовпчикові з накопиченням, |
| `src/components/charts2.tsx` | Розширені графіки аналітики: Sankey, Treemap, воронка, календарна теплова карта, шкала. |
| `src/components/incidents/ExtraFilters.tsx` | «+ Фільтр»: невеликий поповер із додатковими умовами (пошук, стан, походження, лише прострочені). |
| `src/components/incidents/IncidentDetail.tsx` | Картка вибраного інциденту: хто/що/де простими словами, доказ, план дій, дії аналітика, статус, таймлайн. |
| `src/components/incidents/IncidentForm.tsx` | Форма створення / редагування інциденту (ті самі поля, що й раніше: назва, важливість, стан, сервер, категорія, виконавець, опис). |
| `src/components/incidents/IncidentTable.tsx` | Таблиця інцидентів: важливість, що сталося, сервер, хто, строк реакції, стан. Клавіатура: ↑ ↓ Home End — вибір, Enter — до картки. |
| `src/components/incidents/logic.d.ts` |  |
| `src/components/incidents/logic.js` | Чиста логіка сторінки «Інциденти»: строк реакції, вкладки, висновок-підзаголовок, пояснення простими словами, |
| `src/components/incidents/shared.tsx` | Спільне для частин сторінки «Інциденти»: підписи станів, строк реакції (з перекладом), форма імені аналітика. |
| `src/components/kit.tsx` | ============================================================================ |
| `src/components/overview/EventsChart.tsx` | Великий графік «Події безпеки» по годинах: три шари (дії в системі, підозрілі входи, інциденти), позначка піку, підказка при наведенні й з к |
| `src/components/overview/LiveFeed.tsx` | «Події наживо»: останні записи з усіх серверів із кольоровою смужкою важливості, сервером і часом. |
| `src/components/overview/MetricRow.tsx` | П'ять показників угорі «Огляду»: число, зміна проти попереднього періоду, міні-графік і пояснення людською мовою. |
| `src/components/overview/ServerCards.tsx` | «Сервери»: картка на кожен хост зі станом простими словами (під атакою / розслідуємо / усе добре) і навантаженням CPU. |
| `src/components/overview/TopLists.tsx` | Три топ-списки: «Звідки атакують», «Найактивніші IP», «Що намагаються зламати». |
| `src/components/overview/model.ts` | Модель екрана «Огляд безпеки»: з сирих даних двигуна (хости, інциденти, журнал дій, звіти про загрози) |
| `src/components/overview/useOverviewData.ts` | Завантаження даних для «Огляду безпеки». Усе читається з двигуна (або з демо-двигуна), нічого не вигадується. |
| `src/components/servers/HostDialogs.tsx` | Спільні діалоги керування серверами для екранів «Сервери й агенти» та «Хости»: |
| `src/components/servers/HostForm.tsx` | Форма «Додати сервер / Редагувати сервер» (SSH-хост). Усі поля й можливості попередньої форми збережено: |
| `src/components/servers/HostForm.tsx` | Форма «Додати сервер / Редагувати сервер» (SSH-хост). Усі поля й можливості попередньої форми збережено: |
| `src/components/servers/HostForm.tsx` | Форма «Додати сервер / Редагувати сервер» (SSH-хост). Усі поля й можливості попередньої форми збережено: |
| `src/components/servers/ServerDetail.tsx` | Картка вибраного сервера праворуч: стан простими словами, ключові факти, навантаження, спроби входу, |
| `src/components/servers/ServerTable.tsx` | Таблиця серверів: назва (mono) + ОС, стан простими словами, CPU/RAM/диск, відкриті інциденти, останні дані й спосіб збору. |
| `src/components/servers/logic.d.ts` |  |
| `src/components/servers/logic.js` | Чиста логіка екранів «Сервери й агенти» (без React): фільтри, лічильники, навантаження, події, агенти. |
| `src/components/servers/parts.tsx` | Дрібні спільні частини екранів «Сервери й агенти». |
| `src/components/servers/useAgents.ts` | Список агентів (необовʼязкових): null — ще не завантажено або двигун не відповів (невідомо, а не «жодного»). |
| `src/components/servers/useHostThreats.ts` | Спроби входу на конкретний сервер (аналіз журналу входів по SSH, лише читання). Результат кешується на 90 с, |
| `src/components/servers/useRouteLocked.ts` | Чи задано маршрут середовищем (`GLINKO_SOCKS5`): тоді власний проксі сервера не діє і так не називається. |
| `src/components/threats/AttackMap.tsx` | Карта джерел атак: крапковий світ (src/lib/worldDots.ts), одна кружка на країну, клік обирає країну. |
| `src/components/threats/MitreMatrix.tsx` | Матриця MITRE ATT&CK: тактики — стовпці, техніки — клітинки. Назва простими словами першою, код — дрібний моноширинний. |
| `src/components/threats/useThreats.ts` | Збір звітів про атаки з одного чи кількох серверів і їхнє злиття. Опитування поважає перемикач «Наживо». |
| `src/components/ui.tsx` | -------- Каркас -------- |
| `src/lib/analytics.ts` | SOC-аналітика поверх інцидентів і аудиту: тренди, розподіли, MITRE ATT&CK, MTTR. |
| `src/lib/api.ts` |  |
| `src/lib/cspNonce.ts` | Одноразовий nonce для <style>, який створює бібліотека термінала (xterm). CSP сторінки не має 'unsafe-inline' для стилів: |
| `src/lib/demo.ts` | Демо-режим: повністю локальний «двигун» з правдоподібними даними. |
| `src/lib/demoExt.ts` | Демо-дані для модулів 3.1: мережа/приватність, інтеграції, Wazuh, правила, агенти. |
| `src/lib/engineText.ts` | Повідомлення двигуна, яких немає серед рядків інтерфейсу (i18n.ts): помилки SSH, проксі, файлів та інтеграцій. |
| `src/lib/engines.ts` | Клієнтський реєстр рушіїв БД (дзеркало server/engines.js). |
| `src/lib/health.ts` | Назва активної тривоги про стан хоста: "disk:/data" → «Диск /data». |
| `src/lib/hostStatus.d.ts` | Ключ i18n (українською). |
| `src/lib/hostStatus.js` | Стан сервера простими словами — ОДНА функція для всіх екранів (Огляд, Сервери й агенти, Інциденти). |
| `src/lib/i18n.ts` | Легка i18n: ключ — український рядок, словники — переклади. |
| `src/lib/intent.ts` | Наміри через хеш: #/infra/hosts?new — сторінка відкриває форму створення. |
| `src/lib/lang.ts` | Мова першого запуску: перша з мов браузера, яку Glinko має; інакше англійська. Далі діє вибір користувача в налаштуваннях. |
| `src/lib/numfmt.ts` | Числа з одиницями мовою інтерфейсу (інваріант 8): «1,2 млн» / «1.2M» / «1,2 Mio.» без вбудованих українських слів. |
| `src/lib/overviewCore.d.ts` |  |
| `src/lib/overviewCore.js` | Огляд безпеки: чиста логіка (без DOM і React), щоб її можна було перевірити в Node (test/overview.test.js). |
| `src/lib/period.ts` | Період і режим «Наживо» верхньої панелі — спільні для всіх екранів. |
| `src/lib/redact.ts` | Режим приватності: приховує IP, імена хостів і користувачів на екрані (display-only). DOM не змінюється: |
| `src/lib/redactCore.d.ts` |  |
| `src/lib/redactCore.js` | Режим приватності для скриншотів: чиста логіка пошуку чутливих фрагментів у тексті (без DOM, тестується в Node). |
| `src/lib/route.ts` | Локальний SOCKS5 на порту Tor (служба: 9050, Tor Browser: 9150). |
| `src/lib/settings.ts` |  |
| `src/lib/shell.ts` | Спільний стан оболонки: середовище, швидкість подій, відкриті інциденти. |
| `src/lib/sshimport.ts` | Типовий особистий ключ: ним зазвичай заходять усюди, тож за ним сервери повʼязуються між собою. |
| `src/lib/themes.ts` | Три теми інтерфейсу. Кольори й розміри живуть у src/styles.css (data-theme); тут лише список і міграція старих значень. |
| `src/lib/threatsUi.ts` | Чиста логіка екрана «Атаки й загрози» і матриці MITRE: злиття звітів кількох серверів, підсумки по країнах, |
| `src/lib/types.ts` | Пороги сповіщень про стан; 0 — перевірку вимкнено. У хоста — лише поля, що відрізняються від загальних. |
| `src/lib/worldDots.ts` | Згенеровано scripts/world-dots.mjs — не редагувати вручну. |
| `src/main.tsx` |  |
| `src/nav.ts` |  |
| `src/pages/Agents.tsx` | «Агенти» (#/edr/agents): необовʼязковий легкий агент (POSIX sh, без root, лише читання). За замовчуванням агенти не потрібні — |
| `src/pages/Analytics.tsx` |  |
| `src/pages/Audit.tsx` |  |
| `src/pages/Compliance.tsx` |  |
| `src/pages/Connections.tsx` |  |
| `src/pages/Containers.tsx` |  |
| `src/pages/Dashboard.tsx` | Огляд безпеки: за 5 секунд зрозуміло, чи все гаразд, що горить і куди натиснути. |
| `src/pages/Database.tsx` |  |
| `src/pages/Endpoints.tsx` | «Сервери й агенти» (#/edr/endpoints): усі сервери одним поглядом — що горить, що розслідуємо, де немає звʼязку. |
| `src/pages/Events.tsx` | Типові журнали кожної ОС. `journal` — системний журнал (journald або unified log), `eventlog:` — журнал подій Windows. |
| `src/pages/Fim.tsx` |  |
| `src/pages/Hosts.tsx` | «Хости» (#/infra/hosts): керування списком серверів — адреса, спосіб входу, маршрут, теги; додати, імпортувати, редагувати, прибрати. |
| `src/pages/Hygiene.tsx` | Локалізовані назви й поради за кодом знахідки. Невідомий код показує англійський текст з ядра. |
| `src/pages/Incidents.tsx` | Інциденти: висновок у підзаголовку, вкладки з лічильниками, фільтри, таблиця і картка вибраного інциденту. |
| `src/pages/Integrations.tsx` |  |
| `src/pages/Investigate.tsx` |  |
| `src/pages/Metrics.tsx` | Невідоме значення показується прочерком, а не нулем |
| `src/pages/Mitre.tsx` | «Матриця атак» (MITRE ATT&CK): інциденти зіставлені з техніками за ключовими словами (src/lib/analytics.ts). |
| `src/pages/Networks.tsx` |  |
| `src/pages/Persistence.tsx` |  |
| `src/pages/Playbooks.tsx` |  |
| `src/pages/Privacy.tsx` |  |
| `src/pages/Processes.tsx` |  |
| `src/pages/Reports.tsx` |  |
| `src/pages/Rules.tsx` |  |
| `src/pages/Security.tsx` |  |
| `src/pages/Settings.tsx` |  |
| `src/pages/Status.tsx` |  |
| `src/pages/Terminal.tsx` |  |
| `src/pages/Threats.tsx` | «Атаки й загрози»: карта джерел, профіль атак (що підбирають, коли, кого) і таблиця атакуючих. |
| `src/pages/Toolkit.tsx` |  |
| `src/pages/Traffic.tsx` | Історія throughput на клієнті для спарклайнів |
| `src/pages/Uptime.tsx` |  |
| `src/pages/Volumes.tsx` |  |
| `src/pages/Vulnerabilities.tsx` |  |
| `src/pages/Wazuh.tsx` |  |
| `src/styles.css` | Self-hosted variable fonts — жодних мережевих запитів, миттєвий старт в Electron |
| `test/allowlist.test.js` | Білий список адрес: розбір CIDR, суворість (погані записи ніколи не «пропускають все») і зв'язок із сповіщеннями. |
| `test/anonymity.test.js` | Що може видати оператора: маршрут, який тихо слабшає, і його власні імена в трафіку. |
| `test/atrest.test.js` | Шифрування у спокої (EX-001 закрито): інциденти, журнал аудиту, базові лінії FIM, розібрані ключі SSH. |
| `test/auth.test.js` | Авторизація веб-режиму: без сесії — 401, неправильний токен — 401, обмеження спроб — 429. |
| `test/authfallback-nocore.test.js` | Підозрілі входи БЕЗ Rust-ядра: сповіщення не повинні від нього залежати. |
| `test/authfallback.test.js` | JS-відповідник пошуку підозрілих входів (server/authfallback.js) мусить поводитись так само, як Rust-ядро. |
| `test/bins.test.js` | Command names: the new Glinko names exist next to the old LemonSees ones; every bin target and launcher exists. |
| `test/cli.test.js` |  |
| `test/contrast.test.js` | WCAG 2.2 AA: контраст пар «текст на поверхні» в темах Glass, Calm і Editorial (і в економному режимі), прямо з токенів src/styles.css. |
| `test/core.test.js` | Тести Rust-ядра (WASM) та його інтеграції. Якщо .wasm не зібрано (npm run build:core) — тести ядра пропускаються, |
| `test/csp.test.js` | CSP (PSB §5.1): жодного 'unsafe-inline' ні для скриптів, ні для стилів; nonce для стилів випадковий на кожну відповідь. |
| `test/deploy.test.js` | Web deployment: invariants of the Dockerfile, docker-compose.yml, the release workflow and docs/deploy/WEB.md, |
| `test/electron-privacy.test.js` | The desktop shell must not open connections of its own outside the engine (and so outside the proxy and kill switch). |
| `test/engine-text.test.js` | Кожне повідомлення про помилку, яке двигун пише українською, інтерфейс уміє показати мовою користувача. |
| `test/env.test.js` | GLINKO_* — основні змінні середовища, LEMONSEES_* — старі імена (працюють і далі); GLINKO_* має пріоритет. |
| `test/erase.test.js` | «Стерти всі дані» (CRA Annex I 2(m), GDPR ст. 17) і видалення старих закритих інцидентів (GDPR ст. 5(1)(e)). |
| `test/hardening-checks.test.js` | Нові перевірки Linux (SSH-алгоритми, журнал, hostbased, LoginGraceTime, PermitUserEnvironment, права файлів, сервіси без шифрування). |
| `test/hardening.test.js` | Регресійні тести на виправлення з аналізу CodeQL (chore/security-triage). |
| `test/hostkeys.test.js` | Ключ хоста: known_hosts аналітика (вектори з реального ssh-keygen 9.6), рішення про підключення, ручне закріплення |
| `test/hygiene-alerts-e2e.test.js` | Наскрізно: скан → порівняння з попереднім → інциденти, з планувальником. Справжнє Rust-ядро, фейковий SSH-хост, фейковий Express. |
| `test/hygiene-nocore.test.js` | Ті самі наскрізні сценарії гігієни (скан → порівняння → інциденти → планувальник), але БЕЗ Rust-ядра. |
| `test/hygiene.test.js` | SSH-гігієна: серверна частина (docs/features/ssh-hygiene.md). Тести ядра, що потребують .wasm, пропускаються без нього. |
| `test/hygienealerts.test.js` | Сповіщення про зміни SSH-гігієни: що вважається зміною, яка серйозність, і головне: коли порівнювати НЕ можна. |
| `test/hygieneextra.test.js` | SSH-гігієна: блоки Match, центри сертифікації, власні файли ключів, історія та імпорт списку очікуваних ключів. |
| `test/i18n.test.js` | Повні мови не мають пропусків, а технічні назви, шляхи й числа лишаються такими самими в кожному перекладі. |
| `test/incidents-ui.test.js` | Сторінка «Інциденти»: строк реакції, вкладки, висновок, пояснення простими словами, блокування, експорт. |
| `test/integrations.test.js` | Інтеграції: Wazuh (вхідна, лише читання), ntfy і Matrix (вихідні). Усе проти локального mock-сервера (node:http/https). |
| `test/nav.test.js` | Меню (MENU) і таблиця маршрутів (SECTIONS): жодна сторінка не губиться, шляхи #/секція/вкладка не змінилися. |
| `test/overview.test.js` | «Огляд безпеки»: чиста логіка чисел (src/lib/overviewCore.js). Головне правило: невідоме — null, ніколи не 0. |
| `test/packages.test.js` | Package-manager files (scripts/gen-packages.mjs): the Glinko identifiers sit next to the LemonSees ones, share the release files and checksu |
| `test/platform.test.js` | Різні ОС: гарантія «лише читання» для ВСІХ скриптів, розбір виводу, чесне «невідомо». Справжні системи перевіряє scripts/validate-host.mjs. |
| `test/redact.test.js` | Режим приватності: чиста логіка пошуку чутливих фрагментів (src/lib/redactCore.js). |
| `test/reliability.test.js` | Надійність даних аналітика: атомарний запис, відновлення з попередньої копії, ключ сховища, повна копія; сповіщення про стан і історія. |
| `test/rulefile.test.js` | Правила у файлах: експорт і повторний імпорт, вбудовані набори, підмножина Sigma та нові формати часу. |
| `test/rules-api.test.js` | Правила через справжній двигун: набір, імпорт файлу, повтор, експорт; і командний рядок поверх того самого API. |
| `test/security.test.js` | Негативні тести безпеки (PSB §7): fail-closed, цілісність шифрування, Host/Origin, розбір недовіреного вводу. |
| `test/servers-ui.test.js` | «Сервери й агенти»: спільний стан сервера (hostStatus), фільтри, навантаження, події, агенти — чиста логіка без React, |
| `test/ssh-reset.test.js` | Сервер, що обриває TCP до рукостискання SSH: ssh2 тоді повідомляє про помилку двічі (обрив сокета і «Connection lost |
| `test/sshconfig.test.js` | Імпорт з ~/.ssh/config: семантика OpenSSH, безпека читання, стійкість до сміття. |
| `test/sshdjournal.test.js` | Регресія, знайдена на справжньому хості (Kali, OpenSSH 10.3, лише journald): з OpenSSH 9.8 події входу пише процес |
| `test/sshfallback.test.js` | SSH-гігієна без ядра: JS-дзеркало (server/sshfallback.js) має давати ТОЙ САМИЙ результат, що й Rust (core/.../ssh.rs). |
| `test/suspects.test.js` | Підозрілі входи: серйозність, дедуплікація, збір журналу (одне джерело), наскрізно через ядро. |
| `test/terminal.test.js` | Термінал (/ws/term): завеликий кадр чи порушення протоколу не повинні зупиняти двигун. |
| `test/theme-tokens.js` | Токени трьох тем із src/styles.css для тестів контрасту: каскад блоків, var(), прозорість і накладання на фон. |
| `test/threats-ui.test.js` | Екран «Атаки й загрози» і матриця MITRE: чиста логіка (src/lib/threatsUi.ts) і читабельність теплової шкали в обох темах. |
| `test/tls.test.js` | HTTPS-режим: самопідписаний сертифікат має бути SHA-256 / RSA-2048, з SAN і чесним терміном дії (PSB §2.1). |
| `test/tor-deploy.test.js` | Статична перевірка Tor-розгортання: torrc, compose-файли, entrypoint. Контейнерів тут не запускаємо. |
| `test/tor-privacy.test.js` | Tor / проксі: ніщо не йде напряму, ім'я резолвить проксі, окреме коло на ціль, відбиток двигуна. |
| `test/updates.test.js` | Ручна перевірка оновлень: порівняння версій за SemVer і вибір релізу за каналом (PSB versioning §2). |
| `test/version.test.js` | PSB versioning §1.4: одна правда про версію; `--version` друкує номер і коміт і нічого не створює й не запускає. |
| `test/workflows.test.js` | Ланцюг постачання: кожна стороння дія закріплена повним SHA, а скрипти встановлення залежностей у збірці не запускаються. |
