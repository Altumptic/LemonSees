// SSH-пул: одне тривале з'єднання на хост (multiplexing),
// окремі канали під кожну задачу (exec / shell). Zero footprint на сервері.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import ssh2 from "ssh2";
import { detectOs, posixCommand } from "./platform.js";
import { getNetConfig, sshAlgorithms, sshSocket } from "./netproxy.js";

const { Client } = ssh2;

// Хуки від двигуна: бастіон (jump host) за id, known_hosts аналітика, закріплення ключа хоста і подія про змінений ключ
const hooks = { jump: () => null, knownHosts: () => ({ status: "unknown", line: 0 }), onHostKey: () => {}, onHostKeyChange: () => {} };
export function setSshHooks(h) {
  Object.assign(hooks, h);
}

export const fingerprint = (key) => "SHA256:" + crypto.createHash("sha256").update(key).digest("base64").replace(/=+$/, "");

/**
 * Рішення щодо ключа, який показав сервер. Чиста функція: тестується без мережі.
 *   - known_hosts позначає ключ @revoked → блок завжди, навіть якщо ключ закріплено;
 *   - закріплений ключ збігся → дозволити;
 *   - закріплений ключ інший → суворий режим: заблокувати; несуворий: дозволити, але повідомити (аудит + інцидент);
 *   - ключ ще не закріплено → known_hosts: інший ключ того ж типу — як вище, і такий ключ НЕ закріплюється;
 *     збіг — закріпити з позначкою known_hosts; немає запису — закріпити з позначкою tofu (довіра при першому контакті).
 */
export function verifyHostKey(c, key, strict, knownHosts) {
  const fp = fingerprint(key);
  const base = { fingerprint: fp, pin: false, source: "", change: null };
  let v;
  try {
    v = knownHosts(c, key) || { status: "unknown" };
  } catch {
    v = { status: "unknown" };
  }
  const where = v.file ? `${v.file}:${v.line}` : "known_hosts";
  if (v.status === "revoked") {
    return { ...base, allow: false, change: { expected: "", got: fp, source: "revoked", blocked: true }, message: `Ключ хоста ${fp} позначено як відкликаний (@revoked) у ${where}. Зʼєднання заблоковано.` };
  }
  if (c.hostKey) {
    if (c.hostKey === fp) return { ...base, allow: true };
    const change = { expected: c.hostKey, got: fp, source: "pinned", blocked: !!strict };
    if (!strict) return { ...base, allow: true, change };
    return { ...base, allow: false, change, message: `Ключ хоста змінився (очікувався ${c.hostKey}, отримано ${fp}). Можлива MITM-атака — зʼєднання заблоковано.` };
  }
  if (v.status === "mismatch") {
    const change = { expected: where, got: fp, source: "known_hosts", blocked: !!strict };
    if (!strict) return { ...base, allow: true, change };
    return { ...base, allow: false, change, message: `Ключ хоста ${fp} не збігається із записом у ${where}. Можлива MITM-атака — зʼєднання заблоковано. Якщо ключ змінили навмисно, онови known_hosts (ssh-keygen -R) або вкажи очікуваний відбиток у налаштуваннях хоста.` };
  }
  return { ...base, allow: true, pin: true, source: v.status === "match" ? "known_hosts" : "tofu" };
}

function expandHome(p) {
  if (!p) return p;
  if (p.startsWith("~")) return path.join(os.homedir(), p.slice(1));
  return p;
}

export class HostConnection {
  constructor(hostCfg, onStatus) {
    this.cfg = hostCfg;
    this.onStatus = onStatus || (() => {});
    this.client = null;
    this.ready = false;
    this.disposed = false;
    this.connecting = null;
    this.pending = null; // клієнт, який ще зʼєднується: dispose() мусить обірвати і його
    this.lastError = "";
    this.reconnectTimer = null;
    this.backoffMs = 3000;
  }

  updateConfig(hostCfg) {
    this.cfg = hostCfg;
  }

  /** ОС хоста: визначається один раз на підключення. Невдала спроба не кешується. */
  detectOs() {
    this.osPromise ??= detectOs(this).then(
      (os) => (this.os = os),
      (e) => {
        this.osPromise = null;
        throw e;
      },
    );
    return this.osPromise;
  }

