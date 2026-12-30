import type { SupabaseClient } from "@supabase/supabase-js";
import type OpenAI from "openai";
import {
  CopilotKitRuntime,
  createCopilotKitRuntimeHandler,
} from "@copilotkit/runtime";
import { AskAgent, type GenerationContext } from "./agent.ts";
import { SupabaseAskRunner } from "./runner.ts";
import { requestSchema, querySchema, type Artifact } from "./contracts.ts";
import { z } from "zod";

type Dependencies = {
  enabled: boolean;
  generationReady?: boolean;
  siteUrl: string;
  caller: (token: string) => SupabaseClient;
  admin: () => SupabaseClient;
  openai: () => OpenAI;
  model: string;
  waitUntil: (job: Promise<void>) => void;
};
function checked<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error || result.data === null)
    throw new Error("Ask jus. could not complete the request.");
  return result.data as NonNullable<T>;
}
export function dailyUsageStart(resetAt?: string | null, now = new Date()) {
  const midnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return new Date(
    Math.max(midnight, resetAt ? Date.parse(resetAt) : 0),
  ).toISOString();
}

export async function readJournal(
  client: SupabaseClient,
  owner: string,
  query: z.infer<typeof querySchema>,
  context: { today: string; timezone: string },
) {
  const q = querySchema.parse(query);
  let request = client
    .from("mood_entries")
    .select("day,mood,note,revision")
    .eq("user_id", owner)
    .gte("day", q.start)
    .lte("day", q.end)
    .order("day", { ascending: false })
    .limit(101);
  if (q.before) request = request.lt("day", q.before);
  const entries = checked(await request);
  return {
    entries: entries.slice(0, 100),
    nextBefore: entries.length > 100 ? entries[99].day : null,
    ...context,
  };
}

