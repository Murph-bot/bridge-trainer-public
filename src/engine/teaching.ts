import teachingRaw from "../../data/auction-teaching.json";
import type { Call, ConstraintSet, Range, Rule, SystemFile } from "./types.ts";
import { SUITS } from "./types.ts";

export type SystemName = "partnership" | "opponents";

interface Entry {
  only?: SystemName[];
}

/** data/auction-teaching.json: what the auction generator changes in a system file. */
export interface Teaching {
  /** Combined high-card points that a partnership needs. */
  points: { game: number; smallSlam: number; grandSlam: number };
  tighten: (Entry & { ids: string; shows: ConstraintSet })[];
  skip: (Entry & { ids: string })[];
  add: (Entry & { id: string; auction: string[]; call: Call; shows: ConstraintSet; forcing: string; priority: number })[];
}

export const TEACHING = teachingRaw as unknown as Teaching;
export const POINTS = TEACHING.points;

const meet = (a: Range | undefined, b: Range | undefined): Range | undefined => (a && b ? [Math.max(a[0], b[0]), Math.min(a[1], b[1])] : (a ?? b));

/** Both constraint sets at once; two lists of alternatives become every pair of them. */
export function conjoin(a: ConstraintSet, b: ConstraintSet): ConstraintSet {
  const out: ConstraintSet = { ...a, ...b };
  const hcp = meet(a.hcp, b.hcp);
  if (hcp) out.hcp = hcp;
  if (a.len || b.len) out.len = Object.fromEntries(SUITS.flatMap((s) => {
    const r = meet(a.len?.[s], b.len?.[s]);
    return r ? [[s, r]] : [];
  }));
  if (a.features || b.features) out.features = [...new Set([...(a.features ?? []), ...(b.features ?? [])])];
  if (a.anyOf && b.anyOf) out.anyOf = a.anyOf.flatMap((x) => b.anyOf!.map((y) => conjoin(x, y)));
  return out;
}

/** Replaces "$" in a constraint set by the suit that the entry's expression captured. */
const forSuit = (shows: ConstraintSet, suit: string | undefined): ConstraintSet => (suit ? (JSON.parse(JSON.stringify(shows).replaceAll("$", suit)) as ConstraintSet) : shows);

/** The system file with the teaching overlay applied. */
export function applyTeaching(sys: SystemFile, name: SystemName, t: Teaching): SystemFile {
  const here = <T extends Entry>(xs: T[]): T[] => xs.filter((x) => !x.only || x.only.includes(name));
  const tighten = here(t.tighten).map((x) => ({ re: new RegExp(x.ids), shows: x.shows }));
  const skip = here(t.skip).map((x) => new RegExp(x.ids));
  const added: Rule[] = here(t.add).map((r) => ({
    id: r.id,
    category: "teaching",
    context: { auction: r.auction },
    call: r.call,
    meaning: { en: r.id },
    shows: r.shows,
    forcing: r.forcing,
    alertable: false,
    artificial: false,
    priority: r.priority,
    inferable: true,
    source: { file: "data/auction-teaching.json", section: "add" },
    confidence: "default-assumed",
  }));
  const rules = sys.rules.map((r): Rule => {
    const shows = tighten.reduce((s, x) => {
      const m = x.re.exec(r.id);
      return m ? conjoin(s, forSuit(x.shows, m[1])) : s;
    }, r.shows);
    return skip.some((re) => re.test(r.id)) ? { ...r, shows, neverGenerated: true } : { ...r, shows };
  });
  return { ...sys, rules: [...rules, ...added] };
}
