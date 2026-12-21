import { describe, expect, it } from "vitest";
import { OPPS, SS } from "../engine/test-data.ts";
import { dailySeed, formatDailyLabel, formatProblemHash, localDateKey, parseProblemHash, previousDateKey } from "./daily.ts";
import { generateProblem } from "./random.ts";

describe("daily problem helpers", () => {
  it("formats local date keys as YYYY-MM-DD", () => {
    expect(localDateKey(new Date(2026, 11, 21, 10, 0))).toBe("2026-12-21");
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });

  it("computes previous calendar dates across month and year boundaries", () => {
    expect(previousDateKey("2026-12-21")).toBe("2026-12-20");
    expect(previousDateKey("2026-01-01")).toBe("2025-12-31");
    expect(previousDateKey("2026-03-01")).toBe("2026-02-28");
    expect(previousDateKey("2024-03-01")).toBe("2024-02-29");
  });

  it("produces deterministic, valid daily seeds that vary by date", () => {
    const a = dailySeed("2026-12-21", SS, OPPS);
    const b = dailySeed("2026-12-21", SS, OPPS);
    const c = dailySeed("2026-12-22", SS, OPPS);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    const p = generateProblem(a, SS, OPPS);
    expect(p).not.toBeNull();
    expect(p!.leader).toBe("W");
  });

  it("formats short localized daily labels", () => {
    expect(formatDailyLabel("2026-12-21", "en")).toMatch(/21.*Dec/i);
    expect(formatDailyLabel("2026-12-21", "el")).toContain("21");
  });

  it("round-trips problem hashes cleanly", () => {
    expect(formatProblemHash({ seed: 12345 })).toBe("#s=12345");
    expect(formatProblemHash({ seed: 12345, theme: "slam" })).toBe("#s=12345&t=slam");
    expect(formatProblemHash({ seed: 12345, fromShare: true })).toBe("#s=12345&from=share");
    expect(formatProblemHash({ seed: 12345, theme: "slam", fromShare: true })).toBe("#s=12345&t=slam&from=share");

    expect(parseProblemHash("#s=12345")).toEqual({ seed: 12345, theme: "all", fromShare: false });
    expect(parseProblemHash("#s=12345&t=slam")).toEqual({ seed: 12345, theme: "slam", fromShare: false });
    expect(parseProblemHash("#s=12345&from=share")).toEqual({ seed: 12345, theme: "all", fromShare: true });
    expect(parseProblemHash("#s=12345&t=slam&from=share")).toEqual({ seed: 12345, theme: "slam", fromShare: true });
    expect(parseProblemHash("#nope")).toBeNull();
  });
});
