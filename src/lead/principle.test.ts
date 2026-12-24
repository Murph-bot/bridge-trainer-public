import { describe, expect, it } from "vitest";
import type { Card, Suit } from "../engine/types.ts";
import type { Analysis } from "./analyse.ts";
import { buildExplanation } from "./explain.ts";
import type { ExplainRule } from "./explain.ts";
import { derivePrinciple, PRINCIPLE_KEYS } from "./principle.ts";

function makeAnalysis(opts: {
  hand: Card[];
  bestCard: Card;
  contractType?: "NT" | "suit";
  trump?: Suit | null;
  levelClass?: "partscore" | "game" | "small_slam" | "grand_slam";
  partner?: Suit[];
  declarer?: Suit[];
  unbid?: Suit[];
  rules?: ExplainRule[];
}): Analysis {
  return {
    contract: { level: opts.levelClass === "small_slam" ? 6 : 4, strain: opts.contractType === "NT" ? "N" : (opts.trump ?? "S"), declarer: "N", doubled: "" },
    leader: "E",
    ctx: {
      contract: { level: 4, strain: opts.contractType === "NT" ? "N" : (opts.trump ?? "S"), declarer: "N", doubled: "" },
      contractType: opts.contractType ?? "suit",
      trump: opts.trump ?? "S",
      levelClass: opts.levelClass ?? "game",
      contractCode: opts.contractType === "NT" ? "3NT" : "4S",
      scoring: "IMP",
      vul: "none",
      leader: "E",
      hand: opts.hand,
      info: {} as never,
      handStrength: "normal",
      features: new Set(),
      roles: {
        partner: opts.partner ?? [],
        dummy: [],
        declarer: opts.declarer ?? [],
        declarerFirst: null,
        declarerSecond: null,
        own: [],
        opponents: opts.declarer ?? [],
        unbid: opts.unbid ?? [],
        splinter: null,
        transfer: null,
        shownAce: [],
        staymanMajor: null, staymanOther: null,
      },
      entriesOutside: { S: 0, H: 0, D: 0, C: 0 },
      fewEntries: { S: false, H: false, D: false, C: false },
    },
    rate: { bestCard: opts.bestCard } as never,
    explanation: { rules: opts.rules ?? [] } as never,
    sample: {} as never,
    unmatchedCalls: 0,
  };
}

const SAMPLE_HAND: Card[] = ["AS", "7S", "KH", "QD", "JD", "5D", "4D", "AC", "9C", "6C", "3C", "2C", "8H"];

describe("derivePrinciple", () => {
  it("prefers a matched book rule when available", () => {
    const rule: ExplainRule = {
      ruleId: "NT-072",
      relation: "supports",
      weight: 0.6,
      cards: ["QD"],
      text: "Top of sequence",
      book: "",
      page: 0,
      evidence: "author_advice",
    };
    const res = derivePrinciple(makeAnalysis({ hand: SAMPLE_HAND, bestCard: "QD", rules: [rule] }), "QD", true);
    expect(res).toEqual({ kind: "rule", rule });
  });

  it("flags classic traps when the user missed the best lead", () => {
    const kingSingHand: Card[] = ["AS", "7S", "KH", "QD", "JD", "5D", "4D", "AC", "9C", "6C", "3C", "2C", "4S"];
    const a1 = makeAnalysis({ hand: kingSingHand, bestCard: "QD", contractType: "suit", trump: "S" });
    expect(derivePrinciple(a1, "KH", false)).toEqual({ kind: "principle", msg: { key: "principle.avoidSingletonK", params: { card: "KH" } } });

    const a2 = makeAnalysis({ hand: SAMPLE_HAND, bestCard: "QD", contractType: "suit", trump: "S" });
    expect(derivePrinciple(a2, "AC", false)).toEqual({ kind: "principle", msg: { key: "principle.avoidUnsupportedA", params: { card: "AC" } } });

    const a3 = makeAnalysis({ hand: SAMPLE_HAND, bestCard: "QD", contractType: "suit", trump: "S" });
    expect(derivePrinciple(a3, "7S", false)).toEqual({ kind: "principle", msg: { key: "principle.avoidShortTrump", params: { card: "7S" } } });

    const a4 = makeAnalysis({ hand: SAMPLE_HAND, bestCard: "QD", contractType: "suit", trump: "S", declarer: ["H"] });
    expect(derivePrinciple(a4, "8H", false)).toEqual({ kind: "principle", msg: { key: "principle.avoidDeclarersSuit", params: { card: "8H", best: "QD" } } });
  });

  it("names the reason behind the best lead when no book rule matches", () => {
    const aPartner = makeAnalysis({ hand: SAMPLE_HAND, bestCard: "KH", contractType: "suit", trump: "S", partner: ["H"] });
    expect(derivePrinciple(aPartner, "KH", true)).toEqual({ kind: "principle", msg: { key: "principle.partnerSuit", params: { card: "KH" } } });

    const aSeq = makeAnalysis({ hand: SAMPLE_HAND, bestCard: "QD", contractType: "suit", trump: "S" });
    expect(derivePrinciple(aSeq, "QD", true)).toEqual({ kind: "principle", msg: { key: "principle.sequence", params: { card: "QD" } } });

    const aLongNt = makeAnalysis({ hand: SAMPLE_HAND, bestCard: "6C", contractType: "NT", trump: null });
    expect(derivePrinciple(aLongNt, "6C", true)).toEqual({ kind: "principle", msg: { key: "principle.ntLongSuit", params: { card: "6C" } } });

    const slamHand: Card[] = ["AS", "7S", "5H", "4H", "3H", "9D", "8D", "7D", "6D", "5C", "4C", "3C", "2C"];
    const aSlam = makeAnalysis({ hand: slamHand, bestCard: "5H", contractType: "suit", trump: "S", levelClass: "small_slam" });
    expect(derivePrinciple(aSlam, "5H", true)).toEqual({ kind: "principle", msg: { key: "principle.slamPassive", params: { card: "5H" } } });
  });

  it("flags new standard-lead traps and prioritizes STD-* against rules over supports", () => {
    const aqxxHand: Card[] = ["AS", "QS", "6S", "2S", "KH", "8H", "3H", "QD", "JD", "5D", "4C", "3C", "2C"];
    expect(derivePrinciple(makeAnalysis({ hand: aqxxHand, bestCard: "QD", contractType: "NT", trump: null }), "QS", false)).toEqual({
      kind: "principle",
      msg: { key: "principle.avoidAQxxQueen", params: { card: "QS" } },
    });
    expect(derivePrinciple(makeAnalysis({ hand: aqxxHand, bestCard: "QD", contractType: "NT", trump: null }), "KH", false)).toEqual({
      kind: "principle",
      msg: { key: "principle.avoidKingWithoutQ", params: { card: "KH" } },
    });
    const aqj3Hand: Card[] = ["AS", "QS", "JS", "8H", "7H", "3H", "2H", "QD", "JD", "5D", "4C", "3C", "2C"];
    expect(derivePrinciple(makeAnalysis({ hand: aqj3Hand, bestCard: "QD", contractType: "NT", trump: null }), "QS", false)).toEqual({
      kind: "principle",
      msg: { key: "principle.avoidAQJThird", params: { card: "QS" } },
    });

    const support = { ruleId: "STD-012", relation: "supports" as const, weight: 0.9, cards: ["QS" as Card], text: "Partner suit", book: "Standard Leads", page: 0, evidence: "author_advice" as const };
    const against = { ruleId: "STD-001", relation: "against" as const, weight: -1, cards: ["QS" as Card], text: "No Q from AQxx", book: "Standard Leads", page: 0, evidence: "author_advice" as const };
    expect(derivePrinciple(makeAnalysis({ hand: aqxxHand, bestCard: "QS", rules: [support, against] }), "QS", true)).toEqual({ kind: "rule", rule: against });
  });

  it("exports non-empty PRINCIPLE_KEYS", () => {
    expect(PRINCIPLE_KEYS.length).toBeGreaterThanOrEqual(10);
  });
});

