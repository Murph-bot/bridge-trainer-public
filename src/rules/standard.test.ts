import { describe, expect, it } from "vitest";
import type { PoolResult } from "../dd/pool.ts";
import { makeRng } from "../engine/dealer.ts";
import { calls, parseSymbolHand } from "../engine/test-data.ts";
import type { Card, Seat } from "../engine/types.ts";
import { defaultRulebook, prepare, rateFor } from "../lead/analyse.ts";
import type { LeadProblem } from "../lead/analyse.ts";
import { generateProblem } from "../ui/random.ts";
import { OPPONENT_SYSTEM, PARTNERSHIP_SYSTEM, profilesFor } from "../ui/systems.ts";

const book = defaultRulebook();
const settings = { deals: 20, seed: 1, dealTimeoutMs: 1000, disciplined: false };

/** Rates every lead when `wins` says how often each card beats the contract, on 20 deals. */
function rate(p: Omit<LeadProblem, "userCard">, wins: (c: Card, deal: number) => boolean, userCard?: Card) {
  const problem: LeadProblem = { ...p, userCard: userCard ?? p.hand[0]! };
  const prep = prepare(problem, settings, book);
  const need = 8 - prep.contract.level;
  const dd = Array.from({ length: 20 }, (_, i) => Object.fromEntries(p.hand.map((c) => [c, wins(c, i) ? need : need - 1])) as Record<Card, number>);
  const solved: PoolResult = { chunks: [], deals: dd.map(() => ({ N: [], E: [], S: [], W: [] })), dd, beats: [], tried: 20, stage: 0, relaxations: [], timedOut: false, cancelled: false };
  return { prep, rated: rateFor(problem, prep, solved, book) };
}
const problem = (hand: string, auction: string, dealer: Seat): Omit<LeadProblem, "userCard"> => ({
  hand: parseSymbolHand(hand),
  auction: calls(auction),
  dealer,
  vul: "none",
  scoring: "IMP",
  profiles: profilesFor("W", PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM),
});

/** Every lead that can come out on top: each card in turn is the only one that ever beats the contract. */
const possibleBest = (p: Omit<LeadProblem, "userCard">): string[] => [...new Set(p.hand.map((c) => rate(p, (x) => x === c).rated.bestCard))].sort();

