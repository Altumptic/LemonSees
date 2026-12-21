import type { Attacker, HostState, Incident, Suspect, ThreatReport } from "./types";

export const HOUR: number;
export const MIN: number;
export const RESPONSE_TARGET_MIN: number;

export function fill(tpl: string, vars: Record<string, string | number>): string;
export function pluralForm(lang: string, n: number): 0 | 1 | 2;
export function formatDuration(ms: number | null | undefined, units?: { d: string; h: string; m: string }): string | null;

export function pctChange(cur: number | null | undefined, prev: number | null | undefined): number | null;
export function diff(cur: number | null | undefined, prev: number | null | undefined): number | null;

export function bucketCounts(times: readonly number[], anchor: number, n: number): number[];
export function binStart(anchor: number, n: number, i: number): number;
export type WindowCompare = { value: number | null; prev: number | null; bins: number; partial: boolean; rounded: boolean };
export function windowCompare(series: readonly number[] | null | undefined, ms: number): WindowCompare;
export type CountWindow = { value: number | null; prev: number | null; partial: boolean };
export function countWindow(times: readonly number[] | null | undefined, ms: number, now: number, coveredFrom?: number): CountWindow;
export function findPeak(values: readonly (number | null | undefined)[] | null | undefined, opts?: { minAbs?: number; factor?: number }): { index: number; value: number } | null;

export function closedAt(i: Incident): number | null;
export function openAtReliable(incidents: readonly Incident[], t: number): boolean;
export function openAt(incidents: readonly Incident[], t: number): number;
export function openSeries(incidents: readonly Incident[], ms: number, now: number, points?: number): number[];
export function openBySeverity(incidents: readonly Incident[]): Record<Incident["severity"], number>;
export function criticalOpen(incidents: readonly Incident[]): Incident[];
export function avgReaction(incidents: readonly Incident[], from: number, to: number): { value: number | null; n: number };
export function reactionSeries(incidents: readonly Incident[], from: number, to: number, points?: number): (number | null)[];
export function minutesDisplay(min: number | null | undefined): { num: number; unit: "min" | "h" } | null;

export type HostPosture = "attack" | "investigating" | "attention" | "ok" | "offline" | "connecting" | "unknown";
export function hostPosture(host: Pick<HostState, "id" | "status" | "alerts">, incidents: readonly Incident[], loaded?: boolean): HostPosture;
export function postureRank(p: HostPosture): number;
export function sortHosts<H extends Pick<HostState, "id" | "name" | "status" | "alerts">>(hosts: readonly H[], incidents: readonly Incident[], loaded?: boolean): { h: H; p: HostPosture }[];
export function cpuLevel(cpu: number | null | undefined): "low" | "mid" | "high" | null;

export type MergedAttacker = Omit<Attacker, "geo" | "firstMs" | "lastMs"> & { geo: Attacker["geo"]; firstMs: number | null; lastMs: number | null; hosts: string[] };
export type MergedThreats = {
  total: number;
  hourly: number[] | null;
  anchor: number | null;
  attackers: MergedAttacker[];
  users: { user: string; count: number }[];
  countries: { cc: string; country: string; count: number }[];
  suspects: (Suspect & { hostId: string; hostName: string })[];
  suspectIps: Set<string>;
  acceptedIps: Set<string>;
  hostsKnown: number;
  hostsTotal: number;
};
export function mergeThreats(items: readonly { hostId: string; hostName: string; report: ThreatReport | null }[]): MergedThreats | null;
export function attackersInWindow(attackers: readonly MergedAttacker[], from: number): { list: MergedAttacker[]; filtered: boolean };
export function countriesOf(attackers: readonly MergedAttacker[]): { cc: string; country: string; count: number }[];
export function ipState(ip: string, merged: Pick<MergedThreats, "suspectIps"> | null | undefined): "logged-in" | "watching";

export type FeedEntry = { id: string; at: number; severity: string; title: string; host?: string };
export function buildFeed<E extends FeedEntry>(entries: readonly E[], limit?: number): E[];
