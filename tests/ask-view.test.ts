// @vitest-environment node
import { expect, it, vi } from "vitest";
import OpenAI from "openai";
import type { BaseEvent, RunAgentInput } from "@ag-ui/client";
import { AskAgent, type GenerationContext } from "../ask/agent";

const view = {
  css: "body{color:#244f78}",
  html: "<h1>Synthetic view</h1>",
  jsFunctions: "",
  jsExpressions: [],
};
const query: OpenAI.Responses.ResponseOutputItem = {
  type: "function_call",
  id: "fc_query",
  call_id: "query",
  name: "getJournal",
  arguments: JSON.stringify({ start: "2026-12-01", end: "2026-12-07" }),
};
const message: OpenAI.Responses.ResponseOutputItem = {
  type: "message",
  id: "msg_answer",
  role: "assistant",
  status: "completed",
  content: [
    {
      type: "output_text",
      text: "A synthetic text-only answer",
      annotations: [],
      logprobs: [],
    },
  ],
};
const generated: OpenAI.Responses.ResponseOutputItem = {
  type: "function_call",
  id: "fc_view",
  call_id: "view",
  name: "generateSandboxedUi",
  arguments: JSON.stringify(view),
};
function setup(
  outputs: OpenAI.Responses.ResponseOutputItem[][],
  design = false,
) {
  const requests: OpenAI.Responses.ResponseCreateParamsStreaming[] = [];
  const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    const output = outputs[requests.length - 1];
    if (!output) throw new Error("Unexpected extra provider call");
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
  });
  const g: GenerationContext = {
    openai: new OpenAI({
      apiKey: "synthetic-only",
      maxRetries: 0,
      fetch: fetcher,
    }),
    model: "gpt-6.2-sol",
    signal: new AbortController().signal,
    query: vi.fn(async () => ({ entries: [] })),
    context: { today: "2026-12-07", timezone: "UTC" },
    ...(design ? { design: view } : {}),
    artifact: null,
    cost: 0,
    usageKnown: true,
  };
  const input: RunAgentInput = {
    threadId: "10000000-0000-4000-8000-000000000001",
    runId: "20000000-0000-4000-8000-000000000001",
    messages: [
      { id: "question", role: "user", content: "Show my recorded moods" },
    ],
    state: {},
    tools: [],
    context: [],
    forwardedProps: {},
  };
  const agent = new AskAgent(g);
  agent.setMessages(input.messages);
  const events: BaseEvent[] = [];
  return {
    g,
    requests,
    events,
    run: () =>
      agent.runAgent(input, {
        onEvent: ({ event }) => {
          events.push(event);
        },
      }),
  };
}

it("requires a canvas after journal retrieval even when the model first responds only with text", async () => {
  const test = setup([[query], [message], [generated]]);
  await test.run();
  expect(test.requests).toHaveLength(3);
  expect(test.requests[2].tool_choice).toEqual({
    type: "function",
    name: "generateSandboxedUi",
  });
  expect(test.g.artifact).toEqual(view);
  expect(test.events.at(-1)?.type).toBe("RUN_FINISHED");
  expect(test.g.cost).toBe(1200);
});

it("keeps the second call free to retrieve another page before the final canvas", async () => {
  const test = setup([[query], [query], [generated]]);
  await test.run();
  expect(test.requests[1].tool_choice).toBe("auto");
  expect(test.requests[2].tool_choice).toEqual({
    type: "function",
    name: "generateSandboxedUi",
  });
  expect(test.g.query).toHaveBeenCalledTimes(2);
  expect(test.g.artifact).toEqual(view);
});

it("fails rather than completing with a missing required view and never exceeds three provider calls", async () => {
  const test = setup([[query], [message], [message]]);
  await expect(test.run()).rejects.toThrow();
  expect(test.requests).toHaveLength(3);
  expect(test.g.artifact).toBeNull();
  expect(test.events.some((event) => event.type === "RUN_FINISHED")).toBe(
    false,
  );
});

it("allows general conversational replies without querying the journal or forcing a canvas", async () => {
  const test = setup([[message]]);
  await test.run();
  expect(test.requests).toHaveLength(1);
  expect(test.g.query).not.toHaveBeenCalled();
  expect(test.g.artifact).toBeNull();
  expect(test.events.at(-1)?.type).toBe("RUN_FINISHED");
});

it("requires a fresh canvas when adapting an existing saved design", async () => {
  const test = setup([[message], [message], [generated]], true);
  await test.run();
  expect(test.requests[2].tool_choice).toEqual({
    type: "function",
    name: "generateSandboxedUi",
  });
  expect(test.g.artifact).toEqual(view);
});
