import type { Card, Rank, Suit } from "../engine/types.ts";
import { SUITS } from "../engine/types.ts";
import { sortedRanks } from "./engine.ts";
import type { LeadContext } from "./types.ts";

const VERDICTS = ["lead", "risky", "quiet", "spare", "avoid", "last"] as const;
type Verdict = (typeof VERDICTS)[number];
type Role = "partner" | "trump" | "opponents" | "side";
type ContractKind = "suit" | "nt" | "slam_nt";

/** One row of data/standard-leads.json. */
export interface StandardRow {
  contract: ContractKind;
  role?: Role;
  holding: RegExp;
  longest?: boolean;
  features?: string[];
  verdict: Verdict;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const oneOf = <T extends string>(x: unknown, all: readonly T[]): x is T => all.includes(x as T);

export function parseStandardLeads(raw: unknown): StandardRow[] {
  if (!isObj(raw) || !Array.isArray(raw.suits)) throw new Error("standard-leads: suits must be an array");
  return raw.suits.map((r: unknown, i): StandardRow => {
    const known =
      isObj(r) &&
      oneOf(r.contract, ["suit", "nt", "slam_nt"] as const) &&
      (r.role === undefined || oneOf(r.role, ["partner", "trump", "opponents", "side"] as const)) &&
      typeof r.holding === "string" &&
      oneOf(r.verdict, VERDICTS);
    if (!known) throw new Error(`standard-leads: suits[${i}] is not a valid row`);
    return { ...(r as unknown as StandardRow), holding: new RegExp(r.holding as string) };
  });
}

/** How a card stands with a teacher: the normal card of a normal suit, another small card of that suit, or neither. */
export type Standing = "standard" | "spot" | "unusual";

const isSpot = (r: Rank): boolean => !"AKQJT".includes(r);

/**
 * The standing of every card in the leader's hand. `agreed` gives the partnership's card from a suit, if it has one. An ace
 * without the king is never underled against a suit contract. At least one card is always standard.
 */
export function leadStandings(ctx: LeadContext, rows: readonly StandardRow[], agreed: (s: Suit) => Rank[] | null): Map<Card, Standing> {
  const { hand, roles, trump, contract } = ctx;
  const kind: ContractKind = ctx.contractType === "suit" ? "suit" : contract.level >= 6 ? "slam_nt" : "nt";
  const ranksOf = (s: Suit): Rank[] => sortedRanks(hand.filter((c) => c[1] === s).map((c) => c[0] as Rank));
  const theirs = (s: Suit): boolean => roles.opponents.includes(s) || roles.transfer === s || roles.staymanOther === s;
  const roleOf = (s: Suit): Role => (s === trump ? "trump" : theirs(s) ? "opponents" : roles.partner.includes(s) ? "partner" : "side");
  const held = SUITS.filter((s) => ranksOf(s).length > 0);
  const longest = Math.max(0, ...held.filter((s) => !theirs(s)).map((s) => ranksOf(s).length));

  const verdict = (s: Suit): Verdict => {
    const ranks = ranksOf(s);
    const row = rows.find(
      (r) =>
        r.contract === kind &&
        (!r.role || r.role === roleOf(s)) &&
        r.holding.test(ranks.join("")) &&
        (!r.longest || ranks.length === longest) &&
        (!r.features || r.features.some((f) => ctx.features.has(f))),
    );
    if (!row) throw new Error(`standard-leads: no row for ${ranks.join("")} (${roleOf(s)}, ${kind})`);
    return row.verdict;
  };
  const verdicts = new Map(held.map((s) => [s, verdict(s)]));
  const has = (v: Verdict): boolean => held.some((s) => verdicts.get(s) === v);
  const normal: Verdict[] = has("lead") ? ["lead", "risky"] : has("risky") ? ["risky", "quiet"] : has("quiet") || has("spare") ? ["quiet", "spare"] : has("avoid") ? ["avoid"] : ["last"];
  const suits = held.filter((s) => normal.includes(verdicts.get(s)!));

  const out = new Map<Card, Standing>(hand.map((c) => [c, "unusual"]));
  for (const s of suits) {
    const ranks = ranksOf(s);
    const bareAce = kind === "suit" && s !== trump && ranks[0] === "A" && ranks[1] !== "K";
    // Without an agreed card: the top of a doubleton, else a small card.
    const usual = ranks.length === 2 ? [ranks[0]!] : isSpot(ranks.at(-1)!) ? ranks.filter(isSpot) : ranks;
    const card = bareAce ? ["A" as Rank] : (agreed(s) ?? usual);
    const spots = card.some(isSpot);
    for (const r of ranks) out.set((r + s) as Card, card.includes(r) ? "standard" : spots && isSpot(r) ? "spot" : "unusual");
  }
  return out;
}
