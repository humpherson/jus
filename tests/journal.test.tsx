import { render } from "./render";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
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
  it.each([
    ["month", "Your days, in colour."],
    ["trends", "See the bigger picture."],
    ["notes", "Your reflections."],
  ] as const)(
    "keeps %s mounted while focus refreshes data",
    async (view, title) => {
      const repository = stub();
      render(<Journal repository={repository} view={view} />);
      const heading = await screen.findByRole("heading", { name: title });
      let resolve!: (entries: Entry[]) => void;
      vi.mocked(repository.list).mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      );
      fireEvent.focus(window);
      expect(repository.list).toHaveBeenCalledTimes(2);
      expect(heading).toBeVisible();
      expect(
        screen.queryByText("Loading your journal…"),
      ).not.toBeInTheDocument();
      await act(async () =>
        resolve([
          {
            day: today,
            mood: "green",
            note: "Updated on another device",
            revision: 1,
          },
        ]),
      );
      expect(screen.getByRole("heading", { name: title })).toBe(heading);
      if (view === "month") {
        expect(
          screen.getByRole("button", { name: "Edit today’s entry" }),
        ).toBeVisible();
      } else if (view === "notes") {
        expect(screen.getByText("Updated on another device")).toBeVisible();
      } else {
        expect(
          screen.getByText("1 of 1 logged days match today (including today)."),
        ).toBeVisible();
      }
    },
  );
  it("preserves loaded data on a failed background refresh and retries without flashing", async () => {
    const repository = stub();
    render(<Journal repository={repository} />);
    const heading = await screen.findByRole("heading", {
      name: "Your days, in colour.",
    });
    vi.mocked(repository.list).mockRejectedValueOnce(
      new Error("Private provider detail"),
    );
    fireEvent.focus(window);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Showing the last loaded journal",
    );
    expect(
      screen.queryByText("Private provider detail"),
    ).not.toBeInTheDocument();
    expect(heading).toBeVisible();
    let resolve!: (entries: Entry[]) => void;
    vi.mocked(repository.list).mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(heading).toBeVisible();
    expect(screen.queryByText("Loading your journal…")).not.toBeInTheDocument();
    await act(async () => resolve([]));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("does not show another range or repository's cached data while loading", async () => {
    const repository = stub();
    const { rerender } = render(<Journal repository={repository} />);
    await screen.findByRole("button", { name: "Previous month" });
    vi.mocked(repository.list).mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(screen.getByText("Loading your journal…")).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Your days, in colour." }),
    ).not.toBeInTheDocument();
    // Even an unkeyed replacement cannot retain the old repository's data.
    const replacement = stub();
    rerender(<Journal repository={replacement} />);
    await screen.findByRole("button", { name: "Previous month" });
    const pending = stub();
    vi.mocked(pending.list).mockReturnValue(new Promise(() => {}));
    rerender(<Journal repository={pending} />);
    expect(screen.getByText("Loading your journal…")).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Your days, in colour." }),
    ).not.toBeInTheDocument();
  });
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
