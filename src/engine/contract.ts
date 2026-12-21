import type { Call, Contract, Deal, Level, Seat, Strain, Vul } from "./types.ts";
import { SEATS } from "./types.ts";

const STRAIN_ORDER = "CDHSN";

export const bidValue = (c: string): number => (Number(c[0]) - 1) * 5 + STRAIN_ORDER.indexOf(c[1]!);

export const isBid = (c: string): boolean => /^[1-7][CDHSN]$/.test(c);

export const seatAfter = (seat: Seat, n: number): Seat => SEATS[(SEATS.indexOf(seat) + n) % 4]!;

export const sameSide = (a: Seat, b: Seat): boolean => (SEATS.indexOf(a) - SEATS.indexOf(b)) % 2 === 0;

export function seatOfCall(dealer: Seat, index: number): Seat {
  return seatAfter(dealer, index);
}

/** Auction is finished: three passes after a bid, or four passes. */
export function isComplete(auction: readonly Call[]): boolean {
  const n = auction.length;
  if (n === 4 && auction.every((c) => c === "P")) return true;
  return n >= 4 && auction.slice(-3).every((c) => c === "P") && auction.some(isBid);
}

/** Final contract; null when passed out. Throws on an unfinished auction. */
export function finalContract(auction: readonly Call[], dealer: Seat): Contract | null {
  if (!isComplete(auction)) throw new Error("auction is not complete");
  let last = -1;
  auction.forEach((c, i) => {
    if (isBid(c)) last = i;
  });
  if (last < 0) return null;
  const bid = auction[last]!;
  const strain = bid[1] as Strain;
  const bidder = seatOfCall(dealer, last);
  const declarerIdx = auction.findIndex((c, i) => isBid(c) && c[1] === strain && sameSide(seatOfCall(dealer, i), bidder));
  let doubled: Contract["doubled"] = "";
  for (let i = last + 1; i < auction.length; i++) {
    if (auction[i] === "X") doubled = "X";
    else if (auction[i] === "XX") doubled = "XX";
  }
  return { level: Number(bid[0]) as Level, strain, declarer: seatOfCall(dealer, declarerIdx), doubled };
}

export const openingLeader = (contract: Contract): Seat => seatAfter(contract.declarer, 1);

/** Clockwise quarter-turns (0..3) needed to move `from` to `to`. */
export const seatShift = (from: Seat, to: Seat): number => (SEATS.indexOf(to) - SEATS.indexOf(from) + 4) % 4;

/** Rotates vulnerability by `shift` clockwise quarter-turns (odd turns swap NS and EW). */
export function rotateVul(vul: Vul, shift: number): Vul {
  if (((shift % 2) + 2) % 2 === 0) return vul;
  if (vul === "NS") return "EW";
  if (vul === "EW") return "NS";
  return vul;
}

/** Rotates a deal clockwise by `shift` quarter-turns so seat `s` moves to `seatAfter(s, shift)`. */
export function rotateDeal(deal: Deal, shift: number): Deal {
  const k = ((shift % 4) + 4) % 4;
  return Object.fromEntries(SEATS.map((s) => [seatAfter(s, k), deal[s]])) as Deal;
}

/** Rotates dealer and vulnerability so `leader` becomes West (declarer becomes South). */
export function transposeToWest(dealer: Seat, vul: Vul, leader: Seat): { dealer: Seat; vul: Vul; leader: "W"; shift: number } {
  const shift = seatShift(leader, "W");
  return { dealer: seatAfter(dealer, shift), vul: rotateVul(vul, shift), leader: "W", shift };
}
