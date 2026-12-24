import { describe, expect, it } from "vitest";
import { playPathFor, withoutDealNumber } from "./analytics.ts";

describe("playPathFor", () => {
  it("maps each play mode to its virtual pageview path", () => {
    expect(playPathFor({ isDaily: true, hasRandom: true, fromShare: false, theme: "all" })).toBe("/play/daily");
    expect(playPathFor({ isDaily: false, hasRandom: false, fromShare: false, theme: "all" })).toBe("/play/custom");
    expect(playPathFor({ isDaily: false, hasRandom: true, fromShare: true, theme: "all" })).toBe("/play/shared");
    expect(playPathFor({ isDaily: false, hasRandom: true, fromShare: false, theme: "all" })).toBe("/play/random");
    expect(playPathFor({ isDaily: false, hasRandom: true, fromShare: false, theme: "NT" })).toBe("/play/NT");
    expect(playPathFor({ isDaily: false, hasRandom: true, fromShare: false, theme: "suit" })).toBe("/play/suit");
    expect(playPathFor({ isDaily: false, hasRandom: true, fromShare: false, theme: "slam" })).toBe("/play/slam");
    expect(playPathFor({ isDaily: false, hasRandom: true, fromShare: false, theme: "overcall" })).toBe("/play/overcall");
  });

  it("applies priority: daily > custom > shared > theme > random", () => {
    expect(playPathFor({ isDaily: true, hasRandom: false, fromShare: true, theme: "slam" })).toBe("/play/daily");
    expect(playPathFor({ isDaily: false, hasRandom: false, fromShare: true, theme: "slam" })).toBe("/play/custom");
    expect(playPathFor({ isDaily: false, hasRandom: true, fromShare: true, theme: "slam" })).toBe("/play/shared");
  });
});

describe("withoutDealNumber", () => {
  it("keeps the deal number out of what is counted, because it identifies the hand", () => {
    expect(withoutDealNumber({ type: "pageview", url: "https://bridge-leads.pithelo.com/play/shared#s=12345&t=slam&from=share" })).toEqual({
      type: "pageview",
      url: "https://bridge-leads.pithelo.com/play/shared",
    });
  });

  it("leaves an address without a deal number alone", () => {
    expect(withoutDealNumber({ type: "pageview", url: "https://bridge-leads.pithelo.com/play/daily" }).url).toBe("https://bridge-leads.pithelo.com/play/daily");
  });
});
