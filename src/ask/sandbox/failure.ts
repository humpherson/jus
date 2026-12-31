export type CanvasFailure =
  | "display-start"
  | "worker-start"
  | "unresponsive"
  | "execution"
  | "limit"
  | "display";
export class CanvasRuntimeError extends Error {
  constructor(
    readonly reason: "execution" | "limit",
    message: string,
  ) {
    super(message);
    this.name = "CanvasRuntimeError";
  }
}
export const canvasFailureMessages: Record<CanvasFailure, string> = {
  "display-start":
    "The canvas display could not finish loading. Check your connection, reload this page and reopen the view.",
  "worker-start":
    "The view engine could not finish loading. Check your connection, reload this page and reopen the view.",
  unresponsive: "This view stopped responding. Refresh the view to try again.",
  execution: "The generated view could not run. Refresh the view to try again.",
  limit: "This view exceeded its limits. Refresh the view to try again.",
  display:
    "The generated view could not be displayed. Refresh the view to try again.",
};
export function canvasFailure(value: unknown): CanvasFailure {
  return typeof value === "string" &&
    Object.hasOwn(canvasFailureMessages, value)
    ? (value as CanvasFailure)
    : "execution";
}
