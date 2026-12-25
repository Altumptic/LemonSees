import type { SshConfigEntry } from "./types";

const DEFAULT_KEY = /[\\/]\.ssh[\\/]id_(ed25519|ecdsa|rsa)(_sk)?$/i;

/** Типовий особистий ключ: ним зазвичай заходять усюди, тож за ним сервери повʼязуються між собою. */
export const isDefaultKey = (path: string) => DEFAULT_KEY.test(path.trim());

/**
 * Чи позначати хост для імпорту без кліку аналітика. Ні, якщо підключення пішло б під імʼям користувача цього компʼютера
 * або з його типовим особистим ключем: сервер записав би їх у свій журнал, а аналітик цього ніде не вказував.
 */
export const preselect = (e: Pick<SshConfigEntry, "ready" | "userSource" | "keySource"> & { keyPath?: string }) =>
  e.ready && e.userSource !== "local" && e.keySource !== "default" && !isDefaultKey(e.keyPath ?? "");
