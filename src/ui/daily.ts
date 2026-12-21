import type { SystemFile } from "../engine/types.ts";
import type { Lang } from "../i18n/i18n.ts";
import { generateProblem } from "./random.ts";
import type { Theme } from "./themes.ts";

/** Local calendar date key: YYYY-MM-DD. */
export function localDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Calendar day before `dateKey`, computed in UTC so DST shifts never skip or repeat a day. */
export function previousDateKey(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 1, 12));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** FNV-1a 32-bit hash mapped to 1..999_999_999. */
function hashDateKey(dateKey: string): number {
  const input = `bridge-matey-daily:${dateKey}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 999_999_999) + 1;
}

/** Deterministic daily seed guaranteed to produce a usable random problem for the given date. */
export function dailySeed(dateKey: string, own: SystemFile, opps: SystemFile): number {
  let seed = hashDateKey(dateKey);
  for (let i = 0; i < 40; i++) {
    if (generateProblem(seed, own, opps)) return seed;
    seed = (seed % 999_999_999) + 1;
  }
  return hashDateKey(dateKey);
}

/** Short localized label such as "21 Dec" / "21 Δεκ". */
export function formatDailyLabel(dateKey: string, lang: Lang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  try {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
    return new Intl.DateTimeFormat(lang === "el" ? "el-GR" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
  } catch {
    return dateKey;
  }
}

export interface ParsedHash {
  seed: number;
  theme: "all" | "slam";
  fromShare: boolean;
}

const HASH_RE = /^#s=(\d{1,10})(?:&(.+))?$/;

/** Parses `#s=<seed>`, optionally with `&t=slam` and/or `&from=share`. */
export function parseProblemHash(hash: string): ParsedHash | null {
  const m = HASH_RE.exec(hash);
  if (!m) return null;
  const seed = Number(m[1]);
  if (!Number.isFinite(seed) || seed < 0) return null;
  const params = new URLSearchParams(m[2] ?? "");
  return {
    seed,
    theme: params.get("t") === "slam" ? "slam" : "all",
    fromShare: params.get("from") === "share",
  };
}

/**
 * Formats a problem hash. Normal problems stay `#s=<seed>` so links stay compact;
 * slam problems include `&t=slam` and shared links append `&from=share`.
 */
export function formatProblemHash(p: { seed: number; theme?: Theme; fromShare?: boolean }): string {
  let out = `#s=${p.seed}`;
  if (p.theme === "slam") out += "&t=slam";
  if (p.fromShare) out += "&from=share";
  return out;
}
