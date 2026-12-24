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
  it("bids game on 18 points opposite a single raise, also when the opponents bid", () => {
    expect(next("1S 2D 2S P", "AKQ84 ♠ K3 ♥ 86 ♦ AQ75 ♣")).toBe("4S");
    expect(next("1S 2D 2S P", "AKQ84 ♠ K3 ♥ 86 ♦ KQ75 ♣")).toBe("3S");
  });
  it("goes back to three of a five-card major after an invitation in notrump", () => {
    expect(next("1N P 2H P 2S P 2N P", "K92 ♠ A93 ♥ AJ4 ♦ K862 ♣")).toBe("3S");
  });
});

describe("doubles", () => {
  const h = (n: string, e: string, s: string, w: string): Deal => deal({ N: n, E: e, S: s, W: w });
  it("doubles for takeout with the shape for it, and overcalls a long suit instead", () => {
    expect(next("1H", "KQ74 ♠ 6 ♥ AJ83 ♦ K952 ♣")).toBe("X");
    expect(next("1D", "KQT74 ♠ K86 ♥ 3 ♦ A952 ♣")).toBe("1S");
    expect(next("1H", "K83 ♠ - ♥ AKQT542 ♦ J93 ♣")).toBe("2D");
  });
  it("answers a takeout double by strength, with the longer major", () => {
    expect(next("1D X P", "T642 ♠ J53 ♥ 8762 ♦ 84 ♣")).toBe("1S");
    expect(next("1D X P", "KJ64 ♠ Q3 ♥ 8762 ♦ KJ4 ♣")).toBe("2S");
    expect(next("1D X P", "AQ642 ♠ K3 ♥ 876 ♦ KJ4 ♣")).toBe("4S");
    expect(next("1C X P", "Q642 ♠ KJ753 ♥ 87 ♦ 84 ♣")).toBe("1H");
    expect(next("2S X P", "76 ♠ KQ53 ♥ A862 ♦ 984 ♣")).toBe("4H");
    expect(next("2S X P", "76 ♠ Q853 ♥ J862 ♦ 984 ♣")).toBe("3H");
  });
  it("makes a negative double with the other major, and opener answers it", () => {
    expect(next("1C 1S", "T6 ♠ KJ83 ♥ A742 ♦ 953 ♣")).toBe("X");
    expect(next("1C 1H", "KQ864 ♠ 83 ♥ A74 ♦ 953 ♣")).toBe("1S");
    expect(next("1C 1S X P", "T6 ♠ AQ83 ♥ K4 ♦ KJ953 ♣")).toBe("2H");
    expect(next("1C 1S X P", "AT6 ♠ Q83 ♥ K43 ♦ KQ95 ♣")).toBe("1N");
    expect(next("1D 1S X 2S", "AQ4 ♠ J83 ♥ AQT32 ♦ 73 ♣")).toBe("P");
    expect(next("1D 1S X 2S P P", "4 ♠ KQJT972 ♥ 974 ♦ 42 ♣")).toBe("3H");
  });
  it("bids on with a very long suit, or with a fit and a shortage, instead of passing", () => {
    expect(next("1C 1S X 2H", "82 ♠ - ♥ A2 ♦ AKQJT8762 ♣")).toBe("3C");
    expect(next("1D 1S X 3S", "- ♠ T853 ♥ AKQ86 ♦ QJ73 ♣")).toBe("4H");
    expect(next("1D 1H X 3H", "AK94 ♠ - ♥ KJT93 ♦ Q765 ♣")).toBe("3S");
    expect(next("1D 1H X 2H", "AK94 ♠ 3 ♥ KJT93 ♦ 765 ♣")).toBe("2S");
    expect(next("1D 1S X 3S", "A82 ♠ 8542 ♥ AK86 ♦ Q7 ♣")).toBe("P");
    expect(next("1H 3D P P", "AQT6 ♠ AK98432 ♥ 6 ♦ 2 ♣")).toBe("3H");
  });
  it("does not reverse on a minimum", () => {
    expect(next("1C 1S X P", "KQ6 ♠ Q ♥ AQJ2 ♦ T8753 ♣")).not.toBe("2D");
    expect(next("1C 1S X P", "K6 ♠ Q3 ♥ AQJ2 ♦ KQ753 ♣")).toBe("2D");
  });
  it("raises partner's overcall over a negative double", () => {
    expect(next("1D 1S X", "AT984 ♠ 875 ♥ 5 ♦ QT32 ♣")).toBe("3S");
  });
  it("leaves a doubled 1NT in, and runs from it to the longest suit", () => {
    expect(next("1N X P", "842 ♠ J974 ♥ Q53 ♦ 865 ♣")).toBe("P");
    expect(next("1N X P", "98743 ♠ 8 ♥ QJT642 ♦ 3 ♣")).toBe("2D");
  });
  it("carries on after a double that asks for a lead", () => {
    expect(next("1N P 2C X", "KQ7 ♠ AQ53 ♥ AJ2 ♦ Q84 ♣")).toBe("2H");
  });
  it("names the mistakes of a double and of its answers", () => {
    const d = h("AQ962 ♠ K4 ♥ KJ73 ♦ 84 ♣", "K3 ♠ QJ8752 ♥ A4 ♦ KJ3 ♣", "J754 ♠ T96 ♥ QT5 ♦ A92 ♣", "T8 ♠ A3 ♥ 9862 ♦ QT765 ♣");
    const of = (dealer: Seat, auction: string): string[] => auditAuction({ deal: d, dealer, auction: calls(auction) });
    expect(of("N", "1S X P 2C P P P")).toContain("takeout double without the shape");
    expect(of("N", "1S X P 2H P P P")).toContain("short suit after partner's double");
    expect(of("N", "1S X P P P")).toContain("takeout double passed");
    expect(of("S", "1C 1D X P 1H P P P")).toContain("negative double without the major");
    const long = h("82 ♠ T8 ♥ A2 ♦ AKQJ876 ♣", "AKJ94 ♠ 765 ♥ K95 ♦ 32 ♣", "765 ♠ KQ94 ♥ QJT3 ♦ T9 ♣", "QT3 ♠ AJ32 ♥ 8764 ♦ 54 ♣");
    expect(auditAuction({ deal: long, dealer: "N", auction: calls("1C 1S X 2S P P P") })).toContain("seven-card suit bid only once");
    expect(auditAuction({ deal: long, dealer: "N", auction: calls("1C 1S 2H 2S P P P") })).toContain("seven-card suit bid only once");
    const short = h("- ♠ T853 ♥ AKQ86 ♦ QJ73 ♣", "AKJ94 ♠ A7 ♥ T95 ♦ T42 ♣", "765 ♠ KQ94 ♥ J32 ♦ K96 ♣", "QT832 ♠ J62 ♥ 74 ♦ A85 ♣");
    expect(auditAuction({ deal: short, dealer: "N", auction: calls("1D 1S X 3S P P P") })).toContain("fit and shortage passed");
  });
});

describe("generated problems", () => {
  it("shows no bidding mistake on 3,000 deals, and does not repeat a few auctions", () => {
    const seen = new Set<string>();
    let doubled = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const p = generateProblem(seed, PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM);
      expect(p, `seed ${seed}`).not.toBeNull();
      expect(auditAuction(p!), `seed ${seed}: ${p!.auction.join(" ")}`).toEqual([]);
      if (p!.auction.includes("X")) doubled++;
      seen.add(p!.auction.join(" ").replace(/^(P )+/, ""));
    }
    expect(seen.size).toBeGreaterThan(400);
    expect(seen).toContain("1N P 3N P P P");
    expect(doubled).toBeGreaterThan(150);
  }, 30_000);
});
