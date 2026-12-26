import type { SupabaseClient } from "@supabase/supabase-js";
export type ExportEntry = { day: string; mood: string; note: string };
export type ExportFormat = "json" | "csv";
const pageSize = 500;
export async function exportEntries(
  client: SupabaseClient,
  userId: string,
  signal: AbortSignal,
): Promise<ExportEntry[]> {
  const entries: ExportEntry[] = [];
  let before: string | undefined;
  while (true) {
    signal.throwIfAborted();
    let query = client
      .from("mood_entries")
      .select("day,mood,note")
      .eq("user_id", userId)
      .order("day", { ascending: false })
      .limit(pageSize);
    if (before) query = query.lt("day", before);
    const { data, error } = await query.abortSignal(signal);
    signal.throwIfAborted();
    if (error || !data)
      throw new Error(
        "Download failed. No file was created. Please try again.",
      );
    const rows = data as ExportEntry[];
    if (
      rows.some(
        (row, i) =>
          !/^\d{4}-\d{2}-\d{2}$/.test(row.day) ||
          (i > 0 && row.day >= rows[i - 1].day) ||
          (before && row.day >= before),
      )
    )
      throw new Error("Invalid export page.");
    entries.push(...rows);
    if (rows.length < pageSize) return entries.reverse();
    before = rows.at(-1)!.day;
  }
}
function csvCell(value: string) {
  let first = 0;
  while (
    first < value.length &&
    (value.charCodeAt(first) <= 32 || /\s/.test(value[first]))
  )
    first++;
  const safe =
    ["=", "+", "@", "-"].includes(value[first]) || /^[\t\r\n]/.test(value)
      ? `'${value}`
      : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function serializeJournal(
  entries: ExportEntry[],
  timezone: string,
  format: ExportFormat,
  exportedAt = new Date().toISOString(),
) {
  return format === "json"
    ? JSON.stringify(
        { formatVersion: 1, exportedAt, timezone, entries },
        null,
        2,
      )
    : [
        "date,mood,note",
        ...entries.map((e) => [e.day, e.mood, e.note].map(csvCell).join(",")),
      ].join("\r\n");
}
export function downloadJournal(content: string, format: ExportFormat) {
  const blob = new Blob([content], {
    type:
      format === "json"
        ? "application/json;charset=utf-8"
        : "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `jus-journal-${new Date().toISOString().slice(0, 10)}.${format}`;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
