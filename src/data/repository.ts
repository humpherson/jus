import type { SupabaseClient } from "@supabase/supabase-js";
import {
  dayKey,
  fromDay,
  todayKey,
  shiftDay,
  validateEntry,
  type Entry,
  type EntryDraft,
  type Mood,
} from "../domain/journal";
export type Query =
  { start: string; end: string } | { before?: string; notes: true };
export interface Repository {
  list(query: Query, signal?: AbortSignal): Promise<Entry[]>;
  save(entry: EntryDraft, previous?: Entry): Promise<void>;
  remove(entry: Entry): Promise<void>;
}
export const conflictMessage =
  "This entry changed elsewhere. Close this sheet and reopen the day to load the latest entry before trying again.";
const fields = "day,mood,note,revision";
export function supabaseRepository(
  client: SupabaseClient,
  userId: string,
  timezone: string,
): Repository {
  return {
    async list(query, signal) {
      let request = client
        .from("mood_entries")
        .select(fields)
        .eq("user_id", userId)
        .order("day", { ascending: false });
      if ("notes" in query) {
        request = request.neq("note", "").limit(25);
        if (query.before) request = request.lt("day", query.before);
      } else
        request = request
          .gte("day", query.start)
          .lte("day", query.end)
          .limit(366);
      if (signal) request = request.abortSignal(signal);
      const { data, error } = await request;
      if (error)
        throw new Error(
          "Your journal could not be loaded. Check your connection and try again.",
        );
      return data as Entry[];
    },
    async save(entry, previous) {
      validateEntry(entry, todayKey(timezone));
      const row = { ...entry, user_id: userId };
      const request = previous
        ? client
            .from("mood_entries")
            .update({ mood: entry.mood, note: entry.note })
            .eq("user_id", userId)
            .eq("day", entry.day)
            .eq("revision", previous.revision)
        : client.from("mood_entries").insert(row);
      const { data, error } = await request.select(fields);
      if (error?.code === "23505" || (!error && !data?.length))
        throw new Error(conflictMessage);
      if (error)
        throw new Error(
          "Your check-in was not saved. Check your connection and try again.",
        );
    },
    async remove(entry) {
      const { data, error } = await client
        .from("mood_entries")
        .delete()
        .eq("user_id", userId)
        .eq("day", entry.day)
        .eq("revision", entry.revision)
        .select("day");
      if (error)
        throw new Error("Your entry was not removed. Please try again.");
      if (!data?.length) throw new Error(conflictMessage);
    },
  };
}
// An explicit, memory-only demo. Never reads or migrates the prototype's localStorage.
export function demoRepository(today: string): Repository {
  let entries: Entry[] = Array.from({ length: 65 }, (_, i) => ({
    day: dayKey(shiftDay(fromDay(today), -i - 1)),
    mood: (["green", "amber", "green", "red"] as Mood[])[i % 4],
    note: i % 4 === 0 ? "A quiet moment and a walk outside." : "",
    revision: 1,
  })).filter((_, i) => i % 9 !== 0);
  return {
    async list(query) {
      return entries
        .filter((e) =>
          "notes" in query
            ? e.note && (!query.before || e.day < query.before)
            : e.day >= query.start && e.day <= query.end,
        )
        .sort((a, b) => b.day.localeCompare(a.day))
        .slice(0, "notes" in query ? 25 : 366);
    },
    async save(draft, previous) {
      validateEntry(draft);
      const current = entries.find((e) => e.day === draft.day);
      if (current?.revision !== previous?.revision)
        throw new Error(conflictMessage);
      entries = [
        ...entries.filter((e) => e.day !== draft.day),
        { ...draft, revision: (previous?.revision ?? 0) + 1 },
      ];
    },
    async remove(entry) {
      if (entries.find((e) => e.day === entry.day)?.revision !== entry.revision)
        throw new Error(conflictMessage);
      entries = entries.filter((e) => e.day !== entry.day);
    },
  };
}
