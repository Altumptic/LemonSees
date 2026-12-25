// Мережевий шар приватності: SOCKS5 / HTTP CONNECT проксі (VPN-шлюз, Tor, корпоративний проксі)
// для SSH-зʼєднань і всіх вихідних запитів (гео-IP, аптайм, оновлення, інтеграції, syslog TCP/TLS).
// Kill switch: якщо проксі задано й він недоступний — зʼєднання НЕ йде напряму (IP аналітика не світиться).
// Повний перелік вихідних шляхів і тестів: docs/security/TOR.md. Новий шлях має йти через цей файл.
import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { createRequire } from "node:module";
import { domainToASCII } from "node:url";
import { Agent, ProxyAgent, buildConnector, fetch as ufetch } from "undici";
import { envVar } from "./env.js";

let CFG = {
  proxy: { type: "none", host: "", port: 0, user: "", pass: "" },
  applySsh: true,
  applyOutbound: true,
  killSwitch: true,
  requireProxy: false, // «лише через проксі»: без проксі не йде нічого, навіть якщо його ще не задано
  isolateStreams: true, // окреме коло Tor на кожну ціль (SOCKS5-логін, див. socksAuth)
  hardenedCrypto: true,
  strictHostKeys: true,
};

// Доки маршрут не прочитано, не йде нічого: інакше перше підключення після запуску оминало б проксі.
let configured = false;

export function setNetConfig(cfg) {
  configured = true;
  CFG = { ...CFG, ...cfg, proxy: { ...CFG.proxy, ...(cfg?.proxy || {}) } };
  dispatcher = null;
}
export const getNetConfig = () => CFG;
export const proxyEnabled = (p = CFG.proxy) => !!p && p.type !== "none" && !!p.host && !!p.port;

/** Чи йдуть вихідні запити та syslog через проксі (тоді UDP неможливий, а імена резолвить проксі). */
export const outboundViaProxy = () => CFG.applyOutbound && proxyEnabled();

/** Onion-адреса: вона існує лише всередині Tor. Прямий шлях лише віддав би її локальному DNS. */
export const isOnion = (host) => /\.onion\.?$/i.test(String(host ?? "").replace(/^\[(.*)\]$/, "$1"));
const ONION_DIRECT = "Адреси .onion доступні лише через проксі Tor: напряму зʼєднання не йде";

/** Викликати перед кожним прямим (без проксі) зʼєднанням; `host` — ціль, якщо вона відома. */
export function assertDirectAllowed(host) {
  if (!configured) throw new Error("Мережевий маршрут ще не завантажено: зʼєднання заблоковано");
  if (CFG.requireProxy) throw new Error("Пряме зʼєднання заборонено: увімкнено «Лише через проксі», а проксі для цього зʼєднання немає");
  if (host !== undefined && isOnion(host)) throw new Error(ONION_DIRECT);
}

const withTimeout = (sock, ms, reject) => {
  sock.setTimeout(ms, () => {
    sock.destroy();
    reject(new Error("Проксі не відповідає (таймаут)"));
  });
};

/* ---------------- Сідінг із середовища (Docker, headless) ---------------- */

const ENV_PROXY_RE = /^(?:socks5h?:\/\/)?(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9._-]+):(\d{1,5})$/;

/** GLINKO_SOCKS5=host:port (або LEMONSEES_SOCKS5) → { type:"socks5", host, port } | null. Некоректне значення — виняток (двигун не стартує без захисту). */
export function parseEnvProxy(env = process.env) {
  const raw = String(envVar("SOCKS5", env) ?? "").trim();
  if (!raw) return null;
  const m = ENV_PROXY_RE.exec(raw);
  const port = m ? Number(m[2]) : 0;
  if (!m || port < 1 || port > 65535) throw new Error("GLINKO_SOCKS5 (LEMONSEES_SOCKS5) має вигляд host:port (наприклад tor:9050)");
  return { type: "socks5", host: m[1].replace(/^\[|\]$/g, ""), port, user: "", pass: "" };
}

/** Якщо проксі задано середовищем, його, kill switch і маршрут SSH/запитів не можна послабити з UI чи API. */
export function lockNetwork(n, envProxy) {
  if (!envProxy) return n;
  return { ...n, proxy: { ...envProxy }, applySsh: true, applyOutbound: true, killSwitch: true, requireProxy: true, lockedByEnv: true };
}

