import { rotateDeal, seatAfter, sameSide, transposeToWest } from "../engine/contract.ts";
import { naturalTurn } from "../engine/constraints.ts";
import { analyse as handInfo, featureHolds, satisfies } from "../engine/hand.ts";
import { makeRng } from "../engine/dealer.ts";
import type { Rng } from "../engine/dealer.ts";
import { readAsPasses } from "../engine/doubles.ts";
import { candidates, sideVulnerable } from "../engine/matcher.ts";
import { NATURAL } from "../engine/natural.ts";
import type { Call, Card, Deal, Rule, Seat, Strain, Suit, SystemFile, Vul } from "../engine/types.ts";
import { RANKS, SEATS, SUITS } from "../engine/types.ts";
import { auditAuction } from "./auction-audit.ts";
import { checkAuction, legalCalls } from "./auction.ts";
import { sortCards } from "./format.ts";

export interface RandomProblem {
  seed: number;
  deal: Deal;
  dealer: Seat;
  vul: Vul;
  auction: Call[];
  /** The leader's seat and hand (transposed so West leads; the user's side is the defence). */
  leader: Seat;
  hand: Card[];
  /** Rule id chosen for each call; null where no rule fitted and the call was made naturally. */
  rules: (string | null)[];
}

const MAX_CALLS = 48;
const MAX_ATTEMPTS = 1000;
/** Slams need far more deals, but all except about one in a hundred are dropped before anybody bids. */
const MAX_SLAM_ATTEMPTS = 60000;

function shuffledDeal(rng: Rng): Deal {
  const deck: Card[] = SUITS.flatMap((s) => RANKS.map((r) => (r + s) as Card));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return Object.fromEntries(SEATS.map((s, i) => [s, sortCards(deck.slice(i * 13, i * 13 + 13))])) as Deal;
}

/** Opening bid of last resort: the longest suit (a major from five), 1N for 15-17 balanced, else pass. */
function naturalOpening(hand: Card[], legal: ReadonlySet<Call>): Call {
  const info = handInfo(hand);
  const len = (s: Suit): number => info.len[s];
  const longest = [...SUITS].sort((a, b) => len(b) - len(a) || SUITS.indexOf(a) - SUITS.indexOf(b))[0]!;
  const balanced = SUITS.every((s) => len(s) >= 2) && SUITS.filter((s) => len(s) === 2).length <= 1 && len(longest) <= 5;
  if (info.hcp >= 15 && info.hcp <= 17 && balanced && legal.has("1N")) return "1N";
  if (info.hcp < 12 && !(info.hcp >= 10 && len(longest) >= 6)) return "P";
  const major = (["S", "H"] as Suit[]).find((s) => len(s) >= 5);
  const suit = major ?? (len("D") > len("C") ? "D" : "C");
  const call = `1${suit}` as Call;
  return legal.has(call) ? call : "P";
}

/**
 * The call a player makes: the highest-priority rule that matches the auction so far, is legal and whose `shows` the
 * hand satisfies (exactly, no hcp slack). System rules come first, then the natural continuations of natural.ts for
 * calls the system leaves undefined. With neither: a natural opening if nobody has bid, otherwise pass.
 */
export function chooseCall(systems: Record<Seat, SystemFile>, hand: Card[], auction: readonly Call[], dealer: Seat, vul: Vul): { call: Call; rule: Rule | null } {
  const i = auction.length;
  const seat = seatAfter(dealer, i);
  const passed = auction.some((c, j) => j < i && (i - j) % 4 === 0 && c === "P");
  const legal = new Set(legalCalls(auction));
  const info = handInfo(hand);
  const pick = (rules: Iterable<Rule>): Rule | null => {
    let best: Rule | null = null;
    for (const r of rules) {
      if (r.neverGenerated || !legal.has(r.call) || !satisfies(r.shows, info)) continue;
      if (!best || r.priority > best.priority) best = r;
    }
    return best;
  };
  const covered = candidates(systems[seat], { prefix: readAsPasses(auction), seatNo: (i % 4) + 1, passed, vul: sideVulnerable(vul, seat) });
  const opening = auction.every((c) => c === "P");
  const best = pick(covered.values()) ?? (opening ? null : pick(naturalTurn({ auction, dealer, profiles: systems, vul }).filter((r) => !covered.has(r.call))));
  if (best) return { call: best.call, rule: best };
  return { call: opening ? naturalOpening(hand, legal) : "P", rule: null };
}

