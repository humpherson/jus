import OpenAI from "openai";
import {
  AbstractAgent,
  EventType,
  type BaseEvent,
  type RunAgentInput,
} from "@ag-ui/client";
import { Observable } from "rxjs";
import { z } from "zod";
import { artifactSchema, querySchema, type Artifact } from "./contracts.ts";
import { askInstructions } from "./prompt.ts";

export interface GenerationContext {
  openai: OpenAI;
  model: string;
  signal: AbortSignal;
  query: (query: z.infer<typeof querySchema>) => Promise<unknown>;
  context: { today: string; timezone: string };
  design?: Artifact;
  artifact: Artifact | null;
  cost: number;
  usageKnown: boolean;
}
const tools: OpenAI.Responses.Tool[] = [
  {
    type: "function",
    name: "getJournal",
    description:
      "Read a bounded page of the owner's journal. Follow nextBefore for more.",
    parameters: z.toJSONSchema(querySchema),
    strict: false,
  },
  {
    type: "function",
    name: "generateSandboxedUi",
    description:
      "Build an arbitrary private, self-contained interface. Follow the system bridge and sandbox contract.",
    parameters: z.toJSONSchema(artifactSchema),
    strict: false,
  },
];

export class AskAgent extends AbstractAgent {
  constructor(private readonly generation: GenerationContext) {
    super({ agentId: "ask-jus" });
  }
  override clone() {
    const clone = new AskAgent(this.generation);
    clone.use(...this.middlewares);
    return clone;
  }
  run(input: RunAgentInput): Observable<BaseEvent> {
    return new Observable((observer) => {
      const emit = (event: BaseEvent) => observer.next(event);
      void this.generate(input, emit).then(
        () => observer.complete(),
        () =>
          observer.error(
            new Error("Generation interrupted. Your journal has not changed."),
          ),
      );
    });
  }
  private async generate(
    input: RunAgentInput,
    emit: (event: BaseEvent) => void,
  ) {
    const g = this.generation;
    const history: OpenAI.Responses.ResponseInputItem[] = input.messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: typeof m.content === "string" ? m.content : "",
      }));
    const instructions =
      askInstructions +
      "\nAccount context: " +
      JSON.stringify(g.context) +
      (g.design ? "\nSaved design to adapt: " + JSON.stringify(g.design) : "");
    emit({
      type: EventType.RUN_STARTED,
      threadId: input.threadId,
      runId: input.runId,
    } as BaseEvent);
    let needsView = !!g.design;
    for (let call = 0; call < 3; call++) {
      g.signal.throwIfAborted();
      // One UTF-8 byte is a conservative token upper bound for supported text.
      // Leave additional space for message/tool protocol overhead. Never silently
      // truncate a journal query or a user's conversation.
      if (
        new TextEncoder().encode(
          JSON.stringify({ instructions, input: history, tools }),
        ).length > 28000
      )
        throw new Error(
          "Context limit reached. Start a new conversation with a narrower date range.",
        );
      g.usageKnown = false;
      const stream = await g.openai.responses.create(
        {
          model: g.model,
          instructions,
          input: history,
          tools,
          // Reserve the last allowed call for the missing canvas. Earlier
          // calls may still retrieve additional journal pages when needed.
          tool_choice:
            needsView && !g.artifact && call === 2
              ? { type: "function", name: "generateSandboxedUi" }
              : "auto",
          store: false,
          // Stateless tool continuations need the provider's opaque context.
          include: ["reasoning.encrypted_content"],
          stream: true,
          max_output_tokens: 16384,
          reasoning: { effort: "low" },
        },
        { signal: g.signal },
      );
      let complete: OpenAI.Responses.Response | undefined;
      let textId: string | undefined;
      const toolIds = new Map<number, { id: string; name: string }>();
      for await (const event of stream) {
        g.signal.throwIfAborted();
        if (event.type === "response.output_text.delta") {
          if (!textId) {
            textId = crypto.randomUUID();
            emit({
              type: EventType.TEXT_MESSAGE_START,
              messageId: textId,
              role: "assistant",
            } as BaseEvent);
          }
          emit({
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId: textId,
            delta: event.delta,
          } as BaseEvent);
        }
        if (
          event.type === "response.output_item.added" &&
          event.item.type === "function_call"
        ) {
          toolIds.set(event.output_index, {
            id: event.item.call_id,
            name: event.item.name,
          });
          if (event.item.name === "generateSandboxedUi")
            emit({
              type: EventType.TOOL_CALL_START,
              toolCallId: event.item.call_id,
              toolCallName: event.item.name,
            } as BaseEvent);
        }
        if (
          event.type === "response.function_call_arguments.delta" &&
          toolIds.get(event.output_index)?.name === "generateSandboxedUi"
        ) {
          // Only the UI function is forwarded to the CopilotKit transform.
          // Query function arguments are never executed by the browser.
          emit({
            type: EventType.TOOL_CALL_ARGS,
            toolCallId: toolIds.get(event.output_index)!.id,
            delta: event.delta,
          } as BaseEvent);
        }
        if (event.type === "response.completed") complete = event.response;
      }
      if (textId)
        emit({
          type: EventType.TEXT_MESSAGE_END,
          messageId: textId,
        } as BaseEvent);
      if (!complete?.usage) throw new Error("Usage could not be confirmed");
      g.usageKnown = true;
      g.cost +=
        complete.usage.input_tokens * 2 + complete.usage.output_tokens * 10;
      if (
        complete.usage.input_tokens > 32768 ||
        complete.usage.output_tokens > 16384
      )
        throw new Error("Usage exceeds configured limits");
      // Preserve supported response items in order before tool results.
      // Only function tools are enabled; reject unexpected item types rather
      // than silently dropping context or replaying unsupported built-in tools.
      // Opaque reasoning items stay in this server-side turn, never UI events.
      for (const item of complete.output) {
        if (
          item.type !== "reasoning" &&
          item.type !== "message" &&
          item.type !== "function_call"
        )
          throw new Error("Unsupported response item");
        history.push(item);
      }
      let queried = false;
      for (const item of complete.output) {
        if (item.type !== "function_call") continue;
        if (item.name === "generateSandboxedUi") {
          g.artifact = artifactSchema.parse(JSON.parse(item.arguments));
          emit({
            type: EventType.TOOL_CALL_END,
            toolCallId: item.call_id,
          } as BaseEvent);
          history.push({
            type: "function_call_output",
            call_id: item.call_id,
            output: "View generated. No journal changes have been saved.",
          });
        } else if (item.name === "getJournal") {
          needsView = true;
          const result = await g.query(
            querySchema.parse(JSON.parse(item.arguments)),
          );
          history.push({
            type: "function_call_output",
            call_id: item.call_id,
            output: JSON.stringify(result),
          });
          queried = true;
        } else throw new Error("Unknown tool");
      }
      if (!queried && (!needsView || g.artifact)) {
        emit({
          type: EventType.RUN_FINISHED,
          threadId: input.threadId,
          runId: input.runId,
        } as BaseEvent);
        return;
      }
    }
    throw new Error("Turn limit reached. Try a narrower request.");
  }
}
