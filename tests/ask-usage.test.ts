// @vitest-environment node
import { expect, it } from "vitest";
import { dailyUsageStart } from "../ask/handler";

it("uses UTC midnight for ordinary allowances and expired resets", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  expect(dailyUsageStart(null, now)).toBe("2026-12-30T00:00:00.000Z");
  expect(dailyUsageStart("2026-12-29T23:00:00Z", now)).toBe(
    "2026-12-30T00:00:00.000Z",
  );
});

it("counts new runs after a reset and expires the reset at the next UTC day", () => {
  const reset = "2026-12-30T16:00:00+01:00";
  expect(dailyUsageStart(reset, new Date("2026-12-30T16:00:00Z"))).toBe(
    "2026-12-30T15:00:00.000Z",
  );
  expect(dailyUsageStart(reset, new Date("2026-12-31T00:00:00Z"))).toBe(
    "2026-12-31T00:00:00.000Z",
  );
});
