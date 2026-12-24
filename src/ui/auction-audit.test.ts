import { describe, expect, it } from "vitest";
import { calls, parseSymbolHand } from "../engine/test-data.ts";
import type { Deal, Seat } from "../engine/types.ts";
import { auditAuction } from "./auction-audit.ts";
import { chooseCall, generateProblem } from "./random.ts";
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
  it("expects six cards for a weak two, and support for a raise in competition", () => {
    const d = deal({ N: "87 ♠ AQT52 ♥ K63 ♦ 984 ♣", E: "AK543 ♠ 9 ♥ AJ8 ♦ KT62 ♣", S: "QT9 ♠ 86 ♥ QT742 ♦ A53 ♣", W: "J62 ♠ KJ743 ♥ 95 ♦ QJ7 ♣" });
    const of = (dealer: Seat, auction: string): string[] => auditAuction({ deal: d, dealer, auction: calls(auction) });
    expect(of("N", "2H P P P")).toContain("preempt of the wrong length");
    expect(of("N", "1H 1S 2H P P P")).toContain("competitive raise without support");
  });
});

/** The call that the generator makes with a hand after an auction; the opponents' system bids for the side to act. */
const next = (auction: string, hand: string): string => {
  const systems = { N: OPPONENT_SYSTEM, E: PARTNERSHIP_SYSTEM, S: OPPONENT_SYSTEM, W: PARTNERSHIP_SYSTEM };
  const made = calls(auction);
  return chooseCall(systems, parseSymbolHand(hand), made, made.length % 2 ? "E" : "N", "none").call;
};

describe("natural continuations", () => {
  it("does not raise freely on two small cards", () => {
    expect(next("1H 1N", "JT984 ♠ 76 ♥ 87432 ♦ 7 ♣")).toBe("P");
  });
  it("plays a six-card major opposite a balanced hand", () => {
    expect(next("2N P 3H P 3S P", "KJ8742 ♠ 73 ♥ K52 ♦ 84 ♣")).toBe("4S");
    expect(next("2N P 3H P 3S P", "KJT8742 ♠ 73 ♥ K5 ♦ 8 ♣")).toBe("4S");
    expect(next("1N P 2H P 2S P", "KJ8742 ♠ 73 ♥ AK5 ♦ 84 ♣")).toBe("4S");
  });
  it("goes back to three of a five-card major after an invitation in notrump", () => {
    expect(next("1N P 2H P 2S P 2N P", "K92 ♠ A93 ♥ AJ4 ♦ K862 ♣")).toBe("3S");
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
