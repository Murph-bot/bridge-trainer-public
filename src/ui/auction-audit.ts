import { finalContract, isBid, sameSide, seatAfter } from "../engine/contract.ts";
import { analyse, featureHolds, shapeClass } from "../engine/hand.ts";
import { doubleKind, order } from "../engine/doubles.ts";
import { POINTS } from "../engine/teaching.ts";
import type { HandInfo } from "../engine/hand.ts";
import { SEATS, SUITS } from "../engine/types.ts";
import type { Seat, Strain, Suit } from "../engine/types.ts";
import type { RandomProblem } from "./random.ts";

/**
 * A teacher's reading of a finished auction with all four hands open. The generator drops a problem that it finds fault with.
 * It looks only at the cards and the calls, never at the rules that chose them, so it can catch a wrong rule.
 */
export function auditAuction(p: Pick<RandomProblem, "deal" | "dealer" | "auction">): string[] {
  const { auction, dealer, deal } = p;
  const contract = finalContract(auction, dealer);
  if (!contract) return ["passed out"];
  const out: string[] = [];
  const info = Object.fromEntries(SEATS.map((s) => [s, analyse(deal[s])])) as Record<Seat, HandInfo>;
  const calls = auction.map((call, i) => ({ call, i, seat: seatAfter(dealer, i) }));
  const bids = calls.filter((c) => isBid(c.call));
  const opening = bids[0]!;
  const add = (cond: boolean, tag: string): void => void (cond && out.push(tag));
  const holds = (h: HandInfo, feature: string): boolean => featureHolds(feature, h);
  const lengths = (h: HandInfo): number[] => SUITS.map((s) => h.len[s]).sort((a, b) => b - a);
  const balanced = (h: HandInfo): boolean => shapeClass(h.len) === "balanced";

  // Opening bid.
  const o = info[opening.seat];
  const oStrain = opening.call[1] as Strain;
  const oLevel = Number(opening.call[0]);
  const thirdSeat = opening.i === 2;
  if (oStrain === "N") {
    add(oLevel === 1 && !(balanced(o) && o.hcp >= 15 && o.hcp <= 17), "bad 1NT opening");
    add(oLevel === 2 && !(balanced(o) && o.hcp >= 20 && o.hcp <= 21), "bad 2NT opening");
  } else if (oLevel === 1) {
    const [a, b] = lengths(o);
    add(o.hcp < (thirdSeat ? 9 : 11) || (!thirdSeat && o.hcp + a! + b! < 20), "too light to open");
    add((oStrain === "S" || oStrain === "H") && o.len[oStrain] < 5, "four-card major opened");
    add((oStrain === "C" || oStrain === "D") && o.len[oStrain] < 3, "short minor opened");
    add(balanced(o) && o.hcp >= 15 && o.hcp <= 17, "missed 1NT opening");
  } else if (!(oLevel === 2 && oStrain === "C")) {
    add(oLevel === 2 ? o.len[oStrain] !== 6 : o.len[oStrain] < 7, "preempt of the wrong length");
    add(!holds(o, `goodSuit:${oStrain}`), "preempt on a poor suit");
  }
  for (const c of calls.slice(0, opening.i)) add(info[c.seat].hcp >= 13, "opening hand passed");

  for (const { call, i, seat } of calls) {
    const h = info[seat];
    const before = calls.slice(0, i);
    const mine = before.filter((c) => c.seat === seat && c.call !== "P");
    const partner = before.filter((c) => c.seat === seatAfter(seat, 2) && c.call !== "P");
    const theirs = before.filter((c) => !sameSide(c.seat, seat) && c.call !== "P");
    const lastBid = before.filter((c) => isBid(c.call)).at(-1);
    // First action over an opponent's opening.
    if (theirs.length > 0 && mine.length === 0 && partner.length === 0) {
      if (isBid(call) && call[1] !== "N" && !theirs.some((t) => t.call[1] === call[1])) {
        const s = call[1] as Suit;
        add(h.len[s] < 5, "overcall on a short suit");
        add(call[0] === "1" && h.hcp < 8, "overcall too weak");
        add(call[0] === "2" && theirs[0]!.call[0] === "1" && theirs[0]!.call[1] !== "N" && i <= opening.i + 1 && h.hcp >= 10 && h.len[s] === 5 && !holds(h, `goodSuit:${s}`), "two-level overcall on a poor suit");
      }
      if (call === "1N" && theirs.length === 1 && i === opening.i + 1) add(!balanced(h) || h.hcp < 15 || h.hcp > 18 || !holds(h, `stopper:${theirs[0]!.call[1]}`), "bad 1NT overcall");
      if (call === "P" && i === opening.i + 1 && lastBid!.call[0] === "1") add(h.hcp >= 17, "very strong hand passed");
    }
    // A double, and the first bid that answers it.
    const unbid = SUITS.filter((s) => !before.some((c) => c.call[1] === s));
    if (call === "X") {
      const kind = doubleKind(auction, i);
      const theirSuit = lastBid!.call[1] as Suit;
      const passedOut = before.slice(-2).every((c) => c.call === "P");
      add(kind === null, "double without a clear meaning");
      if (kind === "takeout") {
        add(h.hcp < (passedOut ? 9 : 12), "takeout double too weak");
        add(h.hcp < 17 && (h.len[theirSuit] > (passedOut ? 3 : 2) || unbid.some((s) => h.len[s] < 3)), "takeout double without the shape");
        add(h.hcp < 17 && unbid.some((s) => (s === "S" || s === "H") && h.len[s] >= 5), "double instead of a five-card major");
      }
      if (kind === "negative") add(h.hcp < (lastBid!.call[0] === "1" ? 6 : 8) || !unbid.every((s) => (s !== "S" && s !== "H") || h.len[s] >= 4), "negative double without the major");
      if (kind === "penalty") add(h.hcp < 15, "penalty double too weak");
      if (kind === "lead") add(h.len[theirSuit] < 4 || !holds(h, `goodSuit:${theirSuit}`), "lead-directing double on a poor suit");
    }
    const asked = i >= 2 ? doubleKind(auction, i - 2) : null;
    if (asked === "takeout" && call === "P" && auction[i - 1] === "P") {
      const theirSuit = lastBid!.call[1] as Suit;
      add(h.len[theirSuit] < 5 || !holds(h, `goodSuit:${theirSuit}`), "takeout double passed");
    }
    if ((asked === "takeout" || asked === "negative") && isBid(call) && call[1] !== "N" && unbid.includes(call[1] as Suit)) {
      const s = call[1] as Suit;
      add(h.len[s] < 4, "short suit after partner's double");
      const jump = order(call) - order(lastBid!.call) > 5;
      add(asked === "takeout" && jump && h.hcp < 9 && !(Number(call[0]) >= 4 && h.len[s] >= 5), "jump without the points");
      add(asked === "takeout" && !jump && h.hcp >= 12 && Number(call[0]) <= 2, "strong hand answered low");
    }
    if (call === "P" && i >= 4 && doubleKind(auction, i - 4) === "negative") {
      const quiet = SUITS.filter((s) => (s === "S" || s === "H") && unbid.includes(s) && h.len[s] >= 6);
      add(quiet.some((s) => order(`3${s}`) > order(lastBid!.call)), "long major never bid");
      add(h.hcp >= 11 && !sameSide(lastBid!.seat, seat) && order(lastBid!.call) < order("3N"), "opening values sold out");
    }
    if (call === "P" && lastBid && !sameSide(lastBid.seat, seat) && mine.length === 1 && mine[0]!.call[0] === "1" && mine[0]!.call[1] !== "N" && !partner.some((c) => isBid(c.call))) {
      const s = mine[0]!.call[1] as Suit;
      add(h.len[s] >= 7 && h.hcp >= 8 && order(`3${s}`) > order(lastBid.call), "seven-card suit bid only once");
    }
    if (call === "P" && asked === "negative" && auction[i - 1] !== "P") {
      const their = theirs.findLast((c) => isBid(c.call))!.call[1] as Suit;
      const majors = SUITS.filter((s) => (s === "S" || s === "H") && unbid.includes(s) && h.len[s] >= 4);
      const cheap = majors.some((s) => order(`3${s}`) > order(lastBid!.call));
      const game = majors.some((s) => order(`4${s}`) > order(lastBid!.call)) && (h.hcp >= 14 || h.len[their] === 0);
      add(h.len[their] <= 1 && (cheap || game), "fit and shortage passed");
    }
    // Responding to partner's one-level suit opening.
    if (partner.length === 1 && mine.length === 0 && theirs.length === 0 && partner[0]!.call[0] === "1" && partner[0]!.call[1] !== "N") {
      const s = partner[0]!.call[1] as Suit;
      add(call === "P" && h.hcp >= 6, "response missed");
      add(isBid(call) && call[1] !== s && h.hcp < 5, "response too weak");
      add(isBid(call) && call[1] === s && h.len[s] < (s === "S" || s === "H" ? 3 : 4), "raise without support");
    }
    // A first raise after an opponent's bid. A preempt, or two suits shown with one bid, promises more length and is left out.
    if (isBid(call) && mine.length === 0 && theirs.length > 0 && partner.length === 1 && partner[0]!.call[0] === "1" && partner[0]!.call[1] === call[1] && call[1] !== "N") {
      add(h.len[call[1] as Suit] < 3, "competitive raise without support");
    }
    if (isBid(call) && call[1] !== "N" && partner.length > 0 && partner.at(-1)!.call[1] === call[1] && Number(call[0]) >= 4) {
      const s = call[1] as Suit;
      const fit = h.len[s] + info[seatAfter(seat, 2)].len[s];
      add(fit < 8, "game raise without a fit");
      add(fit < 9 && s !== "S" && s !== "H", "high minor raise without a fit");
    }
  }

  // The final contract, judged on the declaring side's cards.
  const d = info[contract.declarer];
  const y = info[seatAfter(contract.declarer, 2)];
  const hcp = d.hcp + y.hcp;
  const { level, strain } = contract;
  const contested = bids.some((b) => !sameSide(b.seat, contract.declarer)) || auction.includes("X");
  const game = level >= (strain === "N" ? 3 : strain === "S" || strain === "H" ? 4 : 5);
  const fit = strain === "N" ? 0 : d.len[strain] + y.len[strain];
  /** Exactly enough for game, but the player who passed below it had a minimum for the bids so far and no ninth trump. */
  const stoppedOnMinimum = (): boolean => {
    const end = bids.at(-1)!;
    const passer = seatAfter(end.seat, 2);
    const max = passer !== opening.seat ? 7 : opening.call === "1N" ? 16 : 13;
    // An 18-point hand that knows of a trump fit bids the game itself.
    return fit < 9 && info[passer].hcp <= max && !(strain !== "N" && info[end.seat].hcp >= 18);
  };
  const preempted = oLevel >= 2 && oStrain !== "N" && !(oLevel === 2 && oStrain === "C") && sameSide(opening.seat, contract.declarer);
  add(!game && hcp >= POINTS.game && !(hcp === POINTS.game && stoppedOnMinimum()), "missed game");
  add(level >= 6 && hcp < POINTS.smallSlam - 3, "slam without the points");
  const aces = [d, y].reduce((n, h) => n + SUITS.filter((s) => h.by[s].includes("A")).length, 0);
  add(level >= 6 && aces < level - 3, "slam off the aces");
  add(level < 6 && hcp >= POINTS.smallSlam, "missed slam");
  add(game && level < 6 && strain === "N" && hcp < 23, "thin 3NT");
  add(game && level < 6 && strain !== "N" && hcp < 20 && fit < 10, "thin suit game");
  add(strain !== "N" && fit < 7 && !(level === 1 || preempted), "no trump fit");
  add(strain !== "N" && fit < 8 && level >= 3 && !preempted, "high contract without eight trumps");
  add(level === 2 && strain === "N" && contested && shapeClass(d.len) === "unbalanced", "two-suited 2NT passed out");
  add(level >= 4 && level <= 5 && strain === "N", "stopped in 4NT or 5NT");
  add(level === 5 && (strain === "S" || strain === "H") && !contested, "stopped in five of a major");
  if (level === 3 && strain === "N" && bids.some((b) => b.call[1] !== "N" && sameSide(b.seat, contract.declarer))) {
    add(SUITS.some((s) => !holds(d, `stopper:${s}`) && !holds(y, `stopper:${s}`) && d.len[s] + y.len[s] < 8), "3NT with an unstopped suit");
  }
  if (!contested && !(level === 1 && strain === "N" && bids.length === 1)) {
    const opened = bids.every((b) => b.call[1] === "N");
    for (const s of ["S", "H"] as const) {
      const both = d.len[s] + y.len[s];
      add(strain !== s && !preempted && both >= 8 && !opened && Math.min(d.len[s], y.len[s]) >= 4, "missed 4-4 major fit");
      add(strain !== "S" && strain !== "H" && !preempted && Math.max(d.len[s], y.len[s]) >= 6 && both >= 8, "six-card major not played");
    }
  }
  // A strong defender who never spoke.
  for (const seat of SEATS) if (!sameSide(seat, contract.declarer)) add(info[seat].hcp >= 17 && calls.every((c) => c.seat !== seat || c.call === "P"), "strong defender silent");
  add(info[seatAfter(contract.declarer, 1)].hcp + info[seatAfter(contract.declarer, 3)].hcp >= 26 && !game, "defenders had a game");
  return [...new Set(out)];
}
