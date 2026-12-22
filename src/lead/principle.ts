import type { Card, Rank, Suit } from "../engine/types.ts";
import { RANKS, SUITS } from "../engine/types.ts";
import type { Analysis } from "./analyse.ts";
import type { ExplainRule, MsgRef } from "./explain.ts";

export const PRINCIPLE_KEYS = [
  "principle.avoidSingletonK",
  "principle.avoidUnsupportedA",
  "principle.avoidAQxxQueen",
  "principle.avoidKingWithoutQ",
  "principle.avoidAQJThird",
  "principle.avoidShortTrump",
  "principle.avoidDeclarersSuit",
  "principle.partnerSuit",
  "principle.trumpLead",
  "principle.sequence",
  "principle.singleton",
  "principle.doubleton",
  "principle.ntLongSuit",
  "principle.unbidSuit",
  "principle.slamPassive",
  "principle.slamActive",
  "principle.passive",
  "principle.honourSuit",
] as const;

export type PrincipleResult =
  | { kind: "rule"; rule: ExplainRule }
  | { kind: "principle"; msg: MsgRef };

const RANK_INDEX = new Map<Rank, number>(RANKS.map((r, i) => [r, i]));

function ranksInSuit(hand: readonly Card[], suit: Suit): Rank[] {
  return hand
    .filter((c) => c[1] === suit)
    .map((c) => c[0] as Rank)
    .sort((a, b) => (RANK_INDEX.get(a) ?? 99) - (RANK_INDEX.get(b) ?? 99));
}

function hasTouchingHonours(ranks: readonly Rank[]): boolean {
  const set = new Set(ranks);
  const pairs: [Rank, Rank][] = [
    ["A", "K"],
    ["K", "Q"],
    ["Q", "J"],
    ["J", "T"],
    ["T", "9"],
  ];
  return pairs.some(([a, b]) => set.has(a) && set.has(b));
}

function isTopOrInSequence(ranks: readonly Rank[], cardRank: Rank): boolean {
  const set = new Set(ranks);
  const pairs: [Rank, Rank][] = [
    ["A", "K"],
    ["K", "Q"],
    ["Q", "J"],
    ["J", "T"],
    ["T", "9"],
  ];
  return pairs.some(([a, b]) => set.has(a) && set.has(b) && (cardRank === a || cardRank === b));
}

function hasMajorHonour(ranks: readonly Rank[]): boolean {
  return ranks.some((r) => r === "A" || r === "K" || r === "Q");
}

function hasAnyHonour(ranks: readonly Rank[]): boolean {
  return ranks.some((r) => r === "A" || r === "K" || r === "Q" || r === "J");
}

/**
 * Always produces a concrete bridge principle takeaway for the problem,
 * preferring any violated STD-* standard rule first, then any matched book rule,
 * then a classic trap when the user missed the best lead, and otherwise why the best lead works.
 */
