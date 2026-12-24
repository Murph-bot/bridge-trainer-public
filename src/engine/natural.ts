import { afterDouble, doubleKind, doubleShows, order, theyDoubledNotrump } from "./doubles.ts";
import type { Add } from "./doubles.ts";
import { POINTS } from "./teaching.ts";
import type { Call, ConstraintSet, LenCmp, PlayerConstraints, Range, Rule, Seat, Suit } from "./types.ts";
import { SEATS, SUITS } from "./types.ts";

/**
 * Natural bidding for a turn that no system rule covers: what each partner has shown decides between a trump fit,
 * notrump, an own long suit and a pass. The combined points for game and slam are in data/auction-teaching.json; a grand slam is left alone.
 */

export interface NaturalTurn {
  auction: readonly Call[];
  /** Index of the call being made. */
  index: number;
  dealer: Seat;
  /** What every player has shown up to `index`. */
  players: Record<Seat, PlayerConstraints>;
  /** The `forcing` value of the rule behind each earlier call. */
  forcing: readonly (string | undefined)[];
}

/** Prefix of every rule id made here, followed by the rule's `forcing` value and the call. */
export const NATURAL = "natural.";

const { game: GAME, smallSlam: SLAM, grandSlam: GRAND } = POINTS;
const isBid = (c: Call): boolean => /^\d/.test(c);
const isMajor = (s: string): boolean => s === "S" || s === "H";
const isGame = (c: Call): boolean => Number(c[0]) >= (c[1] === "N" ? 3 : isMajor(c[1]!) ? 4 : 5);

