/// <reference lib="webworker" />
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
} from "quickjs-emscripten-core";
import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import wasmUrl from "@jitl/quickjs-wasmfile-release-sync/wasm?url";
import { GuestEngine, type CanvasEvent } from "./engine";
import type { Artifact } from "../api";
import { CanvasRuntimeError } from "./failure";

const scope = self as unknown as DedicatedWorkerGlobalScope;
let engine: GuestEngine | undefined;
let css = "",
  lastHtml = "",
  sequence = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const report = (html: string | undefined) => {
  if (html !== undefined && html !== lastHtml) {
    lastHtml = html;
    scope.postMessage({ type: "paint", html, css, sequence });
  }
};
function fail(error: unknown) {
  clearInterval(timer);
  try {
    engine?.dispose();
  } finally {
    engine = undefined;
    scope.postMessage({
      type: "error",
      reason: error instanceof CanvasRuntimeError ? error.reason : "execution",
    });
  }
}
scope.onmessage = async ({ data }) => {
  try {
    if (data.type === "mount") {
      const module = await newQuickJSWASMModuleFromVariant(
        newVariant(RELEASE_SYNC, { wasmLocation: wasmUrl }),
      );
      engine = new GuestEngine(module, (id, name, args) =>
        scope.postMessage({ type: "call", id, name, args }),
      );
      scope.postMessage({ type: "started" });
      css = String(data.artifact.css ?? "");
      report(
        engine.mount(
          data.artifact as Partial<Artifact>,
          data.complete === true,
        ),
      );
      timer = setInterval(() => {
        try {
          if (engine) report(engine.tick());
        } catch (error) {
          fail(error);
        }
      }, 100);
    } else if (data.type === "event" && engine) {
      sequence = data.sequence;
      report(engine.dispatch(data.event as CanvasEvent));
    } else if (data.type === "result" && engine)
      report(engine.settle(data.id, data.value, data.error));
    scope.postMessage({ type: "idle", operation: data.operation });
  } catch (error) {
    fail(error);
  }
};
