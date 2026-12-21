import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useToday } from "../src/hooks/useToday";
afterEach(() => vi.useRealTimers());
it("refreshes the local calendar after midnight and when returning to the tab", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 55));
  const { result } = renderHook(useToday);
  expect(result.current).toBe("2026-12-31");
  act(() => vi.advanceTimersByTime(15000));
  expect(result.current).toBe("2027-01-01");
  vi.setSystemTime(new Date(2027, 0, 2, 12));
  act(() => window.dispatchEvent(new Event("focus")));
  expect(result.current).toBe("2027-01-02");
});
