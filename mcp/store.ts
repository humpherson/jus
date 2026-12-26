import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  JournalError,
  type CommitResult,
  type ChangeStatus,
  type Draft,
  type Identity,
  type JournalStore,
  type StoredEntry,
} from "./core.ts";

export function scopedClient(url: string, key: string, token: string) {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}
export async function loadIdentity(
  client: SupabaseClient,
  userId: string,
  clientId: string,
  resource: string,
  version: string,
): Promise<Identity> {
  const [grant, settings, approved] = await Promise.all([
    client
      .from("mcp_connections")
      .select("version,active")
      .eq("user_id", userId)
      .eq("client_id", clientId)
      .maybeSingle(),
    client
      .from("journal_settings")
      .select("timezone")
      .eq("user_id", userId)
      .maybeSingle(),
    client
      .from("mcp_clients")
      .select("resource,enabled")
      .eq("client_id", clientId)
      .maybeSingle(),
  ]);
  if (
    grant.error ||
    settings.error ||
    approved.error ||
    !grant.data?.active ||
    grant.data.version !== version ||
    !settings.data?.timezone ||
    !approved.data?.enabled ||
    approved.data.resource !== resource
  ) {
    throw new JournalError(
      "connection_required",
      "Connect your jus. account again before using journal tools.",
    );
  }
  return {
    userId,
    clientId,
    version: grant.data.version,
    timezone: settings.data.timezone,
  };
}
export class SupabaseJournalStore implements JournalStore {
  constructor(
    private user: SupabaseClient,
    private backend: SupabaseClient,
    private identity: Identity,
  ) {}
  async changeStatus(approvalId: string): Promise<ChangeStatus> {
    // The replay table is backend-only. Always scope privileged reads to the
    // authenticated owner; return no journal data or raw receipt contents.
    const { data, error } = await this.backend
      .from("mcp_replays")
      .select("result")
      .eq("user_id", this.identity.userId)
      .eq("ticket_id", approvalId)
      .maybeSingle();
    if (error)
      throw new JournalError(
        "status_unavailable",
        "The outcome could not be checked. Try again.",
      );
    if (!data) return { status: "not_found" };
    const status = data.result?.status;
    if (status !== "saved" && status !== "cancelled")
      throw new JournalError(
        "status_unavailable",
        "The outcome could not be checked. Try again.",
      );
    return { status };
  }
  async guard(bucket: "read" | "preview" | "confirm") {
    // Recheck the version as well as active status. Reconnecting invalidates old widgets.
    const { data: grant, error } = await this.user
      .from("mcp_connections")
      .select("active,version")
      .eq("user_id", this.identity.userId)
      .eq("client_id", this.identity.clientId)
      .maybeSingle();
    if (error || !grant?.active || grant.version !== this.identity.version)
      throw new JournalError(
        "connection_required",
        "Connect your jus. account again.",
      );
    const limit = await this.user.rpc("mcp_take_rate", { p_bucket: bucket });
    if (limit.error)
      throw new JournalError(
        "connection_required",
        "Journal access is unavailable. Reconnect or try again.",
      );
    if (!limit.data)
      throw new JournalError(
        "rate_limited",
        "Too many requests. Wait a minute and try again.",
      );
  }
  async get(day: string): Promise<StoredEntry | null> {
    const { data, error } = await this.user
      .from("mood_entries")
      .select("day,mood,note,revision,created_at")
      .eq("user_id", this.identity.userId)
      .eq("day", day)
      .maybeSingle();
    if (error)
      throw new JournalError(
        "load_failed",
        "Your journal could not be loaded.",
      );
    return data;
  }
  async list(options: {
    before?: string;
    notes?: boolean;
    start?: string;
    end?: string;
    limit: number;
  }): Promise<StoredEntry[]> {
    // Trend/history calls do not fetch notes at all.
    let request = this.user
      .from("mood_entries")
      .select(options.notes ? "day,mood,note,revision,created_at" : "day,mood")
      .eq("user_id", this.identity.userId)
      .order("day", { ascending: false })
      .limit(options.limit);
    if (options.notes) request = request.neq("note", "");
    if (options.before) request = request.lt("day", options.before);
    if (options.start) request = request.gte("day", options.start);
    if (options.end) request = request.lte("day", options.end);
    const { data, error } = await request;
    if (error)
      throw new JournalError(
        "load_failed",
        "Your journal could not be loaded.",
      );
    return (data ?? []) as unknown as StoredEntry[];
  }
  async commit(
    identity: Identity,
    draft: Draft,
    ticket: { id: string; expires: number },
  ): Promise<CommitResult> {
    const { data, error } = await this.backend.rpc("mcp_commit", {
      p_user_id: identity.userId,
      p_client_id: identity.clientId,
      p_version: identity.version,
      p_ticket_id: ticket.id,
      p_expires_at: new Date(ticket.expires * 1000).toISOString(),
      p_action: draft.action,
      p_day: draft.day,
      p_mood: draft.mood,
      p_note: draft.note,
      p_revision: draft.revision,
      p_created_at: draft.created_at,
    });
    if (error) {
      if (["40001", "23505"].includes(error.code))
        throw new JournalError(
          "conflict",
          "This entry changed elsewhere. Request a new preview before confirming.",
        );
      if (error.code === "42501")
        throw new JournalError(
          "connection_required",
          "Your connection was revoked. Reconnect before making changes.",
        );
      throw new JournalError(
        "not_saved",
        "The change could not be saved. Retry the same confirmation, or request a fresh preview.",
      );
    }
    return data as CommitResult;
  }
  async cancel(
    identity: Identity,
    ticket: { id: string; expires: number },
  ): Promise<CommitResult> {
    const { data, error } = await this.backend.rpc("mcp_cancel", {
      p_user_id: identity.userId,
      p_client_id: identity.clientId,
      p_version: identity.version,
      p_ticket_id: ticket.id,
      p_expires_at: new Date(ticket.expires * 1000).toISOString(),
    });
    if (error)
      throw new JournalError(
        "cancel_failed",
        "Cancellation could not be confirmed. Retry Cancel before leaving this card.",
      );
    return data as CommitResult;
  }
}