/** Every seat bids in turn from its own hand until the auction is complete; the call cap ends a runaway competition with passes. */
export function runAuction(deal: Deal, dealer: Seat, vul: Vul, systems: Record<Seat, SystemFile>): { auction: Call[]; rules: (string | null)[] } {
  const auction: Call[] = [];
  const rules: (string | null)[] = [];
  while (legalCalls(auction).length > 0) {
    const seat = seatAfter(dealer, auction.length);
    const { call, rule } = auction.length >= MAX_CALLS ? { call: "P" as Call, rule: null } : chooseCall(systems, deal[seat], auction, dealer, vul);
    auction.push(call);
    rules.push(rule?.id ?? null);
  }
  return { auction, rules };
}

const ruleIndexCache = new WeakMap<SystemFile, Map<string, Rule>>();

function ruleMap(sys: SystemFile): Map<string, Rule> {
  let map = ruleIndexCache.get(sys);
  if (!map) {
    map = new Map(sys.rules.map((r) => [r.id, r]));
    ruleIndexCache.set(sys, map);
  }
  return map;
}

const isGameContract = (level: number, strain: Strain): boolean =>
  strain === "N" ? level >= 3 : strain === "H" || strain === "S" ? level >= 4 : level >= 5;

/**
 * Returns a short tag when a generated auction is unnatural because the bidding
 * rulebook stopped early (forcing call passed out, unbounded pass with values at
 * a rule gap, stopped below game in GF, or low doubled contract from a non-NF X),
 * or null when the auction looks like real bridge.
 */
export function auctionFlaw(
  deal: Deal,
  dealer: Seat,
  vul: Vul,
  systems: Record<Seat, SystemFile>,
  auction: readonly Call[],
  rules: readonly (string | null)[],
): string | null {
  const { contract } = checkAuction(auction, dealer);
  if (!contract) return "no-contract";
  const inGame = isGameContract(contract.level, contract.strain);
  const declSide = SEATS.indexOf(contract.declarer) % 2;
  const gfSide: [boolean, boolean] = [false, false];
  let declSideUnboundedPass = false;

  for (let i = 0; i < auction.length; i++) {
    const call = auction[i]!;
    const seat = seatAfter(dealer, i);
    const side = SEATS.indexOf(seat) % 2;
    const rid = rules[i];
    const r = rid ? ruleMap(systems[seat]).get(rid) : undefined;
    if (r?.forcing === "GF") gfSide[side] = true;

    if (call === "P" && i >= 2) {
      const pSeat = seatAfter(dealer, i - 2);
      const pRid = rules[i - 2];
      if (pRid?.startsWith(`${NATURAL}GF.`)) return "passed-forcing";
      const pRule = pRid ? ruleMap(systems[pSeat]).get(pRid) : undefined;
      if (pRule && (pRule.forcing === "GF" || (pRule.forcing === "F1" && auction[i - 1] === "P"))) {
        return "passed-forcing";
      }
    }

    const unboundedPass = call === "P" && !rid?.startsWith(NATURAL) && (!r || (!r.shows.hcp && r.forcing !== "F1" && r.forcing !== "GF"));
    if (!unboundedPass) continue;

    const info = handInfo(deal[seat]);
    const prefix = auction.slice(0, i);
    const passed = prefix.some((c, j) => (i - j) % 4 === 0 && c === "P");
    const cands = candidates(systems[seat], { prefix, seatNo: (i % 4) + 1, passed, vul: sideVulnerable(vul, seat) });
    const partnerBid = prefix.some((c, j) => (i - j) % 4 === 2 && c !== "P");
    const selfBid = prefix.some((c, j) => (i - j) % 4 === 0 && c !== "P");
    const oppBid = prefix.some((c, j) => (i - j) % 2 === 1 && c !== "P");
    const lastBid = [...prefix].reverse().find((c) => c !== "P" && c !== "X" && c !== "XX");
    const level = lastBid ? Number(lastBid[0]) : 0;
    const maxLen = Math.max(...SUITS.map((s) => info.len[s]));

    if (side === declSide && (partnerBid || selfBid)) declSideUnboundedPass = true;

    if (partnerBid && !selfBid) {
      if (cands.size === 0) {
        if (info.hcp >= 7 || (info.hcp >= 6 && maxLen >= 5)) return "uncov-resp";
      } else {
        if (!oppBid && level === 1 && info.hcp >= 6) return "miss-resp";
        if (oppBid && level <= 2 && info.hcp >= 9) return "miss-comp-resp";
        if (oppBid && level === 3 && info.hcp >= 11) return "miss-comp-resp";
        if (!oppBid && level === 2 && info.hcp >= 15) return "miss-w2-resp";
      }
    }

    if (!partnerBid && !selfBid && oppBid) {
      if (cands.size === 0) {
        const suit = SUITS.find((s) => info.len[s] >= 5 && !prefix.some((c) => c[1] === s));
        const wouldBid = suit !== undefined && level <= 2 && (info.len[suit] >= 6 ? info.hcp >= 9 : info.hcp >= 11 && featureHolds(`goodSuit:${suit}`, info));
        if (info.hcp >= 15 || wouldBid) return "uncov-ov";
      } else {
        if (level === 1 && lastBid !== "1N" && info.hcp >= 15) return "miss-ov";
      }
    }

    if (selfBid) {
      if (cands.size === 0) {
        if ((partnerBid && level <= 3 && info.hcp >= 10) || (!partnerBid && level <= 2 && info.hcp >= 15) || (level <= 3 && info.hcp >= 16) || info.hcp >= 18) {
          return "uncov-rebid";
        }
      } else if (level <= 2 && info.hcp >= 16) {
        return "miss-rebid";
      }
    }
  }

  if (gfSide[declSide] && !inGame) return "stopped-below-GF";

  if (contract.doubled && contract.level <= 3) {
    const lastX = auction.lastIndexOf("X");
    const xSeat = seatAfter(dealer, lastX);
    const xRule = lastX >= 0 && rules[lastX] ? ruleMap(systems[xSeat]).get(rules[lastX]!) : undefined;
    if (!xRule || xRule.forcing !== "NF") return "low-doubled";
  }

  if (!inGame && declSideUnboundedPass) {
    const declSideHcp = handInfo(deal[contract.declarer]).hcp + handInfo(deal[seatAfter(contract.declarer, 2)]).hcp;
    if (declSideHcp >= 25) return "missed-game";
  }

  return null;
}