/**
 * Відновлення з копії не змінює маршрут цього компʼютера так, щоб сервери побачили більше або щоб щось перестало
 * підключатися:
 *  - тут уже є проксі: лишається наявний маршрут;
 *  - тут увімкнено «Лише через проксі» без самого проксі: проксі з копії приймаємо, і ним ідуть і SSH, і запити;
 *  - проксі чи бастіон тут мають лише окремі сервери (`hostRoutes`): проксі з копії додає захист, але їхній kill switch лишається;
 *  - інакше діє маршрут із копії.
 * «Лише через проксі» з копії додається, лише коли воно нічого не перекриє; суворі ключі хостів і сучасна криптографія
 * можуть лише додатися.
 */
export function keepRoute(current, incoming, { hostRoutes = false } = {}) {
  const either = (k) => current[k] === true || incoming[k] === true;
  const out = { ...incoming, strictHostKeys: either("strictHostKeys"), hardenedCrypto: either("hardenedCrypto"), requireProxy: either("requireProxy") };
  const own = proxyEnabled(current.proxy);
  if (!own && !current.requireProxy && !hostRoutes) return out;
  const blocksNothing = (r) => r.applySsh !== false && r.applyOutbound !== false && !!r.proxy && proxyEnabled(r.proxy);
  out.killSwitch = current.killSwitch !== false || incoming.killSwitch !== false;
  // окремі кола Tor не вимикаються копією: хай діє той із двох наборів, де вони є
  out.isolateStreams = current.isolateStreams !== false || incoming.isolateStreams !== false;
  if (own) {
    for (const k of ["proxy", "applySsh", "applyOutbound", "isolateStreams"]) out[k] = current[k];
    out.requireProxy = current.requireProxy === true || (incoming.requireProxy === true && blocksNothing(current));
  } else if (current.requireProxy) Object.assign(out, { applySsh: true, applyOutbound: true });
  else out.requireProxy = incoming.requireProxy === true && blocksNothing(incoming);
  return out;
}

/** Поля, замкнені `GLINKO_SOCKS5`, у файлі лишаються такими, як їх зберіг аналітик: проксі з середовища туди не пишеться. */
export const unlockedNetwork = (next, stored, envProxy) =>
  envProxy ? { ...next, proxy: stored.proxy, applySsh: stored.applySsh, applyOutbound: stored.applyOutbound, killSwitch: stored.killSwitch, requireProxy: stored.requireProxy } : next;

/** Рішення про маршрут під час відновлення: нові налаштування мережі (якщо в копії вони є) і що робити з проксі серверів. */
export function restorePlan(current, incoming, hosts) {
  const routeKept = proxyEnabled(current.proxy);
  const hostRoutes = hosts.some((h) => !!h.jumpHostId || (!!h.proxy && proxyEnabled(h.proxy)));
  return { routeKept, globalSsh: routeKept && current.applySsh !== false, network: incoming ? keepRoute(current, incoming, { hostRoutes }) : null };
}

/* ---------------- Перевірка цілі та ізоляція ---------------- */

/** Імʼя/адреса цілі для проксі: без пробілів, керівних символів і розділювачів (захист від ін'єкції в CONNECT). */
function checkTarget(host, port) {
  let h = String(host ?? "").replace(/^\[(.*)\]$/, "$1");
  if (/[^\x00-\x7f]/.test(h)) h = domainToASCII(h); // IDN → punycode (інакше імʼя не пройде перевірку нижче)
  if (!h) throw new Error("Не вказано адресу цілі");
  if (Buffer.byteLength(h) > 255) throw new Error("Імʼя цілі задовге для SOCKS5 (понад 255 байт)");
  if (!net.isIP(h) && !/^[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_])?$/.test(h)) throw new Error("Недопустиме імʼя або адреса цілі");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Недопустимий порт цілі");
  return h;
}

// Сіль живе лише в памʼяті процесу: логіни ізоляції не повторюються між запусками й не виказують імʼя цілі проксі.
const ISO_SALT = crypto.randomBytes(16);

/**
 * SOCKS5-логін для ізоляції потоків: різні логіни → різні кола Tor (IsolateSOCKSAuth, типово ввімкнено в Tor).
 * Явний логін проксі від аналітика не підміняється. Для HTTP-проксі ізоляції немає.
 */
function socksAuth(p, host) {
  if (p.user) return { user: String(p.user), pass: String(p.pass || "") };
  if (CFG.isolateStreams === false) return null;
  const id = crypto.createHmac("sha256", ISO_SALT).update(String(host).toLowerCase()).digest("hex").slice(0, 16);
  return { user: `lsiso-${id}`, pass: "x" };
}

