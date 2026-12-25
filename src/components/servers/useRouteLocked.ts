import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** Чи задано маршрут середовищем (`GLINKO_SOCKS5`): тоді власний проксі сервера не діє і так не називається. */
export function useRouteLocked(): boolean {
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    api.network().then((n) => setLocked(!!n.lockedByEnv)).catch(() => {});
  }, []);
  return locked;
}
