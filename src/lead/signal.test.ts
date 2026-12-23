import { describe, expect, it } from "vitest";
import { calls, parseSymbolHand } from "../engine/test-data.ts";
import type { Card, Rank } from "../engine/types.ts";
import { resolve, TABLE } from "../i18n/i18n.ts";
import { agreedCard, parseBookTable, parsePartnershipTable } from "../rules/carding.ts";
import { deriveContext } from "../rules/context.ts";
import { CARD_CHOICE_RAW, LEAD_CONFIG, PARTNERSHIP_CARDING_RAW, PARTNERSHIP_SIGNALS } from "./data.ts";
import { leadSignal } from "./explain.ts";

const HAND = parseSymbolHand("AK72 ♠ 9863 ♥ 1052 ♦ 84 ♣");
const ctx = (auction: string) => deriveContext({ hand: HAND, auction: calls(auction), dealer: "N", vul: "none", scoring: "IMP", disciplined: false }, LEAD_CONFIG);
const text = (key: string | undefined, lang: "el" | "en"): string => resolve(TABLE, key!, { lang, dev: false });

describe("upside-down signals: what partner's card means after the lead", () => {
  const signal = (auction: string, card: string) => leadSignal(ctx(auction), card as Card, PARTNERSHIP_SIGNALS);
  it("the ace from AK against notrump asks partner to unblock or give upside-down count", () => {
    const sig = signal("1N P 3N P P P", "AS");
    expect(sig).toEqual({ key: "explain.signal.ntAce" });
    expect(text(sig?.key, "en")).toBe("Against notrump the ace asks partner to unblock (play an honour) or give count. Upside-down count: low-high is an even number, high-low is odd.");
    expect(text(sig?.key, "el")).toBe("Εναντίον Χωρίς Ατού ο άσος ζητά από τον συμπαίκτη ξεμπλοκάρισμα (να ρίξει ονέρ) ή μέτρημα. Ανάποδο μέτρημα: μικρό-μεγάλο δείχνει ζυγό αριθμό, μεγάλο-μικρό μονό.");
  });
  it("the king from AK against notrump asks for upside-down attitude", () => {
    const sig = signal("1N P 3N P P P", "KS");
    expect(sig).toEqual({ key: "explain.signal.ntKing" });
    expect(text(sig?.key, "en")).toBe("Against notrump the king asks partner for attitude. Upside-down: a low card encourages, a high card discourages.");
    expect(text(sig?.key, "el")).toBe("Εναντίον Χωρίς Ατού ο ρήγας ζητά από τον συμπαίκτη ενθάρρυνση ή αποθάρρυνση. Ανάποδα: το μικρό φύλλο ενθαρρύνει, το μεγάλο αποθαρρύνει.");
  });
  it("partner reads any notrump ace the same way, even when the leader has no king", () => {
    const bareAce = { ...ctx("1N P 3N P P P"), hand: parseSymbolHand("A972 ♠ 9863 ♥ 1052 ♦ 84 ♣") };
    expect(leadSignal(bareAce, "AS" as Card, PARTNERSHIP_SIGNALS)).toEqual({ key: "explain.signal.ntAce" });
  });
  it.each([
    ["1S P 4S P P P", "9H"],
    ["1N P 3N P P P", "9H"],
    ["1N P 3N P P P", "2S"],
    ["1H P 4H P P P", "AS"],
  ])("any other side-suit lead asks for upside-down attitude (%s, %s)", (auction, card) => {
    const sig = signal(auction, card);
    expect(sig).toEqual({ key: "explain.signal.attitude" });
    expect(text(sig?.key, "en")).toBe("If partner is not trying to win the trick, their card is upside-down attitude: low encourages, high discourages.");
    expect(text(sig?.key, "el")).toBe("Αν ο συμπαίκτης δεν προσπαθεί να πάρει τη λεβέ, το φύλλο του είναι ανάποδο σινιάλο: το μικρό ενθαρρύνει, το μεγάλο αποθαρρύνει.");
  });
  it("a trump lead has no attitude signal", () => {
    expect(signal("1S P 4S P P P", "AS")).toBeNull();
  });
  it("the card says low encourages and low-high is even", () => {
    expect(PARTNERSHIP_SIGNALS).toEqual({ lowEncourages: true, lowHighEven: true });
  });
  it("a card that does not play both upside-down gets no upside-down text", () => {
    expect(leadSignal(ctx("1N P 3N P P P"), "KS" as Card, { lowEncourages: false, lowHighEven: true })).toBeNull();
    expect(leadSignal(ctx("1N P 3N P P P"), "AS" as Card, { lowEncourages: true, lowHighEven: false })).toBeNull();
  });
});

describe("card selection is unchanged", () => {
  const tables = { partnership: parsePartnershipTable(PARTNERSHIP_CARDING_RAW), book: parseBookTable(CARD_CHOICE_RAW) };
  const card = (holding: string, type: "NT" | "suit"): string => agreedCard(tables, [...holding] as Rank[], type, "IMP", "side")!.ranks.join("");
  it.each([
    ["AK", "suit", "K"],
    ["AK2", "suit", "A"],
    ["AK72", "suit", "A"],
    ["AK", "NT", "K"],
    ["AK2", "NT", "K"],
    ["AK752", "NT", "A"],
  ])("%s against %s leads %s", (holding, type, want) => {
    expect(card(holding, type as "NT" | "suit")).toBe(want);
  });
});
