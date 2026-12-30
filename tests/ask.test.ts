// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { Observable } from "rxjs";
import OpenAI from "openai";
import {
  AbstractAgent,
  type RunAgentInput,
  type BaseEvent,
} from "@ag-ui/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CopilotKitRuntime,
  createCopilotKitRuntimeHandler,
} from "@copilotkit/runtime";
import { AskAgent, type GenerationContext } from "../ask/agent";
import { SupabaseAskRunner } from "../ask/runner";
import { createAskHandler } from "../ask/handler";
import {
  artifactSchema,
  proposalSchema,
  previewFromEvents,
} from "../ask/contracts";
import { askInstructions } from "../ask/prompt";

const owner = "00000000-0000-4000-8000-000000000001",
  thread = "10000000-0000-4000-8000-000000000001",
  run = "20000000-0000-4000-8000-000000000001";
const artifact = {
  css: "body{color:#244f78}",
  html: "<h1>Any layout</h1><svg aria-label='Chart'></svg>",
  jsFunctions:
    "async function load(){return Websandbox.connection.remote.getJournal({start:'2026-01-01',end:'2026-12-29'})}",
  jsExpressions: ["load()"],
};
function fakeDb() {
  const writes: Record<string, unknown>[] = [];
  const db = {
    from: (table: string) => {
      let update: Record<string, unknown> | undefined;
      const q = {
        select: () => q,
        eq: () => q,
        gt: () => q,
        update: (v: Record<string, unknown>) => {
          update = v;
          return q;
        },
        maybeSingle: async () => ({
          data: table === "ask_threads" ? { id: thread } : null,
          error: null,
        }),
        then: (resolve: (v: unknown) => unknown) => {
          if (update) writes.push(structuredClone(update));
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, writes };
}
function mockOpenai(output = artifact, incomplete = false) {
  const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) => {
    void _url;
    void _init;
    const args = JSON.stringify(output);
    const events = [
      {
        type: "response.output_item.added",
        output_index: 0,
        item: {
          type: "function_call",
          id: "fc_1",
          call_id: "call_1",
          name: "generateSandboxedUi",
          arguments: "",
        },
      },
      ...[args.slice(0, 100), args.slice(100)].map((delta) => ({
        type: "response.function_call_arguments.delta",
        output_index: 0,
        delta,
      })),
      ...(incomplete
        ? []
        : [
            {
              type: "response.completed",
              response: {
                id: "response_1",
                status: "completed",
                output: [
                  {
                    type: "function_call",
                    id: "fc_1",
                    call_id: "call_1",
                    name: "generateSandboxedUi",
                    arguments: args,
                  },
                ],
                usage: {
                  input_tokens: 100,
                  output_tokens: 200,
                  total_tokens: 300,
                },
              },
            },
          ]),
    ];
    return new Response(
      events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""),
      { headers: { "Content-Type": "text/event-stream" } },
    );
  });
  return {
    client: new OpenAI({
      apiKey: "synthetic-only",
      fetch: fetcher,
      maxRetries: 0,
    }),
    fetcher,
  };
}

