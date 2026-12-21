// Спроби входу на конкретний сервер (аналіз журналу входів по SSH, лише читання). Результат кешується на 90 с,
// щоб перемикання між серверами не навантажувало їх повторними скануваннями.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { ThreatReport } from "@/lib/types";

type State = { loading: boolean; report: ThreatReport | null; error: string };
const TTL = 90_000;
const cache = new Map<string, { at: number; report: ThreatReport }>();

export function useHostThreats(hostId: string | null, enabled: boolean): State {
  const [state, setState] = useState<State>({ loading: false, report: null, error: "" });
  useEffect(() => {
    if (!hostId || !enabled) {
      setState({ loading: false, report: null, error: "" });
      return;
    }
    const hit = cache.get(hostId);
    if (hit && Date.now() - hit.at < TTL) {
      setState({ loading: false, report: hit.report, error: "" });
      return;
    }
    let dead = false;
    setState({ loading: true, report: null, error: "" });
    api
      .threats(hostId, false)
      .then((report) => {
        cache.set(hostId, { at: Date.now(), report });
        if (!dead) setState({ loading: false, report, error: "" });
      })
      .catch((e: Error) => !dead && setState({ loading: false, report: null, error: e.message }));
    return () => {
      dead = true;
    };
  }, [hostId, enabled]);
  return state;
}
