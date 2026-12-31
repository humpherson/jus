import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { JournalConfirmation } from "../src/ask/JournalConfirmation";

it("reviews every date and before/after values and saves only on explicit confirmation", async () => {
  const confirm = vi.fn(),
    close = vi.fn(),
    user = userEvent.setup();
  const intent = {
    id: "fixture",
    changes: [
      {
        operation: "create" as const,
        day: "2026-12-28",
        mood: "green" as const,
        note: "New note",
        previous: null,
      },
      {
        operation: "update" as const,
        day: "2026-12-29",
        mood: "red" as const,
        note: "<script>Literal text</script>",
        previous: { mood: "amber" as const, note: "Old note" },
      },
    ],
  };
  const { container, rerender } = render(
    <JournalConfirmation
      intent={intent}
      busy={false}
      confirm={confirm}
      close={close}
    />,
  );
  expect(screen.getByRole("heading", { name: "Review 2 days" })).toBeVisible();
  expect(screen.getByText("Monday, 28th December 2026")).toBeVisible();
  expect(screen.getByText("Tuesday, 29th December 2026")).toBeVisible();
  expect(screen.getByText("Old note")).toBeVisible();
  expect(screen.getByText("<script>Literal text</script>")).toBeVisible();
  expect(container.querySelector("script")).toBeNull();
  expect(confirm).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Save 2 days" }));
  expect(confirm).toHaveBeenCalledOnce();
  rerender(
    <JournalConfirmation
      intent={intent}
      busy
      confirm={confirm}
      close={close}
    />,
  );
  expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
});

it.each(["update", "delete"] as const)(
  "preserves the previous entry and explicit %s confirmation",
  async (operation) => {
    const confirm = vi.fn(),
      close = vi.fn(),
      user = userEvent.setup();
    render(
      <JournalConfirmation
        intent={{
          id: "fixture",
          operation,
          day: "2026-12-31",
          mood: operation === "delete" ? null : "green",
          note: operation === "delete" ? null : "New note",
          previous: { mood: "amber", note: "Original note" },
        }}
        busy={false}
        confirm={confirm}
        close={close}
      />,
    );
    expect(screen.getByText("Thursday, 31st December 2026")).toBeVisible();
    expect(screen.getByText("Original note")).toBeVisible();
    if (operation === "update")
      expect(screen.getByText("New note")).toBeVisible();
    else expect(screen.queryByText("After this change")).toBeNull();
    const label = operation === "delete" ? "Confirm removal" : "Save check-in";
    expect(confirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(close).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: label }));
    expect(confirm).toHaveBeenCalledOnce();
  },
);
