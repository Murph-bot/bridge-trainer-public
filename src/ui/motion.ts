/**
 * Motion that shows what changed. The views rebuild their DOM on every change, so `carry` notes where the marked elements
 * stood before an update and lets their replacements travel on from there. Mark an element with data-flow="<kind>:<name>":
 *
 * - `bar`: a rating. Fills from the value it showed, or from empty, once it is on screen.
 * - `card`: a playing card. Slides from its old place, or is dealt in. The name includes the deal, so new deals are dealt afresh.
 * - `pill`: the highlight of the chosen option in a group. Slides over from the option chosen before.
 */
interface Stand {
  fill: number;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: string;
}

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SLIDE_MS = 320;
const DEAL_MS = 300;
/** Dealing a hand takes at most this long until the last card starts. */
const DEAL_SPREAD_MS = 260;
const BAR_MIN_MS = 400;
const BAR_FULL_MS = 1100;

let carrying = false;

const still = (): boolean => typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const kindOf = (el: HTMLElement): string => el.dataset.flow!.split(":", 1)[0]!;
const marked = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>("[data-flow]")];

function standOf(el: HTMLElement): Stand {
  const r = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const stand = { fill: Number(style.getPropertyValue("--fill")), x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, opacity: style.opacity };
  if (kindOf(el) !== "pill") return stand;
  // The highlight is the ::before layer, which may still be on its way to the button.
  const layer = getComputedStyle(el, "::before");
  const [top, right, bottom, left] = [layer.top, layer.right, layer.bottom, layer.left].map(parseFloat) as [number, number, number, number];
  return { ...stand, x: stand.x + left, y: stand.y + top, width: stand.width - left - right, height: stand.height - top - bottom };
}

const onScreen = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      onScreen.unobserve(e.target);
      for (const a of e.target.getAnimations()) a.play();
    }
  },
  { threshold: 1 },
);

function flowBar(el: HTMLElement, from: number, to: number): void {
  if (Math.abs(to - from) < 0.001) return;
  const duration = BAR_MIN_MS + (BAR_FULL_MS - BAR_MIN_MS) * Math.abs(to - from);
  el.animate({ "--fill": [from, to] } as PropertyIndexedKeyframes, { duration, easing: EASE, fill: "backwards" }).pause();
  onScreen.observe(el);
}

function slideCard(el: HTMLElement, from: Stand, to: Stand): void {
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) el.animate({ translate: [`${dx}px ${dy}px`, "0 0"] }, { duration: SLIDE_MS, easing: EASE });
  if (from.opacity !== to.opacity) el.animate({ opacity: [from.opacity, to.opacity] }, { duration: SLIDE_MS, easing: "ease-out" });
}

function dealCards(cards: HTMLElement[]): void {
  const step = Math.min(24, DEAL_SPREAD_MS / cards.length);
  cards.forEach((el, i) => el.animate({ opacity: [0, 1], translate: ["0 -18px", "0 0"] }, { duration: DEAL_MS, delay: i * step, easing: EASE, fill: "backwards" }));
}

function slidePill(el: HTMLElement, from: Stand, to: Stand): void {
  const top = from.y - to.y;
  const left = from.x - to.x;
  if (Math.abs(top) <= 1 && Math.abs(left) <= 1) return;
  const inset = `${top}px ${to.width - from.width - left}px ${to.height - from.height - top}px ${left}px`;
  el.animate({ inset: [inset, "0"] }, { duration: SLIDE_MS, easing: EASE, pseudoElement: "::before" });
  el.animate({ color: ["var(--text)", getComputedStyle(el).color] }, { duration: SLIDE_MS / 2 });
}

/** Runs `update`, which may replace anything inside `root`, and moves the marked elements from where they stood to where they are now. */
export function carry(root: HTMLElement, update: () => void): void {
  if (carrying || still()) {
    update();
    return;
  }
  const before = new Map(marked(root).map((el) => [el.dataset.flow!, standOf(el)]));
  carrying = true;
  try {
    update();
  } finally {
    carrying = false;
  }
  const after = marked(root).map((el) => ({ el, from: before.get(el.dataset.flow!), to: standOf(el) }));
  const dealt: HTMLElement[] = [];
  for (const { el, from, to } of after) {
    const kind = kindOf(el);
    if (kind === "bar") flowBar(el, from?.fill ?? 0, to.fill);
    else if (kind === "pill" && from) slidePill(el, from, to);
    else if (kind === "card" && from) slideCard(el, from, to);
    else if (kind === "card") dealt.push(el);
  }
  if (dealt.length > 0) dealCards(dealt);
}
