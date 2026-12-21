import { describe, expect, it } from "vitest";
import {
  dayKey,
  fromDay,
  monthKeys,
  periodKeys,
  shiftDay,
  stats,
  validateEntry,
  todayKey,
} from "../src/domain/journal";
describe("calendar dates", () => {
  it.each([
    ["2024-02-01", 29],
    ["2025-02-01", 28],
    ["2026-04-01", 30],
    ["2026-12-01", 31],
  ])("uses the exact length of %s", (month, count) =>
    expect(monthKeys(month)).toHaveLength(count),
  );
  it("starts weeks on Monday and includes today", () => {
    expect(periodKeys("This week", "2026-12-21")).toEqual(["2026-12-21"]);
    expect(periodKeys("This week", "2026-12-27")).toHaveLength(7);
  });
  it("includes exactly today and the previous 29 dates across leap years", () => {
    const days = periodKeys("Last 30 days", "2024-03-01");
    expect(days).toHaveLength(30);
    expect(days[0]).toBe("2024-02-01");
    expect(days.at(-1)).toBe("2024-03-01");
    expect(periodKeys("This month", "2026-01-01")).toEqual(["2026-01-01"]);
  });
  it("uses local calendar arithmetic through DST, not 24-hour durations", () => {
    expect(dayKey(shiftDay(fromDay("2026-03-28"), 2))).toBe("2026-03-30");
    expect(dayKey(shiftDay(fromDay("2026-10-24"), 2))).toBe("2026-10-26");
    expect(dayKey(shiftDay(fromDay("2025-12-31"), 1))).toBe("2026-01-01");
  });
  it("rejects future, impossible and overlength entries", () => {
    expect(() =>
      validateEntry({ day: "2026-02-30", mood: "red", note: "" }, "2026-12-21"),
    ).toThrow();
    expect(() =>
      validateEntry(
        { day: "2026-12-22", mood: "green", note: "" },
        "2026-12-21",
      ),
    ).toThrow();
    expect(() =>
      validateEntry(
        { day: "2026-12-21", mood: "amber", note: "x".repeat(281) },
        "2026-12-21",
      ),
    ).toThrow();
    expect(() =>
      validateEntry(
        { day: "2026-12-21", mood: "red", note: "🙂".repeat(280) },
        "2026-12-21",
      ),
    ).not.toThrow();
  });
});
it("keeps missed days distinct from moods, includes today and uses logged-day denominators", () => {
  const entries = [
    { day: "2026-12-21", mood: "red" as const, note: "", revision: 1 },
    { day: "2026-12-20", mood: "green" as const, note: "", revision: 1 },
  ];
  expect(stats(entries, ["2026-12-21", "2026-12-22"])).toEqual({
    counts: { green: 0, amber: 0, red: 1 },
    total: 1,
    days: 2,
  });
  expect(stats([], ["2026-12-21"]).total).toBe(0);
});

it("uses the stable account timezone around midnight and across travel", () => {
  const instant = new Date("2026-12-21T00:30:00Z");
  expect(todayKey("Europe/London", instant)).toBe("2026-12-21");
  expect(todayKey("America/Los_Angeles", instant)).toBe("2026-12-20");
  expect(todayKey("Pacific/Kiritimati", new Date("2026-12-21T11:30:00Z"))).toBe(
    "2026-12-22",
  );
  expect(monthKeys("2011-12-01")).toContain("2011-12-30");
});
