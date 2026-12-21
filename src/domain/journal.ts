export const moods = {
  green: { label: "Green", meaning: "A good day" },
  amber: { label: "Amber", meaning: "An okay day" },
  red: { label: "Red", meaning: "A hard day" },
} as const;
export type Mood = keyof typeof moods;
export type Entry = { day: string; mood: Mood; note: string; revision: number };
export type EntryDraft = Omit<Entry, "revision">;
export type Period = "This week" | "This month" | "Last 30 days";
export const periods: Period[] = ["This week", "This month", "Last 30 days"];
export const dayKey = (date: Date) =>
  `${String(date.getUTCFullYear()).padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
export const fromDay = (day: string) => new Date(`${day}T12:00:00Z`);
export const shiftDay = (date: Date, amount: number) =>
  new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + amount,
      12,
    ),
  );
export const pretty = (
  day: string,
  options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "long",
    year: "numeric",
  },
) => fromDay(day).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
export function monthKeys(month: string): string[] {
  const date = fromDay(month.slice(0, 7) + "-01");
  const count = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return Array.from({ length: count }, (_, i) => dayKey(shiftDay(date, i)));
}
export function periodKeys(period: Period, today: string): string[] {
  const end = fromDay(today);
  const start =
    period === "This week"
      ? shiftDay(end, -((end.getUTCDay() + 6) % 7))
      : period === "Last 30 days"
        ? shiftDay(end, -29)
        : fromDay(today.slice(0, 7) + "-01");
  const days: string[] = [];
  for (let date = start; dayKey(date) <= today; date = shiftDay(date, 1))
    days.push(dayKey(date));
  return days;
}
export function stats(entries: Entry[], days: string[]) {
  const included = new Set(days);
  const counts = { green: 0, amber: 0, red: 0 };
  for (const entry of entries)
    if (included.has(entry.day)) counts[entry.mood]++;
  return {
    counts,
    total: counts.green + counts.amber + counts.red,
    days: days.length,
  };
}
export function validateEntry(entry: EntryDraft, today = todayKey()) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(entry.day) ||
    Number(entry.day.slice(0, 4)) < 100 ||
    dayKey(fromDay(entry.day)) !== entry.day ||
    entry.day > today
  )
    throw new Error("Choose today or an earlier calendar day.");
  if (!Object.hasOwn(moods, entry.mood))
    throw new Error("Choose one mood for your day.");
  if (Array.from(entry.note).length > 280)
    throw new Error("Keep your note to 280 characters.");
}

// Instants are converted once to the account's calendar. Plain dates above use UTC
// only as a calendar arithmetic carrier, never as the user's definition of today.
export const deviceTimezone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;
export function todayKey(
  timezone = deviceTimezone(),
  instant = new Date(),
): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const value = (name: string) =>
    parts.find((part) => part.type === name)!.value;
  return `${value("year").padStart(4, "0")}-${value("month")}-${value("day")}`;
}
