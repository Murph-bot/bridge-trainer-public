import type { Card, Rank, Suit } from "../engine/types.ts";
import { h, suitClass } from "./dom.ts";
import { rankText, SUIT_SYMBOL } from "./format.ts";

/** A bar from 0 to 100. With a card, that card rides the bar and stops at its rating. */
export function ratingBar(name: string, pct: number, card?: Card): HTMLElement {
  const suit = card?.[1] as Suit;
  return h(
    "div",
    { class: `bar ${card ? "carries" : ""}`.trim(), "data-flow": `bar:${name}`, style: `--fill:${pct / 100}`, "aria-hidden": "true" },
    h("div", { class: "bar-fill" }),
    card ? h("span", { class: `bar-mark ${suitClass(suit)}` }, rankText(card[0] as Rank), h("span", { class: "pip" }, SUIT_SYMBOL[suit])) : null,
  );
}
