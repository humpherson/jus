import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { Artifact } from "./api";
import {
  querySchema,
  proposalSchema,
  batchProposalSchema,
} from "../../ask/contracts";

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

export function CanvasLoading() {
  return (
    <div className="ask-canvas-loading" role="status">
      <span className="ask-canvas-spinner" aria-hidden="true" />
      <span>Loading your view…</span>
    </div>
  );
}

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
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    bridgeRef.current = bridge;
  }, [bridge]);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    setFailed(false);
    setLoading(true);
    const instance = crypto.randomUUID();
    let alive = true,
      connected = false,
      worker: Worker | undefined,
      channel: MessageChannel | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let startupPending = true,
      startupRemaining = 8000,
      startupArmedAt = Date.now(),
      hiddenAt = document.visibilityState === "hidden" ? Date.now() : undefined;
    let nextOperation = 0,
      lastUserEvent = 0,
      pending = 0,
      windowStart = Date.now(),
      calls = 0;
    const operations = new Map<number, number>();
    const stop = () => {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      operations.clear();
      window.removeEventListener("message", displayReady);
      document.removeEventListener("visibilitychange", visibility);
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
        worker = undefined;
      }
      if (channel) {
        channel.port1.onmessage = null;
        channel.port1.close();
        channel = undefined;
      }
    };
    const fail = () => {
      if (!alive) return;
      alive = false;
      stop();
      // Navigation clears the trusted display even if its port has stopped.
      // No late worker paint or bridge response may revive a failed session.
      element.src = "about:blank";
      setFailed(true);
      setLoading(false);
    };
    const send = (data: Record<string, unknown>) => {
      if (!worker || !alive) return;
      const operation = ++nextOperation;
      operations.set(operation, Date.now());
      worker.postMessage({ ...data, operation });
    };
    const armStartup = () => {
      if (!startupPending || hiddenAt !== undefined) return;
      startupArmedAt = Date.now();
      timeout = setTimeout(fail, Math.max(0, startupRemaining));
    };
    const startHeartbeat = () => {
      if (!worker || heartbeat !== undefined || hiddenAt !== undefined) return;
      heartbeat = setInterval(() => {
        if (
          [...operations.values()].some((start) => Date.now() - start > 8000)
        ) {
          fail();
          return;
        }
        send({ type: "ping" });
      }, 1000);
    };
    function visibility() {
      if (!alive) return;
      if (document.visibilityState === "hidden") {
        if (hiddenAt !== undefined) return;
        hiddenAt = Date.now();
        if (startupPending) {
          startupRemaining -= hiddenAt - startupArmedAt;
          clearTimeout(timeout);
          timeout = undefined;
        }
        clearInterval(heartbeat);
        heartbeat = undefined;
      } else if (hiddenAt !== undefined) {
        const now = Date.now(),
          paused = now - hiddenAt;
        // Browser suspension is not interpreter CPU time. Retain the active
        // time already spent and every pending operation, including mount.
        for (const [id, start] of operations)
          operations.set(id, start < hiddenAt ? start + paused : now);
        hiddenAt = undefined;
        armStartup();
        startHeartbeat();
      }
    }
    const mount = () => {
      if (!alive || connected) return;
      connected = true;
      channel = new MessageChannel();
      const port = channel.port1;
      let started = false;
      port.onmessage = ({ data }) => {
        if (!alive) return;
        if (data?.type === "painted" && started) {
          setLoading(false);
        } else if (data?.type === "display-error" && started) {
          fail();
        } else if (data?.type === "ready" && !started) {
          started = true;
          startupPending = false;
          clearTimeout(timeout);
          timeout = undefined;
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
                else if (
                  message.name === "proposeChange" ||
                  message.name === "proposeChanges"
                ) {
                  if (Date.now() - lastUserEvent > 5000)
                    throw new Error("Use the form to propose a change");
                  args = (
                    message.name === "proposeChanges"
                      ? batchProposalSchema
                      : proposalSchema
                  ).parse(message.args);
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
          startHeartbeat();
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
    };
    function displayReady(event: MessageEvent) {
      if (
        !alive ||
        event.source !== element!.contentWindow ||
        event.origin !== "null" ||
        event.data?.type !== "jus-ask-display-ready" ||
        event.data.instance !== instance
      )
        return;
      mount();
    }
    // iframe load events also occur for about:blank and stale navigations.
    // Only the trusted renderer can start this particular frame session.
    window.addEventListener("message", displayReady);
    document.addEventListener("visibilitychange", visibility);
    armStartup();
    element.src = `/ask-sandbox.html?instance=${instance}`;
    return () => {
      alive = false;
      stop();
      element.src = "about:blank";
    };
  }, [artifact, complete, refreshKey]);
  return (
    <>
      {loading && <CanvasLoading />}
      {failed && (
        <p role="alert">
          This view stopped or exceeded its limits. Refresh the view to try
          again.
        </p>
      )}
      <iframe
        aria-busy={loading}
        ref={frame}
        title="Ask jus. canvas"
        className="ask-canvas-frame"
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
      />
    </>
  );
}
