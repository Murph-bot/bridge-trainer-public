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
      expect(check.leader).toBe(p!.leader);
      expect(new Set(p!.hand).size).toBe(13);
      expect(matchesTheme(p!, theme), theme).toBe(true);
    }
  });

  it("slam generator is deterministic and produces feasible level-6+ contracts", () => {
    const a = generateSlamProblem(17, SS, OPPS);
    const b = generateSlamProblem(17, SS, OPPS);
    expect(a).not.toBeNull();
    expect(b).toEqual(a);
    const { contract } = checkAuction(a!.auction, a!.dealer);
    expect(contract!.level).toBeGreaterThanOrEqual(6);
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