describe("the suggested lead is one that students learn", () => {
  const cases: [string, string, string, Seat, string[]][] = [
    ["fourth best from the longest suit against 3NT", "K8 ♠ Q9642 ♥ 753 ♦ J84 ♣", "1N P 3N P P P", "S", ["4H"]],
    ["no unsupported ace, no king from Kx against a suit game", "A864 ♠ K3 ♥ 9542 ♦ Q85 ♣", "1H P 2H P 4H P P P", "S", ["5C", "5D"]],
    ["ace from ace-king", "AK74 ♠ 62 ♥ J853 ♦ Q94 ♣", "1H P 2H P 4H P P P", "S", ["3D", "4C", "AS"]],
    ["the other major that the Stayman bidder showed is not unbid", "J653 ♠ J974 ♥ QT2 ♦ Q2 ♣", "1N P 2C P 2H P 3N P P P", "S", ["2D"]],
    ["the ace, never a small card under it, in partner's suit", "A843 ♠ 63 ♥ T7532 ♦ 85 ♣", "1S 2H P 4H P P P", "E", ["7D", "8C", "AS"]],
    ["the major that their negative double showed is not unbid", "KJ864 ♠ Q93 ♥ K72 ♦ 94 ♣", "1D 1S X P 2C P P P", "S", ["6S", "9C", "2D"]],
    ["the king of our own suit after they cue bid it", "J54 ♠ A96 ♥ QT ♦ KQ874 ♣", "P 1C 2C P 2H P P P", "S", ["4S", "KC"]],
    ["a quiet lead against 6NT", "K85 ♠ QT4 ♥ 98632 ♦ 74 ♣", "2N P 6N P P P", "S", ["7C", "8D"]],
    ["the unbid suit against 3NT", "AT87 ♠ Q93 ♥ A64 ♦ 863 ♣", "1S P 2C P 2D P 3N P P P", "N", ["3H", "6C"]],
  ];
  it("the suit that partner asked for by doubling Stayman or a transfer comes first", () => {
    const rated = (auction: string) => rate(problem("K85 ♠ T642 ♥ 753 ♦ J84 ♣", auction, "S"), () => false).rated;
    expect(rated("1N P 2C X 2D P 3N P P P").bestCard[1]).toBe("C");
    expect(rated("1N P 2D X 2H P 2N P 3N P P P").bestCard[1]).toBe("D");
    expect(rated("1N P 2C P 2D P 3N P P P").bestCard[1]).toBe("H");
  });
  it.each(cases)("%s", (_name, hand, auction, dealer, allowed) => {
    expect(possibleBest(problem(hand, auction, dealer)).filter((c) => !allowed.includes(c))).toEqual([]);
  });

  const allowed: [string, string, string, Seat, string[]][] = [
    ["a small trump, when every side suit is headed by a king", "K83 ♠ 764 ♥ K95 ♦ K742 ♣", "1H P 2H P 4H P P P", "S", ["6H", "3S", "5D", "2C"]],
    ["the ace from ace-king in dummy's suit", "754 ♠ 62 ♥ AK8 ♦ J9742 ♣", "1D P 1H P 2H P 4H P P P", "N", ["AD"]],
    ["a singleton in their suit", "J754 ♠ 632 ♥ 8 ♦ J9742 ♣", "1D P 1H P 2H P 4H P P P", "N", ["8D"]],
    ["the top of a solid suit that they bid, against 3NT", "AKQJ ♠ 62 ♥ J8543 ♦ 74 ♣", "1S P 2C P 2N P 3N P P P", "S", ["AS"]],
  ];
  it.each(allowed)("allows %s", (_name, hand, auction, dealer, cards) => {
    expect(possibleBest(problem(hand, auction, dealer))).toEqual(expect.arrayContaining(cards));
  });
  it("does not lead a trump when a side suit is safe", () => {
    expect(possibleBest(problem("K83 ♠ 764 ♥ J9742 ♦ K5 ♣", "1H P 2H P 4H P P P", "S")).filter((c) => c[1] === "H")).toEqual([]);
  });

  const p = problem("A864 ♠ K3 ♥ 9542 ♦ Q85 ♣", "1H P 2H P 4H P P P", "S");
  it("an unusual lead that wins with all cards open is named, rated at most 60%, and not suggested", () => {
    const { rated } = rate(p, (c) => c === "AS", "AS");
    expect(rated.bestCard).not.toBe("AS");
    expect(rated.options.filter((o) => o.unusual).flatMap((o) => o.cards)).toContain("AS");
    expect(rated.ratingPct).toBe(60);
    expect(rated.decision!.userStatus).toBe("unusual");
  });
  it("names an unusual lead that does better with open cards only when the gap is more than noise", () => {
    const openCards = (extra: number) => rate(p, (c, deal) => deal < (c === "AS" ? 8 + extra : 8)).rated.decision!.openCards;
    expect(openCards(10)).toBe("AS");
    expect(openCards(0)).toBeNull();
    // One deal in twenty more is five points, but only one standard error.
    expect(openCards(1)).toBeNull();
  });
  it("double dummy still chooses between the normal leads", () => {
    expect(rate(p, (c) => c[1] === "D").rated.bestCard[1]).toBe("D");
    expect(rate(p, (c) => c[1] === "C").rated.bestCard[1]).toBe("C");
  });

  it("holds on 1,500 generated deals whatever double dummy says", () => {
    for (let seed = 1; seed <= 1500; seed++) {
      const g = generateProblem(seed, PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM, seed % 10 === 0)!;
      const rnd = makeRng(seed);
      const chance = new Map(g.hand.map((c) => [c, rnd.next()]));
      const { rated } = rate({ hand: g.hand, auction: g.auction, dealer: g.dealer, vul: g.vul, scoring: seed % 2 ? "IMP" : "MP", profiles: profilesFor("W", PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM) }, (c) => rnd.next() < chance.get(c)!);
      const label = `seed ${seed}: ${g.hand.join(" ")} after ${g.auction.join(" ")}, lead ${rated.bestCard}`;
      const best = rated.options.find((o) => o.cards.includes(rated.bestCard))!;
      expect(best.unusual, label).toBe(false);
      const trump = g.auction.filter((c) => /^\d/.test(c)).at(-1)![1]!;
      const suit = g.hand.filter((c) => c[1] === rated.bestCard[1]).map((c) => c[0]);
      if (trump !== "N" && rated.bestCard[1] !== trump && suit.includes("A") && suit.length > 1) expect("AK", label).toContain(rated.bestCard[0]);
    }
  }, 60_000);
});
