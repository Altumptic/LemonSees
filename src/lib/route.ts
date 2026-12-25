import type { NetworkConfig } from "./types";

type Proxy = { type: string; host: string; port: number };

/** Локальний SOCKS5 на порту Tor (служба: 9050, Tor Browser: 9150). */
export const isTorPreset = (p: Proxy) => p.type === "socks5" && p.host === "127.0.0.1" && (p.port === 9050 || p.port === 9150);

/**
 * Чи вмикати «Лише через проксі» разом із пресетом Tor. Лише коли Tor щойно обрано (вимкнений після того перемикач
 * не повертається) і SSH та запити вже йдуть проксі: інакше це перекрило б зʼєднання, які аналітик свідомо лишив прямими.
 */
export const turnsOnOnlyProxy = (net: Pick<NetworkConfig, "requireProxy" | "applySsh" | "applyOutbound"> & { proxy: Proxy }, next: Proxy) =>
  !net.requireProxy && net.applySsh && net.applyOutbound && isTorPreset(next) && !isTorPreset(net.proxy);
