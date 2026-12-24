import { describe, expect, it } from "vitest";
import { OPPS, SS } from "../engine/test-data.ts";
import { checkAuction } from "./auction.ts";
import { generateThemedProblem, matchesTheme, partnerOvercalled, THEMES } from "./themes.ts";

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

  it("the slam set bids real slams, the same one for the same seed", () => {
    const slam = (seed: number) => generateThemedProblem("slam", seed, SS, OPPS);
    expect(slam(17)).toEqual(slam(17));
    for (let seed = 1; seed <= 10; seed++) {
      const p = slam(seed)!;
      expect(p, `slam seed ${seed}`).not.toBeNull();
      expect(checkAuction(p.auction, p.dealer).contract!.level, `slam seed ${seed}`).toBeGreaterThanOrEqual(6);
      expect(p.deal.W, `slam seed ${seed}`).toEqual(p.hand);
    }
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
