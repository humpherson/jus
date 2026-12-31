// @vitest-environment node
import { expect, it } from "vitest";
import { CanvasClock } from "../src/ask/watchdog";
import {
  canvasFailure,
  canvasFailureMessages,
} from "../src/ask/sandbox/failure";

it("counts observed foreground time and excludes explicit background intervals", () => {
  let time = 0;
  const clock = new CanvasClock(() => time);
  time = 1000;
  expect(clock.now(true)).toBe(1000);
  time = 1500;
  clock.now(false);
  time = 61500;
  expect(clock.now(false)).toBe(1000);
  time = 62000;
  expect(clock.now(true)).toBe(1000);
  time = 63000;
  expect(clock.now(true)).toBe(2000);
});
it("excludes long scheduler pauses even when no visibility event is delivered", () => {
  let time = 0;
  const clock = new CanvasClock(() => time);
  for (let i = 1; i <= 3; i++) {
    time = i * 1000;
    clock.now(true);
  }
  time += 60000;
  expect(clock.now(true)).toBe(3000);
  time += 1000;
  expect(clock.now(true)).toBe(4000);
  time -= 50000;
  expect(clock.now(true)).toBe(4000);
  time += 1000;
  expect(clock.now(true)).toBe(5000);
});
it("only exposes known failure categories, never raw worker exception content", () => {
  expect(canvasFailure("execution")).toBe("execution");
  expect(canvasFailure("limit")).toBe("limit");
  expect(canvasFailure("__proto__")).toBe("execution");
  expect(canvasFailure("Private note or code in an exception")).toBe(
    "execution",
  );
  expect(canvasFailureMessages.execution).not.toContain("exceeded");
  expect(canvasFailureMessages.unresponsive).toContain("stopped responding");
});
