import { describe, expect, it } from "vitest";
import { emptyStats, familyOf, parseStats, record, RECENT, weakest } from "./stats.ts";

describe("progress stats", () => {
  it("sorts contracts into notrump, suit and slam", () => {
    expect(familyOf({ level: 3, strain: "N", declarer: "N", doubled: "" })).toBe("NT");
    expect(familyOf({ level: 4, strain: "S", declarer: "N", doubled: "" })).toBe("suit");
    expect(familyOf({ level: 6, strain: "N", declarer: "N", doubled: "" })).toBe("slam");
  });

  it("records ratings, best leads and the recent window", () => {
    let s = emptyStats();
    for (let i = 0; i < RECENT + 2; i++) s = record(s, "NT", 50, i === 0);
    expect(s.played).toBe(RECENT + 2);
    expect(s.best).toBe(1);
    expect(s.byFamily.NT).toEqual({ n: RECENT + 2, sum: 50 * (RECENT + 2) });
    expect(s.recent).toHaveLength(RECENT);
  });

  it("tracks overcall tally, streaks, and daily completion", () => {
    let s = emptyStats();
    s = record(s, "NT", 92, true, { overcall: true, dateKey: "2026-12-20", daily: { seed: 111, card: "QS" } });
    expect(s.overcall).toEqual({ n: 1, sum: 92 });
    expect(s.streak).toBe(1);
    expect(s.bestStreak).toBe(1);
    expect(s.daily).toEqual({ date: "2026-12-20", seed: 111, rating: 92, best: true, card: "QS" });

    // Same day keeps streak at 1.
    s = record(s, "suit", 80, false, { dateKey: "2026-12-20" });
    expect(s.streak).toBe(1);
    expect(s.daily!.date).toBe("2026-12-20");

    // Next day increments streak to 2.
    s = record(s, "suit", 88, false, { dateKey: "2026-12-21", daily: { seed: 222, card: "4H" } });
    expect(s.streak).toBe(2);
    expect(s.bestStreak).toBe(2);
    expect(s.daily).toEqual({ date: "2026-12-21", seed: 222, rating: 88, best: false, card: "4H" });

    // Skipping a day resets current streak to 1 while preserving bestStreak.
    s = record(s, "slam", 70, false, { dateKey: "2026-12-24" });
    expect(s.streak).toBe(1);
    expect(s.bestStreak).toBe(2);
  });

  it("names the weakest family only when two have enough problems and one trails", () => {
    let s = emptyStats();
    for (let i = 0; i < 3; i++) s = record(s, "NT", 90, false);
    expect(weakest(s)).toBeNull();
    for (let i = 0; i < 3; i++) s = record(s, "suit", 40, false);
    expect(weakest(s)).toBe("suit");
  });

  it("starts afresh on malformed saved data and upgrades older records cleanly", () => {
    expect(parseStats("not json")).toEqual(emptyStats());
    expect(parseStats('{"played":"x"}')).toEqual(emptyStats());
    const legacy = JSON.stringify({ played: 2, sum: 160, best: 1, byFamily: { NT: { n: 2, sum: 160 }, suit: { n: 0, sum: 0 }, slam: { n: 0, sum: 0 } }, recent: [70, 90] });
    expect(parseStats(legacy)).toEqual({
      played: 2,
      sum: 160,
      best: 1,
      byFamily: { NT: { n: 2, sum: 160 }, suit: { n: 0, sum: 0 }, slam: { n: 0, sum: 0 } },
      overcall: { n: 0, sum: 0 },
      recent: [70, 90],
      streak: 0,
      bestStreak: 0,
      lastPlayedDate: null,
      daily: null,
    });
    const s = record(emptyStats(), "slam", 70, true, { overcall: true, dateKey: "2026-12-21", daily: { seed: 42, card: "KD" } });
    expect(parseStats(JSON.stringify(s))).toEqual(s);
  });
});
