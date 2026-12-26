import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import {
  fromDay,
  dayKey,
  todayKey,
  periodKeys,
  stats,
  validateEntry,
  type Entry,
  type Mood,
  type Period,
} from "../src/domain/journal.ts";

export class JournalError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((day) => {
    try {
      return Number(day.slice(0, 4)) >= 100 && dayKey(fromDay(day)) === day;
    } catch {
      return false;
    }
  }, "Choose a valid calendar date.");
const moodSchema = z.enum(["green", "amber", "red"]);
const noteSchema = z
  .string()
  .refine(
    (note) => Array.from(note).length <= 280,
    "Keep your note to 280 characters.",
  );
export const changeSchema = z
  .object({
    action: z.enum(["create", "update", "delete"]),
    day: dateSchema,
    mood: moodSchema.optional(),
    note: noteSchema.optional(),
  })
  .strict();
export type Change = z.infer<typeof changeSchema>;
export type StoredEntry = Entry & { created_at: string };
export type Identity = {
  userId: string;
  clientId: string;
  version: string;
  timezone: string;
};
export type CommitResult = {
  status: "saved" | "cancelled";
  action?: Change["action"];
  day?: string;
  revision?: number | null;
};
export type ChangeStatus = {
  status: "saved" | "cancelled" | "not_found";
  can_confirm?: boolean;
};
export type Draft = {
  action: Change["action"];
  day: string;
  mood: Mood | null;
  note: string | null;
  revision: number | null;
  created_at: string | null;
};
export interface JournalStore {
  guard(bucket: "read" | "preview" | "confirm"): Promise<void>;
  changeStatus(approvalId: string): Promise<ChangeStatus>;
  get(day: string): Promise<StoredEntry | null>;
  list(options: {
    before?: string;
    notes?: boolean;
    start?: string;
    end?: string;
    limit: number;
  }): Promise<StoredEntry[]>;
  commit(
    identity: Identity,
    draft: Draft,
    ticket: { id: string; expires: number },
  ): Promise<CommitResult>;
  cancel(
    identity: Identity,
    ticket: { id: string; expires: number },
  ): Promise<CommitResult>;
}
const ticketDraft = z
  .object({
    action: z.enum(["create", "update", "delete"]),
    day: dateSchema,
    mood: moodSchema.nullable(),
    note: noteSchema.nullable(),
    revision: z.number().int().positive().nullable(),
    created_at: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();

// Tickets are private to the UI (_meta), never tool text or structuredContent.
// A separate key is used; Supabase's authentication signing keys are untouched.
export class ApprovalTickets {
  constructor(
    private key: Uint8Array,
    private resource: string,
    private now = () => Date.now(),
  ) {
    if (key.length < 32)
      throw new Error("Approval key must have at least 32 random bytes.");
  }
  async issue(identity: Identity, draft: Draft) {
    const issued = Math.floor(this.now() / 1000);
    const id = crypto.randomUUID();
    const token = await new SignJWT({
      client_id: identity.clientId,
      version: identity.version,
      draft,
    })
      .setProtectedHeader({ alg: "HS256", typ: "jus-approval+jwt" })
      .setIssuer(this.resource)
      .setAudience(this.resource)
      .setSubject(identity.userId)
      .setJti(id)
      .setIssuedAt(issued)
      .setExpirationTime(issued + 600)
      .sign(this.key);
    return {
      token,
      id,
      expiresAt: new Date((issued + 600) * 1000).toISOString(),
    };
  }
  async verify(token: string, identity: Identity) {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ["HS256"],
        typ: "jus-approval+jwt",
        issuer: this.resource,
        audience: this.resource,
        subject: identity.userId,
        currentDate: new Date(this.now()),
        maxTokenAge: "10m",
      });
      if (
        payload.client_id !== identity.clientId ||
        payload.version !== identity.version ||
        !z.uuid().safeParse(payload.jti).success ||
        !payload.exp ||
        !payload.iat ||
        payload.exp - payload.iat > 600
      )
        throw new Error();
      return {
        draft: ticketDraft.parse(payload.draft),
        id: payload.jti!,
        expires: payload.exp,
      };
    } catch {
      throw new JournalError(
        "preview_invalid",
        "This preview is unavailable or expired. Request a new preview.",
      );
    }
  }
}