export function derivePrinciple(a: Analysis, userCard: Card, isBest: boolean): PrincipleResult {
  const rules = a.explanation.rules;
  const bestCard = a.rate.bestCard;
  const bestSuit = bestCard[1] as Suit;

  // Priority 1: a violated standard rule takes precedence so anti-standard habits are always called out.
  const stdAgainst = rules.find((r) => r.relation === "against" && r.ruleId.startsWith("STD-"));
  if (stdAgainst) return { kind: "rule", rule: stdAgainst };

  // Priority 2: a matched book rule that directly applies to the user's lead or the best lead.
  const directRule =
    rules.find((r) => r.relation === "supports" || r.relation === "against") ??
    rules.find((r) => r.cards.includes(bestCard)) ??
    rules.find((r) => r.cards.some((c) => c[1] === bestSuit));
  if (directRule) return { kind: "rule", rule: directRule };

  const { ctx } = a;
  const userSuit = userCard[1] as Suit;
  const userRanks = ranksInSuit(ctx.hand, userSuit);
  const bestRanks = ranksInSuit(ctx.hand, bestSuit);
  const maxSuitLen = Math.max(...SUITS.map((s) => ranksInSuit(ctx.hand, s).length));
  const isSlam = ctx.levelClass === "small_slam" || ctx.levelClass === "grand_slam";

  // Priority 3: classic trap when the user did not choose the best lead.
  if (!isBest) {
    if (userCard[0] === "Q" && userRanks[0] === "A" && userRanks[1] === "Q" && !userRanks.includes("J") && userRanks.length >= 3) {
      return { kind: "principle", msg: { key: "principle.avoidAQxxQueen", params: { card: userCard } } };
    }
    if (ctx.contractType === "suit" && userRanks.length === 1 && userCard[0] === "K" && !ctx.roles.partner.includes(userSuit)) {
      return { kind: "principle", msg: { key: "principle.avoidSingletonK", params: { card: userCard } } };
    }
    if (userCard[0] === "K" && userRanks[0] === "K" && !userRanks.includes("Q") && !ctx.roles.partner.includes(userSuit)) {
      return { kind: "principle", msg: { key: "principle.avoidKingWithoutQ", params: { card: userCard } } };
    }
    if (userRanks.slice(0, 3).join("") === "AQJ" && userRanks.length === 3 && !ctx.roles.partner.includes(userSuit)) {
      return { kind: "principle", msg: { key: "principle.avoidAQJThird", params: { card: userCard } } };
    }
    if (
      ctx.contractType === "suit" &&
      userCard[0] === "A" &&
      !userRanks.includes("K") &&
      userRanks.length >= 2 &&
      !ctx.roles.partner.includes(userSuit)
    ) {
      return { kind: "principle", msg: { key: "principle.avoidUnsupportedA", params: { card: userCard } } };
    }
    if (ctx.contractType === "suit" && userSuit === ctx.trump && userRanks.length <= 2) {
      return { kind: "principle", msg: { key: "principle.avoidShortTrump", params: { card: userCard } } };
    }
    if (ctx.roles.declarer.includes(userSuit) && bestSuit !== userSuit) {
      return { kind: "principle", msg: { key: "principle.avoidDeclarersSuit", params: { card: userCard, best: bestCard } } };
    }
  }

  // Priority 3: why the best lead works.
  if (ctx.roles.partner.includes(bestSuit)) {
    return { kind: "principle", msg: { key: "principle.partnerSuit", params: { card: bestCard } } };
  }
  if (ctx.contractType === "suit" && bestSuit === ctx.trump) {
    return { kind: "principle", msg: { key: "principle.trumpLead", params: { card: bestCard } } };
  }
  if (hasTouchingHonours(bestRanks) && isTopOrInSequence(bestRanks, bestCard[0] as Rank)) {
    return { kind: "principle", msg: { key: "principle.sequence", params: { card: bestCard } } };
  }
  if (ctx.contractType === "suit" && bestSuit !== ctx.trump && bestRanks.length === 1 && bestCard[0] !== "K") {
    return { kind: "principle", msg: { key: "principle.singleton", params: { card: bestCard } } };
  }
  if (ctx.contractType === "suit" && bestSuit !== ctx.trump && bestRanks.length === 2 && !hasMajorHonour(bestRanks)) {
    return { kind: "principle", msg: { key: "principle.doubleton", params: { card: bestCard } } };
  }
  if (ctx.contractType === "NT" && bestRanks.length >= 4 && bestRanks.length === maxSuitLen) {
    return { kind: "principle", msg: { key: "principle.ntLongSuit", params: { card: bestCard } } };
  }
  if (ctx.roles.unbid.includes(bestSuit)) {
    return { kind: "principle", msg: { key: "principle.unbidSuit", params: { card: bestCard } } };
  }
  if (isSlam && !hasMajorHonour(bestRanks)) {
    return { kind: "principle", msg: { key: "principle.slamPassive", params: { card: bestCard } } };
  }
  if (isSlam) {
    return { kind: "principle", msg: { key: "principle.slamActive", params: { card: bestCard } } };
  }
  if (!hasAnyHonour(bestRanks)) {
    return { kind: "principle", msg: { key: "principle.passive", params: { card: bestCard } } };
  }
  return { kind: "principle", msg: { key: "principle.honourSuit", params: { card: bestCard } } };
}
