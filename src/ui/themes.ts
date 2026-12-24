import { sameSide, seatAfter } from "../engine/contract.ts";
import type { SystemFile } from "../engine/types.ts";
import { checkAuction } from "./auction.ts";
import { generateProblem } from "./random.ts";
import type { RandomProblem } from "./random.ts";

export type Theme = "all" | "NT" | "suit" | "slam" | "overcall";
export const THEMES: readonly Theme[] = ["all", "NT", "suit", "slam", "overcall"];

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

/** Generates a deterministic problem matching the selected theme, scanning consecutive seeds. */
export function generateThemedProblem(theme: Theme, firstSeed: number, own: SystemFile, opps: SystemFile, tries = 120): RandomProblem | null {
  for (let i = 0; i < tries; i++) {
    const p = generateProblem(firstSeed + i, own, opps, theme === "slam");
    if (p && matchesTheme(p, theme)) return p;
  }
  return null;
}
