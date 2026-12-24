import type { Call, ConstraintSet, PlayerConstraints, Range, Suit } from "./types.ts";
import { SUITS } from "./types.ts";

/** What a double means to a student: for takeout, negative (partner opened, they overcalled), for penalties, or for the lead. */
export type DoubleKind = "takeout" | "negative" | "penalty" | "lead";

const isBid = (c: Call): boolean => /^\d/.test(c);
export const order = (c: Call): number => Number(c[0]) * 5 + "CDHSN".indexOf(c[1]!);
const isMajor = (s: Suit): boolean => s === "S" || s === "H";
const call = (n: number, s: string): Call => `${n}${s}` as Call;

/** The meaning of the double at index `i`, or null when it has none that a student would know. */
export function doubleKind(auction: readonly Call[], i: number): DoubleKind | null {
  if (auction[i] !== "X") return null;
  const bids = auction.slice(0, i).map((c, j) => ({ c, j })).filter((b) => isBid(b.c));
  const target = bids.at(-1)!;
  const ours = bids.filter((b) => b.j % 2 === i % 2);
  const firstTurn = auction.slice(0, i).every((c, j) => (i - j) % 4 !== 0 || c === "P");
  if (ours.length === 0) {
    if (bids[0]!.c === "1N") return bids.length === 1 ? "penalty" : bids.length === 2 && Number(target.c[0]) === 2 && target.c[1] !== "S" ? "lead" : null;
    return target.c[1] !== "N" && Number(target.c[0]) <= 3 && bids.length === 1 && firstTurn ? "takeout" : null;
  }
  const opened = ours[0]!;
  const overcall = ours.length === 1 && bids.length === 2 && opened === bids[0] && (i - opened.j) % 4 === 2 && opened.c[0] === "1" && opened.c[1] !== "N";
  return overcall && target.c[1] !== "N" && target.c[1] !== opened.c[1] && Number(target.c[0]) <= 2 ? "negative" : null;
}

/**
 * The auction as the system files should read it. A double of an artificial 2C, 2D or 2H after 1NT, or a negative double just before
 * the overcaller's partner speaks, takes no bid away: the next player bids as if it had been a pass.
 */
export function readAsPasses(auction: readonly Call[]): Call[] {
  return auction.map((c, i) => {
    const kind = doubleKind(auction, i);
    return kind === "lead" || (kind === "negative" && i === auction.length - 1) ? "P" : c;
  });
}

/** The suits that nobody has bid before index `i`. */
const unbid = (auction: readonly Call[], i: number): Suit[] => SUITS.filter((s) => !auction.slice(0, i).some((c) => isBid(c) && c[1] === s));

/** Shortest length in each suit that partner may count on after a double, and its least points. */
export function doubleShows(auction: readonly Call[], i: number): { len: Partial<Record<Suit, number>>; hcp: number } | null {
  const kind = doubleKind(auction, i);
  const open = unbid(auction, i);
  if (kind === "takeout") return { len: Object.fromEntries(open.map((s) => [s, isMajor(s) ? 4 : 3])), hcp: balancing(auction, i) ? 9 : 12 };
  if (kind === "negative") return { len: Object.fromEntries(open.filter(isMajor).map((s) => [s, 4])), hcp: auction[i - 1]![0] === "1" ? 6 : 8 };
  return null;
}

const balancing = (auction: readonly Call[], i: number): boolean => auction[i - 1] === "P" && auction[i - 2] === "P";

export type Add = (call: Call, priority: number, shows: ConstraintSet, forcing?: string) => void;

interface Turn {
  auction: readonly Call[];
  index: number;
  partner: PlayerConstraints["soft"];
}

/** Adds the calls for the turns just after a double by this side. False when the turn is not one of them. */
export function afterDouble(t: Turn, add: Add): boolean {
  const { auction, index } = t;
  const partnerKind = doubleKind(auction, index - 2);
  if (partnerKind === "takeout") advance(auction, index, add);
  else if (partnerKind === "negative") openerAfterNegative(auction, index, add);
  else if (partnerKind === "penalty") leaveInOrRun(auction, index, add);
  else if (partnerKind === "lead") add("P", 0, { hcp: [0, 9] });
  else if (doubleKind(auction, index - 4) === "takeout") doublerAgain(t, add);
  else if (["lead", "penalty"].includes(doubleKind(auction, index - 4) ?? "") && !isBid(auction[index - 2]!)) add("P", 0, { hcp: [0, 18] });
  else {
    // Too few points for a free bid at first, so the negative double came before the long major.
    if (doubleKind(auction, index - 4) === "negative") {
      const { lowest } = view(auction, index);
      for (const s of unbid(auction, index).filter(isMajor)) if (lowest(s) <= 3) add(call(lowest(s), s), 49, { hcp: [6, 9], len: { [s]: [6, 13] } });
    }
    return false;
  }
  return true;
}