export class JournalService {
  constructor(
    public identity: Identity,
    private store: JournalStore,
    private tickets: ApprovalTickets,
    private now = () => Date.now(),
  ) {}
  private date() {
    return todayKey(this.identity.timezone, new Date(this.now()));
  }
  async context() {
    await this.store.guard("read");
    return { today: this.date(), timezone: this.identity.timezone };
  }
  async entry(day: string) {
    dateSchema.parse(day);
    await this.store.guard("read");
    const entry = await this.store.get(day);
    return {
      day,
      entry: entry
        ? {
            day: entry.day,
            mood: entry.mood,
            note: entry.note,
            revision: entry.revision,
          }
        : null,
    };
  }
  async history(
    before?: string,
    notes = false,
    range: { start?: string; end?: string } = {},
  ) {
    if (before) dateSchema.parse(before);
    if (range.start) dateSchema.parse(range.start);
    if (range.end) dateSchema.parse(range.end);
    if (range.start && range.end && range.start > range.end)
      throw new JournalError(
        "invalid_range",
        "Choose a start date on or before the end date.",
      );
    await this.store.guard("read");
    const rows = await this.store.list({ before, notes, ...range, limit: 26 });
    const entries = rows
      .slice(0, 25)
      .map((e) =>
        notes
          ? { day: e.day, mood: e.mood, note: e.note }
          : { day: e.day, mood: e.mood },
      );
    return {
      entries,
      next_before: rows.length > 25 ? entries.at(-1)!.day : null,
    };
  }
  async trends(period: Period) {
    await this.store.guard("read");
    const days = periodKeys(period, this.date());
    const entries = await this.store.list({
      start: days[0],
      end: days.at(-1),
      limit: 31,
    });
    const summary = stats(entries, days);
    const percentages = Object.fromEntries(
      Object.entries(summary.counts).map(([m, c]) => [
        m,
        summary.total ? Math.round((c / summary.total) * 100) : null,
      ]),
    );
    const todayMood = entries.find((e) => e.day === this.date())?.mood;
    return {
      period,
      start: days[0],
      end: days.at(-1),
      timezone: this.identity.timezone,
      logged_days: summary.total,
      calendar_days: days.length,
      missing_days: days.length - summary.total,
      counts: summary.counts,
      percentages,
      today: todayMood
        ? {
            mood: todayMood,
            matching_days: summary.counts[todayMood],
            denominator: summary.total,
            includes_today: true,
          }
        : null,
      weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
        (weekday, i) => ({
          weekday,
          ...stats(
            entries,
            days.filter((d) => (fromDay(d).getUTCDay() + 6) % 7 === i),
          ),
        }),
      ),
    };
  }
  async preview(input: Change) {
    const change = changeSchema.parse(input);
    await this.store.guard("preview");
    if (change.day > this.date())
      throw new JournalError(
        "future_day",
        "Choose today or an earlier calendar day.",
      );
    const previous = await this.store.get(change.day);
    if (change.action === "create" && previous)
      throw new JournalError(
        "entry_exists",
        "That day already has an entry. Request an edit instead.",
      );
    if (change.action !== "create" && !previous)
      throw new JournalError("not_found", "There is no entry for that day.");
    if (
      change.action === "delete" &&
      (change.mood !== undefined || change.note !== undefined)
    )
      throw new JournalError("invalid_change", "Deletion accepts a date only.");
    if (
      change.action === "update" &&
      change.mood === undefined &&
      change.note === undefined
    )
      throw new JournalError(
        "invalid_change",
        "Specify a mood or note to change.",
      );
    const mood = change.mood ?? previous?.mood;
    const note = change.note ?? previous?.note ?? "";
    if (!mood)
      throw new JournalError("mood_required", "Choose green, amber or red.");
    validateEntry({ day: change.day, mood, note }, this.date());
    const draft: Draft = {
      action: change.action,
      day: change.day,
      mood: change.action === "delete" ? null : mood,
      note: change.action === "delete" ? null : note,
      revision: previous?.revision ?? null,
      created_at: previous?.created_at ?? null,
    };
    const approval = await this.tickets.issue(this.identity, draft);
    return {
      summary: {
        action: change.action,
        day: change.day,
        timezone: this.identity.timezone,
        mood: change.action === "delete" ? previous!.mood : mood,
        note: change.action === "delete" ? previous!.note : note,
        expires_in_seconds: 600,
        status: "awaiting_confirmation",
      },
      ticket: approval.token,
      approvalId: approval.id,
      expiresAt: approval.expiresAt,
    };
  }
  async changeStatus(
    approvalId: string,
    token?: string,
  ): Promise<ChangeStatus> {
    z.uuid().parse(approvalId);
    await this.store.guard("read");
    const result = await this.store.changeStatus(approvalId);
    if (result.status !== "not_found") return result;
    // A missing receipt does not prove that a ticket is still usable after
    // reconnection/account changes. Verify normally before enabling the card.
    if (token) {
      try {
        const approval = await this.tickets.verify(token, this.identity);
        if (approval.id === approvalId)
          return { status: "not_found", can_confirm: true };
      } catch {
        /* A status read never bypasses ticket validity. */
      }
    }
    return { status: "not_found", can_confirm: false };
  }
  async confirm(token: string) {
    await this.store.guard("confirm");
    const ticket = await this.tickets.verify(token, this.identity);
    return this.store.commit(this.identity, ticket.draft, ticket);
  }
  async cancel(token: string) {
    await this.store.guard("confirm");
    const ticket = await this.tickets.verify(token, this.identity);
    return this.store.cancel(this.identity, ticket);
  }
}
