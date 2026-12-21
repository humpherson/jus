import { render } from "./render";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Journal } from "../src/components/Journal";
import { EntrySheet } from "../src/components/EntrySheet";
import { demoRepository, type Repository } from "../src/data/repository";
import { todayKey, type Entry } from "../src/domain/journal";
const today = todayKey();
const stub = (): Repository => ({
  list: vi.fn().mockResolvedValue([]),
  save: vi.fn().mockResolvedValue(undefined),
  remove: vi.fn().mockResolvedValue(undefined),
});
describe("private journal", () => {
  it("starts empty, saves a note, then refreshes the displayed data", async () => {
    const repository = stub();
    vi.mocked(repository.save).mockImplementation(async (entry) => {
      vi.mocked(repository.list).mockResolvedValue([{ ...entry, revision: 1 }]);
    });
    render(<Journal repository={repository} />);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Check in today" }),
    );
    await user.click(screen.getByRole("button", { name: /Red A hard day/ }));
    await user.type(screen.getByLabelText(/A little note/), "A quiet day.");
    await user.click(screen.getByRole("button", { name: "Save check-in" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Your day is saved.",
    );
    expect(repository.save).toHaveBeenCalledWith(
      { day: today, mood: "red", note: "A quiet day." },
      undefined,
    );
    expect(
      await screen.findByRole("button", { name: /Edit today/ }),
    ).toBeVisible();
  });
  it("does not claim success or allow duplicate writes on failure", async () => {
    const repository = stub();
    let reject!: (reason: Error) => void;
    vi.mocked(repository.save).mockReturnValue(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    const saved = vi.fn();
    render(
      <EntrySheet
        day={today}
        repository={repository}
        close={vi.fn()}
        saved={saved}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Amber A/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save check-in" }));
    fireEvent.submit(
      screen.getByRole("button", { name: /Saving/ }).closest("form")!,
    );
    expect(repository.save).toHaveBeenCalledTimes(1);
    reject(new Error("Not saved. Try again."));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved");
    expect(saved).not.toHaveBeenCalled();
  });
  it("ignores stale requests after a journal/account is replaced", async () => {
    let resolve!: (entries: Entry[]) => void;
    const old = stub(),
      next = stub();
    vi.mocked(old.list).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { rerender } = render(<Journal key="old" repository={old} />);
    rerender(<Journal key="new" repository={next} />);
    await screen.findByRole("button", { name: "Check in today" });
    resolve([
      {
        day: today,
        mood: "green",
        note: "Private previous-user note",
        revision: 1,
      },
    ]);
    await waitFor(() =>
      expect(
        screen.queryByText("Private previous-user note"),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: "Edit today’s entry" }),
    ).not.toBeInTheDocument();
  });
});
it("keeps explicit demo data separate and rejects stale saves", async () => {
  localStorage.setItem(
    "daywell-v1",
    JSON.stringify({ entries: { [today]: { note: "Do not migrate me" } } }),
  );
  const demo = demoRepository(today);
  expect(await demo.list({ start: today, end: today })).toEqual([]);
  await demo.save({ day: today, mood: "green", note: "" });
  await expect(
    demo.save({ day: today, mood: "red", note: "" }),
  ).rejects.toThrow("changed elsewhere");
  expect(localStorage.getItem("daywell-v1")).toContain("Do not migrate me");
  localStorage.clear();
});

it("signed-in journals expose sign-out route links without an account dialog", async () => {
  render(<Journal repository={stub()} />);
  await screen.findByRole("button", { name: "Check in today" });
  expect(
    screen.queryByRole("button", { name: "Account" }),
  ).not.toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "Sign out" })[0]).toHaveAttribute(
    "href",
    "/sign-out",
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
