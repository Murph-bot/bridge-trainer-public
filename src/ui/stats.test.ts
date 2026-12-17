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

  it("names the weakest family only when two have enough problems and one trails", () => {
    let s = emptyStats();
    for (let i = 0; i < 3; i++) s = record(s, "NT", 90, false);
    expect(weakest(s)).toBeNull();
    for (let i = 0; i < 3; i++) s = record(s, "suit", 40, false);
    expect(weakest(s)).toBe("suit");
  });

  it("starts afresh on malformed saved data", () => {
    expect(parseStats("not json")).toEqual(emptyStats());
    expect(parseStats('{"played":"x"}')).toEqual(emptyStats());
    const s = record(emptyStats(), "slam", 70, true);
    expect(parseStats(JSON.stringify(s))).toEqual(s);
  });
});
