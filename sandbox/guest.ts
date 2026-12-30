// This entire bundle executes INSIDE QuickJS, never in the browser/worker's
// JavaScript realm. LinkeDOM's defaultView can only see the interpreter globals.
import { parseHTML, HTMLInputElement, HTMLSelectElement } from "linkedom";
import { formatAskDate } from "../ask/date-format";

declare const __hostCall: (name: string, args: string) => Promise<string>;
const dom = parseHTML("<!doctype html><html><head></head><body></body></html>");
const document = dom.document;
const globals = globalThis as unknown as Record<string, unknown>;
for (const key of [
  "Node",
  "Element",
  "HTMLElement",
  "Event",
  "CustomEvent",
  "DOMParser",
  "MutationObserver",
])
  globals[key] = dom[key as keyof typeof dom];
globals.window = globalThis;
globals.self = globalThis;
globals.document = document;
// LinkeDOM parses fieldsets/optgroups as generic HTMLElements. Without this
// fallback, assigning .disabled only creates an expando: the stale disabled
// attribute reaches the browser and keeps every radio in the group locked.
// Concrete controls retain their existing, more-specific property descriptors.
Object.defineProperty(dom.HTMLElement.prototype, "disabled", {
  get() {
    return this.hasAttribute("disabled");
  },
  set(value) {
    if (value) this.setAttribute("disabled", "");
    else this.removeAttribute("disabled");
  },
});
Object.defineProperty(HTMLInputElement.prototype, "checked", {
  get() {
    return this.hasAttribute("checked");
  },
  set(value) {
    if (value) this.setAttribute("checked", "");
    else this.removeAttribute("checked");
  },
});
Object.defineProperty(HTMLSelectElement.prototype, "value", {
  get() {
    return (
      this.querySelector("option[selected]")?.getAttribute("value") ??
      this.querySelector("option")?.getAttribute("value") ??
      ""
    );
  },
  set(value) {
    for (const option of this.querySelectorAll("option")) {
      if (option.getAttribute("value") === String(value))
        option.setAttribute("selected", "");
      else option.removeAttribute("selected");
    }
  },
});
globals.console = Object.freeze({ log() {}, warn() {}, error() {} });
globals.Websandbox = Object.freeze({
  formatDate: formatAskDate,
  connection: Object.freeze({
    remote: Object.freeze({
      getContext: (args: unknown = {}) =>
        __hostCall("getContext", JSON.stringify(args)).then(JSON.parse),
      getJournal: (args: unknown) =>
        __hostCall("getJournal", JSON.stringify(args)).then(JSON.parse),
      proposeChanges: (args: unknown) =>
        __hostCall("proposeChanges", JSON.stringify(args)).then(JSON.parse),
      proposeChange: (args: unknown) =>
        __hostCall("proposeChange", JSON.stringify(args)).then(JSON.parse),
    }),
  }),
});

// Timers are interpreter-owned tasks. The trusted worker ticks this bounded
// queue; the guest never receives a host timer or function/object reference.
let timerId = 0;
const timers = new Map<
  number,
  { fn: () => void; at: number; repeat: number }
>();
function schedule(fn: () => void, delay = 0, repeat = false) {
  if (typeof fn !== "function" || timers.size >= 32)
    throw new Error("Timer limit reached");
  const interval = Math.max(16, Math.min(Number(delay) || 0, 60000));
  const id = ++timerId;
  timers.set(id, {
    fn,
    at: Date.now() + interval,
    repeat: repeat ? interval : 0,
  });
  return id;
}
globals.setTimeout = (fn: () => void, delay: number) => schedule(fn, delay);
globals.setInterval = (fn: () => void, delay: number) =>
  schedule(fn, delay, true);
globals.clearTimeout = globals.clearInterval = (id: number) =>
  timers.delete(id);
globals.requestAnimationFrame = (fn: (time: number) => void) =>
  schedule(() => fn(Date.now()), 16);
globals.cancelAnimationFrame = globals.clearTimeout;

let nextNode = 0;
const ids = new WeakMap<object, number>();
type GuestEvent = {
  type: string;
  target: number;
  key?: string;
  values: { id: number; value: string; checked: boolean }[];
};
const guest = {
  init(html: string) {
    document.body.innerHTML = html;
  },
  snapshot() {
    const nodes = document.body.querySelectorAll("*");
    if (nodes.length > 2000) throw new Error("View has too many elements");
    for (const node of nodes) {
      if (!ids.has(node)) ids.set(node, ++nextNode);
      node.setAttribute("data-jus-node", String(ids.get(node)));
      const field = node as unknown as { checked?: boolean; value?: string };
      if (node.tagName === "INPUT") {
        if (field.checked) node.setAttribute("checked", "");
        else node.removeAttribute("checked");
      }
    }
    const result = document.body.innerHTML;
    if (result.length > 262144) throw new Error("View is too large");
    return result;
  },
  dispatch(event: GuestEvent) {
    for (const v of event.values) {
      const field = document.querySelector(
        `[data-jus-node="${v.id}"]`,
      ) as unknown as { value: string; checked: boolean } | null;
      if (field) {
        field.value = v.value;
        field.checked = v.checked;
      }
    }
    const target = document.querySelector(`[data-jus-node="${event.target}"]`);
    if (!target) return;
    const e = new dom.Event(event.type, { bubbles: true, cancelable: true });
    if (event.key) Object.defineProperty(e, "key", { value: event.key });
    target.dispatchEvent(e);
  },
  tick() {
    for (const [id, timer] of [...timers])
      if (timer.at <= Date.now()) {
        if (timer.repeat) timer.at = Date.now() + timer.repeat;
        else timers.delete(id);
        timer.fn();
      }
  },
};
globals.__jusGuest = Object.freeze(guest);
