// Ручна перевірка оновлень (CRA Annex I 2(c): користувача можна повідомити про оновлення безпеки).
//
// Лише за натисканням кнопки: фонових запитів немає (NO-TELEMETRY). Запит іде до публічного API GitHub через ту саму
// мережеву політику, що й решта (проксі, Tor, kill switch: якщо захищений канал недоступний, запит не йде в обхід).
// Нічого не завантажує й не встановлює: показує версію й посилання на сторінку релізу, де є інструкція з перевірки підпису.
// Стабільному користувачеві ніколи не пропонується pre-release (PSB versioning §2).
import { netFetch } from "./netproxy.js";
import { BUILD } from "./buildinfo.js";

export const RELEASES_API = "https://api.github.com/repos/Altumptic/LemonSees/releases?per_page=20";
// Після перейменування репозиторію (21.12.2026) GitHub повертає html_url під новою назвою, тож приймаємо обидві; будь-який інший репозиторій відхиляється.
const PAGE_RE = /^https:\/\/github\.com\/Altumptic\/(?:LemonSees|Glinko)\/releases\/tag\/v[0-9A-Za-z.\-]+$/;

/** SemVer 2.0.0: «3.7.0-rc.1» → { core:[3,7,0], pre:["rc",1] } або null. */
export function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v ?? "").trim());
  if (!m) return null;
  return { core: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split(".").map((x) => (/^\d+$/.test(x) ? +x : x)) : [] };
}

/** Порівняння за правилами SemVer: від'ємне, якщо a < b. Версія без pre-release більша за ту саму з pre-release. */
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) - (y.pre.length ? -1 : 0);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    if (typeof p === "number" && typeof q === "number") return p - q;
    if (typeof p === "number") return -1;
    if (typeof q === "number") return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/** Вибирає реліз, який варто запропонувати, із відповіді API. Чиста функція: легко тестувати. */
export function pickUpdate(releases, current, channel) {
  const ok = (Array.isArray(releases) ? releases : [])
    .filter((r) => r && !r.draft && parseVersion(r.tag_name) && PAGE_RE.test(String(r.html_url ?? "")))
    .filter((r) => channel !== "stable" || !r.prerelease)
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
  const best = ok[0];
  if (!best) return { latest: null, newer: false };
  return {
    latest: { version: best.tag_name.replace(/^v/, ""), url: best.html_url, publishedAt: String(best.published_at ?? ""), prerelease: !!best.prerelease },
    newer: compareVersions(best.tag_name, current) > 0,
  };
}

export async function checkForUpdates() {
  const r = await netFetch(RELEASES_API, { headers: { accept: "application/vnd.github+json", "user-agent": "LemonSees-update-check" }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`GitHub API ${r.status}`);
  const list = await r.json();
  return { current: BUILD.version, channel: BUILD.channel, checkedAt: new Date().toISOString(), ...pickUpdate(list, BUILD.version, BUILD.channel) };
}
