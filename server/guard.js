// Захист периметра двигуна (PSB §5.1, §5.3):
//  • Host-allowlist — блокує DNS rebinding (сторонній сайт, що резолвиться в 127.0.0.1);
//  • Origin-перевірка для API та WebSocket — блокує cross-site запити й cross-site WebSocket
//    (браузер не застосовує CORS до WebSocket, тому без цього будь-який сайт міг би відкрити термінал);
//  • CSP без 'unsafe-inline'/'eval' для скриптів, COOP/CORP, Permissions-Policy.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { envVar } from "./env.js";

const LOOPBACK_NAMES = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

function hostName(hostHeader) {
  const h = String(hostHeader || "").trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0];
}

export function createGuard({ bindHost }) {
  const loopbackOnly = ["127.0.0.1", "::1", "localhost"].includes(bindHost);
  const allowed = new Set(
    String(envVar("ALLOWED_HOSTS") || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  /** Чи довіряємо заголовку Host (захист від DNS rebinding). */
  function hostOk(req) {
    const name = hostName(req.headers.host);
    if (!name) return false;
    if (LOOPBACK_NAMES.has(name)) return true;
    if (loopbackOnly) return false; // локальний режим: лише loopback-імена
    return allowed.size === 0 || allowed.has(name);
  }

  /** Origin має збігатися з Host (той самий сайт). Без Origin — не браузерний клієнт (агент, curl). */
  function originOk(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (origin === "null") return false;
    try {
      const o = new URL(origin);
      return o.host.toLowerCase() === String(req.headers.host || "").toLowerCase() || allowed.has(o.hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  const middleware = (req, res, next) => {
    if (!hostOk(req)) return res.status(421).json({ error: "Host not allowed" });
    if (req.path.startsWith("/api") && req.path !== "/api/agent/ingest" && !originOk(req)) return res.status(403).json({ error: "Cross-origin request blocked" });
    next();
  };

  const upgradeOk = (req) => hostOk(req) && originOk(req);

  return { middleware, upgradeOk, hostOk, originOk };
}

/** CSP для зібраного фронту: хеш єдиного inline-скрипта (ранній вибір теми) замість 'unsafe-inline'. */
export function buildCsp(distDir) {
  let hashes = [];
  try {
    // Браузер спершу зводить CRLF до LF і лише тоді рахує хеш: збірка на Windows має CRLF, і без цього власний скрипт теми блокувався
    const html = fs.readFileSync(path.join(distDir, "index.html"), "utf8").replace(/\r\n?/g, "\n");
    hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${crypto.createHash("sha256").update(m[1]).digest("base64")}'`);
  } catch {
    /* фронт не зібрано — двигун працює лише як API */
  }
  // nonce — випадковий на КОЖНУ відповідь: його знає лише сторінка, яку щойно віддали (див. serveIndex у index.js)
  return (req, nonce) =>
    [
      "default-src 'self'",
      `script-src 'self' ${hashes.join(" ")}`.trim(),
      // Без 'unsafe-inline' (EX-002 закрито): стилі лише з нашого CSS, а `<style>`, який створює xterm, дозволено лише з одноразовим nonce.
      // Стилі, які React і графіки виставляють через CSSOM (element.style.x = …), CSP дозволяє і так.
      `style-src 'self'${nonce ? ` 'nonce-${nonce}'` : ""}`,
      "img-src 'self' data: blob:",
      "font-src 'self'",
      `connect-src 'self' ws://${req.headers.host} wss://${req.headers.host}`,
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      // Trusted Types (PSB §5.1): рядок не може стати HTML чи скриптом через innerHTML/eval-подібні sink-и без політики.
      // Політик немає взагалі ('none'): застосунок такі sink-и не використовує, і будь-яке їх використання браузер заблокує.
      "require-trusted-types-for 'script'",
      "trusted-types 'none'",
    ].join("; ");
}

export function securityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  // Інакше браузер заздалегідь питає DNS про кожне посилання на сторінці, повз проксі
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), usb=(), payment=(), interest-cohort=()");
}
