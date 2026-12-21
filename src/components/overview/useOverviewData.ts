// Завантаження даних для «Огляду безпеки». Усе читається з двигуна (або з демо-двигуна), нічого не вигадується.
// Інциденти й даунтайм беремо зі спільного опитування оболонки (useOpenIncidents), щоб не дублювати запити.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useLivePoll } from "@/lib/period";
import { useSettings } from "@/lib/settings";
import { useEnvironment, useOpenIncidents } from "@/lib/shell";
import { mergeThreats } from "@/lib/overviewCore";
import type { AuditEvent, ThreatReport } from "@/lib/types";

export const AUDIT_LIMIT = 500;
const THREATS_EVERY_MS = 60_000; // читання журналу входів іде по SSH: не частіше ніж раз на хвилину
const THREATS_PARALLEL = 3;

type ThreatSlot = { report: ThreatReport | null; at: number };

export function useOverviewData() {
  const env = useEnvironment();
  const hosts = env.hosts;
  const { settings } = useSettings();
  const inc = useOpenIncidents();
  const [audit, setAudit] = useState<AuditEvent[] | null>(null);
  const [slots, setSlots] = useState<Record<string, ThreatSlot>>({});
  const [threatsDone, setThreatsDone] = useState(false);
  const [agents, setAgents] = useState<{ version: string; count: number } | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const busy = useRef(false);

  const onlineKey = hosts.filter((h) => h.status === "online").map((h) => h.id).join(",");

  const touch = () => setUpdatedAt(Date.now());
  useEffect(() => {
    if (inc.loaded) setUpdatedAt(Date.now());
  }, [inc.all, inc.loaded]);

  // Журнал дій і агенти: легкі запити
  useLivePoll(
    () => {
      api.audit(AUDIT_LIMIT).then((r) => { setAudit(r.events); touch(); }).catch(() => setAudit(null));
      api.agents().then((r) => setAgents({ version: r.version, count: r.agents.length })).catch(() => setAgents(null));
    },
    30_000,
    [hosts.length],
  );

  // Журнал входів: по SSH, кілька хостів паралельно, звіти без доступу лишаються «невідомо»
  const loadThreats = useCallback(() => {
    if (busy.current) return;
    const ids = onlineKey ? onlineKey.split(",") : [];
    if (!ids.length) {
      setThreatsDone(true);
      return;
    }
    busy.current = true;
    const queue = [...ids];
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const report = await api.threats(id, settings.geoip).catch(() => null);
        setSlots((s) => ({ ...s, [id!]: { report, at: Date.now() } }));
      }
    };
    Promise.all(Array.from({ length: Math.min(THREATS_PARALLEL, ids.length) }, worker)).finally(() => {
      busy.current = false;
      setThreatsDone(true);
      touch();
    });
  }, [onlineKey, settings.geoip]);
  useLivePoll(loadThreats, THREATS_EVERY_MS, [onlineKey, settings.geoip]);

  const merged = useMemo(
    () =>
      mergeThreats(
        hosts.map((h) => ({ hostId: h.id, hostName: h.name, report: h.status === "online" ? (slots[h.id]?.report ?? null) : null })),
      ),
    [hosts, slots],
  );

  return {
    hosts,
    env,
    incidents: inc.all,
    incidentsLoaded: inc.loaded,
    down: inc.down,
    audit,
    agents,
    merged,
    threatsDone,
    updatedAt,
  };
}
