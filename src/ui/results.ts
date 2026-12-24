import type { Card, Rank } from "../engine/types.ts";
import type { Analysis } from "../lead/analyse.ts";
import { FEW_DEALS } from "../lead/explain.ts";
import type { MsgRef } from "../lead/explain.ts";
import { derivePrinciple } from "../lead/principle.ts";
import type { PrincipleResult } from "../lead/principle.ts";
import type { PoolResult } from "../dd/pool.ts";
import type { Scoring } from "../rules/types.ts";
import { ruleText, t, tMsg } from "../i18n/i18n.ts";
import { h, suited } from "./dom.ts";
import { cardText, gradeNumber, handText, rankText, seatName } from "./format.ts";
import { pickSampleDeals } from "./samples.ts";
import type { SampleDeal } from "./samples.ts";

export type RunStatus = "idle" | "running" | "done" | "cancelled" | "impossible" | "error";

export interface RunView {
  status: RunStatus;
  analysis?: Analysis;
  solved?: PoolResult;
  targetDeals: number;
  wallMs: number;
  message?: string;
  conflicts: string[];
}

export interface ResultsInput {
  run: RunView;
  userCard: Card;
  scoring: Scoring;
  defeatOnly: boolean;
  onNext: () => void;
  onShare?: () => void;
  shareCopied?: boolean;
}

const pct = (x: number, digits = 1): string => (x * 100).toFixed(digits);
const trick = (x: number): string => x.toFixed(2);

/** The explanation's card parameters arrive as "QS"; unit as "imp"/"mp". */
export function renderMsg(m: MsgRef): string {
  const params: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(m.params ?? {})) {
    params[k] =
      (k === "card" || k === "best" || k === "agreed" || k === "user") && typeof v === "string"
        ? cardText(v as Card)
        : k === "unit"
          ? t(`unit.${v}`)
          : k === "source" && typeof v === "string"
            ? t(`cardSource.${v}`)
            : v;
  }
  return tMsg({ key: m.key, params });
}

export const groupText = (cards: readonly Card[]): string => cardText(cards[0]!) + cards.slice(1).map((c) => rankText(c[0] as Rank)).join("");

const stat = (label: string, value: string, testid: string, sub?: string): HTMLElement =>
  h("div", { class: "stat" }, h("div", { class: "stat-label" }, label), h("div", { class: "stat-value", testid: testid }, value), sub ? h("div", { class: "stat-sub" }, sub) : null);

function row(label: string, cells: (string | Node)[], cls = ""): HTMLElement {
  return h("tr", { class: cls }, h("th", { scope: "row" }, suited(label)), cells.map((c) => h("td", {}, c)));
}

function sampleDetails(a: Analysis, run: RunView, scoring: Scoring): HTMLElement {
  const chunks = run.solved?.chunks ?? [];
  const cpuMs = chunks.reduce((n, c) => n + c.dealMs + c.solveMs, 0);
  const dl = h("dl", { class: "kv", testid: "sample-details" });
  const add = (k: string, v: string, id: string): void => void dl.append(h("dt", {}, k), h("dd", { testid: id }, v));
  add(t("sample.n"), String(a.sample.n), "sample-n");
  add(t("sample.acceptance"), `${pct(a.sample.acceptanceRate)}%`, "sample-acceptance");
  add(t("sample.relaxations"), a.sample.relaxations.length ? a.sample.relaxations.join(", ") : t("sample.none"), "sample-relaxations");
  add(t("sample.seed"), String(a.sample.seed), "sample-seed");
  add(t("sample.msPerDeal"), a.sample.n ? (cpuMs / a.sample.n).toFixed(1) : "-", "sample-ms");
  add(t("sample.wall"), `${(run.wallMs / 1000).toFixed(1)} s`, "sample-wall");
  add(t("sample.akProof"), a.sample.akProof ? t("sample.on") : t("sample.off"), "sample-akproof");
  add(t("sample.unmatched"), String(a.unmatchedCalls), "sample-unmatched");
  const w = a.explanation.weights;
  const dec = a.explanation.decision;
  if (dec) add(t("sample.scheme"), t("sample.schemeValue", { k: dec.noiseK }), "sample-weights");
  else add(t("sample.weights"), `${Math.round(w.dd * 100)}% / ${Math.round(w.rules * 100)}%`, "sample-weights");
  add(t("sample.metric"), w.metric.toUpperCase() === scoring ? t(`unit.${scoring.toLowerCase()}`) : `${w.metric} (${t(`unit.${scoring.toLowerCase()}`)})`, "sample-metric");
  return dl;
}

