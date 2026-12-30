import {
  AgentRunner,
  type AgentRunnerRunRequest,
  type AgentRunnerConnectRequest,
  type AgentRunnerIsRunningRequest,
  type AgentRunnerStopRequest,
} from "@copilotkit/runtime";
import type { BaseEvent } from "@ag-ui/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Observable } from "rxjs";

// The enclosing handler has already atomically reserved one run. All state
// needed to reconnect is stored in Postgres, never in a process-global map.
export class SupabaseAskRunner extends AgentRunner {
  constructor(
    private readonly db: SupabaseClient,
    private readonly owner: string,
    private readonly runId: string,
  ) {
    super();
  }
  override async isThreadAccessible(
    threadId: string,
    scope: { ownerId: string },
  ) {
    if (scope.ownerId !== this.owner) return false;
    const { data, error } = await this.db
      .from("ask_threads")
      .select("id")
      .eq("id", threadId)
      .eq("user_id", this.owner)
      .maybeSingle();
    return !error && !!data;
  }
  run(request: AgentRunnerRunRequest): Observable<BaseEvent> {
    return new Observable((observer) => {
      void (async () => {
        if (
          request.ownerId !== this.owner ||
          request.input.runId !== this.runId ||
          !(await this.isThreadAccessible(request.threadId, {
            ownerId: this.owner,
          }))
        )
          throw new Error("Access denied");
        const events: BaseEvent[] = [];
        let lastWrite = 0;
        const flush = async () => {
          const snapshot = JSON.stringify(events);
          if (snapshot.length > 1500000)
            throw new Error("Generated view too large");
          const { error } = await this.db
            .from("ask_runs")
            .update({ events: JSON.parse(snapshot) })
            .eq("id", this.runId)
            .eq("user_id", this.owner)
            .eq("thread_id", request.threadId);
          if (error) throw new Error("Unable to persist generation");
          lastWrite = Date.now();
        };
        await request.agent.runAgent(request.input, {
          onEvent: ({ event }) => {
            compactEvent(events, event);
            observer.next(event);
            // Save bounded snapshots rather than one database write per token.
            if (
              Date.now() - lastWrite > 150 ||
              event.type === "RUN_FINISHED" ||
              event.type === "RUN_ERROR"
            )
              return flush();
          },
        });
        await flush();
        observer.complete();
      })().catch(() =>
        observer.error(new Error("Generation could not complete")),
      );
    });
  }
  connect(request: AgentRunnerConnectRequest): Observable<BaseEvent> {
    return new Observable((observer) => {
      let stopped = false,
        seen = 0;
      const poll = async () => {
        try {
          if (
            request.ownerId !== this.owner ||
            !(await this.isThreadAccessible(request.threadId, {
              ownerId: this.owner,
            }))
          )
            throw new Error("Access denied");
          while (!stopped) {
            const { data, error } = await this.db
              .from("ask_runs")
              .select("events,status,deadline")
              .eq("id", this.runId)
              .eq("user_id", this.owner)
              .eq("thread_id", request.threadId)
              .single();
            if (error) throw error;
            for (const e of (data.events as BaseEvent[]).slice(seen)) {
              observer.next(e);
              seen++;
            }
            if (
              data.status !== "running" ||
              Date.parse(data.deadline) <= Date.now()
            )
              break;
            await new Promise((resolve) => setTimeout(resolve, 750));
          }
          observer.complete();
        } catch {
          observer.error(new Error("Unable to reconnect"));
        }
      };
      void poll();
      return () => {
        stopped = true;
      };
    });
  }
  async isRunning(request: AgentRunnerIsRunningRequest) {
    if (request.ownerId !== this.owner) return false;
    const { data } = await this.db
      .from("ask_runs")
      .select("id")
      .eq("id", this.runId)
      .eq("thread_id", request.threadId)
      .eq("user_id", this.owner)
      .eq("status", "running")
      .gt("deadline", new Date().toISOString())
      .maybeSingle();
    return !!data;
  }
  async stop(request: AgentRunnerStopRequest) {
    if (
      request.ownerId !== this.owner ||
      (request.runId && request.runId !== this.runId)
    )
      return false;
    const { error } = await this.db
      .from("ask_runs")
      .update({ cancelled: true })
      .eq("id", this.runId)
      .eq("thread_id", request.threadId)
      .eq("user_id", this.owner);
    return !error;
  }
}

export function compactEvent(events: BaseEvent[], event: BaseEvent) {
  const e = event as BaseEvent & Record<string, unknown>;
  if (e.type === "TEXT_MESSAGE_CONTENT") {
    const prior = events.find(
      (x) =>
        x.type === e.type &&
        (x as unknown as Record<string, unknown>).messageId === e.messageId,
    ) as (BaseEvent & Record<string, unknown>) | undefined;
    if (prior) {
      prior.delta = String(prior.delta ?? "") + String(e.delta ?? "");
      return;
    }
  }
  if (e.type === "ACTIVITY_DELTA") {
    const prior = events.find(
      (x) =>
        x.type === "ACTIVITY_SNAPSHOT" &&
        (x as unknown as Record<string, unknown>).messageId === e.messageId,
    ) as (BaseEvent & { content: Record<string, unknown> }) | undefined;
    if (prior && Array.isArray(e.patch)) {
      for (const p of e.patch as {
        op: string;
        path: string;
        value: unknown;
      }[]) {
        const [key, index] = p.path.slice(1).split("/");
        if (
          ![
            "html",
            "css",
            "cssComplete",
            "htmlComplete",
            "jsFunctions",
            "jsFunctionsComplete",
            "jsExpressions",
            "jsExpressionsComplete",
            "generating",
            "initialHeight",
            "placeholderMessages",
          ].includes(key)
        )
          continue;
        if (!["add", "replace"].includes(p.op)) continue;
        if (index === "-" && Array.isArray(prior.content[key]))
          (prior.content[key] as unknown[]).push(p.value);
        else if (!index) prior.content[key] = p.value;
      }
      return;
    }
  }
  events.push(structuredClone(event));
}
