import type { Contract } from "../engine/types.ts";

/** Contract families the progress panel tracks separately. */
export type Family = "NT" | "suit" | "slam";
export const FAMILIES: readonly Family[] = ["NT", "suit", "slam"];

export interface Tally {
  n: number;
  /** Sum of the ratings, 0..100 each. */
  sum: number;
}

/** What the learner has played in this browser; only the first lead of each problem counts. */
export interface Stats {
  played: number;
  sum: number;
  /** Problems where the first lead was the best lead (or equal best). */
  best: number;
  byFamily: Record<Family, Tally>;
  /** Ratings of the latest problems, newest last, at most RECENT long. */
  recent: number[];
}

export const RECENT = 10;
/** A family needs this many problems before the panel calls it the weakest. */
export const MIN_FOR_WEAKEST = 3;
const STORAGE_KEY = "bt.stats";

export const emptyStats = (): Stats => ({ played: 0, sum: 0, best: 0, byFamily: { NT: { n: 0, sum: 0 }, suit: { n: 0, sum: 0 }, slam: { n: 0, sum: 0 } }, recent: [] });

export const familyOf = (c: Contract): Family => (c.level >= 6 ? "slam" : c.strain === "N" ? "NT" : "suit");

export function record(s: Stats, family: Family, rating: number, wasBest: boolean): Stats {
  const r = Math.max(0, Math.min(100, Math.round(rating)));
  const f = s.byFamily[family];
  return {
    played: s.played + 1,
    sum: s.sum + r,
    best: s.best + (wasBest ? 1 : 0),
    byFamily: { ...s.byFamily, [family]: { n: f.n + 1, sum: f.sum + r } },
    recent: [...s.recent, r].slice(-RECENT),
  };
}

export const average = (t: Tally): number | null => (t.n === 0 ? null : Math.round(t.sum / t.n));

/** The family with the lowest average among those with enough problems, if it trails the others. */
export function weakest(s: Stats): Family | null {
  const ready = FAMILIES.filter((f) => s.byFamily[f].n >= MIN_FOR_WEAKEST);
  if (ready.length < 2) return null;
  const sorted = [...ready].sort((a, b) => average(s.byFamily[a])! - average(s.byFamily[b])!);
  return average(s.byFamily[sorted[0]!])! < average(s.byFamily[sorted[1]!])! ? sorted[0]! : null;
}

const isTally = (x: unknown): x is Tally => typeof x === "object" && x !== null && Number.isFinite((x as Tally).n) && Number.isFinite((x as Tally).sum);

/** Reads saved stats; anything malformed starts afresh rather than breaking the page. */
export function parseStats(raw: string | null | undefined): Stats {
  if (!raw) return emptyStats();
  try {
    const v = JSON.parse(raw) as Partial<Stats>;
    const base = emptyStats();
    if (!Number.isFinite(v.played) || !Number.isFinite(v.sum) || !Number.isFinite(v.best)) return base;
    for (const f of FAMILIES) if (isTally(v.byFamily?.[f])) base.byFamily[f] = { n: v.byFamily![f].n, sum: v.byFamily![f].sum };
    return { ...base, played: v.played!, sum: v.sum!, best: v.best!, recent: Array.isArray(v.recent) ? v.recent.filter((x) => Number.isFinite(x)).slice(-RECENT) : [] };
  } catch {
    return emptyStats();
  }
}

export function loadStats(): Stats {
  try {
    return parseStats(globalThis.localStorage?.getItem(STORAGE_KEY));
  } catch {
    return emptyStats();
  }
}

export function saveStats(s: Stats): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // storage unavailable (private mode): progress lasts for this page only
  }
}
