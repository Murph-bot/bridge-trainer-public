import { describe, expect, it } from "vitest";
import type { Card, Deal } from "../engine/types.ts";
import { pickSampleDeals } from "./samples.ts";

const deal = (): Deal => ({ N: [], E: [], S: [], W: [] });
const dd = (u: number, b: number): Record<Card, number> => ({ "6H": u, AS: b }) as Record<Card, number>;

describe("pickSampleDeals", () => {
  it("shows a deal where the user's lead wins, one where the best lead wins, then a tie", () => {
    const deals = [deal(), deal(), deal(), deal()];
    const solved = [dd(3, 3), dd(5, 3), dd(2, 5), dd(5, 5)];
    const picks = pickSampleDeals(deals, solved, "6H", "AS", 5);
    expect(picks.map((p) => p.kind)).toEqual(["userWins", "bestWins", "same"]);
    expect(picks[0]!.deal).toBe(deals[1]);
  });

  it("for the best lead itself shows one deal it beats and one it does not", () => {
    const solved = [dd(3, 3), dd(5, 5)];
    const picks = pickSampleDeals([deal(), deal()], solved, "AS", "AS", 5);
    expect(picks.map((p) => p.userTricks)).toEqual([5, 3]);
  });

  it("skips deals without tricks for either card", () => {
    expect(pickSampleDeals([deal()], [{} as Record<Card, number>], "6H", "AS", 5)).toEqual([]);
  });
});
