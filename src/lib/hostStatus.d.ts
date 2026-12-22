export type HostStatusId = "attack" | "offline" | "investigating" | "unknown" | "connecting" | "ok";
export type HostStatusTone = "bad" | "warn" | "ok" | "idle";
export type HostStatusInfo = {
  id: HostStatusId;
  /** Ключ i18n (українською). */
  label: string;
  tone: HostStatusTone;
  /** Відкриті інциденти цього хоста. */
  open: number;
  /** З них серйозні (критичні/високі) і ще не взяті в роботу. */
  serious: number;
  /** Найвища важливість серед відкритих або null. */
  worst: "critical" | "high" | "medium" | "low" | "info" | null;
};
type MinHost = { id: string; status: string };
type MinIncident = { hostId: string; status: string; severity: string; rule?: string; category?: string };

export const HOST_STATUS_LABEL: Record<HostStatusId, string>;
export const HOST_STATUS_TONE: Record<HostStatusId, HostStatusTone>;
export const HOST_STATUS_ORDER: readonly HostStatusId[];
export function isSecurityIncident(i: { rule?: string; category?: string }): boolean;
export function isOpenIncident(i: { status: string }): boolean;
export function hostStatus(host: MinHost, incidents: readonly MinIncident[] | null): HostStatusInfo;
export function statusMap(hosts: readonly MinHost[], incidents: readonly MinIncident[] | null): Map<string, HostStatusInfo>;
export function countStatuses(hosts: readonly MinHost[], incidents: readonly MinIncident[] | null): Record<HostStatusId, number>;
