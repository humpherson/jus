// Calendar-only formatting shared by the host, trusted display and interpreter.
// Fixed English names avoid dependence on the device locale or QuickJS Intl.
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function formatAskDate(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const date = new Date(`${day}T12:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== day
  )
    return day;
  const number = date.getUTCDate();
  const suffix =
    number % 100 >= 11 && number % 100 <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][number % 10] ?? "th");
  return `${weekdays[date.getUTCDay()]}, ${number}${suffix} ${months[date.getUTCMonth()]} ${day.slice(0, 4)}`;
}

const monthPattern =
  "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
const weekdayPattern =
  "Sun(?:day)?|Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?";
const dayFirst = new RegExp(
  `\\b(?:(?:${weekdayPattern})[, ]+)?(\\d{1,2})(?:st|nd|rd|th)? +(${monthPattern})\\.?[,]? +(\\d{4})\\b`,
  "gi",
);
const monthFirst = new RegExp(
  `\\b(?:(?:${weekdayPattern})[, ]+)?(${monthPattern})\\.? +(\\d{1,2})(?:st|nd|rd|th)?[,]? +(\\d{4})\\b`,
  "gi",
);
function namedDate(
  original: string,
  number: string,
  month: string,
  year: string,
) {
  const index = months.findIndex(
    (name) =>
      name.slice(0, 3).toLowerCase() === month.slice(0, 3).toLowerCase(),
  );
  const iso = `${year}-${String(index + 1).padStart(2, "0")}-${number.padStart(2, "0")}`;
  const formatted = formatAskDate(iso);
  return formatted === iso ? original : formatted;
}

export function formatAskDatesInText(text: string): string {
  return text
    .replace(/\b\d{4}-\d{2}-\d{2}\b(?!T\d)/g, formatAskDate)
    .replace(dayFirst, (match, day: string, month: string, year: string) =>
      namedDate(match, day, month, year),
    )
    .replace(monthFirst, (match, month: string, day: string, year: string) =>
      namedDate(match, day, month, year),
    );
}
