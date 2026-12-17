import type { Card, Deal } from "../engine/types.ts";

export interface SampleDeal {
  deal: Deal;
  /** Defence tricks after the user's lead and after the best lead. */
  userTricks: number;
  bestTricks: number;
  kind: "userWins" | "bestWins" | "same";
}

/**
 * Up to `max` solved deals that show the difference between the user's lead and the best lead:
 * first deals where the user's lead beats the contract and the best one does not, then the reverse,
 * then a typical deal where both leads score the same. `need` is the defence tricks that beat the contract.
 */
export function pickSampleDeals(deals: readonly Deal[], dd: readonly Record<Card, number>[], userCard: Card, bestCard: Card, need: number, max = 3): SampleDeal[] {
  const rows: SampleDeal[] = [];
  for (let i = 0; i < deals.length && i < dd.length; i++) {
    const u = dd[i]![userCard];
    const b = dd[i]![bestCard];
    if (u === undefined || b === undefined) continue;
    const uBeats = u >= need;
    const bBeats = b >= need;
    rows.push({ deal: deals[i]!, userTricks: u, bestTricks: b, kind: uBeats && !bBeats ? "userWins" : bBeats && !uBeats ? "bestWins" : "same" });
  }
  const out: SampleDeal[] = [];
  const take = (kind: SampleDeal["kind"]): void => {
    const r = rows.find((x) => x.kind === kind && !out.includes(x));
    if (r && out.length < max) out.push(r);
  };
  if (userCard === bestCard) {
    // The best lead itself: one deal where it beats the contract and one where nothing does.
    for (const beats of [true, false]) {
      const r = rows.find((x) => (x.userTricks >= need) === beats);
      if (r && out.length < max) out.push(r);
    }
  } else {
    take("userWins");
    take("bestWins");
    take("same");
    take("bestWins");
  }
  return out;
}
