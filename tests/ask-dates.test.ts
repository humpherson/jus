import { expect, it } from "vitest";
import { formatAskDate, formatAskDatesInText } from "../ask/date-format";

it.each([
  ["01", "Tuesday, 1st"],
  ["02", "Wednesday, 2nd"],
  ["03", "Thursday, 3rd"],
  ["04", "Friday, 4th"],
  ["11", "Friday, 11th"],
  ["12", "Saturday, 12th"],
  ["13", "Sunday, 13th"],
  ["21", "Monday, 21st"],
  ["22", "Tuesday, 22nd"],
  ["23", "Wednesday, 23rd"],
  ["30", "Wednesday, 30th"],
  ["31", "Thursday, 31st"],
])("formats the weekday and ordinal for December %s", (day, label) => {
  expect(formatAskDate(`2026-12-${day}`)).toBe(`${label} December 2026`);
});

it("validates calendar days without normalising invalid dates or parsing labels as day keys", () => {
  expect(formatAskDate("2024-02-29")).toBe("Thursday, 29th February 2024");
  for (const invalid of [
    "2026-02-29",
    "2026-02-30",
    "2026-13-01",
    "2026-12",
    "30 December 2026",
  ])
    expect(formatAskDate(invalid)).toBe(invalid);
});

it("normalises old date labels and both range endpoints idempotently", () => {
  const full = "Wednesday, 30th December 2026";
  for (const date of [
    "2026-12-30",
    "Wed 30 Dec 2026",
    "30 December 2026",
    "December 30, 2026",
    full,
  ])
    expect(formatAskDatesInText(date)).toBe(full);
  expect(formatAskDatesInText("2026-12-29 – 2026-12-30")).toBe(
    `Tuesday, 29th December 2026 – ${full}`,
  );
  expect(
    formatAskDatesInText("December 2026; 2026-02-30; 2026-12-30T15:00:00Z"),
  ).toBe("December 2026; 2026-02-30; 2026-12-30T15:00:00Z");
});
