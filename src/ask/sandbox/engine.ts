import type {
  QuickJSContext,
  QuickJSDeferredPromise,
  QuickJSRuntime,
  QuickJSWASMModule,
} from "quickjs-emscripten";
import guestSource from "./guest.generated";
import type { Artifact } from "../api";
import { CanvasRuntimeError } from "./failure";

export type CanvasEvent = {
  type: "click" | "input" | "change" | "submit" | "keydown";
  target: number;
  key?: string;
  values: { id: number; value: string; checked: boolean }[];
};
export const allowedCalls = new Set([
  "getContext",
  "getJournal",
  "proposeChange",
  "proposeChanges",
]);

// No module loader, browser globals, network, filesystem, worker, credential or
// executable host handle is installed. The sole capability exchanges JSON text.
export class GuestEngine {
  private readonly runtime: QuickJSRuntime;
  private readonly vm: QuickJSContext;
  private deadline = 0;
  private interrupted = false;
  private pending = new Map<number, QuickJSDeferredPromise>();
  private nextId = 0;
  private disposed = false;
  constructor(
    module: QuickJSWASMModule,
    private readonly call: (id: number, name: string, args: unknown) => void,
  ) {
    this.runtime = module.newRuntime();
    this.runtime.setMemoryLimit(64 * 1024 * 1024);
    this.runtime.setMaxStackSize(512 * 1024);
    this.runtime.setInterruptHandler(() => {
      if (Date.now() <= this.deadline) return false;
      this.interrupted = true;
      return true;
    });
    this.vm = this.runtime.newContext();
    const host = this.vm.newFunction("__hostCall", (nameHandle, argsHandle) => {
      const name = this.vm.getString(nameHandle),
        json = this.vm.getString(argsHandle);
      if (
        !allowedCalls.has(name) ||
        json.length > (name === "proposeChanges" ? 64000 : 16384) ||
        this.pending.size >= 8
      )
        throw new Error("Unsupported request");
      const args = JSON.parse(json),
        id = ++this.nextId;
      const promise = this.vm.newPromise();
      this.pending.set(id, promise);
      this.call(id, name, args);
      return promise.handle;
    });
    this.vm.setProp(this.vm.global, "__hostCall", host);
    host.dispose();
    this.evaluate(`globalThis.atob=function(input){
      const text=String(input).replace(/[\\t\\n\\f\\r ]/g,'').replace(/=+$/,'');
      const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      if(text.length%4===1||/[^A-Za-z0-9+/]/.test(text))throw new Error('Invalid base64');
      let bits=0,value=0,result='';
      for(const char of text){value=(value<<6)|chars.indexOf(char);bits+=6;if(bits>=8){bits-=8;result+=String.fromCharCode((value>>bits)&255);}}
      return result;
    }`);
    // The virtual stylesheet parser only needs locale-neutral numeric output.
    // This is a guest function, not a reference to the worker's Intl object.
    this.evaluate(
      `globalThis.Intl={NumberFormat:class{format(value){return Number.isFinite(Number(value))?String(Number(Number(value).toFixed(6))):String(value)}}};`,
    );
    this.evaluate(guestSource, 2000);
  }
  evaluate(code: string, budget = 100) {
    if (this.disposed) throw new Error("Canvas closed");
    this.deadline = Date.now() + budget;
    this.interrupted = false;
    const result = this.vm.evalCode(code, "generated-view.js");
    if (result.error) {
      result.error.dispose();
      throw new CanvasRuntimeError(
        this.interrupted ? "limit" : "execution",
        "The generated view could not run within its limits.",
      );
    }
    let value: unknown;
    try {
      value = this.vm.dump(result.value);
    } finally {
      if (result.value.alive) result.value.dispose();
    }
    this.jobs();
    return value;
  }
  private jobs() {
    const jobs = this.runtime.executePendingJobs(100);
    if (jobs.error) {
      jobs.error.dispose();
      throw new CanvasRuntimeError(
        this.interrupted ? "limit" : "execution",
        "The generated view could not complete its work.",
      );
    }
    // An interrupt inside an async function can become a rejected guest
    // promise rather than an executePendingJobs error. It is still fatal.
    if (this.interrupted)
      throw new CanvasRuntimeError(
        "limit",
        "The generated view exceeded its CPU limit.",
      );
    if (this.runtime.hasPendingJob())
      throw new CanvasRuntimeError(
        "limit",
        "The generated view scheduled too much work.",
      );
  }
  mount(artifact: Partial<Artifact>, complete: boolean) {
    this.evaluate(`__jusGuest.init(${JSON.stringify(artifact.html ?? "")});`);
    if (complete)
      this.evaluate(
        (artifact.jsFunctions ?? "") +
          "\n" +
          (artifact.jsExpressions ?? []).join(";\n"),
      );
    return this.snapshot();
  }
  snapshot(): string {
    const html = String(this.evaluate("__jusGuest.snapshot()"));
    if (html.length > 262144)
      throw new CanvasRuntimeError("limit", "View is too large");
    return html;
  }
  dispatch(event: CanvasEvent) {
    this.evaluate(`__jusGuest.dispatch(${JSON.stringify(event)})`);
    return this.snapshot();
  }
  tick() {
    this.evaluate("__jusGuest.tick()");
    return this.snapshot();
  }
  settle(id: number, value: unknown, error?: string) {
    const promise = this.pending.get(id);
    if (!promise) return;
    this.pending.delete(id);
    this.deadline = Date.now() + 100;
    this.interrupted = false;
    const json = JSON.stringify(value ?? null);
    if (json.length > 262144)
      throw new CanvasRuntimeError("limit", "Journal response is too large");
    const handle = this.vm.newString(error ?? json);
    try {
      if (error) promise.reject(handle);
      else promise.resolve(handle);
    } finally {
      handle.dispose();
      promise.dispose();
    }
    this.jobs();
    return this.snapshot();
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const promise of this.pending.values()) promise.dispose();
    this.pending.clear();
    this.vm.dispose();
    this.runtime.dispose();
  }
}
