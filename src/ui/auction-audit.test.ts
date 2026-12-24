import { describe, expect, it } from "vitest";
import { calls, parseSymbolHand } from "../engine/test-data.ts";
import type { Deal, Seat } from "../engine/types.ts";
import { auditAuction } from "./auction-audit.ts";
import { generateProblem } from "./random.ts";
import { OPPONENT_SYSTEM, PARTNERSHIP_SYSTEM } from "./systems.ts";

const deal = (hands: Record<Seat, string>): Deal => ({ N: parseSymbolHand(hands.N), E: parseSymbolHand(hands.E), S: parseSymbolHand(hands.S), W: parseSymbolHand(hands.W) });
/** North 16 balanced and South 10, with a 4-4 spade fit. */
const notrump = deal({
  N: "AK73 ♠ K5 ♥ AQ64 ♦ 832 ♣",
  S: "Q854 ♠ AJ2 ♥ 75 ♦ QJ64 ♣",
  E: "J62 ♠ Q976 ♥ KJ9 ♦ AT5 ♣",
  W: "T9 ♠ T843 ♥ T832 ♦ K97 ♣",
});
const faults = (auction: string): string[] => auditAuction({ deal: notrump, dealer: "N", auction: calls(auction) });

describe("the teacher's check of a finished auction", () => {
  it("accepts Stayman to the 4-4 fit", () => {
    expect(faults("1N P 2C P 2S P 4S P P P")).toEqual([]);
  });
  it("names the mistakes of the same deal bid badly", () => {
    expect(faults("1D P 1S P 2S P P P")).toEqual(expect.arrayContaining(["missed 1NT opening", "missed game"]));
    expect(faults("1N P 4H P P P")).toContain("no trump fit");
    expect(faults("1S P 4S P P P")).toContain("four-card major opened");
    expect(faults("1N P 6S P P P")).toContain("slam without the points");
    expect(faults("P P P 1C P P P")).toContain("opening hand passed");
  });
});

describe("generated problems", () => {
  it("shows no bidding mistake on 3,000 deals, and does not repeat a few auctions", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 3000; seed++) {
      const p = generateProblem(seed, PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM);
      expect(p, `seed ${seed}`).not.toBeNull();
      expect(auditAuction(p!), `seed ${seed}: ${p!.auction.join(" ")}`).toEqual([]);
      seen.add(p!.auction.join(" ").replace(/^(P )+/, ""));
    }
    expect(seen.size).toBeGreaterThan(400);
    expect(seen).toContain("1N P 3N P P P");
  }, 30_000);
});
