import { assemble } from "../dd/assemble.ts";
import { createBrowserPool } from "../dd/browser-pool.ts";
import { CHUNK_SIZE } from "../dd/job.ts";
import type { PoolResult } from "../dd/pool.ts";
import { transposeToWest } from "../engine/contract.ts";
import { RANKS, SEATS, SUITS } from "../engine/types.ts";
import type { Call, Card, Seat, Suit, Vul } from "../engine/types.ts";
import { analyse, analyseSolved, defaultRulebook, needsMoreDeals, planFor, prepare, solveAdaptive } from "../lead/analyse.ts";
import type { AnalyseSettings, LeadProblem, Prepared } from "../lead/analyse.ts";
import { weightsFor } from "../lead/config.ts";
import { getLang, loadLang, setLang, t } from "../i18n/i18n.ts";
import type { Lang } from "../i18n/i18n.ts";
import type { Scoring } from "../rules/types.ts";
import { ALL_BIDS, checkAuction, checkProblem, legalCalls } from "./auction.ts";
import { playPathFor, trackPage } from "./analytics.ts";
import type { ProblemCheck } from "./auction.ts";
import { dailySeed, formatDailyLabel, formatProblemHash, localDateKey, parseProblemHash } from "./daily.ts";
import { h, suited, suitClass } from "./dom.ts";
import { callText, contractText, formatAuction, formatHand, gradeText, rankText, SUIT_SYMBOL, seatName, sideName, sortCards } from "./format.ts";
import { carry } from "./motion.ts";
import { generateProblem } from "./random.ts";
import type { RandomProblem } from "./random.ts";
import { ratingBar } from "./rating-bar.ts";
import { isBestLead, renderAbout, renderMsg, renderResults } from "./results.ts";
import type { RunView } from "./results.ts";
import { OPPONENT_SYSTEM, PARTNERSHIP_SYSTEM, profilesFor } from "./systems.ts";
import { FAMILIES, average, emptyStats, familyOf, loadStats, record, saveStats, weakest } from "./stats.ts";
import type { Stats } from "./stats.ts";
import { parseAuctionText, parseHandText } from "./text.ts";
import { generateThemedProblem, partnerOvercalled, THEMES } from "./themes.ts";
import type { Theme } from "./themes.ts";

/** First solve of a problem; more deals are added automatically while the two best leads are within noise (lead-config.json "adaptive"). */
const DEALS_DEFAULT = 200;
const DEALS_REFINED = 1000;
const POOL_SIZE = 4;
const WARMUP_DELAY_MS = 350;
const CLUB_INSTAGRAM = "https://www.instagram.com/oamh_bridge/";
const PITHELO_URL = "https://pithelo.com/#tools";
const VULS: [Vul, string][] = [["none", "vul.none"], ["NS", "vul.NS"], ["EW", "vul.EW"], ["both", "vul.all"]];

interface State {
  hand: Card[];
  auction: Call[];
  dealer: Seat;
  vul: Vul;
  scoring: Scoring;
  userCard: Card | null;
  seed: number;
  defeatOnly: boolean;
  disciplined: boolean;
  disciplinedTouched: boolean;
  /** null = the weights table default for the contract. */
  wDD: number | null;
  random: RandomProblem | null;
  randomFailed: boolean;
  /** The first card picked for this problem: only that lead counts towards the progress panel. */
  firstPick: Card | null;
  recorded: boolean;
  theme: Theme;
  isDaily: boolean;
  dailyDate: string;
  fromShare: boolean;
  shareCopied: boolean;
}

interface Derived {
  check: ProblemCheck;
  dealer: Seat;
  vul: Vul;
  transposed: boolean;
  prep: Prepared | null;
  autoAk: boolean;
  slam: boolean;
  defaultDD: number;
  weightsContext: string;
}

interface Cache {
  key: string;
  solved: PoolResult;
}

interface BgJob {
  kind: "current" | "next";
  key: string;
  problem: RandomProblem;
  theme: Theme;
  scoring: Scoring;
  controller: AbortController;
  promise: Promise<PoolResult>;
  done: PoolResult | null;
  partial: PoolResult | null;
  error: unknown;
  onChunk: ((p: PoolResult) => void) | null;
  adopted: boolean;
}

const fresh = (): State => ({
  hand: ["AS", "7S", "JH", "8H", "7H", "6H", "3H", "QD", "JD", "5D", "4D", "9C", "3C"],
  auction: ["1N", "P", "3N", "P", "P", "P"],
  dealer: "S",
  vul: "none",
  scoring: "IMP",
  userCard: null,
  seed: 1,
  defeatOnly: false,
  disciplined: false,
  disciplinedTouched: false,
  wDD: null,
  random: null,
  randomFailed: false,
  firstPick: null,
  recorded: false,
  theme: "all",
  isDaily: false,
  dailyDate: localDateKey(),
  fromShare: false,
  shareCopied: false,
});

const randomSeed = (): number => Math.floor(Math.random() * 1_000_000_000);
/** Seeds tried one after another when a seed yields no usable problem. */
const SEED_TRIES = 20;

const idleRun = (): RunView => ({ status: "idle", targetDeals: DEALS_DEFAULT, wallMs: 0, conflicts: [] });

/** Defence-side conflicts the constraint inference reported, for the impossible-constraints message. */
const conflictsOf = (prep: Prepared): string[] => SEATS.flatMap((s) => prep.job.constraints[s].conflicts.map((c) => `${seatName(s)}: ${c}`));

function dealKeyFor(hand: readonly Card[], auction: readonly Call[], dealer: Seat, vul: Vul, seed: number, defeatOnly: boolean, slamDisc: boolean | null): string {
  return JSON.stringify([sortCards(hand), auction, dealer, vul, seed, defeatOnly, slamDisc]);
}