function ipv6Bytes(host) {
  let h = host;
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(h);
  if (v4) {
    const o = v4[1].split(".").map(Number);
    h = h.slice(0, -v4[1].length) + ((o[0] << 8) | o[1]).toString(16) + ":" + ((o[2] << 8) | o[3]).toString(16);
  }
  const [a, b] = h.split("::");
  const left = a ? a.split(":") : [];
  const right = b === undefined ? [] : b ? b.split(":") : [];
  const fill = b === undefined ? 0 : 8 - left.length - right.length;
  const groups = [...left, ...Array(Math.max(fill, 0)).fill("0"), ...right].map((g) => parseInt(g, 16));
  if (groups.length !== 8 || groups.some((g) => !(g >= 0 && g <= 0xffff))) throw new Error("Недопустима IPv6-адреса");
  return Buffer.from(groups.flatMap((g) => [g >> 8, g & 255]));
}

const PROXY_CLOSED = "Проксі закрив зʼєднання, не відповівши";

/** TCP-зʼєднання до host:port через SOCKS5. Домен передається проксі (ATYP 3): цей комп'ютер імен не резолвить. */
function socks5(p, host, port, timeout) {
  return new Promise((resolve, reject) => {
    let addr;
    let auth;
    try {
      const target = checkTarget(host, port);
      const bare = target.replace(/%.*$/, "");
      if (net.isIPv4(bare)) addr = Buffer.from([1, ...bare.split(".").map(Number)]);
      else if (net.isIPv6(bare)) addr = Buffer.concat([Buffer.from([4]), ipv6Bytes(bare)]);
      else addr = Buffer.concat([Buffer.from([3, Buffer.byteLength(target)]), Buffer.from(target)]);
      auth = socksAuth(p, target);
      if (auth && (Buffer.byteLength(auth.user) > 255 || Buffer.byteLength(auth.pass) > 255)) throw new Error("Логін або пароль проксі задовгі (понад 255 байт)");
    } catch (e) {
      return reject(e);
    }
    const s = net.connect(p.port, p.host);
    withTimeout(s, timeout, reject);
    s.once("error", (e) => reject(new Error(`SOCKS5: ${e.message}`)));
    s.once("close", () => reject(new Error(PROXY_CLOSED))); // без цього обіцянка висіла б вічно: таймер сокета вмирає разом із ним
    let stage = 0;
    let buf = Buffer.alloc(0);
    s.once("connect", () => s.write(Buffer.from(auth ? [5, 2, 0, 2] : [5, 1, 0])));
    s.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      if (stage === 0 && buf.length >= 2) {
        if (buf[0] !== 5) return fail("неочікувана відповідь");
        const method = buf[1];
        buf = buf.subarray(2);
        if (method === 2 && auth) {
          const u = Buffer.from(auth.user);
          const pw = Buffer.from(auth.pass);
          s.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([pw.length]), pw]));
          stage = 1;
        } else if (method === 0) {
          request();
        } else return fail("метод автентифікації не підтримується");
      }
      if (stage === 1 && buf.length >= 2) {
        if (buf[1] !== 0) return fail("невірний логін/пароль проксі");
        buf = buf.subarray(2);
        request();
      }
      if (stage === 2 && buf.length >= 5) {
        if (buf[1] !== 0) return fail(`проксі відмовив (код ${buf[1]})`);
        const atyp = buf[3];
        const need = atyp === 1 ? 10 : atyp === 4 ? 22 : 7 + buf[4];
        if (buf.length < need) return;
        s.removeAllListeners("data");
        s.setTimeout(0);
        const rest = buf.subarray(need);
        if (rest.length) s.unshift(rest);
        resolve(s);
      }
    });
    function request() {
      stage = 2;
      s.write(Buffer.concat([Buffer.from([5, 1, 0]), addr, Buffer.from([(port >> 8) & 255, port & 255])]));
    }
    function fail(msg) {
      s.destroy();
      reject(new Error(`SOCKS5: ${msg}`));
    }
  });
}

