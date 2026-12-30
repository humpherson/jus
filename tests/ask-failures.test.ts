// @vitest-environment node
import { expect, it, vi } from "vitest";
import OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunAgentInput } from "@ag-ui/client";
import { AskAgent, type GenerationContext } from "../ask/agent";
import { createAskHandler } from "../ask/handler";

const owner = "00000000-0000-4000-8000-000000000001";
const thread = "10000000-0000-4000-8000-000000000001";
const consent = "20000000-0000-4000-8000-000000000001";

function completed(output: OpenAI.Responses.ResponseOutputItem[]) {
  const events: unknown[] = output.flatMap((item, index) =>
    item.type === "function_call" && item.name === "generateSandboxedUi"
      ? [
          {
            type: "response.output_item.added",
            output_index: index,
            item: { ...item, arguments: "" },
          },
          {
            type: "response.function_call_arguments.delta",
            output_index: index,
            delta: item.arguments,
          },
        ]
      : [],
  );
  events.push({
    type: "response.completed",
    response: {
      id: "response_fixture",
      status: "completed",
      output,
      usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
    },
  });
  return new Response(
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

it("replays all response items in order before journal tool results without exposing opaque items to the UI", async () => {
  // Opaque protocol fixture, never private model output or journal content.
  const previous: OpenAI.Responses.ResponseOutputItem[] = [
    {
      type: "reasoning",
      id: "rs_fixture",
      summary: [],
      encrypted_content: "opaque-fixture",
    },
    {
      type: "message",
      id: "msg_fixture",
      role: "assistant",
      status: "completed",
      content: [
        {
          type: "output_text",
          text: "Checking the requested dates",
          annotations: [],
          logprobs: [],
        },
      ],
    },
    ...["one", "two"].map((id) => ({
      type: "function_call" as const,
      id: `fc_${id}`,
      call_id: `call_${id}`,
      name: "getJournal",
      arguments: JSON.stringify({ start: "2026-12-01", end: "2026-12-30" }),
    })),
  ];
  const requests: OpenAI.Responses.ResponseCreateParamsStreaming[] = [];
  const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    return completed(
      requests.length === 1
        ? previous
        : [
            {
              type: "function_call",
              id: "fc_view",
              call_id: "call_view",
              name: "generateSandboxedUi",
              arguments: JSON.stringify({
                css: "",
                html: "<h1>Synthetic view</h1>",
                jsFunctions: "",
                jsExpressions: [],
              }),
            },
          ],
    );
  });
  const query = vi.fn(async () => ({ entries: [] }));
  const g: GenerationContext = {
    openai: new OpenAI({
      apiKey: "synthetic-only",
      maxRetries: 0,
      fetch: fetcher,
    }),
    model: "gpt-6.2-sol",
    signal: new AbortController().signal,
    query,
    context: { today: "2026-12-30", timezone: "UTC" },
    artifact: null,
    cost: 0,
    usageKnown: true,
  };
  const agent = new AskAgent(g);
  const input: RunAgentInput = {
    threadId: thread,
    runId: consent,
    messages: [{ id: "question", role: "user", content: "Explore my journal" }],
    state: {},
    tools: [],
    context: [],
    forwardedProps: {},
  };
  agent.setMessages(input.messages);
  const events: unknown[] = [];
  await agent.runAgent(input, {
    onEvent: ({ event }) => {
      events.push(event);
    },
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(query).toHaveBeenCalledTimes(2);
  expect(requests[1].input).toEqual([
    { role: "user", content: "Explore my journal" },
    ...previous,
    ...["one", "two"].map((id) => ({
      type: "function_call_output",
      call_id: `call_${id}`,
      output: JSON.stringify({ entries: [] }),
    })),
  ]);
  expect(requests.every((request) => request.store === false)).toBe(true);
  expect(
    requests.every((request) =>
      request.include?.includes("reasoning.encrypted_content"),
    ),
  ).toBe(true);
  expect(g.cost).toBe(800);
  expect(g.usageKnown).toBe(true);
  expect(JSON.stringify(events)).not.toContain("opaque-fixture");
});

it("settles a provider initialization failure at zero cost and clears all run timers", async () => {
  vi.useFakeTimers();
  try {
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
            ? { enabled: true, version: consent }
            : { timezone: "UTC" };
        const q = {
          select: () => q,
          eq: () => q,
          order: () => q,
          maybeSingle: async () => ({ data: value, error: null }),
          single: async () => ({ data: value, error: null }),
          limit: async () => ({ data: [], error: null }),
        };
        return q;
      },
      rpc: async () => ({ data: "2026-12-30", error: null }),
    } as unknown as SupabaseClient;
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const admin = { rpc } as unknown as SupabaseClient;
    const openai = vi.fn(() => {
      throw new Error("Synthetic missing key");
    });
    let job: Promise<void> | undefined;
    const waitUntil = vi.fn((pending: Promise<void>) => {
      job = pending;
      // Observe the original failure without letting it escape the test runner.
      void pending.catch(() => {});
    });
    const response = await createAskHandler({
      enabled: true,
      generationReady: true,
      siteUrl: "https://poshgravy.com",
      caller: () => client,
      admin: () => admin,
      openai,
      model: "gpt-6.2-sol",
      waitUntil,
    })(
      new Request("https://fixture.invalid/ask-jus", {
        method: "POST",
        headers: {
          origin: "https://poshgravy.com",
          authorization: "Bearer fixture",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "generate",
          threadId: thread,
          prompt: "Synthetic request",
        }),
      }),
    );
    expect(response.status).toBe(202);
    const { runId } = await response.json();
    expect(waitUntil).toHaveBeenCalledOnce();
    await expect(job).resolves.toBeUndefined();
    expect(openai).toHaveBeenCalledOnce();
    expect(rpc.mock.calls).toEqual([
      [
        "ask_begin_run",
        { owner, thread, run: runId, question: "Synthetic request", consent },
      ],
      ["ask_finish_run", { run: runId, actual_micro: 0, outcome: "failed" }],
    ]);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
  }
});