/** One partnership holds the points for a slam. */
function strongSide(deal: Deal): boolean {
  const ns = handInfo(deal.N).hcp + handInfo(deal.S).hcp;
  return ns >= 31 || ns <= 9;
}

/** A side that has bid passes only for a reason: a rule, or a game already reached. */
export function unexplainedPass(auction: readonly Call[], rules: readonly (string | null)[]): boolean {
  return auction.some((call, i) => call === "P" && rules[i] === null && auction.slice(0, i).some((c, j) => (i - j) % 2 === 0 && c !== "P"));
}

/**
 * Seeded random problem: deal, dealer and vulnerability from the seed, each seat bids by its system (the user's side by
 * `own`, the other by `opps`). Deals whose auction is passed out, is declared by the user's side, or hits a rulebook
 * gap or that a teacher would mark as a mistake (auction-audit.ts) are discarded, and the table is transposed so West always leads (South declares). `slam` keeps only slam contracts. Same seed, same problem.
 */
export function generateProblem(seed: number, own: SystemFile, opps: SystemFile, slam = false): RandomProblem | null {
  const rng = makeRng(seed);
  for (let attempt = 0; attempt < (slam ? MAX_SLAM_ATTEMPTS : MAX_ATTEMPTS); attempt++) {
    const deal = shuffledDeal(rng);
    if (slam && !strongSide(deal)) continue;
    const dealer = SEATS[rng.int(4)]!;
    const vul = (["none", "NS", "EW", "both"] as Vul[])[rng.int(4)]!;
    const mine: Seat = rng.int(2) === 0 ? "N" : "E";
    const systems = Object.fromEntries(SEATS.map((s) => [s, sameSide(s, mine) ? own : opps])) as Record<Seat, SystemFile>;
    const { auction, rules } = runAuction(deal, dealer, vul, systems);
    const { contract, leader } = checkAuction(auction, dealer);
    if (!contract || !leader || sameSide(contract.declarer, mine)) continue;
    if (slam && contract.level < 6) continue;
    if (unexplainedPass(auction, rules)) continue;
    if (auctionFlaw(deal, dealer, vul, systems, auction, rules) !== null || auditAuction({ deal, dealer, auction }).length > 0) continue;
    const t = transposeToWest(dealer, vul, leader);
    const tDeal = rotateDeal(deal, t.shift);
    return { seed, deal: tDeal, dealer: t.dealer, vul: t.vul, auction, leader: t.leader, hand: tDeal.W, rules };
  }
  return null;
}