export function createAskHandler(deps: Dependencies) {
  const origin = new URL(deps.siteUrl).origin;
  return async (request: Request): Promise<Response> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
    };
    const reply = (status: number, value: unknown) =>
      new Response(JSON.stringify(value), { status, headers });
    if (request.headers.get("origin") !== origin)
      return reply(403, { message: "Origin not allowed." });
    headers["Access-Control-Allow-Origin"] = origin;
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Access-Control-Allow-Headers":
            "authorization, apikey, content-type, x-client-info",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
        },
      });
    if (request.method !== "POST")
      return reply(405, { message: "POST required." });
    if (!deps.enabled)
      return reply(503, {
        message: "Ask jus. is not available in this environment yet.",
      });
    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return reply(401, { message: "Sign in again." });
    try {
      if (!request.headers.get("content-type")?.startsWith("application/json"))
        return reply(415, { message: "JSON required." });
      const reader = request.body?.getReader();
      if (!reader) return reply(400, { message: "Request required." });
      let raw = "",
        size = 0;
      const decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 64000) {
          await reader.cancel();
          return reply(413, { message: "Request too large." });
        }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
      const parsed = requestSchema.safeParse(JSON.parse(raw));
      if (!parsed.success)
        return reply(400, { message: "Invalid Ask jus. request." });
      const body = parsed.data,
        client = deps.caller(token);
      const claimsResult = await client.auth.getClaims(token),
        claims = claimsResult.data?.claims;
      if (
        claimsResult.error ||
        !claims ||
        claims.client_id != null ||
        claims.role !== "authenticated" ||
        !(
          claims.aud === "authenticated" ||
          (Array.isArray(claims.aud) && claims.aud.includes("authenticated"))
        )
      )
        return reply(401, { message: "A website sign-in is required." });
      const user = await client.auth.getUser(token);
      if (user.error || !user.data.user || user.data.user.id !== claims.sub)
        return reply(401, { message: "Sign in again." });
      const owner = user.data.user.id;
      const consentResult = await client
        .from("ask_consent")
        .select("enabled,version,daily_reset_at")
        .eq("user_id", owner)
        .maybeSingle();
      if (consentResult.error) throw new Error();
      const consent = consentResult.data;
      if (body.action === "state") {
        const [threads, views, runs] = await Promise.all([
          client
            .from("ask_threads")
            .select("id,name")
            .eq("user_id", owner)
            .order("created_at", { ascending: false })
            .limit(100),
          client
            .from("ask_views")
            .select("id,name,artifact")
            .eq("user_id", owner)
            .order("created_at", { ascending: false })
            .limit(100),
          client
            .from("ask_runs")
            .select("id", { count: "exact", head: true })
            .eq("user_id", owner)
            .gte("created_at", dailyUsageStart(consent?.daily_reset_at)),
        ]);
        if (runs.error) throw new Error();
        return reply(200, {
          consent,
          threads: checked(threads),
          views: checked(views),
          remainingTurns: Math.max(0, 5 - (runs.count ?? 0)),
        });
      }
      if (body.action === "consent") {
        const { error } = await client.rpc("ask_set_consent", {
          allowed: body.enabled,
        });
        if (error) throw new Error();
        return reply(200, { ok: true });
      }
      if (body.action === "clearHistory") {
        // Revocation cancels in-flight requests before deleting their storage.
        const revoked = await client.rpc("ask_set_consent", { allowed: false });
        if (revoked.error) throw new Error();
        const a = await client
          .from("ask_threads")
          .delete()
          .eq("user_id", owner);
        const b = await client.from("ask_views").delete().eq("user_id", owner);
        if (a.error || b.error) throw new Error();
        return reply(200, { ok: true });
      }
      if (body.action === "thread") {
        checked(
          await client
            .from("ask_threads")
            .select("id")
            .eq("id", body.id)
            .eq("user_id", owner)
            .single(),
        );
        return reply(
          200,
          checked(
            await client
              .from("ask_runs")
              .select(
                "id,prompt,status,events,messages,artifact,created_at,deadline",
              )
              .eq("thread_id", body.id)
              .eq("user_id", owner)
              .order("created_at")
              .limit(100),
          ),
        );
      }
      if (body.action === "rename" || body.action === "delete") {
        const table = body.kind === "thread" ? "ask_threads" : "ask_views";
        const q =
          body.action === "rename"
            ? client.from(table).update({ name: body.name })
            : client.from(table).delete();
        checked(
          await q.eq("id", body.id).eq("user_id", owner).select("id").single(),
        );
        return reply(200, { ok: true });
      }
      if (!consent?.enabled)
        return reply(403, {
          message: "Enable journal sharing with OpenAI before using Ask jus.",
        });
      if (body.action === "createThread")
        return reply(
          200,
          checked(
            await client
              .from("ask_threads")
              .insert({ user_id: owner, name: body.name })
              .select("id,name")
              .single(),
          ),
        );
      if (body.action === "saveView") {
        const run = checked(
          await client
            .from("ask_runs")
            .select("artifact")
            .eq("id", body.runId)
            .eq("user_id", owner)
            .eq("status", "complete")
            .single(),
        );
        if (!run.artifact)
          return reply(400, { message: "There is no completed view to save." });
        return reply(
          200,
          checked(
            await client
              .from("ask_views")
              .insert({
                user_id: owner,
                name: body.name,
                artifact: run.artifact,
              })
              .select("id,name,artifact")
              .single(),
          ),
        );
      }
      if (body.action === "confirm" || body.action === "confirmBatch") {
        const { error } = await client.rpc(
          body.action === "confirmBatch"
            ? "ask_confirm_batch"
            : "ask_confirm_change",
          {
            intent: body.intent,
          },
        );
        if (error && body.action === "confirmBatch" && !error.code)
          return reply(503, {
            message:
              "Saving could not be verified. Reload your journal to check these days before trying again.",
          });
        if (error)
          return reply(409, {
            message:
              body.action === "confirmBatch"
                ? "No days were saved. The entries or your access may have changed, or the review expired. Reload and review all days again."
                : "The change could not be confirmed. Reload the entry and request a fresh confirmation before trying again.",
          });
        return reply(200, { ok: true });
      }
      if (body.action === "proposeBatch") {
        const { data, error } = await client.rpc("ask_propose_batch", {
          changes: body.changes,
        });
        if (error || !data)
          return reply(409, {
            message:
              "These days could not be prepared. Reload the entries and review your check-ins again.",
          });
        return reply(200, data);
      }
      if (body.action === "propose") {
        const p = body.proposal;
        return reply(
          200,
          checked(
            await client.rpc("ask_propose_change", {
              action: p.action,
              entry_day: p.day,
              entry_mood: p.mood ?? null,
              entry_note: p.note,
            }),
          ),
        );
      }
      if (body.action === "stop") {
        const admin = deps.admin();
        checked(
          await admin
            .from("ask_runs")
            .update({ cancelled: true })
            .eq("id", body.runId)
            .eq("user_id", owner)
            .select("id")
            .single(),
        );
        return reply(200, { ok: true });
      }
      const settings = checked(
        await client
          .from("journal_settings")
          .select("timezone")
          .eq("user_id", owner)
          .single(),
      );
      const today = checked(await client.rpc("journal_today")) as string;
      const context = { today, timezone: settings.timezone as string };
      if (body.action === "query")
        return reply(
          200,
          await readJournal(client, owner, body.query, context),
        );
      if (body.action === "generate") {
        if (!deps.generationReady)
          return reply(503, {
            message:
              "Ask jus. is not ready in this environment yet. Your journal remains available.",
          });
        let design: Artifact | undefined;
        if (body.viewId)
          design = checked(
            await client
              .from("ask_views")
              .select("artifact")
              .eq("id", body.viewId)
              .eq("user_id", owner)
              .single(),
          ).artifact;
        const previous = checked(
          await client
            .from("ask_runs")
            .select("prompt,messages,artifact,status")
            .eq("thread_id", body.threadId)
            .eq("user_id", owner)
            .order("created_at")
            .limit(100),
        );
        if (!design)
          design =
            [...previous]
              .reverse()
              .find((r) => r.status === "complete" && r.artifact)?.artifact ??
            undefined;
        if (previous.length >= 100)
          return reply(409, {
            message: "This conversation is full. Start a new conversation.",
          });
        const runId = crypto.randomUUID(),
          admin = deps.admin();
        const reservation = await admin.rpc("ask_begin_run", {
          owner,
          thread: body.threadId,
          run: runId,
          question: body.prompt,
          consent: consent.version,
        });
        if (reservation.error) {
          const message = reservation.error.message;
          return reply(429, {
            message: message.includes("Monthly")
              ? "The shared $50 monthly AI budget is full. It resets on the first day of next month (UTC)."
              : message.includes("Daily")
                ? "Your five daily AI turns are used. They reset at midnight UTC."
                : "A generation is already running, or your access changed. Refresh and try again.",
          });
        }
        const history = previous.flatMap((r) => [
          { id: crypto.randomUUID(), role: "user", content: r.prompt },
          ...(Array.isArray(r.messages) ? r.messages : []),
        ]);
        const messages = [
          ...history,
          { id: crypto.randomUUID(), role: "user", content: body.prompt },
        ];
        deps.waitUntil(
          executeGeneration(
            deps,
            admin,
            client,
            owner,
            runId,
            body.threadId,
            messages,
            context,
            consent.version,
            design,
          ),
        );
        return reply(202, { runId });
      }
      return reply(400, { message: "Unknown action." });
    } catch {
      return reply(503, {
        message:
          "Ask jus. could not complete this request. Check your connection and try again.",
      });
    }
  };
}