function leadTable(a: Analysis, userCard: Card, scoring: Scoring, defeatOnly: boolean): HTMLElement {
  const unit = scoring === "IMP" ? t("unit.imp") : t("unit.mp");
  const head = h("tr", {}, h("th", {}, t("res.col.lead")), h("th", {}, t("res.col.pdef")), defeatOnly ? null : h("th", {}, t("res.col.edef")), h("th", {}, `${t("res.col.loss")} (${unit})`));
  const rows = a.rate.options.map((o, i) => {
    const mine = o.cards.includes(userCard);
    const cls = [mine ? "user" : "", i === 0 ? "best" : ""].join(" ").trim();
    return h(
      "tr",
      { class: cls, testid: `lead-row-${o.card}` },
      h("td", {}, suited(groupText(o.cards))),
      h("td", {}, `${pct(o.pDef)}%`),
      defeatOnly ? null : h("td", {}, trick(o.eDef)),
      h("td", {}, scoring === "IMP" ? o.loss.toFixed(2) : pct(o.loss)),
    );
  });
  return h("div", { class: "table-wrap" }, h("table", { class: "grid", testid: "lead-table" }, h("thead", {}, head), h("tbody", {}, rows)));
}

function principleText(p: PrincipleResult): string | DocumentFragment {
  return p.kind === "rule" ? ruleText(p.rule.ruleId, p.rule.text) : suited(renderMsg(p.msg));
}

function textbook(a: Analysis, userCard: Card): HTMLElement {
  const rules = a.explanation.rules;
  if (rules.length === 0) {
    const p = derivePrinciple(a, userCard, isBestLead(a, userCard));
    return h(
      "div",
      { testid: "rules-list" },
      h("p", { class: "muted" }, t("res.principleFallbackNote")),
      h("p", { class: "rule tip" }, h("span", { class: "rule-text" }, principleText(p))),
    );
  }
  return h(
    "ul",
    { class: "rules", testid: "rules-list" },
    rules.map((r) =>
      h(
        "li",
        { class: `rule ${r.relation}`, testid: `rule-${r.ruleId}` },
        h("div", {}, h("strong", {}, r.ruleId), " · ", t(`res.relation.${r.relation}`), " · ", t(`res.evidence.${r.evidence}`), r.book ? h("span", { class: "muted source" }, ` · ${r.page ? t("res.source.page", { book: r.book, page: r.page }) : r.book}`) : null),
        h("div", { class: "rule-text" }, ruleText(r.ruleId, r.text)),
      ),
    ),
  );
}

/** Verdict keys that mean the user's card is (one of) the best leads. */
const BEST_VERDICTS = new Set(["explain.verdict.best", "explain.verdict.equalBest", "explain.verdict.ddBest", "explain.verdict.noiseRule"]);

export const isBestLead = (a: Analysis, userCard: Card): boolean => BEST_VERDICTS.has(a.explanation.verdict.key) || (a.rate.options[0]?.cards.includes(userCard) ?? false);

function band(a: Analysis, userCard: Card): "best" | "good" | "mid" | "bad" {
  if (isBestLead(a, userCard)) return "best";
  const r = a.rate.ratingPct;
  return r >= 80 ? "good" : r >= 50 ? "mid" : "bad";
}

/** Rules score at or below this means no lead rule speaks for the option; at or above SUPPORTED one does. */
const UNSUPPORTED = 0.1;
const SUPPORTED = 0.5;

/**
 * Item 4: the double-dummy best lead has no rule behind it while another lead does. Double dummy defenders never guess,
 * so such a lead (an unsupported ace, a short-suit stab) often scores better than it plays at the table.
 */
export function ddOnlyWarning(a: Analysis): { best: Card[]; alt: Card[] } | null {
  const opts = a.rate.options;
  const best = opts[0];
  if (!best || best.sR > UNSUPPORTED) return null;
  const alt = opts.find((o) => o.sR >= SUPPORTED);
  return alt ? { best: best.cards, alt: alt.cards } : null;
}

/**
 * When the double-dummy top option breaks a hard STD-* rule (or lacks rule backing),
 * pair it with the highest-ranked standard-clean alternative and their real DD defeat percentages.
 */
