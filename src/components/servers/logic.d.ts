import type { HostStatusId } from "@/lib/hostStatus";

export type ServerFilter = "all" | "attack" | "investigating" | "ok" | "offline";
export const FILTER_IDS: readonly ServerFilter[];
export function filterMatches(filter: ServerFilter, statusId: HostStatusId): boolean;
export function countByFilter(statusIds: readonly HostStatusId[]): Record<ServerFilter, number>;

type OsHost = { metrics?: { os?: string; osName?: string } | null };
export type OsFamily = "linux" | "windows" | "macos" | "bsd" | "unknown";
export function osFamily(host: OsHost): OsFamily;
export function osLabel(host: OsHost): string | null;

export function loadTone(kind: "cpu" | "mem" | "disk", pct: number | null | undefined): "ok" | "warn" | "bad" | null;
export function loadValues(host: { status: string; metrics?: { cpu?: number | null; memPct?: number; diskPct?: number; disks?: { pct: number }[] } | null }): { cpu: number | null; mem: number | null; disk: number | null };

export function searchMatches(host: { name: string; host: string; user: string; tags?: string[] }, q: string): boolean;
export function sortByUrgency<T extends { id: string; name: string }>(hosts: readonly T[], statuses: Map<string, { id: HostStatusId }>): T[];

export function openByHost(incidents: readonly { hostId: string; status: string }[] | null | undefined): Map<string, number>;
export type HostEvent = { at: number; text: string; incidentId: string; title: string; severity: string };
export function hostEvents(hostId: string, incidents: readonly { id: string; title: string; severity: string; hostId: string; timeline?: { at: number; text: string }[] }[] | null | undefined, limit?: number): HostEvent[];

export function attemptsInWindow(hourly: readonly number[] | null | undefined, ms: number): { count: number; hours: number; capped: boolean } | null;

type MinAgent = { hostId: string; mode: "pull" | "push"; lastSeen: number | null };
export const AGENT_FRESH_MS: number;
export function agentLive(agent: { lastSeen: number | null } | null | undefined, now?: number): boolean;
export function agentIndex<A extends MinAgent>(agents: readonly A[] | null | undefined): Map<string, A> | null;
export function collection<A extends MinAgent>(hostId: string, index: Map<string, A> | null): { kind: "ssh" | "pull" | "push"; known: boolean; agent: A | null };
export function agentsSummary(agents: readonly MinAgent[] | null | undefined, hostCount: number, now?: number): { installed: number; total: number; live: number; push: number; pull: number } | null;

export function subtitleParts(statusIds: readonly HostStatusId[]): { total: number; attack: number; investigating: number; offline: number; unknown: number };
export function routeKind(host: { jumpHostId?: string; proxy?: { type?: string } }, routeLocked?: boolean): "direct" | "bastion" | "proxy";
