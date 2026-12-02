// Білий список адрес для сповіщень про підозрілі входи: окрема адреса або мережа (CIDR), IPv4 чи IPv6.
//
// Навіщо: поріг рахується по адресі, тому спільна адреса офісу (NAT) чи автоматизація з неправильним паролем дають хибні тривоги.
// Аналітик може сказати «з цієї адреси не сповіщати». Це лише приховує ІНЦИДЕНТ; журнал входів і сторінка загроз нічого не ховають.
//
// Модуль чистий і суворий: запис, який не вдалося розібрати, відкидається (ніколи не «пропускає все»), а запис з префіксом 0
// (`0.0.0.0/0`, `::/0`) відхиляється, бо вимкнув би сповіщення повністю: для цього є перемикач автоінцидентів.
import net from "node:net";

export const MAX_ENTRIES = 50;

/** IP → BigInt і версія; null, якщо це не адреса. IPv4-mapped IPv6 (`::ffff:1.2.3.4`) зводиться до IPv4. */
export function toBig(ip) {
  const s = String(ip ?? "").trim();
  const v = net.isIP(s);
  if (v === 4) {
    const p = s.split(".").map(Number);
    return { v: 4, n: p.reduce((a, b) => (a << 8n) | BigInt(b), 0n) };
  }
  if (v === 6) {
    let t = s.toLowerCase();
    const zone = t.indexOf("%");
    if (zone >= 0) t = t.slice(0, zone);
    const dot = t.lastIndexOf(".");
    if (dot >= 0) {
      const head = t.slice(0, t.lastIndexOf(":") + 1);
      const q = t.slice(t.lastIndexOf(":") + 1).split(".").map(Number);
      t = head + ((q[0] << 8) | q[1]).toString(16) + ":" + ((q[2] << 8) | q[3]).toString(16);
    }
    const [a, b = null] = t.split("::");
    const left = a ? a.split(":") : [];
    const right = b === null ? [] : b ? b.split(":") : [];
    const fill = b === null ? 0 : 8 - left.length - right.length;
    const groups = [...left, ...Array(Math.max(0, fill)).fill("0"), ...right];
    if (groups.length !== 8) return null;
    const n = groups.reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g || "0", 16)), 0n);
    if (n >> 32n === 0xffffn) return { v: 4, n: n & 0xffffffffn };
    return { v: 6, n };
  }
  return null;
}

/** Розбирає один запис («1.2.3.4», «10.0.0.0/8», «2001:db8::/32»). Повертає { v, net, mask, text } або null. */
export function parseEntry(raw) {
  const s = String(raw ?? "").trim();
  if (!s || s.length > 64) return null;
  const [addr, len, extra] = s.split("/");
  if (extra !== undefined) return null;
  const a = toBig(addr);
  if (!a) return null;
  const bits = a.v === 4 ? 32 : 128;
  let prefix = bits;
  if (len !== undefined) {
    if (!/^\d{1,3}$/.test(len)) return null;
    prefix = Number(len);
    // `::ffff:10.0.0.0/104` — мережа IPv4, записана через IPv6: префікс рахується від 96, а ширші за IPv4 записи відкидаються
    if (a.v === 4 && addr.includes(":")) prefix -= 96;
    if (prefix < 0 || prefix > bits) return null;
  }
  if (prefix === 0) return null; // «усе» не є білим списком
  const mask = ((1n << BigInt(bits)) - 1n) ^ ((1n << BigInt(bits - prefix)) - 1n);
  return { v: a.v, net: a.n & mask, mask, text: len === undefined ? addr.trim() : `${addr.trim()}/${prefix}` };
}

/** Нормалізує список з конфігурації: лише коректні, без повторів, не більше MAX_ENTRIES. */
export function cleanList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const e = parseEntry(raw);
    if (!e || seen.has(e.text)) continue;
    seen.add(e.text);
    out.push(e.text);
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}

/** Чи входить адреса до одного із записів. Не-адреса ніколи не входить. */
export function isAllowed(ip, list) {
  const a = toBig(ip);
  if (!a) return false;
  for (const raw of list ?? []) {
    const e = parseEntry(raw);
    if (e && e.v === a.v && (a.n & e.mask) === e.net) return true;
  }
  return false;
}
