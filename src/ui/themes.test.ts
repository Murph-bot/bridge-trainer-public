import { describe, expect, it } from "vitest";
import { OPPS, SS } from "../engine/test-data.ts";
import { checkAuction } from "./auction.ts";
import { generateSlamProblem, generateThemedProblem, matchesTheme, partnerOvercalled, THEMES } from "./themes.ts";

describe("themed practice sets", () => {
  it("lists all five themes", () => {
    expect(THEMES).toEqual(["all", "NT", "suit", "slam", "overcall"]);
  });

  it("generates deterministic, legal problems for every theme", () => {
    for (const theme of THEMES) {
      const p = generateThemedProblem(theme, 100, SS, OPPS);
      expect(p, theme).not.toBeNull();
      const check = checkAuction(p!.auction, p!.dealer);
      expect(check.errors, `${theme}: ${p!.auction.join(" ")}`).toEqual([]);
      expect(p!.leader, theme).toBe("W");
      expect(check.leader, theme).toBe("W");
      expect(check.contract!.declarer, theme).toBe("S");
      expect(new Set(p!.hand).size).toBe(13);
      expect(matchesTheme(p!, theme), theme).toBe(true);
    }
  });

  it("slam generator is deterministic and produces feasible level-6+ contracts led by West", () => {
    const a = generateSlamProblem(17, SS, OPPS);
    const b = generateSlamProblem(17, SS, OPPS);
    expect(a).not.toBeNull();
    expect(b).toEqual(a);
    const { contract } = checkAuction(a!.auction, a!.dealer);
    expect(contract!.level).toBeGreaterThanOrEqual(6);
    let found = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const p = generateSlamProblem(seed, SS, OPPS);
      if (!p) continue;
      found++;
      expect(p.leader, `slam seed ${seed}`).toBe("W");
      expect(checkAuction(p.auction, p.dealer).contract!.declarer, `slam seed ${seed}`).toBe("S");
      expect(p.deal.W, `slam seed ${seed}`).toEqual(p.hand);
    }
    expect(found).toBeGreaterThan(0);
  });

  it("detects partner overcalls accurately", () => {
    // Leader is E (N-S are opponents, E-W are defenders). W bids 1S -> partner overcalled.
    expect(partnerOvercalled({ dealer: "N", leader: "E", auction: ["1H", "P", "P", "1S", "2H", "P", "P", "P"] })).toBe(true);
    // Only opponents bid; partner passed throughout.
    expect(partnerOvercalled({ dealer: "N", leader: "E", auction: ["1N", "P", "3N", "P", "P", "P"] })).toBe(false);
    // Partner doubled (not a suit/NT bid).
    expect(partnerOvercalled({ dealer: "N", leader: "E", auction: ["1H", "P", "2H", "X", "P", "P", "P"] })).toBe(false);
  });
});
