// Список агентів (необовʼязкових): null — ще не завантажено або двигун не відповів (невідомо, а не «жодного»).
import { useCallback, useState } from "react";
import { api, useAppState } from "@/lib/api";
import { useLivePoll } from "@/lib/period";
import type { AgentView } from "@/lib/types";

export function useAgents(everyMs = 30_000) {
  const { demo, hosts } = useAppState();
  const [agents, setAgents] = useState<AgentView[] | null>(null);
  const [version, setVersion] = useState("");
  const [failed, setFailed] = useState(false);

  const reload = useCallback(
    () =>
      api
        .agents()
        .then((r) => {
          setAgents(r.agents);
          setVersion(r.version);
          setFailed(false);
        })
        .catch(() => {
          setAgents(null);
          setFailed(true);
        }),
    [],
  );
  useLivePoll(() => void reload(), everyMs, [demo, hosts.length]);
  return { agents, version, failed, reload };
}