export function standardVsDdComparison(a: Analysis): { best: Card[]; bestPct: string; alt: Card[]; altPct: string; diffPct: string } | null {
  const opts = a.rate.options;
  const best = opts[0];
  if (!best) return null;
  const hits = a.rate.allHits.filter((h) => h.kind === "avoid" && h.ruleId.startsWith("STD-"));
  const breaksStd = (cards: readonly Card[]): boolean => hits.some((h) => h.cards.some((c) => cards.includes(c)));
  if (!breaksStd(best.cards)) return null;
  const alt = opts.slice(1).find((o) => !breaksStd(o.cards) && o.sR >= SUPPORTED) ?? opts.slice(1).find((o) => !breaksStd(o.cards));
  if (!alt) return null;
  const diff = Math.max(0, best.pDef - alt.pDef);
  return { best: best.cards, bestPct: pct(best.pDef), alt: alt.cards, altPct: pct(alt.pDef), diffPct: pct(diff) };
}

/** The gap in the deciding metric's own unit: P(defeat) in percentage points, tricks, or IMPs. */
function gapText(metric: string, x: number): string {
  return metric === "Pdef" ? t("res.trust.unit.pdef", { x: pct(x) }) : metric === "Edef" ? t("res.trust.unit.tricks", { x: x.toFixed(2) }) : t("res.trust.unit.imp", { x: x.toFixed(2) });
}

/** Item "more legit": how this verdict was reached and how sure it is, in plain words, with the evidence the engine has. */
function trustView(a: Analysis, userCard: Card): HTMLElement {
  const d = a.explanation.decision;
  const n = a.sample.n;
  const lines: (string | DocumentFragment)[] = [t("res.trust.solver", { n })];
  if (d) {
    const best = cardText(d.top);
    if (a.sample.adaptive?.capped) lines.push(t("res.trust.nearTie", { n }));
    else if (d.userStatus === "outside") lines.push(suited(t("res.trust.clear", { best, gap: gapText(d.metric, d.gap), se: gapText(d.metric, d.gapSe), k: d.noiseK })));
    else if (d.userStatus === "noise") lines.push(suited(t("res.trust.tie", { card: cardText(userCard), best })));
    else lines.push(t(a.sample.adaptive ? "res.trust.topClear" : "res.trust.top"));
  }
  lines.push(t("res.trust.seed", { seed: a.sample.seed }));
  return h("div", { class: "trust", testid: "trust" }, h("ul", {}, lines.map((x) => h("li", {}, x))));
}

const SEAT_ORDER = ["N", "E", "S", "W"] as const;

function dealView(d: SampleDeal, leader: string, userCard: Card, bestCard: Card, need: number): HTMLElement {
  const same = userCard === bestCard;
  const caption = same
    ? t(d.userTricks >= need ? "res.deals.bestBeats" : "res.deals.bestFails", { card: cardText(userCard) })
    : t(`res.deals.${d.kind}`, { card: cardText(userCard), best: cardText(bestCard) });
  const tricks = same
    ? t("res.deals.tricksOne", { card: cardText(userCard), u: d.userTricks, need })
    : t("res.deals.tricks", { card: cardText(userCard), best: cardText(bestCard), u: d.userTricks, b: d.bestTricks, need });
  const hands = SEAT_ORDER.map((seat) =>
    h(
      "div",
      { class: `deal-hand ${seat === leader ? "you" : ""}` },
      h("span", { class: "deal-seat" }, seatName(seat), seat === leader ? ` (${t("res.deals.you")})` : ""),
      h("span", { class: "deal-cards" }, suited(handText(d.deal[seat]))),
    ),
  );
  return h("li", { class: `deal ${d.kind}` }, h("p", {}, h("strong", {}, suited(caption))), h("p", { class: "muted" }, suited(tricks)), h("div", { class: "deal-hands" }, hands));
}

function sampleDealsView(a: Analysis, run: RunView, userCard: Card): HTMLElement | null {
  const solved = run.solved;
  if (!solved || solved.dd.length === 0) return null;
  const need = 8 - a.contract.level;
  const bestCard = a.rate.options[0]?.cards.includes(userCard) ? userCard : a.rate.bestCard;
  const picks = pickSampleDeals(solved.deals, solved.dd, userCard, bestCard, need);
  if (picks.length === 0) return null;
  return h("div", { testid: "sample-deals" }, h("ul", { class: "deals" }, picks.map((d) => dealView(d, a.leader, userCard, bestCard, need))));
}

/** Phones see the verdict and fold the rest; wide screens open the folds. */
const wide = (): boolean => typeof matchMedia === "function" && matchMedia("(min-width: 901px)").matches;

function fold(title: string, testid: string, openDefault: boolean, ...content: (Node | string | null)[]): HTMLElement {
  return h("details", { class: "fold", testid, open: openDefault }, h("summary", {}, title), h("div", { class: "fold-body" }, content));
}

