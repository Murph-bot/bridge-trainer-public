import { inferConstraints, matchCalls } from "../engine/constraints.ts";
import { sameSide, seatAfter, transposeToWest } from "../engine/contract.ts";
import { akProofApplies, deal as dealHands, makeRng } from "../engine/dealer.ts";
import type { Rng } from "../engine/dealer.ts";
import { analyse as handInfo } from "../engine/hand.ts";
import { RANKS, SEATS, SUITS } from "../engine/types.ts";
import type { Call, Card, SystemFile, Vul } from "../engine/types.ts";
import { checkAuction } from "./auction.ts";
import { sortCards } from "./format.ts";
import { generateProblem } from "./random.ts";
import type { RandomProblem } from "./random.ts";
import { profilesFor } from "./systems.ts";

export type Theme = "all" | "NT" | "suit" | "slam" | "overcall";
export const THEMES: readonly Theme[] = ["all", "NT", "suit", "slam", "overcall"];

const SLAM_AUCTIONS: readonly (readonly Call[])[] = [
  ["1S", "P", "3S", "P", "4C", "P", "4D", "P", "6S", "P", "P", "P"],
  ["1H", "P", "3H", "P", "4N", "P", "5H", "P", "6H", "P", "P", "P"],
  ["1S", "P", "3S", "P", "4N", "P", "5D", "P", "6S", "P", "P", "P"],
  ["1N", "P", "4N", "P", "6N", "P", "P", "P"],
  ["1H", "P", "6H", "P", "P", "P"],
  ["1S", "P", "2C", "P", "3S", "P", "4D", "P", "6S", "P", "P", "P"],
  ["1H", "P", "2D", "P", "3H", "P", "4C", "P", "6H", "P", "P", "P"],
  ["1S", "P", "2H", "P", "3S", "P", "4N", "P", "5S", "P", "6S", "P", "P", "P"],
  ["1D", "P", "2C", "P", "3D", "P", "4N", "P", "5H", "P", "6D", "P", "P", "P"],
  ["1N", "P", "2C", "P", "2S", "P", "4N", "P", "5H", "P", "6S", "P", "P", "P"],
];

const VULS: readonly Vul[] = ["none", "NS", "EW", "both"];

function shuffledHand(rng: Rng): Card[] {
  const deck: Card[] = SUITS.flatMap((s) => RANKS.map((r) => (r + s) as Card));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return sortCards(deck.slice(0, 13));
}

/** True when the leader's partner made at least one suit or NT call in the auction. */
export function partnerOvercalled(p: Pick<RandomProblem, "auction" | "dealer" | "leader">): boolean {
  return p.auction.some((call, i) => {
    const seat = seatAfter(p.dealer, i);
    return seat !== p.leader && sameSide(seat, p.leader) && call !== "P" && call !== "X" && call !== "XX";
  });
}

/** True when a generated problem belongs to the requested practice theme. */
export function matchesTheme(p: RandomProblem, theme: Theme): boolean {
  if (theme === "all") return true;
  if (theme === "overcall") return partnerOvercalled(p);
  const { contract } = checkAuction(p.auction, p.dealer);
  if (!contract) return false;
  if (theme === "slam") return contract.level >= 6;
  if (theme === "NT") return contract.strain === "N" && contract.level < 6;
  return contract.strain !== "N" && contract.level < 6;
}

/**
 * Deterministic slam problem generator backed by standard 2/1 slam templates.
 * Random bidding rarely reaches slam in the 2/1 rule set, so we pick a template
 * from the seed and verify a feasible defender hand with the dealer.
 */
export function generateSlamProblem(seed: number, own: SystemFile, opps: SystemFile): RandomProblem | null {
  const rng = makeRng(seed);
  const template = SLAM_AUCTIONS[rng.int(SLAM_AUCTIONS.length)]!;
  const auction = [...template];
  const rawDealer = SEATS[rng.int(4)]!;
  const rawVul = VULS[rng.int(4)]!;
  const rawCheck = checkAuction(auction, rawDealer);
  if (!rawCheck.contract || !rawCheck.leader || rawCheck.errors.length > 0) return null;
  const { dealer, vul } = transposeToWest(rawDealer, rawVul, rawCheck.leader);
  const { contract, leader, errors } = checkAuction(auction, dealer);
  if (!contract || !leader || errors.length > 0) return null;

  const profiles = profilesFor(leader, own, opps);
  const inferInput = { auction, dealer, leader, profiles, vul };
  const matched = matchCalls(inferInput);
  const constraints = inferConstraints(inferInput);
  const ak = akProofApplies(auction, contract, false, matched);

  for (let attempt = 0; attempt < 40; attempt++) {
    const hand = shuffledHand(rng);
    // Prefer weaker defender hands so declarer and dummy realistically hold slam values.
    if (attempt < 28 && handInfo(hand).hcp > 10) continue;
    const res = dealHands({
      known: { seat: leader, cards: hand },
      constraints,
      target: 1,
      max: 400,
      timeoutMs: 200,
      seed: (seed + attempt) >>> 0,
      akProof: ak ? { declarer: contract.declarer, trump: contract.strain } : undefined,
    });
    if (res.deals.length > 0 && res.stage <= 1) {
      return { seed, deal: res.deals[0]!, dealer, vul, auction, leader, hand, rules: auction.map(() => null) };
    }
  }
  return null;
}

/** Generates a deterministic problem matching the selected theme, scanning consecutive seeds. */
export function generateThemedProblem(theme: Theme, firstSeed: number, own: SystemFile, opps: SystemFile, tries = 120): RandomProblem | null {
  if (theme === "slam") {
    const limit = Math.min(tries, 20);
    for (let i = 0; i < limit; i++) {
      const p = generateSlamProblem(firstSeed + i, own, opps);
      if (p) return p;
    }
    return null;
  }
  for (let i = 0; i < tries; i++) {
    const p = generateProblem(firstSeed + i, own, opps);
    if (p && matchesTheme(p, theme)) return p;
  }
  return null;
}