const narrow = (): boolean => typeof matchMedia === "function" && matchMedia("(max-width: 900px)").matches;
const scrollBehavior = (): ScrollBehavior => (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

function scrollToTop(): void {
  window.scrollTo?.({ top: 0, behavior: scrollBehavior() });
}

export function mountApp(root: HTMLElement): void {
  const state = fresh();
  let stats: Stats = loadStats();
  let run = idleRun();
  let derived: Derived;
  let cache: Cache | null = null;
  let runId = 0;
  let controller: AbortController | null = null;
  let pool: ReturnType<typeof createBrowserPool> | null = null;
  let bgJob: BgJob | null = null;
  let bgTimer: ReturnType<typeof setTimeout> | null = null;
  let shareTimer: ReturnType<typeof setTimeout> | null = null;
  /** A lead was picked and its verdict has not been scrolled into view yet. */
  let verdictUnseen = false;

  const todaySeed = (dateKey: string): number => dailySeed(dateKey, PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM);

  // Elements that survive refreshes (inputs, controls) are created per mount; the rest are rebuilt from state.
  let handInput: HTMLInputElement;
  let auctionInput: HTMLInputElement;
  let dealerSelect: HTMLSelectElement;
  let vulSelect: HTMLSelectElement;
  let scoringSelect: HTMLSelectElement;
  let seedInput: HTMLInputElement;
  let defeatBox: HTMLInputElement;
  let discBox: HTMLInputElement;
  let discNote: HTMLElement;
  let slider: HTMLInputElement;
  let sliderValue: HTMLElement;
  let sliderNote: HTMLElement;
  let sliderRow: HTMLElement;
  let resetWBtn: HTMLButtonElement;
  let dailyBtn: HTMLButtonElement;
  let progress: HTMLElement;
  let rerunBtn: HTMLButtonElement;
  let refineBtn: HTMLButtonElement;
  let cancelBtn: HTMLButtonElement;
  const slot: Record<"handErrors" | "count" | "picker" | "auctionErrors" | "bidBox" | "contract" | "random" | "hand" | "results" | "headline" | "progress" | "chip" | "themes", HTMLElement> = {} as never;

  const slam = (): boolean => (derived.check.contract?.level ?? 0) >= 6;

  function problem(): LeadProblem | null {
    const c = derived.check;
    if (c.errors.length > 0 || c.handErrors.length > 0 || !c.leader || !state.userCard || !state.hand.includes(state.userCard)) return null;
    return { hand: state.hand, auction: state.auction, dealer: derived.dealer, vul: derived.vul, scoring: state.scoring, userCard: state.userCard, profiles: profilesFor(c.leader) };
  }

  function settings(deals: number, adaptive = false): AnalyseSettings {
    const s = slam();
    return {
      adaptive,
      mode: state.wDD === null ? "new" : "blend",
      deals,
      seed: state.seed,
      dealTimeoutMs: 10000,
      disciplined: s && state.disciplined,
      akProof: s ? state.disciplined : undefined,
      defeatOnly: state.defeatOnly,
      weights: state.wDD === null ? undefined : { dd: state.wDD, rules: 1 - state.wDD },
    };
  }

  function recompute(): void {
    const raw = checkProblem(state.hand, state.auction, state.dealer);
    let dealer = state.dealer;
    let vul = state.vul;
    let transposed = false;
    let check = raw;
    if (raw.errors.length === 0 && raw.contract && raw.leader) {
      const tr = transposeToWest(state.dealer, state.vul, raw.leader);
      dealer = tr.dealer;
      vul = tr.vul;
      transposed = tr.shift !== 0;
      if (transposed) check = checkProblem(state.hand, state.auction, dealer);
    }
    let prep: Prepared | null = null;
    if (check.errors.length === 0 && check.handErrors.length === 0 && check.leader) {
      try {
        prep = prepare({ hand: state.hand, auction: state.auction, dealer, vul, scoring: state.scoring, userCard: state.hand[0]!, profiles: profilesFor(check.leader) }, { deals: DEALS_DEFAULT, seed: state.seed, dealTimeoutMs: 10000, disciplined: false });
      } catch {
        prep = null;
      }
    }
    let defaultDD = 0.7;
    let weightsContext = "";
    if (prep) {
      const w = weightsFor(defaultRulebook().config, { contractType: prep.ctx.contractType, levelClass: prep.ctx.levelClass, scoring: state.scoring, sacrifice: prep.ctx.features.has("sacrifice") });
      defaultDD = w.dd;
      weightsContext = w.context;
    }
    derived = { check, dealer, vul, transposed, prep, autoAk: prep?.akProof ?? false, slam: (check.contract?.level ?? 0) >= 6, defaultDD, weightsContext };
    if (!state.disciplinedTouched) state.disciplined = derived.autoAk;
  }

  function dealKey(): string {
    return dealKeyFor(state.hand, state.auction, derived.dealer, derived.vul, state.seed, state.defeatOnly, slam() ? state.disciplined : null);
  }

  function currentRandomProblem(): RandomProblem | null {
    if (state.random) return state.random;
    const c = derived.check;
    if (c.errors.length > 0 || c.handErrors.length > 0 || !c.leader) return null;
    return {
      seed: state.seed,
      deal: { N: [], E: [], S: [], W: [] },
      dealer: derived.dealer,
      vul: derived.vul,
      auction: state.auction,
      leader: c.leader,
      hand: state.hand,
      rules: state.auction.map(() => null),
    };
  }

  // ---- analysis & background pre-solving ----------------------------------------------------------------------------

  function clearBgTimer(): void {
    if (bgTimer !== null) {
      clearTimeout(bgTimer);
      bgTimer = null;
    }
  }

  function stopBg(): void {
    clearBgTimer();
    if (bgJob) {
      const job = bgJob;
      bgJob = null;
      job.onChunk = null;
      if (!job.done) job.controller.abort();
    }
  }

  function stop(): void {
    runId++;
    const ctl = controller;
    controller = null;
    if (bgJob && bgJob.controller === ctl) bgJob = null;
    ctl?.abort();
  }

  function contiguous(solved: PoolResult): PoolResult {
    let k = 0;
    while (k < solved.chunks.length && solved.chunks[k]!.chunk === k) k++;
    return assemble(solved.chunks.slice(0, k), k * CHUNK_SIZE, solved.stage, false);
  }

  function rerate(p: LeadProblem): void {
    const s = settings(Math.max(DEALS_DEFAULT, cache!.solved.deals.length), true);
    const prep = prepare(p, s);
    const analysis = analyseSolved(p, s, prep, cache!.solved);
    run = { ...run, status: "done", analysis, solved: cache!.solved, message: undefined, conflicts: [] };
  }

  function startBg(kind: "current" | "next", rp: RandomProblem, theme: Theme): void {
    if (run.status === "running" || bgJob || state.defeatOnly) return;
    const c = checkAuction(rp.auction, rp.dealer);
    if (!c.contract || !c.leader) return;
    const isSlam = c.contract.level >= 6;
    const leadProb: LeadProblem = {
      hand: rp.hand,
      auction: rp.auction,
      dealer: rp.dealer,
      vul: rp.vul,
      scoring: state.scoring,
      userCard: rp.hand[0]!,
      profiles: profilesFor(c.leader),
    };
    const book = defaultRulebook();
    let prep: Prepared;
    try {
      prep = prepare(leadProb, { deals: DEALS_DEFAULT, seed: rp.seed, dealTimeoutMs: 10000, disciplined: false, adaptive: true }, book);
    } catch {
      return;
    }
    const key = dealKeyFor(rp.hand, rp.auction, rp.dealer, rp.vul, rp.seed, state.defeatOnly, isSlam ? prep.akProof : null);
    if (cache?.key === key) return;
    const ctl = new AbortController();
    pool ??= createBrowserPool(POOL_SIZE);
    const plan = planFor(book, true);
    const job: BgJob = {
      kind,
      key,
      problem: rp,
      theme,
      scoring: state.scoring,
      controller: ctl,
      promise: Promise.resolve({} as PoolResult),
      done: null,
      partial: null,
      error: null,
      onChunk: null,
      adopted: false,
    };
    bgJob = job;
    job.promise = solveAdaptive(prep, pool, {
      deals: DEALS_DEFAULT,
      plan,
      items: [{ p: leadProb, prep }],
      book,
      signal: ctl.signal,
      onProgress: (partial) => {
        if (ctl.signal.aborted) return;
        job.partial = partial;
        job.onChunk?.(partial);
      },
    })
      .then((solved) => {
        if (!ctl.signal.aborted && bgJob === job) {
          job.done = contiguous(solved);
        }
        return solved;
      })
      .catch((err) => {
        job.error = err;
        if (bgJob === job && !job.adopted) bgJob = null;
        throw err;
      });
    // Prevent unhandled rejection when a background job isn't adopted.
    job.promise.catch(() => {});
  }

  function scheduleWarmup(): void {
    clearBgTimer();
    if (state.userCard || run.status !== "idle" || bgJob || state.defeatOnly) return;
    const rp = currentRandomProblem();
    if (!rp) return;
    const key = dealKey();
    if (cache?.key === key) return;
    bgTimer = setTimeout(() => {
      bgTimer = null;
      if (state.userCard || run.status !== "idle" || bgJob) return;
      const latest = currentRandomProblem();
      if (latest && dealKey() === key) startBg("current", latest, state.theme);
    }, WARMUP_DELAY_MS);
  }

  function startPrefetchNext(): void {
    if (bgJob || run.status === "running" || state.defeatOnly) return;
    const nextRp = generateThemedProblem(state.theme, randomSeed(), PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM, 80);
    if (!nextRp) return;
    startBg("next", nextRp, state.theme);
  }

  async function adoptBg(job: BgJob, p: LeadProblem): Promise<void> {
    if (controller === job.controller) runId++;
    else stop();
    const id = runId;
    const t0 = performance.now();
    job.adopted = true;
    controller = job.controller;
    const key = job.key;
    const makePartialAnalysis = (partial: PoolResult) => {
      const s = settings(Math.max(DEALS_DEFAULT, partial.deals.length), true);
      const prep = prepare(p, s);
      return analyseSolved(p, s, prep, partial);
    };
    run = {
      status: "running",
      targetDeals: DEALS_DEFAULT,
      wallMs: 0,
      conflicts: [],
      solved: job.partial ?? undefined,
      analysis: job.partial ? makePartialAnalysis(job.partial) : undefined,
    };
    refreshControls();
    refreshResults();
    job.onChunk = (partial) => {
      if (id !== runId) return;
      try {
        run = { ...run, status: "running", analysis: makePartialAnalysis(partial), solved: partial, wallMs: performance.now() - t0 };
      } catch {
        return;
      }
      refreshControls();
      refreshResults();
    };
    try {
      const solved = await job.promise;
      if (id !== runId) return;
      if (bgJob === job) bgJob = null;
      controller = null;
      const full = contiguous(solved);
      cache = { key, solved: full };
      const s = settings(Math.max(DEALS_DEFAULT, full.deals.length), true);
      const prep = prepare(p, s);
      const res = analyseSolved(p, s, prep, full);
      run = { status: job.controller.signal.aborted ? "cancelled" : "done", targetDeals: DEALS_DEFAULT, wallMs: performance.now() - t0, analysis: res, solved: full, conflicts: [] };
      maybeRecord();
      if (run.status === "done") startPrefetchNext();
    } catch (e) {
      if (id !== runId) return;
      if (bgJob === job) bgJob = null;
      controller = null;
      const message = e instanceof Error ? e.message : String(e);
      if (job.controller.signal.aborted) run = idleRun();
      else if (message.startsWith("no deals could be generated")) run = { status: "impossible", targetDeals: DEALS_DEFAULT, wallMs: performance.now() - t0, conflicts: derived.prep ? conflictsOf(derived.prep) : [] };
      else run = { status: "error", targetDeals: DEALS_DEFAULT, wallMs: performance.now() - t0, message, conflicts: [] };
    }
    refreshControls();
    refreshResults();
  }

  async function start(p: LeadProblem, deals: number, previous?: PoolResult, adaptive = false): Promise<void> {
    stopBg();
    stop();
    const id = runId;
    const ctl = new AbortController();
    controller = ctl;
    const t0 = performance.now();
    run = { status: "running", targetDeals: deals, wallMs: 0, conflicts: [], analysis: previous ? run.analysis : undefined, solved: previous };
    refreshControls();
    refreshResults();
    pool ??= createBrowserPool(POOL_SIZE);
    const key = dealKey();
    const s = settings(deals, adaptive);
    try {
      const res = await analyse(p, pool, {
        settings: s,
        signal: ctl.signal,
        previous,
        onProgress: (a) => {
          if (id !== runId) return;
          run = { ...run, status: "running", analysis: a, solved: a.solved, wallMs: performance.now() - t0 };
          refreshControls();
          refreshResults();
        },
      });
      if (id !== runId) return;
      controller = null;
      cache = { key, solved: contiguous(res.solved) };
      run = { status: ctl.signal.aborted ? "cancelled" : "done", targetDeals: deals, wallMs: performance.now() - t0, analysis: res, solved: res.solved, conflicts: [] };
      maybeRecord();
      if (run.status === "done") startPrefetchNext();
    } catch (e) {
      if (id !== runId) return;
      controller = null;
      const message = e instanceof Error ? e.message : String(e);
      if (ctl.signal.aborted) run = idleRun();
      else if (message.startsWith("no deals could be generated")) run = { status: "impossible", targetDeals: deals, wallMs: performance.now() - t0, conflicts: derived.prep ? conflictsOf(derived.prep) : [] };
      else run = { status: "error", targetDeals: deals, wallMs: performance.now() - t0, message, conflicts: [] };
    }
    refreshControls();
    refreshResults();
  }

  function evaluate(forceNew = false): void {
    const p = problem();
    if (!p) {
      stopBg();
      stop();
      run = idleRun();
    } else if (!forceNew && cache?.key === dealKey()) {
      stop();
      rerate(p);
      maybeRecord();
      const prep = prepare(p, settings(cache.solved.deals.length, true));
      if (state.wDD === null && !state.defeatOnly && cache.solved.deals.length < defaultRulebook().config.adaptive.cap && needsMoreDeals([{ p, prep }], cache.solved, defaultRulebook())) {
        void start(p, cache.solved.deals.length, cache.solved, true);
        return;
      }
      if (!bgJob) startPrefetchNext();
    } else if (!forceNew && bgJob && bgJob.key === dealKey()) {
      clearBgTimer();
      const job = bgJob;
      if (job.done) {
        bgJob = null;
        cache = { key: job.key, solved: job.done };
        rerate(p);
        maybeRecord();
        startPrefetchNext();
      } else {
        void adoptBg(job, p);
        return;
      }
    } else {
      void start(p, DEALS_DEFAULT, undefined, true);
      return;
    }
    refreshControls();
    refreshResults();
  }

  /** Item 3: the first lead of each problem goes into the progress panel once its analysis is done. */
  function maybeRecord(): void {
    const a = run.analysis;
    const c = derived.check.contract;
    if (run.status !== "done" || state.recorded || !a || !c || !state.firstPick || state.userCard !== state.firstPick) return;
    const overcall = c && derived.check.leader ? partnerOvercalled({ auction: state.auction, dealer: derived.dealer, leader: derived.check.leader }) : false;
    const dateKey = localDateKey();
    stats = record(stats, familyOf(c), a.rate.ratingPct, isBestLead(a, state.firstPick), {
      overcall,
      dateKey,
      daily: state.isDaily ? { seed: state.seed, card: state.firstPick } : undefined,
    });
    saveStats(stats);
    state.recorded = true;
    trackPage(playPathFor({ isDaily: state.isDaily, hasRandom: state.random !== null, fromShare: state.fromShare, theme: state.theme }));
    carry(slot.progress, refreshProgress);
    refreshDailyBtn();
  }

  // ---- state changes ------------------------------------------------------------------------------------------------

  /** Anything that changes the problem itself: the old lead and result no longer apply. */
  function problemChanged(keepBg = false): void {
    if (!keepBg) stopBg();
    stop();
    if (shareTimer !== null) {
      clearTimeout(shareTimer);
      shareTimer = null;
    }
    state.shareCopied = false;
    state.disciplinedTouched = false;
    state.userCard = null;
    state.firstPick = null;
    state.recorded = false;
    run = idleRun();
    recompute();
    carry(root, () => {
      refreshInput();
      refreshDailyBtn();
      refreshThemeBar();
      refreshControls();
      refreshResults();
    });
    if (!keepBg) scheduleWarmup();
  }

  /** A hand-made problem has no seed to share. */
  function clearHash(): void {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }

  function setHand(cards: Card[], fromInput: boolean): void {
    state.hand = cards;
    state.random = null;
    state.isDaily = false;
    state.fromShare = false;
    clearHash();
    if (!fromInput) handInput.value = formatHand(cards);
    problemChanged();
  }

  function setAuction(calls: Call[], fromInput: boolean): void {
    state.auction = calls;
    state.random = null;
    state.isDaily = false;
    state.fromShare = false;
    clearHash();
    if (!fromInput) auctionInput.value = formatAuction(calls);
    problemChanged();
  }

  function applyProblem(p: RandomProblem, hashTheme?: Theme, keepBg = false): void {
    state.seed = p.seed;
    seedInput.value = String(p.seed);
    state.randomFailed = false;
    state.random = p;
    state.hand = p.hand;
    state.auction = p.auction;
    state.dealer = p.dealer;
    state.vul = p.vul;
    handInput.value = formatHand(p.hand);
    auctionInput.value = formatAuction(p.auction);
    dealerSelect.value = p.dealer;
    vulSelect.value = p.vul;
    history.replaceState(null, "", formatProblemHash({ seed: p.seed, theme: hashTheme }));
    problemChanged(keepBg);
  }

  /** `tries` > 1 moves on to the next seeds when one gives no usable problem (the explicit "use this seed" path tries one). */
  function loadRandom(first: number, tries = 1, opts: { theme?: Theme; isDaily?: boolean; fromShare?: boolean } = {}): void {
    const theme = opts.theme ?? "all";
    let seed = first;
    let p = generateProblem(seed, PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM, theme === "slam");
    for (let i = 1; !p && i < tries; i++) p = generateProblem(++seed, PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM, theme === "slam");
    state.isDaily = Boolean(opts.isDaily);
    state.fromShare = Boolean(opts.fromShare);
    if (!p) {
      state.seed = first;
      seedInput.value = String(first);
      state.randomFailed = true;
      problemChanged();
      return;
    }
    applyProblem(p, theme === "slam" ? "slam" : "all");
  }

  function loadDaily(shouldScroll = true): void {
    const today = localDateKey();
    state.dailyDate = today;
    state.theme = "all";
    loadRandom(todaySeed(today), SEED_TRIES, { theme: "all", isDaily: true, fromShare: false });
    if (shouldScroll) scrollToTop();
  }

  function loadThemed(theme: Theme, shouldScroll = true): void {
    state.theme = theme;
    state.isDaily = false;
    state.fromShare = false;
    const p = generateThemedProblem(theme, randomSeed(), PARTNERSHIP_SYSTEM, OPPONENT_SYSTEM);
    if (!p) {
      state.randomFailed = true;
      problemChanged();
      return;
    }
    applyProblem(p, theme === "slam" ? "slam" : "all");
    if (shouldScroll) scrollToTop();
  }

  /** Item 2: straight on to a fresh random problem (consuming a prefetched next problem if ready), scrolled back to the top. */
  function nextProblem(shouldScroll = true): void {
    state.isDaily = false;
    state.fromShare = false;
    if (bgJob && bgJob.kind === "next" && bgJob.theme === state.theme && bgJob.scoring === state.scoring && !state.defeatOnly) {
      const job = bgJob;
      if (job.done) {
        bgJob = null;
        cache = { key: job.key, solved: job.done };
        applyProblem(job.problem, state.theme === "slam" ? "slam" : "all", true);
        if (shouldScroll) scrollToTop();
        return;
      }
      job.kind = "current";
      applyProblem(job.problem, state.theme === "slam" ? "slam" : "all", true);
      if (shouldScroll) scrollToTop();
      return;
    }
    if (state.theme === "all") loadRandom(randomSeed(), SEED_TRIES);
    else loadThemed(state.theme, false);
    if (shouldScroll) scrollToTop();
  }

  function pickLead(card: Card): void {
    state.userCard = card;
    state.firstPick ??= card;
    carry(slot.hand, refreshHand);
    verdictUnseen = true;
    evaluate();
    // Phones: the verdict is below the hand, so go there at once. Wider screens wait for the verdict, see refreshResults.
    if (narrow()) requestAnimationFrame(() => slot.results.scrollIntoView({ behavior: scrollBehavior(), block: "start" }));
  }

  async function shareResult(): Promise<void> {
    const a = run.analysis;
    const c = derived.check.contract;
    if (!a || !c || !state.userCard) return;
    const hashTheme = state.theme === "slam" || c.level >= 6 ? "slam" : "all";
    const url = `${location.origin}${location.pathname}${formatProblemHash({ seed: state.seed, theme: hashTheme, fromShare: true })}`;
    const cardLabel = `${SUIT_SYMBOL[state.userCard[1] as Suit]}${rankText(state.userCard[0] as never)}`;
    const contractLabel = contractText(c);
    const text = state.isDaily
      ? t("share.textDaily", { date: formatDailyLabel(state.dailyDate, getLang()), rating: gradeText(a.rate.ratingPct), card: cardLabel, contract: contractLabel, url })
      : t("share.textRegular", { rating: gradeText(a.rate.ratingPct), card: cardLabel, contract: contractLabel, url });
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: t("app.title"), text, url });
        trackPage("/action/share");
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    trackPage("/action/share");
    state.shareCopied = true;
    refreshResults();
    if (shareTimer !== null) clearTimeout(shareTimer);
    shareTimer = setTimeout(() => {
      shareTimer = null;
      state.shareCopied = false;
      refreshResults();
    }, 2500);
  }

  // ---- views --------------------------------------------------------------------------------------------------------

  const errorList = (errs: { key: string; params?: Record<string, string | number> }[], testid: string): HTMLElement =>
    h("ul", { class: "errors", testid }, errs.map((e) => h("li", {}, suited(renderMsg(e)))));

  function refreshInput(): void {
    const parsedHand = parseHandText(handInput.value);
    slot.handErrors.replaceChildren(errorList([...parsedHand.errors, ...derived.check.handErrors], "validation-hand"));
    slot.count.textContent = t("input.cardsCount", { n: new Set(state.hand).size });

    const parsedAuction = parseAuctionText(auctionInput.value);
    const auctionMsgs = [...parsedAuction.errors, ...derived.check.errors];
    slot.auctionErrors.replaceChildren(errorList(auctionMsgs, "validation-auction"));

    slot.bidBox.replaceChildren(bidBox());
    slot.picker.replaceChildren(picker());

    const c = derived.check;
    const vulLabel = t(VULS.find(([v]) => v === derived.vul)![1]);
    slot.contract.replaceChildren(
      c.contract && c.leader
        ? h(
            "p",
            { class: "contract" },
            suited(t("input.contractLine", { contract: contractText(c.contract), declarer: seatName(c.contract.declarer), leader: seatName(c.leader) })),
            h("br"),
            h("span", { class: "muted" }, t("input.leaderNote", { leader: seatName(c.leader), side: sideName(c.leader) })),
            derived.transposed ? h("br") : null,
            derived.transposed ? h("span", { class: "muted", testid: "transposed-note" }, t("input.transposedNote", { dealer: seatName(derived.dealer), vul: vulLabel })) : null,
          )
        : h("p", { class: "muted" }, t("input.noContract")),
    );
    refreshHeadline();

    const r = state.random;
    slot.random.replaceChildren();
    if (state.randomFailed) slot.random.append(h("p", { class: "error", testid: "random-failed" }, t("input.randomFailed")));
    if (r) {
      const natural = r.rules.filter((x, i) => x === null && r.auction[i] !== "P").length;
      slot.random.append(
        h(
          "div",
          { testid: "random-info" },
          h("p", { class: "muted" }, t("input.randomInfo", { seed: r.seed, fallback: natural, calls: r.auction.length })),
          h("details", {}, h("summary", {}, t("input.randomRules")), h("ol", { class: "rules-used" }, r.auction.map((call, i) => h("li", {}, r.rules[i] ? `${callText(call)} — ${r.rules[i]}` : callText(call))))),
        ),
      );
    }
    refreshHand();
  }

  /** Item 1: the problem itself, large, above the hand. */
  function refreshHeadline(): void {
    const c = derived.check;
    const vulLabel = t(VULS.find(([v]) => v === derived.vul)![1]);
    const shareBanner = state.fromShare ? h("p", { class: "share-banner", testid: "share-banner" }, t("share.banner")) : null;
    const dailyBadge = state.isDaily ? h("span", { class: "daily-badge", testid: "daily-badge" }, t("daily.badge", { date: formatDailyLabel(state.dailyDate, getLang()) })) : null;
    const kids: Node[] = [];
    if (shareBanner) kids.push(shareBanner);
    kids.push(
      c.contract && c.leader
        ? h("p", { class: "headline", testid: "contract-line" }, suited(t("quiz.headline", { contract: contractText(c.contract), declarer: seatName(c.contract.declarer), leader: seatName(c.leader) })))
        : h("p", { class: "headline muted" }, t("input.noContract")),
      ...(c.contract && c.leader
        ? [h("p", { class: "goal-line", testid: "contract-goal" }, t("quiz.goal", { decl: c.contract.level + 6, def: 8 - c.contract.level }))]
        : []),
      h("p", { class: "muted meta" }, dailyBadge, t("quiz.meta", { dealer: seatName(derived.dealer), vul: vulLabel, scoring: state.scoring === "IMP" ? t("unit.imp") : t("unit.mp") }), state.random ? "" : ` · ${t("quiz.custom")}`),
      auctionTable(),
    );
    slot.headline.replaceChildren(...kids);
  }

  function refreshDailyBtn(): void {
    if (!dailyBtn) return;
    const today = localDateKey();
    const done = stats.daily?.date === today;
    dailyBtn.textContent = done ? t("daily.btnDone", { avg: gradeText(stats.daily!.rating) }) : t("daily.btn");
    dailyBtn.classList.toggle("on", state.isDaily);
    dailyBtn.setAttribute("aria-pressed", String(state.isDaily));
  }

  function refreshThemeBar(): void {
    if (!slot.themes) return;
    slot.themes.replaceChildren(
      ...THEMES.map((th) =>
        h(
          "button",
          {
            type: "button",
            class: `theme-pill ${state.theme === th && !state.isDaily ? "on" : ""}`,
            testid: `theme-${th}`,
            "data-flow": state.theme === th && !state.isDaily ? "pill:theme" : undefined,
            "aria-pressed": String(state.theme === th && !state.isDaily),
            onclick: () => loadThemed(th),
          },
          t(`theme.${th}`),
        ),
      ),
    );
  }

  /** Item 3: what the learner has played so far in this browser. */
  function refreshProgress(): void {
    const avg = stats.played ? gradeText(stats.sum / stats.played) : gradeText(0);
    const today = localDateKey();
    const dailyDone = stats.daily?.date === today;
    slot.chip.textContent = stats.played ? t("progress.summary", { played: stats.played, avg, best: stats.best }) : "";
    const dailyLine = dailyDone
      ? h("p", { class: "muted", testid: "progress-daily" }, t("daily.progressDone", { avg: gradeText(stats.daily!.rating) }))
      : h("p", { testid: "progress-daily" }, h("button", { type: "button", class: "link", testid: "progress-daily-btn", onclick: () => loadDaily() }, t("daily.progressPlay")));
    const streakLine = stats.streak > 0 ? h("p", { class: "streak-line", testid: "progress-streak" }, t("progress.streak", { days: stats.streak, best: stats.bestStreak })) : null;
    if (stats.played === 0) {
      slot.progress.replaceChildren(dailyLine, h("p", { class: "muted" }, t("progress.empty")));
      return;
    }
    const recentAvg = gradeText(stats.recent.reduce((n, x) => n + x, 0) / Math.max(1, stats.recent.length));
    const weak = weakest(stats);
    const barRows = [
      ...FAMILIES.filter((f) => stats.byFamily[f].n > 0).map((f) => {
        const a = average(stats.byFamily[f])!;
        return h("li", {}, h("span", { class: "fam-label" }, `${t(`progress.family.${f}`)} (${stats.byFamily[f].n})`), ratingBar(`family-${f}`, a), h("span", { class: "fam-value" }, gradeText(a)));
      }),
      ...(stats.overcall.n > 0
        ? [
            (() => {
              const a = average(stats.overcall)!;
              return h("li", {}, h("span", { class: "fam-label" }, `${t("progress.overcall")} (${stats.overcall.n})`), ratingBar("overcall", a), h("span", { class: "fam-value" }, gradeText(a)));
            })(),
          ]
        : []),
    ];
    slot.progress.replaceChildren(
      h(
        "div",
        {},
        h("p", { testid: "progress-summary" }, t("progress.summary", { played: stats.played, avg, best: stats.best })),
        streakLine,
        dailyLine,
        stats.recent.length >= 3 ? h("p", { class: "muted" }, t("progress.recent", { n: stats.recent.length, avg: recentAvg })) : null,
        h("ul", { class: "families" }, barRows),
        weak
          ? h(
              "div",
              { class: "notice weakest-row", testid: "progress-weakest" },
              h("span", {}, t("progress.weakest", { family: t(`progress.family.${weak}`) })),
              h("button", { type: "button", class: "link", testid: "practice-weakest-btn", onclick: () => loadThemed(weak) }, t("progress.practiceWeakest", { family: t(`progress.family.${weak}`) })),
            )
          : null,
        h("button", { type: "button", class: "link", testid: "progress-reset", onclick: () => { stats = emptyStats(); saveStats(stats); refreshProgress(); refreshDailyBtn(); } }, t("progress.reset")),
      ),
    );
  }

  function auctionTable(): HTMLElement {
    if (state.auction.length === 0) return h("p", { class: "muted" }, t("auction.empty"));
    const start = SEATS.indexOf(derived.dealer);
    const cells: (string | null)[] = [...Array<null>(start).fill(null), ...state.auction.map((c) => callText(c))];
    const rows: HTMLElement[] = [];
    for (let i = 0; i < cells.length; i += 4) rows.push(h("tr", {}, [0, 1, 2, 3].map((k) => h("td", {}, cells[i + k] ? suited(cells[i + k]!) : ""))));
    return h("table", { class: "auction", testid: "auction-table" }, h("thead", {}, h("tr", {}, SEATS.map((s) => h("th", {}, seatName(s))))), h("tbody", {}, rows));
  }

  function bidBox(): HTMLElement {
    const legal = new Set(legalCalls(state.auction));
    const btn = (call: Call, cls = ""): HTMLElement =>
      h("button", { type: "button", class: `bid ${cls}`, testid: `bid-${call}`, disabled: !legal.has(call), onclick: () => setAuction([...state.auction, call], false) }, suited(callText(call)));
    const levels = [1, 2, 3, 4, 5, 6, 7].map((l) => h("div", { class: "bid-row" }, ALL_BIDS.filter((b) => b[0] === String(l)).map((b) => btn(b, b[1] === "N" ? "" : suitClass(b[1] as Suit)))));
    return h(
      "div",
      { class: "bidbox" },
      h("div", { class: "bid-levels" }, levels),
      h("div", { class: "bid-row" }, btn("P"), btn("X"), btn("XX")),
      h(
        "div",
        { class: "bid-row" },
        h("button", { type: "button", testid: "auction-undo", disabled: state.auction.length === 0, onclick: () => setAuction(state.auction.slice(0, -1), false) }, t("input.undo")),
        h("button", { type: "button", testid: "auction-clear", disabled: state.auction.length === 0, onclick: () => setAuction([], false) }, t("input.clearAuction")),
      ),
    );
  }

  function picker(): HTMLElement {
    const have = new Set(state.hand);
    const full = have.size >= 13;
    return h(
      "div",
      { class: "picker" },
      SUITS.map((s: Suit) =>
        h(
          "div",
          { class: "picker-row" },
          h("span", { class: `suit-label ${suitClass(s)}` }, SUIT_SYMBOL[s]),
          RANKS.map((r) => {
            const c = (r + s) as Card;
            const on = have.has(c);
            return h(
              "button",
              { type: "button", class: `pick ${on ? "on" : ""}`, testid: `pick-${c}`, "aria-pressed": String(on), disabled: !on && full, onclick: () => setHand(on ? state.hand.filter((x) => x !== c) : [...state.hand, c], false) },
              rankText(r),
            );
          }),
        ),
      ),
      h("button", { type: "button", testid: "hand-clear", onclick: () => setHand([], false) }, t("input.clearHand")),
    );
  }

  function refreshHand(): void {
    const ready = derived.check.errors.length === 0 && derived.check.handErrors.length === 0;
    const rows = SUITS.map((s: Suit) => {
      const cards = sortCards(state.hand.filter((c) => c[1] === s));
      return h(
        "div",
        { class: "hand-row" },
        h("span", { class: `suit-label ${suitClass(s)}`, title: t(`suit.${s}`) }, SUIT_SYMBOL[s]),
        cards.length === 0
          ? h("span", { class: "muted" }, "—")
          : cards.map((c) =>
              h("button", { type: "button", class: `card ${suitClass(s)} ${state.userCard === c ? "selected" : ""}`, testid: `lead-${c}`, "data-flow": `card:${state.random?.seed ?? "custom"}-${c}`, disabled: !ready, onclick: () => pickLead(c) }, h("span", { class: "rank" }, rankText(c[0] as never)), h("span", { class: "pip", "aria-hidden": "true" }, SUIT_SYMBOL[s])),
            ),
      );
    });
    slot.hand.replaceChildren(h("h2", {}, t("run.handTitle")), h("div", { class: "hand" }, rows), h("p", { class: "muted", testid: "lead-hint" }, ready ? (state.userCard ? "" : t("run.pickLead")) : t("run.fixInput")));
  }

  function refreshResults(): void {
    const results =
      state.userCard && run.status !== "idle"
        ? renderResults({
            run,
            userCard: state.userCard,
            scoring: state.scoring,
            defeatOnly: state.defeatOnly,
            onNext: () => nextProblem(),
            onShare: () => { void shareResult(); },
            shareCopied: state.shareCopied,
          })
        : "";
    carry(slot.results, () => slot.results.replaceChildren(results));
    const nextRow = slot.results.querySelector(".next-row");
    if (verdictUnseen && nextRow) {
      verdictUnseen = false;
      if (!narrow()) nextRow.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
    }
  }

  function refreshControls(): void {
    const running = run.status === "running";
    const p = problem();
    defeatBox.checked = state.defeatOnly;
    discBox.checked = state.disciplined;
    discBox.disabled = !derived.slam;
    discNote.textContent = !derived.slam ? t("run.disciplinedSlamOnly") : derived.autoAk ? t("run.disciplinedAuto") : "";
    const dd = state.wDD ?? derived.defaultDD;
    slider.value = String(Math.round(dd * 100));
    if (state.wDD === null) {
      sliderValue.textContent = t("run.weightsDefaultLabel");
      sliderRow?.classList.add("is-default");
      if (resetWBtn) resetWBtn.style.display = "none";
    } else {
      sliderValue.textContent = t("run.weightsValue", { dd: Math.round(dd * 100), rules: 100 - Math.round(dd * 100) });
      sliderRow?.classList.remove("is-default");
      if (resetWBtn) resetWBtn.style.display = "";
    }
    sliderNote.textContent = state.wDD === null ? t("run.weightsNew") : derived.weightsContext ? t("run.weightsContext", { context: derived.weightsContext }) : "";
    const done = run.solved?.deals.length ?? 0;
    progress.textContent = running ? t("run.progress", { done, total: Math.max(run.targetDeals, done) }) : "";
    progress.style.display = running ? "" : "none";
    cancelBtn.style.display = running ? "" : "none";
    rerunBtn.style.display = !running && p ? "" : "none";
    const canRefine = !running && p && (run.status === "done" || run.status === "cancelled") && (run.analysis?.sample.n ?? 0) < DEALS_REFINED;
    refineBtn.style.display = canRefine ? "" : "none";
  }

  // ---- layout -------------------------------------------------------------------------------------------------------

  const field = (label: string, ...rest: (Node | string | null)[]): HTMLElement => h("label", { class: "field" }, h("span", { class: "field-label" }, label), rest);
  const container = (name: keyof typeof slot, tag: "div" | "section" = "div", cls = ""): HTMLElement => (slot[name] = h(tag, cls ? { class: cls } : {}));

  function langButton(l: Lang): HTMLElement {
    return h("button", { type: "button", class: `lang ${getLang() === l ? "on" : ""}`, testid: `lang-${l}`, "data-flow": getLang() === l ? "pill:lang" : undefined, "aria-pressed": String(getLang() === l), onclick: () => { setLang(l); carry(root, build); } }, t(`lang.${l}`));
  }

  function select<T extends string>(options: [T, string][], value: T, testid: string, onchange: (v: T) => void): HTMLSelectElement {
    const el = h("select", { testid, onchange: () => onchange(el.value as T) }, options.map(([v, label]) => h("option", { value: v }, label)));
    el.value = value;
    return el;
  }

  function clubFooter(): HTMLElement {
    const ig = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    ig.setAttribute("viewBox", "0 0 24 24");
    ig.setAttribute("aria-hidden", "true");
    ig.setAttribute("class", "ig-icon");
    ig.innerHTML = '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor"/>';
    return h(
      "footer",
      { class: "club-footer", testid: "club-footer" },
      h(
        "div",
        { class: "club-card" },
        h("a", { class: "club-logo", href: CLUB_INSTAGRAM, target: "_blank", rel: "noopener noreferrer", testid: "club-logo-link", title: t("footer.instagram") }, h("img", { src: "/oamh-logo.png", alt: `${t("footer.logoAlt")}: ${t("footer.instagram")}`, width: "174", height: "50", loading: "lazy", decoding: "async" })),
        h("div", { class: "club-text" }, h("span", { class: "club-kicker" }, t("footer.endorsed")), h("strong", { class: "club-name" }, t("footer.club"))),
        h("a", { class: "club-ig", href: CLUB_INSTAGRAM, target: "_blank", rel: "noopener noreferrer", testid: "club-instagram", "aria-label": t("footer.instagram"), title: t("footer.instagram") }, ig),
      ),
      h("a", { class: "pithelo-link", href: PITHELO_URL, testid: "pithelo-link" }, t("footer.pithelo")),
    );
  }

  function build(): void {
    document.documentElement.lang = getLang();
    document.title = "Bridge Leads: practise bridge opening leads online · Pithelo";
    handInput = h("input", { type: "text", class: "text", testid: "hand-input", spellcheck: "false", autocomplete: "off", placeholder: t("input.handHint"), oninput: () => {
      const parsed = parseHandText(handInput.value);
      setHand(parsed.value, true);
    } });
    handInput.value = formatHand(state.hand);
    auctionInput = h("input", { type: "text", class: "text", testid: "auction-input", spellcheck: "false", autocomplete: "off", placeholder: t("input.auctionHint"), oninput: () => setAuction(parseAuctionText(auctionInput.value).value, true) });
    auctionInput.value = formatAuction(state.auction);
    dealerSelect = select(SEATS.map((s) => [s, seatName(s)] as [Seat, string]), state.dealer, "dealer-select", (v) => { state.dealer = v; state.random = null; state.isDaily = false; state.fromShare = false; clearHash(); problemChanged(); });
    vulSelect = select(VULS.map(([v, k]) => [v, t(k)] as [Vul, string]), state.vul, "vul-select", (v) => { state.vul = v; state.random = null; state.isDaily = false; state.fromShare = false; clearHash(); problemChanged(); });
    scoringSelect = select<Scoring>([["IMP", t("IMP")], ["MP", t("matchpoint")]], state.scoring, "scoring-select", (v) => { state.scoring = v; recompute(); refreshHeadline(); refreshControls(); evaluate(); });
    seedInput = h("input", { type: "number", min: "0", step: "1", class: "text seed", testid: "seed-input", onchange: () => {
      const n = Math.floor(Number(seedInput.value));
      state.seed = Number.isFinite(n) && n >= 0 ? n : state.seed;
      seedInput.value = String(state.seed);
      evaluate();
    } });
    seedInput.value = String(state.seed);

    defeatBox = h("input", { type: "checkbox", testid: "defeat-only", onchange: () => { state.defeatOnly = defeatBox.checked; evaluate(); } });
    discBox = h("input", { type: "checkbox", testid: "disciplined", onchange: () => { state.disciplined = discBox.checked; state.disciplinedTouched = true; evaluate(); } });
    discNote = h("span", { class: "muted" });
    sliderValue = h("span", { class: "slider-value", testid: "weights-value" });
    sliderNote = h("span", { class: "muted" });
    slider = h("input", { type: "range", min: "0", max: "100", step: "5", testid: "weights-slider", oninput: () => { state.wDD = Number(slider.value) / 100; refreshControls(); if (problem() && cache?.key === dealKey()) evaluate(); } });
    progress = h("span", { class: "progress", testid: "progress" });
    rerunBtn = h("button", { type: "button", testid: "rerun-btn", onclick: () => evaluate(true) }, t("run.rerun"));
    refineBtn = h("button", { type: "button", class: "refine-btn", testid: "refine-btn", onclick: () => { const p = problem(); if (p) { trackPage("/action/refine"); void start(p, DEALS_REFINED, cache?.key === dealKey() ? cache.solved : undefined); } } }, t("run.refine", { n: DEALS_REFINED }));
    cancelBtn = h("button", { type: "button", testid: "cancel-btn", onclick: () => { controller?.abort(); } }, t("run.cancel"));
    resetWBtn = h("button", { type: "button", class: "link", testid: "weights-reset", onclick: () => { state.wDD = null; refreshControls(); evaluate(); } }, t("run.weightsReset"));
    dailyBtn = h("button", { type: "button", class: "daily-btn", testid: "daily-btn", onclick: () => loadDaily() }, t("daily.btn"));
    sliderRow = h("div", { class: "row slider-row" }, h("label", { class: "field grow" }, h("span", { class: "field-label" }, t("run.weights")), slider), sliderValue, resetWBtn);

    // Items 1, 8, 9: the quiz comes first (and first on phones); making a problem and the engine settings fold away beside it.
    const quiz = h(
      "section",
      { class: "panel quiz" },
      h(
        "div",
        { class: "quiz-top" },
        h("h2", {}, t("input.title")),
        container("chip", "div", "muted chip"),
        h("div", { class: "quiz-actions" }, dailyBtn, h("button", { type: "button", class: "primary", testid: "random-btn", onclick: () => nextProblem() }, t("quiz.new"))),
      ),
      container("themes", "div", "theme-bar"),
      container("headline", "div", "felt"),
      container("hand", "div", "hand-panel"),
      h("div", { class: "row run-row" }, refineBtn, cancelBtn, progress),
    );
    slot.themes.setAttribute("role", "group");
    slot.themes.setAttribute("aria-label", t("theme.label"));
    slot.themes.setAttribute("data-testid", "theme-bar");

    const editor = h(
      "details",
      { class: "panel editor", testid: "editor" },
      h("summary", { testid: "editor-toggle" }, t("editor.title")),
      h("p", { class: "muted" }, t("editor.hint")),
      field(t("input.handText"), handInput, container("count", "div", "muted"), container("handErrors")),
      h("details", { class: "picker-details" }, h("summary", {}, t("input.picker")), container("picker")),
      h("div", { class: "row" }, field(t("dealer"), dealerSelect), field(t("vulnerability"), vulSelect)),
      field(t("input.auctionText"), auctionInput, container("auctionErrors")),
      h("details", { class: "picker-details" }, h("summary", {}, t("input.bidBox")), container("bidBox")),
      container("contract"),
      h("div", { class: "row random" }, field(t("input.seed"), seedInput), h("button", { type: "button", testid: "seed-use-btn", onclick: () => loadRandom(Number(seedInput.value) >= 0 ? Math.floor(Number(seedInput.value)) : 1) }, t("input.useSeed"))),
      container("random"),
    );
    const settingsPanel = h(
      "details",
      { class: "panel controls", testid: "settings" },
      h("summary", { testid: "settings-toggle" }, t("settings.title")),
      field(t("input.scoring"), scoringSelect),
      h("div", { class: "row" }, h("label", { class: "check" }, defeatBox, t("run.defeatOnly")), h("label", { class: "check" }, discBox, t("run.disciplined")), discNote),
      sliderRow,
      h("p", {}, sliderNote),
      h("div", { class: "row" }, rerunBtn),
    );
    const progressPanel = h("section", { class: "panel progress-panel", testid: "progress-panel" }, h("h2", {}, t("progress.title")), container("progress"));
    const main = h("div", { class: "main-col" }, quiz, container("results"));
    const side = h("aside", { class: "side" }, progressPanel, editor, settingsPanel, renderAbout());

    root.replaceChildren(
      h(
        "header",
        { class: "top" },
        h("div", { class: "brand" }, h("span", { class: "logo", "aria-hidden": "true" }, h("span", { class: "black" }, "♠"), h("span", { class: "red" }, "♥")), h("h1", {}, t("app.title"))),
        h("div", { class: "langs", role: "group", "aria-label": t("app.language") }, langButton("el"), langButton("en")),
        h("p", { class: "muted subtitle" }, t("app.subtitle")),
      ),
      h("main", { class: "layout" }, main, side),
      clubFooter(),
    );
    refreshProgress();
    refreshDailyBtn();
    refreshThemeBar();
    recompute();
    refreshInput();
    refreshControls();
    refreshResults();
  }

  loadLang();
  carry(root, build);
  const shared = parseProblemHash(location.hash);
  if (shared) {
    const today = localDateKey();
    state.dailyDate = today;
    state.theme = shared.theme === "slam" ? "slam" : "all";
    const isDaily = shared.theme !== "slam" && shared.seed === todaySeed(today);
    loadRandom(shared.seed, SEED_TRIES, { theme: state.theme, isDaily, fromShare: shared.fromShare });
  } else {
    const today = localDateKey();
    state.dailyDate = today;
    if (stats.daily?.date !== today) loadDaily(false);
    else nextProblem(false);
  }
  // Item 2: N for the next problem, unless the learner is typing.
  document.addEventListener("keydown", (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey && tag !== "INPUT" && tag !== "SELECT" && tag !== "TEXTAREA") nextProblem();
  });
}