/** TCP-тунель через HTTP CONNECT-проксі. */
function httpConnect(p, host, port, timeout) {
  return new Promise((resolve, reject) => {
    let authority;
    try {
      const target = checkTarget(host, port);
      authority = net.isIPv6(target) ? `[${target}]:${port}` : `${target}:${port}`;
    } catch (e) {
      return reject(e);
    }
    const s = net.connect(p.port, p.host);
    withTimeout(s, timeout, reject);
    s.once("error", (e) => reject(new Error(`HTTP-проксі: ${e.message}`)));
    s.once("close", () => reject(new Error(PROXY_CLOSED)));
    s.once("connect", () => {
      const auth = p.user ? `Proxy-Authorization: Basic ${Buffer.from(`${p.user}:${p.pass || ""}`).toString("base64")}\r\n` : "";
      s.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n${auth}\r\n`);
    });
    let buf = "";
    const onData = (d) => {
      buf += d.toString("latin1");
      const end = buf.indexOf("\r\n\r\n");
      if (end < 0) {
        if (buf.length > 16384) {
          s.destroy();
          reject(new Error("HTTP-проксі: надто довга відповідь"));
        }
        return;
      }
      s.removeListener("data", onData);
      s.setTimeout(0);
      if (!/^HTTP\/1\.[01] 200/.test(buf)) {
        s.destroy();
        return reject(new Error(`HTTP-проксі відмовив: ${buf.split("\r\n")[0]}`));
      }
      const rest = Buffer.from(buf.slice(end + 4), "latin1");
      if (rest.length) s.unshift(rest);
      resolve(s);
    };
    s.on("data", onData);
  });
}

/** Відкрити TCP до цілі через вказаний проксі. */
export function dial(host, port, p = CFG.proxy, timeout = 15000) {
  if (p.type === "socks5") return socks5(p, host, port, timeout);
  if (p.type === "http") return httpConnect(p, host, port, timeout);
  return Promise.reject(new Error("Проксі не налаштовано"));
}

// Нове коло Tor, а надто до onion-адреси, будується довше за звичайне зʼєднання
const SSH_DIAL_MS = 60000;

/** Сокет для SSH: персональний проксі хоста → глобальний → напряму (якщо дозволено). */
export async function sshSocket(hostCfg) {
  // Маршрут, заданий середовищем, персональний проксі хоста не замінює: інакше він був би дірою в замку
  const own = !CFG.lockedByEnv && hostCfg.proxy && proxyEnabled(hostCfg.proxy) ? hostCfg.proxy : null;
  const p = own || (CFG.applySsh && proxyEnabled() ? CFG.proxy : null);
  if (!p) {
    assertDirectAllowed(hostCfg.host);
    return null;
  }
  try {
    return await dial(hostCfg.host, hostCfg.port || 22, p, SSH_DIAL_MS);
  } catch (e) {
    if (CFG.killSwitch || CFG.requireProxy) throw new Error(`${e.message} — kill switch блокує пряме зʼєднання`);
    if (isOnion(hostCfg.host)) throw e;
    return null;
  }
}

/**
 * TCP (за потреби TLS) для вихідних сервісів, які не є HTTP (syslog). Політика та сама, що в netFetch:
 * проксі активний → лише через нього (імʼя резолвить проксі), без запасного прямого шляху; інакше напряму.
 * Повертає зʼєднаний сокет; TLS перевіряє сертифікат за імʼям цілі.
 */
export async function connectOutbound(host, port, { tls: useTls = false, timeout = 10000 } = {}) {
  if (outboundViaProxy()) {
    const raw = await dial(host, port, CFG.proxy, timeout);
    if (!useTls) return raw;
    return new Promise((resolve, reject) => {
      const t = tls.connect({ socket: raw, servername: net.isIP(host) ? undefined : host });
      t.once("secureConnect", () => resolve(t));
      t.once("error", (e) => {
        raw.destroy();
        reject(e);
      });
    });
  }
  assertDirectAllowed(host);
  return new Promise((resolve, reject) => {
    const s = useTls ? tls.connect({ host, port, servername: net.isIP(host) ? undefined : host }) : net.connect(port, host);
    s.setTimeout(timeout, () => (s.destroy(), reject(new Error("timeout"))));
    s.once("error", reject);
    s.once(useTls ? "secureConnect" : "connect", () => {
      s.setTimeout(0);
      s.removeListener("error", reject);
      resolve(s);
    });
  });
}

/* ---------------- Вихідний HTTP ---------------- */

let dispatcher = null;
function getDispatcher() {
  if (!CFG.applyOutbound || !proxyEnabled()) return null;
  if (dispatcher) return dispatcher;
  const p = CFG.proxy;
  if (p.type === "http") {
    const auth = p.user ? `${encodeURIComponent(p.user)}:${encodeURIComponent(p.pass || "")}@` : "";
    dispatcher = new ProxyAgent(`http://${auth}${p.host.includes(":") ? `[${p.host}]` : p.host}:${p.port}`);
  } else {
    dispatcher = new Agent({
      connect: (opts, cb) => {
        const port = Number(opts.port) || (opts.protocol === "https:" ? 443 : 80);
        socks5(p, opts.hostname, port, 15000).then(
          (sock) => {
            if (opts.protocol !== "https:") return cb(null, sock);
            const t = tls.connect({ socket: sock, servername: opts.servername || opts.hostname, ALPNProtocols: ["http/1.1"] });
            t.once("secureConnect", () => cb(null, t));
            t.once("error", (e) => cb(e, null));
          },
          (e) => cb(e, null),
        );
      },
    });
  }
  return dispatcher;
}

/** fetch, що поважає проксі та kill switch. */
/**
 * Агент прямого шляху: кожне зʼєднання, переадресації теж, проходить перевірку адреси, тож .onion не доходить до
 * локального DNS. `connect` — параметри TLS для undici.
 */
export function directAgent(connect = {}) {
  const base = buildConnector(connect);
  return new Agent({ connect: (opts, cb) => (isOnion(opts.hostname) ? cb(new Error(ONION_DIRECT)) : base(opts, cb)) });
}
let plainAgent;

// Хто запустив Node зі своїм проксі середовища, той лишається з ним: власний агент цих змінних не читає
const nodeEnvProxy = () =>
  (process.env.NODE_USE_ENV_PROXY === "1" || `${process.execArgv.join(" ")} ${process.env.NODE_OPTIONS ?? ""}`.includes("--use-env-proxy")) &&
  ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"].some((k) => process.env[k]);

export async function netFetch(url, init = {}) {
  const d = getDispatcher();
  if (d) return ufetch(url, { ...init, dispatcher: d });
  assertDirectAllowed(URL.parse(String(url))?.hostname);
  if (nodeEnvProxy()) return fetch(url, init);
  plainAgent ||= directAgent();
  try {
    return await ufetch(url, { ...init, dispatcher: plainAgent });
  } catch (e) {
    throw e.cause?.message === ONION_DIRECT ? e.cause : e;
  }
}

/** Як підуть SSH-зʼєднання без персонального проксі чи бастіона: через проксі (з вимкненим kill switch — «fallback»), напряму чи ніяк. */
export const sshRoute = () => (CFG.applySsh && proxyEnabled() ? (CFG.killSwitch || CFG.requireProxy ? "proxy" : "fallback") : CFG.requireProxy ? "blocked" : "direct");

/** Яку публічну IP бачать зовнішні сервіси (через проксі, якщо увімкнено). Перевіряє вебмаршрут; для SSH — окремо `ssh`. */
export async function egressCheck(service = "https://api.ipify.org?format=json") {
  const t0 = Date.now();
  const r = await netFetch(service, { signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  return { ip: j.ip, viaProxy: !!getDispatcher(), ssh: sshRoute(), ms: Date.now() - t0 };
}

/* ---------------- SSH-криптографія ---------------- */

// Що реально підтримує ssh2 у цьому середовищі: без нативного модуля (Electron/BoringSSL)
// немає chacha20-poly1305 — тоді лишаються AES-GCM/CTR, а не падіння всього зʼєднання.
const SSH2_SUPPORTED = (() => {
  try {
    const c = createRequire(import.meta.url)("ssh2/lib/protocol/constants.js");
    return { kex: c.SUPPORTED_KEX, cipher: c.SUPPORTED_CIPHER, hmac: c.SUPPORTED_MAC, serverHostKey: c.SUPPORTED_SERVER_HOST_KEY };
  } catch {
    return null;
  }
})();

export function sshAlgorithms() {
  if (!CFG.hardenedCrypto) return undefined;
  const wanted = hardenedList();
  if (!SSH2_SUPPORTED) return wanted;
  // Перетин зі збереженням нашого порядку пріоритетів; слабші алгоритми ніколи не додаються
  return Object.fromEntries(Object.entries(wanted).map(([k, list]) => [k, list.filter((a) => SSH2_SUPPORTED[k].includes(a))]));
}

function hardenedList() {
  return {
    kex: ["curve25519-sha256", "curve25519-sha256@libssh.org", "ecdh-sha2-nistp521", "ecdh-sha2-nistp384", "ecdh-sha2-nistp256", "diffie-hellman-group16-sha512", "diffie-hellman-group14-sha256"],
    cipher: ["chacha20-poly1305@openssh.com", "aes256-gcm@openssh.com", "aes128-gcm@openssh.com", "aes256-ctr", "aes192-ctr", "aes128-ctr"],
    hmac: ["hmac-sha2-512-etm@openssh.com", "hmac-sha2-256-etm@openssh.com", "hmac-sha2-512", "hmac-sha2-256"],
    serverHostKey: ["ssh-ed25519", "ecdsa-sha2-nistp521", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp256", "rsa-sha2-512", "rsa-sha2-256"],
  };
}
