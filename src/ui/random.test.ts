import { describe, expect, it } from "vitest";
import { checkAuction } from "./auction.ts";
import { sameSide, seatAfter } from "../engine/contract.ts";
import { analyse, satisfies } from "../engine/hand.ts";
import { OPPS, SS } from "../engine/test-data.ts";
import { SEATS } from "../engine/types.ts";
import type { Call, Card, Deal, Seat } from "../engine/types.ts";
import { auctionFlaw, chooseCall, generateProblem, runAuction } from "./random.ts";
import { profilesFor } from "./systems.ts";

const ALL_SS = { N: SS, E: SS, S: SS, W: SS };

describe("random problem generator", () => {
  it("is deterministic: the same seed gives the same deal, vulnerability and auction", () => {
    const a = generateProblem(42, SS, OPPS)!;
    const b = generateProblem(42, SS, OPPS)!;
    expect(b).toEqual(a);
    expect(generateProblem(43, SS, OPPS)!.auction).not.toEqual(a.auction);
  });

  it("produces legal, finished, declared auctions that West defends, with a 13-card leader hand", () => {
    const dealers = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const p = generateProblem(seed, SS, OPPS)!;
      expect(p, `seed ${seed}`).not.toBeNull();
      const c = checkAuction(p.auction, p.dealer);
      expect(c.errors, `seed ${seed}: ${p.auction.join(" ")}`).toEqual([]);
      expect(p.leader).toBe("W");
      expect(c.leader).toBe("W");
      expect(c.contract!.declarer).toBe("S");
      expect(sameSide(c.contract!.declarer, p.leader)).toBe(false);
      expect(new Set(p.hand).size).toBe(13);
      expect(p.hand).toEqual(p.deal.W);
      expect(SEATS.flatMap((s) => p.deal[s])).toHaveLength(52);
      expect(new Set(SEATS.flatMap((s) => p.deal[s])).size).toBe(52);
      expect(p.rules).toHaveLength(p.auction.length);
      dealers.add(p.dealer);
    }
    expect(dealers.size).toBeGreaterThanOrEqual(3);
  });

  it("reproduces the exact auction and rules after transposing the table to West", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const p = generateProblem(seed, SS, OPPS)!;
      const replayed = runAuction(p.deal, p.dealer, p.vul, profilesFor("W", SS, OPPS));
      expect(replayed.auction, `seed ${seed}`).toEqual(p.auction);
      expect(replayed.rules, `seed ${seed}`).toEqual(p.rules);
    }
  });

  it("every call that came from a rule satisfies that rule's constraints for the bidder's hand", () => {
    const byId = new Map([...SS.rules, ...OPPS.rules].map((r) => [r.id, r]));
    let checked = 0;
    for (const seed of [7, 8, 9, 10]) {
      const p = generateProblem(seed, SS, OPPS)!;
      p.rules.forEach((id, i) => {
        const rule = id === null ? undefined : byId.get(id);
        if (!rule) return;
        expect(rule.call).toBe(p.auction[i]);
        expect(satisfies(rule.shows, analyse(p.deal[seatAfter(p.dealer, i)])), `${id} in seed ${seed}`).toBe(true);
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("picks the highest-priority matching rule, falling back to a natural opening or a pass", () => {
    const strong = ["AS", "KS", "QS", "JS", "2S", "AH", "KH", "3H", "2H", "AD", "5D", "4D", "3D"] as const;
    const first = chooseCall(ALL_SS, [...strong], [], "N", "none");
    expect(first.call).toMatch(/^[12][CDHSN]$/);
    expect(first.rule).not.toBeNull();
    const none = chooseCall(ALL_SS, ["2S", "3S", "4S", "2H", "3H", "4H", "2D", "3D", "4D", "2C", "3C", "4C", "5C"], [], "N", "none");
    expect(none).toEqual({ call: "P", rule: expect.anything() });
    const lone = chooseCall(ALL_SS, ["2S", "3S", "4S", "2H", "3H", "4H", "2D", "3D", "4D", "2C", "3C", "4C", "5C"], ["1N", "X", "XX", "P", "2C", "P", "P", "3C", "P", "P"] as Call[], "N", "none");
    expect(lone.call).toBe("P");
  });

  it("assigns the partnership system to the leader's side and the default 2/1 to the other", () => {
    const prof = profilesFor("E", SS, OPPS);
    expect([prof.E, prof.W, prof.N, prof.S]).toEqual([SS, SS, OPPS, OPPS]);
    expect(profilesFor("N", SS, OPPS).S).toBe(SS);
  });

  it("rejects rulebook-truncated passes and passed-out forcing calls while accepting natural auctions", () => {
    const makeDeal = (overrides: Partial<Record<Seat, readonly Card[]>> = {}): Deal => {
      const base: Record<Seat, Card[]> = {
        N: ["6S", "5S", "7H", "6H", "5D", "4D", "3D", "2D", "7C", "6C", "5C", "4C", "3C"],
        E: ["QS", "JS", "TS", "9S", "8S", "9H", "4H", "3H", "2H", "6D", "AC", "QC", "TC"],
        S: ["KS", "7S", "AH", "QH", "JH", "AD", "JD", "TD", "9D", "8D", "7D", "9C", "2C"],
        W: ["AS", "4S", "3S", "2S", "KH", "TH", "8H", "5H", "KD", "QD", "KC", "JC", "8C"],
      };
      for (const s of SEATS) if (overrides[s]) base[s] = [...overrides[s]!];
      return base;
    };
    const prof = profilesFor("W", SS, OPPS);

    const weakWest: Card[] = ["7S", "6S", "5S", "4S", "9H", "8H", "7H", "6H", "5D", "4D", "3D", "6C", "5C"];
    const weakEast: Card[] = ["8S", "3S", "2S", "4H", "3H", "2H", "8D", "7D", "6D", "2D", "4C", "3C", "2C"];

    // Reported screenshot: East opens 1C, South overcalls 2D, West passes with 16 HCP and 4-4 majors.
    expect(auctionFlaw(makeDeal(), "E", "NS", prof, ["1C", "2D", "P", "P", "P"], [null, null, null, null, null])).not.toBeNull();

    // Passed-out forcing negative double (cr.1C.1H.X is F1).
    expect(auctionFlaw(makeDeal({ W: weakWest, E: weakEast }), "N", "none", prof, ["1C", "1H", "X", "P", "P", "P"], ["open.1C", null, "cr.1C.1H.X", null, null, null])).toBe("passed-forcing");

    // Passed-out forcing 1-over-1 response (resp.1C.1S is F1).
    expect(auctionFlaw(makeDeal({ W: weakWest, E: weakEast }), "N", "none", prof, ["1C", "P", "1S", "P", "P", "P"], ["open.1C", null, "resp.1C.1S", null, null, null])).toBe("passed-forcing");

    // Clean natural auctions.
    expect(auctionFlaw(makeDeal({ W: weakWest, E: weakEast }), "S", "none", prof, ["1N", "P", "P", "P"], ["open.1N", null, null, null])).toBeNull();
    expect(auctionFlaw(makeDeal({ W: weakWest, E: weakEast }), "S", "none", prof, ["1S", "P", "2S", "P", "4S", "P", "P", "P"], ["open.1S", null, "resp.1S.2S", null, null, null, null, null])).toBeNull();
  });

  it("produces only natural auctions with no passed-out forcing calls across 100 seeds", () => {
    const byId = new Map([...SS.rules, ...OPPS.rules].map((r) => [r.id, r]));
    for (let seed = 1; seed <= 100; seed++) {
      const p = generateProblem(seed, SS, OPPS);
      expect(p, `seed ${seed}`).not.toBeNull();
      const prof = profilesFor("W", SS, OPPS);
      expect(auctionFlaw(p!.deal, p!.dealer, p!.vul, prof, p!.auction, p!.rules), `seed ${seed}: ${p!.auction.join(" ")}`).toBeNull();
      for (let i = 2; i < p!.auction.length; i++) {
        if (p!.auction[i] !== "P") continue;
        const pRid = p!.rules[i - 2];
        const pRule = pRid ? byId.get(pRid) : undefined;
        if (!pRule) continue;
        if (pRule.forcing === "GF") {
          expect.fail(`seed ${seed} passed GF rule ${pRid}: ${p!.auction.join(" ")}`);
        }
        if (pRule.forcing === "F1" && p!.auction[i - 1] === "P") {
          expect.fail(`seed ${seed} passed F1 rule ${pRid}: ${p!.auction.join(" ")}`);
        }
      }
    }
  });
});