export function naturalRules(t: NaturalTurn): Rule[] {
  const { auction, index, players } = t;
  const seatOf = (i: number): Seat => SEATS[(SEATS.indexOf(t.dealer) + i) % 4]!;
  const earlier = auction.slice(0, index);
  const bids = earlier.map((call, i) => ({ call, i })).filter((b) => isBid(b.call));
  const last = bids.at(-1);
  const partnerCalls = earlier.map((call, i) => ({ call, i })).filter((c) => c.i % 2 === index % 2);
  const partnerBid = partnerCalls.filter((c) => (index - c.i) % 4 === 2 && isBid(c.call)).at(-1);
  const ownBids = partnerCalls.filter((c) => (index - c.i) % 4 === 0 && isBid(c.call));
  const doubles = partnerCalls.filter((c) => c.call === "X");
  if (!last || partnerCalls.some((c) => c.call === "XX") || doubles.some((c) => doubleKind(auction, c.i) === null)) return [];

  const rules: Rule[] = [];
  const add = (call: Call, priority: number, shows: ConstraintSet, forcing = "NF"): void => {
    if (isBid(call) && order(call) <= order(last.call)) return;
    rules.push({
      id: `${NATURAL}${forcing}.${call}`,
      category: "natural",
      context: { auction: [...earlier, "?"] },
      call,
      meaning: { en: "natural" },
      shows,
      forcing,
      alertable: false,
      artificial: false,
      priority,
      inferable: false,
      source: { file: "src/engine/natural.ts", section: "natural" },
      confidence: "default-assumed",
    });
  };
  if (theyDoubledNotrump(earlier, add) || (doubles.length > 0 && afterDouble({ auction, index, partner: players[seatOf(index + 2)].soft }, add))) return rules;
  if (!partnerBid) {
    // Partner has nothing to say and the opponents hold the auction: a second bid needs extra values.
    const justDoubled = earlier[index - 1] === "X";
    if (ownBids.length > 0 && (last.i % 2 !== index % 2 || justDoubled)) add("P", 0, { hcp: [0, ownBids[0]!.call === "1N" ? 18 : justDoubled ? 17 : last.call[0] === "1" ? 13 : 15] });
    // A seven-card suit is bid again, even opposite a silent partner.
    const first = ownBids[0]?.call;
    if (ownBids.length === 1 && first![0] === "1" && first![1] !== "N" && last.i % 2 !== index % 2) {
      const again = [2, 3].map((n) => `${n}${first![1]}` as Call).find((c) => order(c) > order(last.call));
      if (again) add(again, 20, { hcp: [8, 17], len: { [first![1]!]: [7, 13] } });
    }
    return rules;
  }

  /** What a player has shown, the usual shape of a double included. */
  const shownBy = (i: number): PlayerConstraints["soft"] => {
    const soft = players[seatOf(i)].soft;
    const double = doubles.find((c) => (index - c.i) % 4 === i - index);
    const shows = double && doubleShows(auction, double.i);
    if (!shows) return soft;
    const len = Object.fromEntries(SUITS.map((s) => [s, [Math.max(soft.len[s][0], shows.len[s] ?? 0), soft.len[s][1]]])) as Record<Suit, Range>;
    return { ...soft, hcp: [Math.max(soft.hcp[0], shows.hcp), soft.hcp[1]], len };
  };
  const me = shownBy(index);
  const partner = shownBy(index + 2);
  const theirSuits = [...new Set(bids.filter((b) => b.i % 2 !== index % 2).map((b) => b.call[1]!))].filter((s) => s !== "N") as Suit[];
  const contested = theirSuits.length > 0 || bids.some((b) => b.i % 2 !== index % 2) || earlier.includes("X");
  const ours = last.i % 2 === index % 2;
  const strain = last.call[1]!;
  const partnerSuits = SUITS.filter((s) => partner.len[s][0] >= 5);

  // A player who opened has 12 or more unless the rest of the auction says otherwise.
  const pMin = partner.hcp[0] === 11 ? 12 : partner.hcp[0];
  const pMax = Math.min(partner.hcp[1], pMin + 3);
  const invited = partner.hcp[1] - partner.hcp[0] <= 3 && order(last.call) >= order("2N") && !isGame(last.call) && ours;
  const gameFrom = invited ? Math.ceil(GAME - (pMin + pMax) / 2) : GAME - pMin;
  const inviteFrom = invited ? gameFrom : Math.min(gameFrom, GAME - pMax);
  const toGame: Range = [Math.max(0, gameFrom), Math.max(0, SLAM - 1 - pMin)];
  const toSlam: Range = [Math.max(0, SLAM - pMin), Math.max(0, GRAND - 1 - pMin)];
  const toInvite: Range = [Math.max(0, inviteFrom), gameFrom - 1];
  const weak: Range = [0, Math.max(0, inviteFrom - 1)];
  const canInvite = inviteFrom < gameFrom;
  const partnerForced = t.forcing[partnerBid.i];
  const gameForced = partnerCalls.some((c) => t.forcing[c.i] === "GF");
  const mustBid = ours && last.i === index - 2 && (gameForced || partnerForced === "F1" || partnerForced === "relay" || partnerForced === "asking");

  const bidsOfOurs = bids.filter((b) => b.i % 2 === index % 2);
  const asked = bidsOfOurs.findLast((b) => b.call === "4N" && t.forcing[b.i] === "asking");
  if (asked) {
    keycardTurn(asked.i, bidsOfOurs, index, add);
    return rules;
  }

  const jump = (n: number, s: string): Call => `${n}${s}` as Call;
  const lowest = (s: string): number => [1, 2, 3, 4, 5].find((n) => order(jump(n, s)) > order(last.call)) ?? 6;

  const majorFits = (["S", "H"] as const).filter((s) => !theirSuits.includes(s) && (partner.len[s][0] >= 4 || me.len[s][0] >= 4));
  // A notrump bidder has two cards or more in every suit.
  const evenShape = players[seatOf(index + 2)].hard.all.some((c) => c.shape === "balanced" || c.shape === "semibalanced") ? 2 : 0;
  /** Length I need in a suit for eight trumps, given what partner has shown. */
  const need = (s: Suit): number => {
    const shown = Math.max(partner.len[s][0], evenShape);
    return Math.max(shown >= 2 ? 2 : 0, 8 - shown);
  };
  const noFit: ConstraintSet[] = majorFits.map((s) => ({ len: { [s]: [need(s), 13] } }));

  // Game reached: leave it, except to put a known eight-card major fit above 3NT.
  if (isGame(last.call)) {
    if (last.call === "3N" && ours && last.i === index - 2) for (const s of majorFits) if (partner.len[s][0] >= 5) add(jump(4, s), 50, { len: { [s]: [need(s), 13] } });
    const fiveCard = last.call === "3N" ? majorFits.filter((s) => partner.len[s][0] >= 5) : [];
    if (ours) add("P", 0, { hcp: [0, 37], ...(fiveCard.length > 0 ? { notAny: fiveCard.map((s) => ({ len: { [s]: [need(s), 13] } })) } : {}) });
    else add("P", 0, { hcp: [0, 15] });
    return rules;
  }

  for (const s of majorFits) {
    const len = { [s]: [need(s), 13] as Range };
    // Trumps agreed: ask for keycards on the way. Otherwise the points alone decide.
    if (strain === s && ours) add("4N", 61, { hcp: toSlam, len }, "asking");
    else add(jump(6, s), 61, { hcp: toSlam, len });
    // Opener's 18 points are enough opposite an ordinary raise, which is 8 on average, even when the least of it leaves 24.
    const plainRaise = ours && last.i === index - 2 && last.call === `2${s}` && ownBids[0]?.call === `1${s}` && partner.hcp[1] >= 9;
    add(jump(4, s), 60, { hcp: plainRaise ? [Math.min(18, toGame[0]), toGame[1]] : toGame, len });
    if (canInvite && !gameForced) add(jump(3, s), 58, { hcp: toInvite, len }, "invite");
    if (!gameForced && lowest(s) === 2 && strain !== s) add(jump(2, s), 56, { hcp: weak, len });
    if (gameForced && lowest(s) <= 3) add(jump(lowest(s), s), 62, { hcp: toGame, len }, "GF");
    // Partner's 2NT invited with a five-card major: play three of it rather than 2NT.
    if (invited && strain === "N" && partner.len[s][0] >= 5) add(jump(3, s), 55, { hcp: weak, len });
  }

  // Once this side has bid notrump, only the opponents' suits still need a stopper.
  const inNotrump = partnerCalls.some((c) => isBid(c.call) && c.call[1] === "N");
  const unstopped = SUITS.filter((s) => (theirSuits.includes(s) || !inNotrump) && partner.len[s][0] < 3 && me.len[s][0] < 3);
  const shapely = noFit.length > 0 ? { notAny: noFit } : {};
  const stoppers = unstopped.length > 0 ? { features: unstopped.map((s) => `stopper:${s}`) } : {};
  add("6N", 51, { hcp: toSlam, shape: "semibalanced", ...shapely, ...stoppers });
  add("3N", 50, { hcp: toGame, ...shapely, ...stoppers });
  if (canInvite && !gameForced && lowest("N") <= 2) add("2N", 48, { hcp: toInvite, shape: "semibalanced", ...shapely, ...stoppers }, "invite");
  if (!gameForced && lowest("N") === 1) add("1N", 30, { hcp: weak, shape: "semibalanced", ...shapely, ...(theirSuits.length > 0 ? stoppers : {}) });

  // An own six-card suit, bid again.
  for (const s of SUITS) {
    if (!ownBids.some((b) => b.call[1] === s) || me.len[s][0] < 3) continue;
    const len = { [s]: [6, 13] as Range };
    if (isMajor(s) && partner.len[s][0] < 2 && lowest(s) <= 4) add(jump(4, s), 46, { hcp: toGame, len, features: [`goodSuit:${s}`] });
    if (!gameForced && lowest(s) === 2) {
      add(jump(2, s), 44, { hcp: weak, len });
      if (canInvite) add(jump(3, s), 45, { hcp: toInvite, len, features: [`goodSuit:${s}`] }, "invite");
    }
  }

  // Partner has just bid a second suit: back to the first one, a major, with two cards and nothing better.
  for (const s of ["S", "H"] as const) {
    if (gameForced || partner.len[s][0] !== 5 || last.i !== index - 2 || strain === s || strain === "N" || lowest(s) !== 2) continue;
    add(jump(2, s), 35, { hcp: weak, len: { [s]: [2, 2], [strain]: [0, 4] } });
  }

  // Partner showed two suits with one bid (Michaels, unusual 2NT): name the better one.
  const twoSuited = partnerBid.i === last.i && !partnerSuits.includes(strain as Suit) && (partnerSuits.length >= 2 || theirSuits.includes(strain as Suit));
  if (twoSuited) {
    for (const s of partnerSuits) {
      const others = partnerSuits.filter((x) => x !== s);
      add(jump(lowest(s), s), 57, { hcp: weak, len: { [s]: [others.length > 0 ? 2 : 3, 13] }, lenCmp: others.map((x): LenCmp => [s, SUITS.indexOf(s) < SUITS.indexOf(x) ? ">=" : ">", x]) });
    }
    return rules;
  }

  // Minor fits, once notrump is ruled out.
  for (const s of ["D", "C"] as const) {
    if (partner.len[s][0] < 4 || theirSuits.includes(s)) continue;
    const len = { [s]: [need(s), 13] as Range };
    add(jump(5, s), 25, { hcp: [toGame[0] + 2, toGame[1]], len });
    if (canInvite && !gameForced && lowest(s) <= 3) add(jump(3, s), 28, { hcp: toInvite, len }, "invite");
  }

  // With values for an invitation and no bid that shows them, the auction has no natural end here.
  const passMax = Math.max(0, inviteFrom - 1);
  if (!mustBid && !(gameForced && ours)) {
    if (!ours) add("P", 0, { hcp: [0, contested ? Math.max(gameFrom - 1, 0) : 37] });
    else if (strain === "N") add("P", 0, { hcp: [0, passMax] });
    else if (partner.len[strain as Suit][0] + me.len[strain as Suit][0] >= 4) {
      const min = Math.max(0, Math.min(3, 7 - partner.len[strain as Suit][0]));
      add("P", 0, { hcp: [0, passMax], ...(last.i % 4 === (index + 2) % 4 ? { len: { [strain]: [min, 13] } } : {}) });
    }
  }
  return rules;
}

/** After 4NT over an agreed major: the reply shows keycards (1 or 4, 0 or 3, 2, 2 with the trump queen), and the asker bids six with at most one missing. */
function keycardTurn(askedAt: number, ours: readonly { call: Call; i: number }[], index: number, add: Add): void {
  const trump = ours.filter((b) => b.i < askedAt && b.call[1] !== "N").at(-1)!.call[1] as Suit;
  const reply = ours.find((b) => b.i > askedAt);
  if (!reply) {
    add("5C", 50, { keycards: { trump, oneOf: [1, 4] } }, "response");
    add("5D", 50, { keycards: { trump, oneOf: [0, 3] } }, "response");
    add("5H", 50, { keycards: { trump, oneOf: [2] }, trumpQueen: false }, "response");
    add("5S", 50, { keycards: { trump, oneOf: [2] }, trumpQueen: true }, "response");
  } else if (reply.i === index - 2) {
    const enough: Record<string, number[]> = { "5C": [3, 4, 5], "5D": [1, 2, 4, 5], "5H": [2, 3], "5S": [2, 3] };
    add(`6${trump}` as Call, 50, { keycards: { trump, oneOf: enough[reply.call] ?? [] } });
  } else add("P", 0, { hcp: [0, 37] });
}