describe("buildExplanation cleanup", () => {
  it("deduplicates ruleIds, tags non-user avoid hits as avoidOther, and uses verdict.mid for 50..79", () => {
    const baseRate = {
      n: 200,
      bestCard: "4H" as Card,
      top: [{ card: "4H" as Card, cards: ["4H" as Card], pDef: 0.13, eDef: 2.93, loss: 0, sR: 0.8 }],
      options: [
        { card: "4H" as Card, cards: ["4H" as Card], pDef: 0.13, eDef: 2.93, loss: 0, sR: 0.8 },
        { card: "KS" as Card, cards: ["KS" as Card], pDef: 0.045, eDef: 2.38, loss: 1.24, sR: 0 },
      ],
      pDefUser: 0.045,
      eDefUser: 2.38,
      pDefBest: 0.13,
      eDefBest: 2.93,
      lossUser: 1.24,
      ratingPct: 55,
      sDD: 0.55,
      sREffective: 0,
      equalBest: false,
      allHits: [
        { ruleId: "NT-011", kind: "recommend", weight: 0.6, cards: ["4H"], text: "4th best", book: "", page: 0, evidence: "author_advice", suitWide: false },
        { ruleId: "NT-011", kind: "recommend", weight: 0.6, cards: ["6H"], text: "4th best", book: "", page: 0, evidence: "author_advice", suitWide: false },
        { ruleId: "STD-010", kind: "avoid", weight: -1, cards: ["JD"], text: "No J without T", book: "Standard Leads", page: 0, evidence: "author_advice", suitWide: false },
        { ruleId: "STD-008", kind: "avoid", weight: -1, cards: ["KS"], text: "No K without Q", book: "Standard Leads", page: 0, evidence: "author_advice", suitWide: false },
      ],
      cardPenalty: { applied: false, agreedCard: null, agreed: null },
      biases: [],
      decision: { userStatus: "outside", ddBest: "4H", top: "4H", ruleIds: [], metric: "IMP", gap: 1.24, gapSe: 0.24, noiseK: 1.5 },
    } as never;
    const ctx = {
      hand: SAMPLE_HAND,
      contractType: "NT",
      scoring: "IMP",
    } as never;
    const exp = buildExplanation(
      baseRate,
      ctx,
      "KS",
      { n: 200, tried: 500, acceptanceRate: 0.4, relaxations: [], timedOut: false, seed: 1, unmatchedCalls: 0 },
      { dd: 1, rules: 0, context: "NT", metric: "imp" },
    );
    expect(exp.verdict.key).toBe("explain.verdict.mid");
    expect(exp.rules.filter((r) => r.ruleId === "NT-011").length).toBe(1);
    expect(exp.rules.find((r) => r.ruleId === "STD-008")?.relation).toBe("against");
    expect(exp.rules.find((r) => r.ruleId === "STD-010")?.relation).toBe("avoidOther");
  });
});