export function renderResults(inp: ResultsInput): HTMLElement {
  const { run, userCard, scoring, defeatOnly } = inp;
  const root = h("section", { class: "panel results", testid: "results" }, h("h2", {}, t("res.title")));
  const next = (): HTMLElement => h("button", { type: "button", class: "primary next", testid: "next-btn", onclick: () => inp.onNext() }, t("res.next"));
  if (run.status === "impossible") {
    root.append(h("p", { class: "error", testid: "impossible-msg" }, t("res.impossible")));
    if (run.conflicts.length > 0) root.append(h("h3", {}, t("res.conflicts")), h("ul", { class: "conflicts" }, run.conflicts.map((c) => h("li", {}, c))));
    root.append(next());
    return root;
  }
  if (run.status === "error") {
    root.append(h("p", { class: "error", testid: "error-msg" }, t("run.error", { message: run.message ?? "" })), next());
    return root;
  }
  const a = run.analysis;
  if (!a) {
    root.append(h("p", { class: "muted" }, t("run.running")));
    return root;
  }
  const few = a.sample.n < FEW_DEALS;
  const e = a.explanation;
  const r = a.rate;
  const body = h("div", { class: few ? "greyed" : "", testid: "results-body" });
  if (few) body.append(h("p", { class: "notice", testid: "few-deals" }, t("res.few", { min: FEW_DEALS })));
  if (run.status === "cancelled") body.append(h("p", { class: "notice" }, t("run.cancelled", { n: a.sample.n })));
  if (defeatOnly) body.append(h("p", { class: "muted" }, t("res.defeatOnlyNote")));

  // Item 6: one verdict first; the engine's own scores move into the details fold.
  const b = band(a, userCard);
  const mine = r.options.find((o) => o.cards.includes(userCard));
  const lossText =
    b === "best" || !mine
      ? t("res.isBest")
      : scoring === "IMP"
        ? t("res.behind.imp", { loss: mine.loss.toFixed(2), best: cardText(r.bestCard) })
        : t("res.behind.mp", { loss: pct(mine.loss), best: cardText(r.bestCard) });
  const shareBtn = inp.onShare
    ? h("button", { type: "button", class: "share-btn", testid: "share-btn", onclick: () => inp.onShare!() }, inp.shareCopied ? t("share.copied") : t("share.btn"))
    : null;
  body.append(
    h(
      "div",
      { class: `verdict-banner ${b}`, testid: "rating-box" },
      h(
        "div",
        { class: "verdict-main" },
        h("div", { class: "verdict-band", testid: "verdict-band" }, t(`res.band.${b}`)),
        h("div", { class: "verdict-loss" }, suited(lossText)),
        h("div", { class: "bar" }, h("div", { class: "bar-fill", style: `width:${r.ratingPct}%` })),
      ),
      h("div", { class: "verdict-score" }, h("div", { class: "stat-label" }, suited(t("res.rating", { card: cardText(userCard) }))), h("div", { class: "rating-value", testid: "rating" }, gradeNumber(r.ratingPct), h("span", { class: "rating-scale" }, "/10"))),
    ),
    h("div", { class: "row next-row" }, next(), shareBtn, h("span", { class: "muted" }, t("quiz.shortcut"))),
  );

  const ddVsStd = standardVsDdComparison(a);
  if (ddVsStd) {
    body.append(
      h(
        "p",
        { class: "notice warn dd-vs-standard", testid: "dd-vs-standard" },
        suited(t("res.ddVsStandard", { best: groupText(ddVsStd.best), bestPct: ddVsStd.bestPct, alt: groupText(ddVsStd.alt), altPct: ddVsStd.altPct, diffPct: ddVsStd.diffPct })),
      ),
    );
  } else {
    const warn = ddOnlyWarning(a);
    if (warn) body.append(h("p", { class: "notice warn", testid: "dd-only" }, suited(t("res.ddOnly", { best: groupText(warn.best), alt: groupText(warn.alt) }))));
  }

  const stdViolation = e.rules.find((rl) => rl.relation === "against" && rl.ruleId.startsWith("STD-"));
  const principle = derivePrinciple(a, userCard, isBestLead(a, userCard));
  const unifiedStd = Boolean(stdViolation && principle.kind === "rule" && principle.rule.ruleId === stdViolation.ruleId);

  body.append(
    h("div", { class: "verdict", testid: "verdict" }, h("p", {}, h("strong", {}, suited(renderMsg(e.verdict)))), h("p", {}, suited(renderMsg(e.defeat))), h("p", {}, suited(renderMsg(e.best)))),
    ...(!defeatOnly && r.pDefBest <= 0.05 ? [h("p", { class: "notice low-defeat", testid: "low-defeat-note" }, t("res.lowDefeat"))] : []),
    ...(stdViolation && !unifiedStd
      ? [
          h(
            "p",
            { class: "notice warn standard-warning", testid: "standard-warning" },
            suited(t("res.standardWarning", { card: cardText(userCard), rule: ruleText(stdViolation.ruleId, stdViolation.text) })),
          ),
        ]
      : []),
    h(
      "div",
      { class: `principle-box ${unifiedStd ? "standard-warning" : ""}`.trim(), testid: "principle-box" },
      h("span", { class: "principle-label" }, unifiedStd ? suited(t("res.standardPrinciple", { card: cardText(userCard) })) : t("res.principle")),
      h("span", { class: "principle-text" }, principleText(principle)),
    ),
  );
  if (e.cardAdvice) body.append(h("p", { class: "notice warn card-advice", testid: "card-advice-banner" }, suited(renderMsg(e.cardAdvice))));
  for (const x of e.biases) body.append(h("p", { class: "muted" }, renderMsg(x)));
  if (!defeatOnly) {
    const deals = sampleDealsView(a, run, userCard);
    if (deals) body.append(fold(t("res.deals.title"), "fold-deals", wide(), deals));
  }
  const group = r.options.find((o) => o.cards.length > 1);
  body.append(
    fold(
      t("res.table"),
      "fold-table",
      false,
      leadTable(a, userCard, scoring, defeatOnly),
      group ? h("p", { class: "muted", testid: "equiv-note" }, suited(t("res.equivNote", { example: groupText(group.cards) }))) : null,
    ),
    fold(
      t("res.fold.why"),
      "fold-why",
      false,
      h("h3", {}, t("res.cardNote")),
      h("p", { testid: "card-note" }, suited(e.cardAdvice ? renderMsg(e.cardAdvice) : t("res.cardOk"))),
      e.signal ? h("p", { testid: "signal-note" }, renderMsg(e.signal)) : null,
      h("h3", {}, t("res.textbook")),
      textbook(a, userCard),
    ),
    fold(t("res.trust.title"), "fold-trust", false, trustView(a, userCard)),
  );

  body.append(
    h(
      "details",
      { class: "engine-details", testid: "engine-details" },
      h("summary", {}, t("res.details")),
      h(
        "div",
        { class: "rating-row" },
        stat(t("res.sDD"), `${Math.round(r.sDD * 100)}%`, "sdd", e.decision ? t("res.ddDecides") : t("res.weightNote", { w: Math.round(e.weights.dd * 100) })),
        stat(t("res.sR"), `${Math.round(r.sREffective * 100)}%`, "sr", e.decision ? t("res.rulesTieBreak") : t("res.weightNote", { w: Math.round(e.weights.rules * 100) })),
      ),
      h("h3", {}, t("res.compare")),
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "grid" },
          h("thead", {}, h("tr", {}, h("th", {}), h("th", {}, t("res.col.pdef")), defeatOnly ? null : h("th", {}, t("res.col.edef")))),
          h(
            "tbody",
            {},
            row(`${t("res.yourLead")} ${cardText(userCard)}`, [h("span", { testid: "pdef-user" }, `${pct(r.pDefUser)}%`), ...(defeatOnly ? [] : [h("span", { testid: "edef-user" }, trick(r.eDefUser))])], "user"),
            row(`${t("res.bestLead")} ${cardText(r.bestCard)}`, [h("span", { testid: "pdef-best" }, `${pct(r.pDefBest)}%`), ...(defeatOnly ? [] : [h("span", { testid: "edef-best" }, trick(r.eDefBest))])], "best"),
          ),
        ),
      ),
      h("h3", {}, t("res.top3")),
      h("ol", { class: "top3", testid: "top3" }, r.top.map((o, i) => h("li", { testid: `top-lead-${i}` }, suited(groupText(o.cards)), ` — ${pct(o.pDef)}%`, defeatOnly ? "" : `, ${trick(o.eDef)}`))),
      h("h3", {}, t("sample.title")),
      sampleDetails(a, run, scoring),
      e.notes.length > 0 ? h("ul", { class: "muted notes" }, e.notes.map((n) => h("li", {}, renderMsg(n)))) : null,
    ),
  );
  root.append(body);
  return root;
}

export function renderAbout(): HTMLElement {
  return h(
    "details",
    { class: "panel about", testid: "about-panel" },
    h("summary", {}, t("about.title")),
    h("ul", {}, ["about.method", "about.validation", "about.limit1", "about.limit2", "about.limit3", "about.local", "about.counts"].map((k) => h("li", {}, t(k)))),
  );
}