async function executeGeneration(
  deps: Dependencies,
  admin: SupabaseClient,
  client: SupabaseClient,
  owner: string,
  runId: string,
  threadId: string,
  messages: unknown[],
  context: { today: string; timezone: string },
  consentVersion: string,
  design?: Artifact,
) {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let g: GenerationContext | undefined;
  let outcome = "failed";
  try {
    timeout = setTimeout(() => controller.abort(), 90000);
    let checking = false;
    heartbeat = setInterval(() => {
      if (checking) return;
      checking = true;
      void Promise.all([
        admin
          .from("ask_runs")
          .select("cancelled")
          .eq("id", runId)
          .eq("user_id", owner)
          .maybeSingle(),
        client
          .from("ask_consent")
          .select("enabled,version")
          .eq("user_id", owner)
          .maybeSingle(),
      ])
        .then(([r, c]) => {
          if (
            r.error ||
            !r.data ||
            r.data.cancelled ||
            c.error ||
            !c.data?.enabled ||
            c.data.version !== consentVersion
          )
            controller.abort();
        })
        .finally(() => {
          checking = false;
        });
    }, 750);
    g = {
      openai: deps.openai(),
      model: deps.model,
      signal: controller.signal,
      query: async (q) => {
        controller.signal.throwIfAborted();
        return readJournal(client, owner, q, context);
      },
      context,
      design,
      artifact: null,
      cost: 0,
      usageKnown: true,
    };
    const runtime = new CopilotKitRuntime({
      agents: { "ask-jus": new AskAgent(g) },
      runner: new SupabaseAskRunner(admin, owner, runId),
      openGenerativeUI: { agents: ["ask-jus"] },
      identifyUser: () => ({ id: owner, name: "" }),
      ɵtelemetry: { capture: async () => {} },
    });
    const handler = createCopilotKitRuntimeHandler({
      runtime,
      basePath: "/runtime",
      activateChannels: false,
    });
    const response = await handler(
      new Request("https://internal.invalid/runtime/agent/ask-jus/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId,
          runId,
          messages,
          state: {},
          tools: [],
          context: [],
          forwardedProps: {},
        }),
      }),
    );
    if (!response.ok || !response.body) throw new Error();
    // Drain the runtime's stream so a lost browser connection cannot orphan
    // execution. Reconnect reads the durable events through the website API.
    const reader = response.body.getReader();
    while (!(await reader.read()).done) {
      controller.signal.throwIfAborted();
    }
    const row = checked(
      await admin
        .from("ask_runs")
        .select("events")
        .eq("id", runId)
        .eq("user_id", owner)
        .single(),
    );
    const events = row.events as {
      type: string;
      messageId?: string;
      delta?: string;
    }[];
    if (
      !events.some((e) => e.type === "RUN_FINISHED") ||
      events.some((e) => e.type === "RUN_ERROR")
    )
      throw new Error();
    const text = new Map<string, string>();
    for (const e of events)
      if (e.type === "TEXT_MESSAGE_CONTENT" && e.messageId)
        text.set(e.messageId, (text.get(e.messageId) ?? "") + e.delta);
    const result = await admin
      .from("ask_runs")
      .update({
        artifact: g.artifact,
        messages: [...text].map(([id, content]) => ({
          id,
          role: "assistant",
          content,
        })),
      })
      .eq("id", runId)
      .eq("user_id", owner)
      .eq("thread_id", threadId);
    if (result.error) throw new Error();
    outcome = "complete";
  } catch {
    outcome = controller.signal.aborted ? "cancelled" : "failed";
  } finally {
    clearTimeout(timeout);
    clearInterval(heartbeat);
    await admin.rpc("ask_finish_run", {
      run: runId,
      // Initialization failed before a provider request when g is absent.
      actual_micro: (g?.usageKnown ?? true) ? (g?.cost ?? 0) : null,
      outcome: (g?.usageKnown ?? true) ? outcome : "uncertain",
    });
  }
}