/** Suits and levels as the player to act sees them. */
function view(auction: readonly Call[], index: number) {
  const last = auction.slice(0, index).filter(isBid).at(-1)!;
  const lowest = (s: string): number => [1, 2, 3, 4, 5].find((n) => order(call(n, s)) > order(last)) ?? 6;
  const theirs = [...new Set(auction.slice(0, index).filter((c, j) => isBid(c) && j % 2 !== index % 2 && c[1] !== "N").map((c) => c[1]!))];
  return { lowest, theirs, stoppers: theirs.map((s) => `stopper:${s}`), rhoPassed: auction[index - 1] === "P" || auction[index - 1] === "XX" };
}

/** Partner doubled for takeout: bid the best suit, higher with more points, and pass only when an opponent has bid again. */
function advance(auction: readonly Call[], index: number, add: Add): void {
  const { lowest, theirs, stoppers, rhoPassed } = view(auction, index);
  const more = balancing(auction, index - 2) ? 3 : 0;
  const least = rhoPassed ? 0 : 6;
  for (const s of unbid(auction, index)) {
    const n = lowest(s);
    if (isMajor(s)) {
      const game = (n >= 3 ? 9 : 12) + more;
      const shows = (hcp: Range): ConstraintSet => ({ hcp, len: { [s]: [4, 13] }, lenCmp: unbid(auction, index).filter((x) => x !== s && isMajor(x)).map((x) => [s, s === "S" ? ">=" : ">", x]) });
      if (n <= 3) add(call(n, s), 40, shows([n === 3 && !rhoPassed ? 8 : least, n === 3 ? game - 1 : 8 + more]), "response");
      if (n <= 2) add(call(n + 1, s), 42, shows([9 + more, 11 + more]), "invite");
      add(call(4, s), 44, shows([n === 4 && rhoPassed ? 0 : game, 20]));
    } else if (n <= 3 || (n === 4 && rhoPassed)) {
      const other = s === "D" ? "C" : "D";
      add(call(n, s), 36, { hcp: [n >= 3 && !rhoPassed ? 8 : least, (n === 1 ? 8 : 11) + more], len: { [s]: [rhoPassed ? 4 : 5, 13] }, lenCmp: theirs.includes(other) ? [] : [[s, s === "D" ? ">=" : ">", other]] }, "response");
    }
  }
  const nt = lowest("N");
  if (nt === 1) add("1N", 38, { hcp: [6 + more, 9 + more], features: stoppers });
  if (nt <= 2) add("2N", 38, { hcp: [10 + more, 12 + more], features: stoppers, shape: "semibalanced" }, "invite");
  if (nt <= 3) add("3N", 39, { hcp: [13 + more, 20], features: stoppers, shape: "semibalanced" });
  if (!rhoPassed) add("P", 0, { hcp: [0, 8] });
}

/** Partner made a negative double: support its major, else notrump with a stopper, else a suit of our own. */
function openerAfterNegative(auction: readonly Call[], index: number, add: Add): void {
  const { lowest, theirs, stoppers, rhoPassed } = view(auction, index);
  const own = auction[index - 4]![1] as Suit;
  const their = theirs[0] as Suit;
  const open = unbid(auction, index - 2).filter((s) => !auction.slice(0, index).some((c) => isBid(c) && c[1] === s));
  for (const s of open.filter(isMajor)) {
    const n = lowest(s);
    const len = { [s]: [4, 13] as Range };
    if (n <= 2) add(call(n, s), 56, { hcp: [11, 15], len });
    if (n <= 2) add(call(n + 1, s), 57, { hcp: [16, 18], len }, "invite");
    if (n === 3) {
      add(call(3, s), 56, { hcp: [15, 17], len }, "invite");
      add(call(3, s), 55, { hcp: [11, 14], anyOf: [{ len: { [s]: [5, 13] } }, { len: { ...len, [their]: [0, 1] } }] });
    }
    // A shortage in their suit is worth a trick with a fit.
    const short: ConstraintSet[] = n >= 3 ? [{ hcp: [n === 3 ? 15 : 14, 22], len: { ...len, [their]: [0, 1] } }, ...(n === 4 ? [{ hcp: [11, 22] as Range, len: { ...len, [their]: [0, 0] as Range } }] : [])] : [];
    add(call(4, s), 58, { anyOf: [{ hcp: [n === 3 ? 18 : 19, 22], len }, ...short] });
  }
  const nt = lowest("N");
  if (nt === 1) add("1N", 50, { hcp: [12, 14], shape: "balanced", features: stoppers });
  if (nt <= 2) add("2N", 50, { hcp: nt === 2 && rhoPassed ? [12, 15] : [18, 19], shape: "balanced", features: stoppers }, "invite");
  if (nt === 2) add("3N", 51, { hcp: [18, 21], shape: "semibalanced", features: stoppers });
  const n = lowest(own);
  if (n <= 2) add(call(n, own), 46, { hcp: [11, 15], len: { [own]: [6, 13] } });
  if (n <= 3) add(call(3, own), 47, { hcp: [16, 18], len: { [own]: [6, 13] } }, "invite");
  if (n === 3) add(call(3, own), 46, { hcp: [11, 15], len: { [own]: [7, 13] } });
  if (rhoPassed) {
    for (const s of open) {
      // Past two of the first suit it is a reverse.
      const reverse = lowest(s) === 2 && order(call(2, s)) > order(call(2, own));
      if (!isMajor(s) && lowest(s) <= 2) add(call(lowest(s), s), 44, { hcp: [reverse ? 16 : 11, 17], len: { [s]: [4, 13] } });
    }
    if (n <= 2) add(call(n, own), 40, { hcp: [11, 15], len: { [own]: [5, 13] } });
  } else add("P", 0, { hcp: [11, 15] });
}