  async buildConnectOptions() {
    const c = this.cfg;
    const opts = {
      host: c.host,
      port: c.port || 22,
      username: c.user || "root",
      readyTimeout: 15000,
      keepaliveInterval: 15000,
      keepaliveCountMax: 3,
    };
    const algorithms = sshAlgorithms();
    if (algorithms) opts.algorithms = algorithms;

    // Ключ хоста (захист від MITM). Перший раз: звірка з known_hosts аналітика, тоді закріплення; далі — лише збіг.
    this.hostKeyMismatch = "";
    opts.hostVerifier = (key) => {
      const decision = verifyHostKey(c, key, getNetConfig().strictHostKeys, hooks.knownHosts);
      this.seenHostKey = decision.fingerprint;
      if (decision.pin) hooks.onHostKey(c.id, decision.fingerprint, decision.source);
      if (decision.change) hooks.onHostKeyChange(c.id, decision.change);
      if (!decision.allow) this.hostKeyMismatch = decision.message;
      return decision.allow;
    };

    // Маршрут: бастіон → проксі/Tor → напряму
    if (c.jumpHostId && c.jumpHostId !== c.id) {
      const jump = hooks.jump(c.jumpHostId);
      if (!jump) throw new Error("Бастіон (jump host) не знайдено");
      const seen = new Set([c.id]);
      for (let next = jump; next; next = next.cfg.jumpHostId && next.cfg.jumpHostId !== next.cfg.id ? hooks.jump(next.cfg.jumpHostId) : null) {
        if (seen.has(next.cfg.id)) throw new Error("Бастіони посилаються один на одного по колу");
        seen.add(next.cfg.id);
      }
      opts.sock = await jump.forwardOut(c.host, c.port || 22);
    } else {
      const sock = await sshSocket(c);
      if (sock) {
        opts.sock = sock;
        opts.readyTimeout = 45000; // рукостискання SSH через Tor повільніше
      }
    }
    if (c.authType === "password") {
      opts.password = c.password || "";
    } else {
      const keyPath = expandHome(c.keyPath);
      opts.privateKey = fs.readFileSync(keyPath);
      if (c.passphrase) opts.passphrase = c.passphrase;
    }
    return opts;
  }

  setStatus(status, error = "") {
    this.lastError = error;
    this.onStatus(this.cfg.id, status, error);
  }

  connect() {
    if (this.disposed) return Promise.reject(new Error("disposed"));
    if (this.ready && this.client) return Promise.resolve(this.client);
    if (this.connecting) return this.connecting;

    this.setStatus("connecting");
    this.connecting = new Promise(async (resolve, reject) => {
      let opts;
      try {
        opts = await this.buildConnectOptions();
        // Поки будувався маршрут (проксі, бастіон), хост могли зупинити: тоді готовий тунель не використовується
        if (this.disposed) {
          opts.sock?.destroy();
          throw new Error("disposed");
        }
      } catch (e) {
        this.connecting = null;
        if (this.disposed) return reject(e);
        this.setStatus("error", e.code === "ENOENT" ? `Ключ не прочитано: ${e.message}` : e.message);
        this.scheduleReconnect();
        return reject(e);
      }

      const client = new Client();
      this.pending = client;
      const fail = (err) => {
        if (this.pending === client) this.pending = null;
        // Зупинений хост не пише статус: під тим самим id уже може працювати нове зʼєднання
        if (this.disposed) return reject(err);
        this.connecting = null;
        this.ready = false;
        this.client = null;
        try { client.end(); } catch { /* ignore */ }
        this.setStatus("error", this.hostKeyMismatch || err?.message || String(err));
        this.scheduleReconnect();
        reject(err);
      };

      client.once("ready", () => {
        this.pending = null;
        if (this.disposed) {
          client.end();
          return reject(new Error("disposed"));
        }
        this.client = client;
        this.ready = true;
        this.connecting = null;
        this.backoffMs = 3000;
        this.setStatus("online");
        resolve(client);
      });
      client.once("error", fail);
      // ssh2 може повідомити про ту саму помилку двічі (обрив сокета, тоді «Connection lost before handshake»).
      // Перша вже записана; друга без слухача зупинила б увесь двигун.
      client.on("error", () => {});
      client.on("close", () => {
        if (this.disposed) reject(new Error("disposed"));
        if (this.client === client) {
          this.client = null;
          this.ready = false;
          if (!this.disposed) {
            this.setStatus("offline", this.lastError || "З'єднання закрито");
            this.scheduleReconnect();
          }
        }
      });

      try {
        client.connect(opts);
      } catch (e) {
        fail(e);
      }
    });
    return this.connecting;
  }

