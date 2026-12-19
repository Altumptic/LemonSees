// Платформний шар: яка ОС на хості та як безпечно виконати там скрипт лише для читання.
//
// Linux, macOS і BSD — POSIX sh через SSH. Windows — PowerShell 5.1+ через OpenSSH для Windows.
// Скрипт PowerShell не вставляється в командний рядок: у рядку лише сталий короткий завантажувач (-EncodedCommand), а сам скрипт іде
// через stdin у base64. Тому не має значення, яка оболонка стоїть за замовчуванням (cmd, PowerShell, bash), немає ліміту 8191 символ
// cmd.exe і нема чого екранувати. Значення від аналітика потрапляють у скрипт лише через psArg() (base64-літерал), ніколи текстом.

export const OS_LIST = ["linux", "darwin", "freebsd", "openbsd", "netbsd", "windows"];
export const OS_LABEL = { linux: "Linux", darwin: "macOS", freebsd: "FreeBSD", openbsd: "OpenBSD", netbsd: "NetBSD", windows: "Windows" };
export const isBsd = (os) => os === "freebsd" || os === "openbsd" || os === "netbsd";

/* ---------------- POSIX sh ---------------- */

/**
 * Загортає сценарій так, щоб його виконав саме /bin/sh. sshd передає команду оболонці облікового запису, а це буває zsh (типова на macOS),
 * fish чи csh: там шаблон без збігів або `$(…)` обриває сценарій. Тому літерами лишаються тільки знаки без особливого змісту в будь-якій оболонці,
 * а решта йде вісімковими кодами байтів. Це стосується і `{a,b}`: bash 3.2 (це /bin/sh на macOS) розгортає їх навіть у вкладених лапках.
 */
export const posixCommand = (script) =>
  `exec /bin/sh -c 'eval "$(printf %b "${Array.from(Buffer.from(String(script), "utf8"), (b) => {
    const c = String.fromCharCode(b);
    return /[A-Za-z0-9 _.\/:=-]/.test(c) ? c : `\\0${b.toString(8).padStart(3, "0")}`;
  }).join("")}")"'`;

/* ---------------- PowerShell ---------------- */

const BOOTSTRAP =
  // Сеанс, запущений із PowerShell 7, успадковує його шлях модулів, і в 5.1 зникають Get-FileHash, Get-Acl та інші: свої — першими
  "$env:PSModulePath=$PSHOME+'\\Modules;'+[Environment]::GetEnvironmentVariable('PSModulePath','Machine');" +
  "$ErrorActionPreference='SilentlyContinue';$ProgressPreference='SilentlyContinue';" +
  // Один рядок, а не все до кінця вводу: кінець вводу навмисно не надсилаємо (див. runPsText)
  "$c=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine().Trim()));" +
  "$r=(& ([ScriptBlock]::Create($c))|Out-String -Width 1000000);" +
  "$b=[Text.Encoding]::UTF8.GetBytes($r);$o=[Console]::OpenStandardOutput();$o.Write($b,0,$b.Length);$o.Flush()";

export const PS_COMMAND = `powershell -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(BOOTSTRAP, "utf16le").toString("base64")}`;
export const encodePs = (script) => Buffer.from(script, "utf8").toString("base64");

/** Рядок аналітика як безпечний вираз PowerShell: у base64 немає ні лапок, ні `$`, ні зворотних апострофів. */
export const psArg = (s) => `([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(String(s), "utf8").toString("base64")}')))`;

/**
 * Виконує скрипт PowerShell і повертає текст. Ввід лишається відкритим (`keepStdin`): EOF одразу після великого сценарію змушує OpenSSH для
 * Windows приблизно в половині випадків заблокувати СУСІДНЮ команду того ж з'єднання до таймауту. Канал закриє сам хост, коли процес завершиться.
 */
export async function runPsText(conn, script, opts = {}) {
  const r = await conn.exec(PS_COMMAND, { timeout: 60000, ...opts, stdin: `${encodePs(script)}\n`, keepStdin: true });
  return { text: r.stdout.replace(/^\uFEFF/, ""), truncated: !!r.truncated, code: r.code, stderr: r.stderr };
}

/** Виконує скрипт, який повертає рівно один об'єкт у JSON. Неповний чи порожній вивід — помилка, а не «нічого не знайдено». */
export async function runPsJson(conn, script, opts = {}) {
  const r = await runPsText(conn, script, opts);
  const from = r.text.indexOf("{");
  const to = r.text.lastIndexOf("}");
  if (from < 0 || to < from) throw new Error(`Windows-хост не повернув даних${r.stderr ? `: ${r.stderr.trim().slice(0, 200)}` : ""}`);
  try {
    return JSON.parse(r.text.slice(from, to + 1));
  } catch {
    throw new Error("Windows-хост повернув пошкоджені дані");
  }
}

/** PowerShell 5.1 може віддати одиничний елемент без масиву або null: завжди масив. */
export const arr = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

/* ---------------- POSIX sh ---------------- */

/**
 * Спільний початок скриптів для POSIX-хостів.
 * PATH: у неінтерактивній SSH-сесії звичайного акаунта немає /usr/sbin, і sshd, ufw, iptables виглядали б «невстановленими».
 * S: `sudo -n`, лише якщо він працює без пароля. timeout: на macOS команди немає, тож без неї команда виконується напряму
 * (загальний ліміт часу все одно тримає SSH-шар).
 */
export const SH_PRELUDE = String.raw`LC_ALL=C; export LC_ALL
PATH="$PATH:/usr/sbin:/sbin:/usr/local/sbin:/usr/local/bin"; export PATH
S=""; [ "$(id -u)" = 0 ] || { command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null && S="sudo -n"; }
command -v timeout >/dev/null 2>&1 || timeout() { shift; "$@"; }
priv() { [ "$(id -u)" = 0 ] || [ -n "$S" ]; }
`;

/* ---------------- Визначення ОС ---------------- */

const UNAME = { linux: "linux", darwin: "darwin", freebsd: "freebsd", openbsd: "openbsd", netbsd: "netbsd", dragonfly: "freebsd" };

/** Розбір `uname -s`. null — це не POSIX-система (або Windows із оболонкою, де uname немає). */
export function parseUname(text) {
  const m = /^\s*(Linux|Darwin|FreeBSD|OpenBSD|NetBSD|DragonFly|MINGW\S*|MSYS\S*|CYGWIN\S*)\s*$/im.exec(text || "");
  if (!m) return null;
  return UNAME[m[1].toLowerCase()] ?? "windows"; // Git Bash / MSYS / Cygwin як оболонка sshd на Windows
}

/** Питає хост, яка в нього ОС. Кидає помилку, якщо система не підтримується: мовчки вважати її Linux означало б хибні дані. */
export async function detectOs(conn) {
  const u = await conn.exec("uname -s", { timeout: 15000 });
  const os = parseUname(u.stdout);
  if (os) return os;
  const w = await runPsText(conn, "'OS='+[Environment]::OSVersion.Platform", { timeout: 30000 });
  if (/OS=Win32NT/.test(w.text)) return "windows";
  throw new Error("Операційну систему хоста не визначено: підтримуються Linux, macOS, FreeBSD, OpenBSD і Windows (OpenSSH)");
}

/** ОС підключення. Об'єкти без detectOs (тести, старі виклики) вважаються Linux. */
export async function osOf(conn) {
  if (typeof conn?.detectOs === "function") return conn.detectOs();
  return conn?.os ?? "linux";
}