/** Leave a doubled 1NT for the longest suit. */
function run(add: Add, most: number): void {
  for (const s of SUITS) add(call(2, s), 10, { hcp: [0, most], len: { [s]: [5, 13] }, lenCmp: SUITS.filter((x) => x !== s).map((x) => [s, order(call(2, s)) > order(call(2, x)) ? ">=" : ">", x]) });
}

/** Partner doubled 1NT with a strong hand: pass, unless the hand is very weak with a long suit. */
function leaveInOrRun(auction: readonly Call[], index: number, add: Add): void {
  const { rhoPassed } = view(auction, index);
  if (!rhoPassed) return add("P", 0, { hcp: [0, 7] });
  run(add, 4);
  add("P", 0, { hcp: [0, 24] });
}

/** Our 1NT was doubled and nobody has bid since: stay, or run from it with a very weak hand and a long suit. False in any other auction. */
export function theyDoubledNotrump(earlier: readonly Call[], add: Add): boolean {
  const opened = earlier.findIndex(isBid);
  const doubled = earlier.indexOf("X");
  if (earlier[opened] !== "1N" || doubled < 0 || (earlier.length - opened) % 2 !== 0 || earlier.some((c, i) => i > opened && c !== "P" && c !== "X")) return false;
  const responder = (earlier.length - opened) % 4 === 2;
  if (responder) run(add, 5);
  add("P", 0, { hcp: [0, responder ? 9 : 18] });
  return true;
}

/** The doubler's next turn: with a minimum the double has said it all, and with 17 or more there is more to say. */
function doublerAgain({ auction, index, partner }: Turn, add: Add): void {
  const { lowest, theirs, stoppers } = view(auction, index);
  const reply = auction[index - 2]!;
  if (!isBid(reply)) return add("P", 0, { hcp: [0, 16] });
  if (theirs.includes(reply[1]!)) return;
  const [low, high] = partner.hcp;
  // Of a reply that may be worth nothing, count three points.
  const game = 25 - (low === 0 ? 3 : Math.floor((low + Math.min(high, low + 3)) / 2));
  const minimum = low >= 9 ? game - 1 : 16;
  if (reply[1] !== "N") {
    const s = reply[1] as Suit;
    const n = lowest(s);
    const len = { [s]: [4, 13] as Range };
    if (isMajor(s)) {
      if (n <= 3 && minimum + 1 < game) add(call(n, s), 50, { hcp: [minimum + 1, n === 3 ? game - 1 : game - 4], len }, "invite");
      if (n === 2) add(call(3, s), 51, { hcp: [game - 3, game - 1], len }, "invite");
      add(call(4, s), 52, { hcp: [game, 37], len });
      if (low < 9) add(call(4, s), 52, { hcp: [17, 37], len: { [s]: [6, 13] } });
    } else if (n <= 3) add(call(n, s), 45, { hcp: [17, 20], len }, "invite");
  }
  if (low < 9) for (const s of unbid(auction, index)) if (lowest(s) <= 2) add(call(lowest(s), s), 47, { hcp: [17, 21], len: { [s]: [5, 13] } }, "invite");
  if (lowest("N") === 1) add("1N", 46, { hcp: [18, 20], shape: "balanced", features: stoppers }, "invite");
  add("3N", 48, { hcp: [game, 37], shape: "semibalanced", features: stoppers });
  if (reply === "1N") add("2N", 46, { hcp: [game - 2, game - 1], shape: "semibalanced" }, "invite");
  add("P", 0, { hcp: [0, minimum] });
}
