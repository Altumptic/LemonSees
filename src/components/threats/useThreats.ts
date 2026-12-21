// Збір звітів про атаки з одного чи кількох серверів і їхнє злиття. Опитування поважає перемикач «Наживо».
// Двигун віддає звіт по одному серверу (журнал входів за 48 год), тому «усі сервери» — це кілька запитів, не більше трьох одночасно.
import { useCallback, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useLivePoll } from "@/lib/period";
import type { HostState, ThreatReport } from "@/lib/types";
import { mergeReports, type HostReport } from "@/lib/threatsUi";

const REFRESH_MS = 30_000;
const MAX_HOSTS = 24;
const PARALLEL = 3;

const EMPTY_PARTS: HostReport[] = [];
const EMPTY_FAIL: HostFailure[] = [];
export type HostFailure = { id: string; name: string; message: string };

export function useThreats(hosts: HostState[], scope: string, geo: boolean) {
  const targets = useMemo(() => {
    const list = scope === "all" ? hosts : hosts.filter((h) => h.id === scope);
    return list.slice(0, MAX_HOSTS);
  }, [hosts, scope]);
  // ключ змінюється лише коли змінився склад серверів «на зв'язку», а не при кожному оновленні метрик
  const key = `${scope}|${geo ? 1 : 0}|${targets.map((h) => `${h.id}:${h.status === "online" ? 1 : 0}`).join(",")}`;

  const [snap, setSnap] = useState<{ key: string; parts: HostReport[]; failures: HostFailure[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(key);
  keyRef.current = key;
  const run = useRef(0);
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  const load = useCallback(async () => {
    const id = ++run.current;
    const myKey = keyRef.current;
    const list = targetsRef.current;
    const online = list.filter((h) => h.status === "online");
    const offline = list.filter((h) => h.status !== "online");
    setBusy(true);
    const ok: HostReport[] = [];
    const bad: HostFailure[] = offline.map((h) => ({ id: h.id, name: h.name, message: "" }));
    let next = 0;
    const worker = async () => {
      while (next < online.length) {
        const h = online[next++];
        try {
          const report: ThreatReport = await api.threats(h.id, geo);
          ok.push({ hostId: h.id, hostName: h.name, report });
        } catch (e) {
          bad.push({ id: h.id, name: h.name, message: e instanceof Error ? e.message : String(e) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, online.length) }, worker));
    if (id !== run.current) return; // застарілий запит (змінили сервер чи область)
    setSnap({ key: myKey, parts: ok, failures: bad });
    setBusy(false);
  }, [geo]);

  useLivePoll(() => void load(), REFRESH_MS, [key]);

  // дані з іншої області (інший сервер) не показуємо, поки не прийде нова відповідь
  const cur = snap && snap.key === key ? snap : null;
  const parts = cur?.parts ?? EMPTY_PARTS;
  const failures = cur?.failures ?? EMPTY_FAIL;
  const merged = useMemo(() => mergeReports(parts), [parts]);
  return { merged, parts, failures, loaded: cur != null, busy, refresh: load, targetCount: targets.length };
}
