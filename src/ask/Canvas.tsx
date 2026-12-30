import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { Artifact } from "./api";
import { querySchema, proposalSchema } from "../../ask/contracts";

const eventSchema = z
  .object({
    type: z.enum(["click", "input", "change", "submit", "keydown"]),
    target: z.number().int().positive(),
    key: z.string().max(40).optional(),
    values: z
      .array(
        z
          .object({
            id: z.number().int().positive(),
            value: z.string().max(4000),
            checked: z.boolean(),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();

export function Canvas({
  artifact,
  complete,
  refreshKey,
  bridge,
}: {
  artifact: Partial<Artifact>;
  complete: boolean;
  refreshKey: number;
  bridge: (name: string, args: unknown) => Promise<unknown>;
}) {
  const frame = useRef<HTMLIFrameElement>(null),
    bridgeRef = useRef(bridge);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    bridgeRef.current = bridge;
  }, [bridge]);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    setFailed(false);
    let alive = true,
      worker: Worker | undefined,
      channel: MessageChannel | undefined;
    let timeout: ReturnType<typeof setTimeout>,
      heartbeat: ReturnType<typeof setInterval> | undefined;
    let nextOperation = 0,
      lastUserEvent = 0,
      pending = 0,
      windowStart = Date.now(),
      calls = 0;
    const operations = new Map<number, number>();
    const fail = () => {
      if (!alive) return;
      worker?.terminate();
      worker = undefined;
      operations.clear();
      clearInterval(heartbeat);
      channel?.port1.postMessage({
        type: "paint",
        html: "",
        css: "",
        interactive: false,
        sequence: 0,
      });
      setFailed(true);
    };
    const send = (data: Record<string, unknown>) => {
      if (!worker || !alive) return;
      const operation = ++nextOperation;
      operations.set(operation, Date.now());
      worker.postMessage({ ...data, operation });
    };
    const mount = () => {
      if (!alive) return;
      channel?.port1.close();
      channel = new MessageChannel();
      const port = channel.port1;
      port.onmessage = ({ data }) => {
        if (!alive) return;
        if (data?.type === "ready") {
          clearTimeout(timeout);
          if (!complete) {
            port.postMessage({
              type: "paint",
              html: artifact.html ?? "",
              css: artifact.css ?? "",
              interactive: false,
              sequence: 0,
            });
            return;
          }
          if (JSON.stringify(artifact).length > 262144) {
            fail();
            return;
          }
          worker = new Worker(
            new URL("./sandbox/ask-worker.ts", import.meta.url),
            { type: "module", name: "Ask jus. interpreter" },
          );
          worker.onerror = (event) => {
            event.preventDefault();
            fail();
          };
          worker.onmessage = async ({ data: message }) => {
            if (!alive) return;
            if (message?.type === "idle") {
              operations.delete(message.operation);
              return;
            }
            if (message?.type === "paint") {
              if (
                typeof message.html !== "string" ||
                message.html.length > 262144
              ) {
                fail();
                return;
              }
              port.postMessage({ ...message, interactive: true });
            } else if (message?.type === "error") fail();
            else if (
              message?.type === "call" &&
              Number.isSafeInteger(message.id)
            ) {
              if (Date.now() - windowStart > 60000) {
                windowStart = Date.now();
                calls = 0;
              }
              try {
                if (++calls > 60 || pending >= 8)
                  throw new Error("Request limit reached");
                let args: unknown;
                if (message.name === "getContext")
                  args = z.object({}).strict().parse(message.args);
                else if (message.name === "getJournal")
                  args = querySchema.parse(message.args);
                else if (message.name === "proposeChange") {
                  if (Date.now() - lastUserEvent > 5000)
                    throw new Error("Use the form to propose a change");
                  args = proposalSchema.parse(message.args);
                } else throw new Error("Unsupported request");
                pending++;
                try {
                  const value = await bridgeRef.current(message.name, args);
                  if (alive) send({ type: "result", id: message.id, value });
                } finally {
                  pending--;
                }
              } catch {
                send({
                  type: "result",
                  id: message.id,
                  error:
                    "This request could not be completed. Please try again.",
                });
              }
            }
          };
          send({ type: "mount", artifact, complete: true });
          heartbeat = setInterval(() => {
            if (
              [...operations.values()].some(
                (start) => Date.now() - start > 8000,
              )
            ) {
              fail();
              return;
            }
            send({ type: "ping" });
          }, 1000);
        } else if (data?.type === "event" && complete && worker) {
          const event = eventSchema.safeParse(data.event);
          if (!event.success || !Number.isSafeInteger(data.sequence)) return;
          lastUserEvent = Date.now();
          send({ type: "event", event: event.data, sequence: data.sequence });
        }
      };
      // The trusted display frame has an opaque origin and receives only
      // sanitised markup/events. No journal API or execution bridge lives there.
      element.contentWindow?.postMessage("jus-ask-connect", "*", [
        channel.port2,
      ]);
      timeout = setTimeout(fail, 8000);
    };
    element.addEventListener("load", mount);
    element.src = "/ask-sandbox.html";
    return () => {
      alive = false;
      clearTimeout(timeout);
      clearInterval(heartbeat);
      worker?.terminate();
      channel?.port1.close();
      element.removeEventListener("load", mount);
      element.src = "about:blank";
    };
  }, [artifact, complete, refreshKey]);
  return (
    <>
      {failed && (
        <p role="alert">
          This view stopped or exceeded its limits. Refresh the view to try
          again.
        </p>
      )}
      <iframe
        ref={frame}
        title="Ask jus. canvas"
        className="ask-canvas-frame"
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
      />
    </>
  );
}