  scheduleReconnect() {
    if (this.disposed || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.disposed && !this.ready) {
        this.connect().catch(() => {});
      }
    }, this.backoffMs);
    this.backoffMs = Math.min(this.backoffMs * 1.7, 30000);
  }

  /** Виконати команду; повертає {code, stdout, stderr, truncated}. `stdin` — текст, який отримає команда (далі EOF). */
  exec(command, { timeout = 25000, maxBytes = 48 * 1024 * 1024, stdin = null, keepStdin = false } = {}) {
    return this.connect().then(
      (client) =>
        new Promise((resolve, reject) => {
          let done = false;
          let channel = null;
          const timer = setTimeout(() => {
            if (!done) {
              done = true;
              // Канал закриваємо: інакше кожен таймаут лишав би на хості процес і відкриту сесію (ліміт MaxSessions)
              try {
                channel?.signal?.("KILL");
                channel?.close();
              } catch {
                /* канал уже закрито */
              }
              reject(new Error("Таймаут виконання команди"));
            }
          }, timeout);

          // Доки ОС невідома, йде лише перевірка `uname`; на Windows обгортка не потрібна
          client.exec(this.os && this.os !== "windows" ? posixCommand(command) : command, (err, stream) => {
            if (err) {
              clearTimeout(timer);
              if (!done) { done = true; reject(err); }
              return;
            }
            if (done) {
              stream.close(); // канал відкрився вже після таймауту
              return;
            }
            channel = stream;
            // Декодер тримає хвіст багатобайтового символу між порціями: інакше кирилиця на межі пакетів псувалась
            const decoder = new StringDecoder("utf8");
            let stdout = "";
            let stderr = "";
            let size = 0;
            let truncated = false;
            stream.on("data", (d) => {
              // Жорсткий ліміт: віддалений хост не може вичерпати памʼять сервера нескінченним виводом
              if (size >= maxBytes) { truncated = true; return; }
              const room = maxBytes - size;
              const chunk = d.length > room ? d.subarray(0, room) : d;
              if (chunk.length < d.length) truncated = true;
              size += chunk.length;
              stdout += decoder.write(chunk);
            });
            stream.stderr.on("data", (d) => {
              if (stderr.length < 65536) stderr += d.toString("utf8");
            });
            stream.on("close", (code) => {
              clearTimeout(timer);
              if (!done) { done = true; resolve({ code: code ?? 0, stdout: stdout + decoder.end(), stderr, truncated }); }
            });
            stream.on("error", (e) => {
              clearTimeout(timer);
              if (!done) { done = true; reject(e); }
            });
            if (stdin !== null) keepStdin ? stream.write(stdin) : stream.end(stdin);
          });
        }),
    );
  }

  /** Прокинути канал до dstHost:dstPort на віддаленому боці (local port forwarding). */
  forwardOut(dstHost, dstPort) {
    return this.connect().then(
      (client) =>
        new Promise((resolve, reject) => {
          client.forwardOut("127.0.0.1", 0, dstHost, dstPort, (err, stream) =>
            err ? reject(err) : resolve(stream),
          );
        }),
    );
  }

  /** Інтерактивний shell із PTY. Повертає stream. */
  shell({ cols = 120, rows = 32 } = {}) {
    return this.connect().then(
      (client) =>
        new Promise((resolve, reject) => {
          client.shell(
            { term: "xterm-256color", cols, rows },
            (err, stream) => (err ? reject(err) : resolve(stream)),
          );
        }),
    );
  }

  dispose() {
    this.disposed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    // Незавершене зʼєднання йде ще старим маршрутом: рвемо сокет, інакше воно завершиться й лишиться жити
    if (this.pending) {
      this.pending._sock?.destroy();
      this.pending = null;
    }
    if (this.client) {
      try { this.client.end(); } catch { /* ignore */ }
    }
    this.client = null;
    this.ready = false;
  }
}