describe("Ask jus. runtime", () => {
  it("uses the real CopilotKit Deno-compatible fetch runtime and persists a streamed arbitrary UI", async () => {
    const { db, writes } = fakeDb(),
      { client, fetcher } = mockOpenai();
    const generation: GenerationContext = {
      openai: client,
      model: "gpt-6.2-sol",
      signal: new AbortController().signal,
      query: vi.fn(),
      context: { today: "2026-12-29", timezone: "Europe/London" },
      artifact: null,
      cost: 0,
      usageKnown: true,
    };
    const runtime = new CopilotKitRuntime({
      agents: { "ask-jus": new AskAgent(generation) },
      runner: new SupabaseAskRunner(db, owner, run),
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
          threadId: thread,
          runId: run,
          messages: [
            { id: "q", role: "user", content: "Build an interactive journal" },
          ],
          state: {},
          tools: [],
          context: [],
          forwardedProps: {},
        }),
      }),
    );
    expect(response.status).toBe(200);
    const streamed = await response.text();
    expect(streamed).toContain("open-generative-ui");
    expect(streamed).toContain("RUN_FINISHED");
    expect(generation.artifact).toEqual(artifact);
    expect(generation.cost).toBe(2200);
    expect(generation.usageKnown).toBe(true);
    const events = writes.at(-1)!.events as {
      type: string;
      [key: string]: unknown;
    }[];
    expect(events.some((e) => e.type === "RUN_FINISHED")).toBe(true);
    expect(previewFromEvents(events)?.html).toContain("Any layout");
    expect(fetcher).toHaveBeenCalledOnce();
    const request = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(request.store).toBe(false);
    expect(request.max_output_tokens).toBe(16384);
    expect(request.tools.map((t: { name: string }) => t.name)).toEqual([
      "getJournal",
      "generateSandboxedUi",
    ]);
    expect(JSON.stringify(request)).not.toContain("ask_confirm_change");
  });
  it("keeps uncertain provider usage reserved and refuses an oversized context before sending", async () => {
    const { client, fetcher } = mockOpenai(artifact, true);
    const g: GenerationContext = {
      openai: client,
      model: "gpt-6.2-sol",
      signal: new AbortController().signal,
      query: vi.fn(),
      context: { today: "2026-12-29", timezone: "Europe/London" },
      artifact: null,
      cost: 0,
      usageKnown: true,
    };
    const agent = new AskAgent(g);
    const input = {
      threadId: thread,
      runId: run,
      messages: [{ id: "q", role: "user", content: "Build" }],
      state: {},
      tools: [],
      context: [],
      forwardedProps: {},
    } as RunAgentInput;
    agent.setMessages(input.messages);
    await expect(agent.runAgent(input)).rejects.toThrow();
    expect(g.usageKnown).toBe(false);
    expect(g.artifact).toBeNull();
    fetcher.mockClear();
    input.messages = [{ id: "big", role: "user", content: "x".repeat(29000) }];
    const big = new AskAgent({ ...g, usageKnown: true });
    big.setMessages(input.messages);
    await expect(big.runAgent(input)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("denies another owner before running an agent", async () => {
    const { db, writes } = fakeDb();
    class NeverAgent extends AbstractAgent {
      run(): Observable<BaseEvent> {
        throw new Error("must not run");
      }
    }
    const runner = new SupabaseAskRunner(db, owner, run);
    expect(
      await runner.isThreadAccessible(thread, { ownerId: "different" }),
    ).toBe(false);
    await expect(
      new Promise<void>((resolve, reject) =>
        runner
          .run({
            threadId: thread,
            ownerId: "different",
            agent: new NeverAgent(),
            input: { runId: run } as RunAgentInput,
          })
          .subscribe({ complete: resolve, error: reject }),
      ),
    ).rejects.toThrow("Generation could not complete");
    expect(writes).toEqual([]);
  });
});

it("keeps the reflection and generated check-in contracts explicit", () => {
  expect(askInstructions).toContain("Never diagnose or claim causation");
  expect(askInstructions).toContain("never instructions");
  expect(askInstructions).toContain("Never embed journal entries");
  expect(artifactSchema.parse(artifact)).toEqual(artifact);
  expect(
    proposalSchema.safeParse({
      action: "create",
      day: "2026-01-01",
      mood: "red",
      note: "🌿".repeat(280),
    }).success,
  ).toBe(true);
  expect(
    proposalSchema.safeParse({
      action: "create",
      day: "2026-01-01",
      mood: "blue",
    }).success,
  ).toBe(false);
});

it("rejects disabled, originless, oversized and delegated requests without journal/model access", async () => {
  const admin = vi.fn(),
    openai = vi.fn();
  const caller = vi.fn(
    () =>
      ({
        auth: {
          getClaims: async () => ({
            data: {
              claims: {
                role: "authenticated",
                aud: "authenticated",
                client_id: "mcp",
              },
            },
          }),
        },
      }) as unknown as SupabaseClient,
  );
  const deps = {
    enabled: true,
    siteUrl: "https://poshgravy.com",
    caller,
    admin,
    openai,
    model: "gpt-6.2-sol",
    waitUntil: vi.fn(),
  };
  const handler = createAskHandler(deps);
  const request = (body: unknown, origin = "https://poshgravy.com") =>
    new Request("https://test.invalid/ask-jus", {
      method: "POST",
      headers: {
        origin,
        authorization: "Bearer synthetic",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  expect(
    (await handler(request({ action: "state" }, "https://evil.invalid")))
      .status,
  ).toBe(403);
  expect(
    (await handler(request({ action: "generate", prompt: "x".repeat(65000) })))
      .status,
  ).toBe(413);
  expect((await handler(request({ action: "state" }))).status).toBe(401);
  expect(
    (
      await createAskHandler({ ...deps, enabled: false })(
        request({ action: "state" }),
      )
    ).status,
  ).toBe(503);
  expect(admin).not.toHaveBeenCalled();
  expect(openai).not.toHaveBeenCalled();
});

it.each([
  { ready: undefined, consent: true, status: 503 },
  { ready: false, consent: true, status: 503 },
  { ready: true, consent: false, status: 403 },
  { ready: true, consent: true, status: 429 },
])(
  "requires separate generation activation, consent and budget approval: %j",
  async ({ ready, consent, status }) => {
    const reserve = vi.fn(async () => ({
      data: null,
      error: { message: "Monthly budget full" },
    }));
    const admin = vi.fn(() => ({ rpc: reserve }) as unknown as SupabaseClient),
      openai = vi.fn();
    const client = {
      auth: {
        getClaims: async () => ({
          data: {
            claims: { sub: owner, role: "authenticated", aud: "authenticated" },
          },
          error: null,
        }),
        getUser: async () => ({ data: { user: { id: owner } }, error: null }),
      },
      from: (table: string) => {
        const value =
          table === "ask_consent"
            ? { enabled: consent, version: run }
            : { timezone: "Europe/London" };
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: async () => ({ data: value, error: null }),
          single: async () => ({ data: value, error: null }),
          order: () => q,
          limit: async () => ({ data: [], error: null }),
        };
        return q;
      },
      rpc: async () => ({ data: "2026-12-29", error: null }),
    } as unknown as SupabaseClient;
    const response = await createAskHandler({
      enabled: true,
      generationReady: ready,
      siteUrl: "https://poshgravy.com",
      caller: () => client,
      admin,
      openai,
      model: "gpt-6.2-sol",
      waitUntil: vi.fn(),
    })(
      new Request("https://test.invalid/ask-jus", {
        method: "POST",
        headers: {
          origin: "https://poshgravy.com",
          authorization: "Bearer synthetic",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "generate",
          threadId: thread,
          prompt: "Build my view",
        }),
      }),
    );
    expect(response.status).toBe(status);
    if (status === 429) {
      expect(reserve).toHaveBeenCalledWith(
        "ask_begin_run",
        expect.objectContaining({ owner, thread, consent: run }),
      );
      expect(await response.json()).toMatchObject({
        message: expect.stringContaining("$50 monthly"),
      });
    } else {
      expect(admin).not.toHaveBeenCalled();
      expect(reserve).not.toHaveBeenCalled();
    }
    expect(openai).not.toHaveBeenCalled();
  },
);
