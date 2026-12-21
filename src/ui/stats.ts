import type { Card, Contract } from "../engine/types.ts";
import { previousDateKey } from "./daily.ts";

/** Contract families the progress panel tracks separately. */
export type Family = "NT" | "suit" | "slam";
export const FAMILIES: readonly Family[] = ["NT", "suit", "slam"];

export interface Tally {
  n: number;
  /** Sum of the ratings, 0..100 each. */
  sum: number;
}

export interface DailyRecord {
  date: string;
  seed: number;
  rating: number;
  best: boolean;
  card: Card;
}

/** What the learner has played in this browser; only the first lead of each problem counts. */
export interface Stats {
  played: number;
  sum: number;
  /** Problems where the first lead was the best lead (or equal best). */
  best: number;
  byFamily: Record<Family, Tally>;
  /** Problems where partner made a suit or NT call. */
  overcall: Tally;
  /** Ratings of the latest problems, newest last, at most RECENT long. */
  recent: number[];
  /** Consecutive calendar days with at least one solved problem. */
  streak: number;
  bestStreak: number;
  lastPlayedDate: string | null;
  /** Latest completed daily problem record. */
  daily: DailyRecord | null;
}

export interface RecordOpts {
  overcall?: boolean;
  dateKey?: string;
  daily?: { seed: number; card: Card };
}

export const RECENT = 10;
/** A family needs this many problems before the panel calls it the weakest. */
export const MIN_FOR_WEAKEST = 3;
const STORAGE_KEY = "bt.stats";

export const emptyStats = (): Stats => ({
  played: 0,
  sum: 0,
  best: 0,
  byFamily: { NT: { n: 0, sum: 0 }, suit: { n: 0, sum: 0 }, slam: { n: 0, sum: 0 } },
  overcall: { n: 0, sum: 0 },
  recent: [],
  streak: 0,
  bestStreak: 0,
  lastPlayedDate: null,
  daily: null,
});

export const familyOf = (c: Contract): Family => (c.level >= 6 ? "slam" : c.strain === "N" ? "NT" : "suit");

export function record(s: Stats, family: Family, rating: number, wasBest: boolean, opts: RecordOpts = {}): Stats {
  const r = Math.max(0, Math.min(100, Math.round(rating)));
  const f = s.byFamily[family];
  let streak = s.streak;
  let bestStreak = s.bestStreak;
  let lastPlayedDate = s.lastPlayedDate;
  if (opts.dateKey) {
    if (lastPlayedDate === opts.dateKey) {
      streak = Math.max(1, streak);
    } else if (lastPlayedDate === previousDateKey(opts.dateKey)) {
      streak = streak + 1;
    } else {
      streak = 1;
    }
    bestStreak = Math.max(bestStreak, streak);
    lastPlayedDate = opts.dateKey;
  }
  const daily: DailyRecord | null =
    opts.daily && opts.dateKey ? { date: opts.dateKey, seed: opts.daily.seed, rating: r, best: wasBest, card: opts.daily.card } : s.daily;
  return {
    played: s.played + 1,
    sum: s.sum + r,
    best: s.best + (wasBest ? 1 : 0),
    byFamily: { ...s.byFamily, [family]: { n: f.n + 1, sum: f.sum + r } },
    overcall: opts.overcall ? { n: s.overcall.n + 1, sum: s.overcall.sum + r } : s.overcall,
    recent: [...s.recent, r].slice(-RECENT),
    streak,
    bestStreak,
    lastPlayedDate,
    daily,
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

const isDaily = (x: unknown): x is DailyRecord =>
  typeof x === "object" &&
  x !== null &&
  typeof (x as DailyRecord).date === "string" &&
  Number.isFinite((x as DailyRecord).seed) &&
  Number.isFinite((x as DailyRecord).rating) &&
  typeof (x as DailyRecord).best === "boolean" &&
  typeof (x as DailyRecord).card === "string";

/** Reads saved stats; anything malformed starts afresh rather than breaking the page. Older saved records upgrade cleanly. */
export function parseStats(raw: string | null | undefined): Stats {
  if (!raw) return emptyStats();
  try {
    const v = JSON.parse(raw) as Partial<Stats>;
    const base = emptyStats();
    if (!Number.isFinite(v.played) || !Number.isFinite(v.sum) || !Number.isFinite(v.best)) return base;
    for (const f of FAMILIES) if (isTally(v.byFamily?.[f])) base.byFamily[f] = { n: v.byFamily![f].n, sum: v.byFamily![f].sum };
    const overcall = isTally(v.overcall) ? { n: v.overcall.n, sum: v.overcall.sum } : { n: 0, sum: 0 };
    const streak = Number.isFinite(v.streak) && v.streak! >= 0 ? Math.floor(v.streak!) : 0;
    const bestStreak = Number.isFinite(v.bestStreak) && v.bestStreak! >= 0 ? Math.floor(v.bestStreak!) : 0;
    const lastPlayedDate = typeof v.lastPlayedDate === "string" ? v.lastPlayedDate : null;
    const daily = isDaily(v.daily) ? { date: v.daily.date, seed: v.daily.seed, rating: v.daily.rating, best: v.daily.best, card: v.daily.card } : null;
    return {
      ...base,
      played: v.played!,
      sum: v.sum!,
      best: v.best!,
      overcall,
      recent: Array.isArray(v.recent) ? v.recent.filter((x) => Number.isFinite(x)).slice(-RECENT) : [],
      streak,
      bestStreak,
      lastPlayedDate,
      daily,
    };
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
