// Runtime smoke test in the actual Edge language runtime, with network denied.
// This agent is synthetic: it cannot call OpenAI or read journal data.
import {
  AbstractAgent,
  EventType,
  type RunAgentInput,
  type BaseEvent,
} from "@ag-ui/client";
import {
  CopilotKitRuntime,
  InMemoryAgentRunner,
  createCopilotKitRuntimeHandler,
} from "@copilotkit/runtime";
import { of } from "rxjs";

const deno = (
  globalThis as unknown as {
    Deno: { test: (name: string, run: () => Promise<void>) => void };
  }
).Deno;
class SyntheticAgent extends AbstractAgent {
  run(input: RunAgentInput) {
    return of<BaseEvent[]>(
      {
        type: EventType.RUN_STARTED,
        threadId: input.threadId,
        runId: input.runId,
      },
      {
        type: EventType.TEXT_MESSAGE_START,
        messageId: "answer",
        role: "assistant",
      },
      {
        type: EventType.TEXT_MESSAGE_CONTENT,
        messageId: "answer",
        delta: "Synthetic runtime check",
      },
      { type: EventType.TEXT_MESSAGE_END, messageId: "answer" },
      {
        type: EventType.RUN_FINISHED,
        threadId: input.threadId,
        runId: input.runId,
      },
    );
  }
}
deno.test(
  "CopilotKit fetch streaming and thread ownership work in Deno without network",
  async () => {
    const runtime = new CopilotKitRuntime({
      agents: { "ask-jus": new SyntheticAgent() },
      runner: new InMemoryAgentRunner(),
      identifyUser: (request) => ({
        id: request.headers.get("x-fixture-owner") ?? "",
        name: "",
      }),
      ɵtelemetry: { capture: async () => {} },
    });
    const handler = createCopilotKitRuntimeHandler({
      runtime,
      basePath: "/runtime",
      activateChannels: false,
    });
    const request = (owner: string) =>
      new Request("https://fixture.invalid/runtime/agent/ask-jus/run", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-fixture-owner": owner,
        },
        body: JSON.stringify({
          threadId: "10000000-0000-4000-8000-000000000001",
          runId: crypto.randomUUID(),
          messages: [
            { id: "question", role: "user", content: "Synthetic check" },
          ],
          state: {},
          tools: [],
          context: [],
          forwardedProps: {},
        }),
      });
    const response = await handler(request("owner-a"));
    const stream = await response.text();
    if (
      response.status !== 200 ||
      !stream.includes("Synthetic runtime check") ||
      !stream.includes("RUN_FINISHED")
    )
      throw new Error("Deno streaming failed");
    const other = await handler(request("owner-b"));
    const deniedBody = await other.text();
    // The runtime deliberately conceals another owner's thread as unknown.
    if (other.status !== 404 || deniedBody.includes("Synthetic runtime check"))
      throw new Error("Deno thread ownership failed");
  },
);
