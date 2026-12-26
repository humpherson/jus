import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { render } from "./render";
import { ApprovalCard } from "../mcp/widget/ApprovalCard";
import {
  approvalIdentity,
  CardActionError,
  displayDay,
  makeReceipt,
  readReceipt,
  type ApprovalIdentity,
  type Preview,
} from "../mcp/widget/state";
import { receiptPersistence } from "../mcp/widget/persistence";

afterEach(() => vi.restoreAllMocks());
const id = "30000000-0000-4000-8000-000000000001";
function setup(action: Preview["action"] = "create") {
  const identity: ApprovalIdentity = {
    approvalId: id,
    action,
    day: "2026-12-26",
    expiresAt: Date.now() + 600000,
  };
  const preview: Preview = {
    action,
    day: identity.day,
    mood: "green",
    timezone: "Europe/London",
    note: "Private fixture",
  };
  const getStatus = vi
    .fn()
    .mockResolvedValue({ status: "not_found", can_confirm: true });
  const commit = vi.fn().mockResolvedValue({ status: "saved" });
  const cancel = vi.fn().mockResolvedValue({ status: "cancelled" });
  const persist = vi.fn().mockResolvedValue(undefined);
  return { identity, preview, getStatus, commit, cancel, persist };
}
for (const [action, title] of [
  ["create", "Saved"],
  ["update", "Updated"],
  ["delete", "Deleted"],
] as const) {
  it(`replaces ${action} controls with a ${title} receipt, with an approved display summary`, async () => {
    const props = setup(action);
    render(<ApprovalCard {...props} />);
    const confirm = screen.getByRole("button", {
      name: /Save check-in|Confirm deletion/,
    });
    expect(confirm).toBeDisabled();
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(props.commit).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Open in web app" })).toBeNull();
    fireEvent.click(confirm);
    expect(await screen.findByRole("heading", { name: title })).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    const summary = screen.getByText(/Green - A good day/).closest("p")!;
    const message = screen.getByText(
      action === "delete"
        ? "Your check-in was deleted."
        : "Your check-in was saved.",
    );
    expect(
      summary.compareDocumentPosition(message) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    if (action === "delete")
      expect(
        screen.queryByRole("link", { name: "Open in web app" }),
      ).toBeNull();
    else
      expect(
        screen.getByRole("link", { name: "Open in web app" }),
      ).toHaveAttribute("href", "https://poshgravy.com/");
    if (action !== "delete") {
      expect(screen.getByRole("status")).toHaveTextContent("Private fixture");
      expect(screen.getByText("Your check-in was saved.")).toBeVisible();
    }
    expect(props.persist).toHaveBeenCalledWith(
      makeReceipt(props.identity, "saved", props.preview),
    );
    expect(JSON.stringify(props.persist.mock.calls)).not.toMatch(
      /ticket|token|timezone/,
    );
  });
}
it("restores a completed receipt without a preview event or any server call", () => {
  const props = setup();
  render(
    <ApprovalCard
      {...props}
      preview={undefined}
      initialReceipt={makeReceipt(props.identity, "saved")}
    />,
  );
  expect(screen.getByRole("heading", { name: "Saved" })).toBeVisible();
  expect(props.getStatus).not.toHaveBeenCalled();
  expect(props.commit).not.toHaveBeenCalled();
  expect(screen.queryByRole("button")).toBeNull();
});
it("recovers a retained cancellation when host UI state is absent", async () => {
  const props = setup();
  props.getStatus.mockResolvedValue({ status: "cancelled" });
  render(<ApprovalCard {...props} />);
  expect(
    await screen.findByRole("heading", { name: "Cancelled" }),
  ).toBeVisible();
  expect(props.cancel).not.toHaveBeenCalled();
  expect(screen.queryByRole("link", { name: "Open in web app" })).toBeNull();
});
it("uses the actual server outcome when Cancel encounters an already-saved receipt", async () => {
  const props = setup("delete");
  props.cancel.mockResolvedValue({ status: "saved" });
  render(<ApprovalCard {...props} />);
  const cancel = screen.getByRole("button", { name: "Cancel" });
  await waitFor(() => expect(cancel).toBeEnabled());
  fireEvent.click(cancel);
  expect(await screen.findByRole("heading", { name: "Deleted" })).toBeVisible();
});
it("locks a restored expired preview rather than guessing whether it saved", async () => {
  const props = setup();
  props.identity.expiresAt = Date.now() - 1000;
  render(<ApprovalCard {...props} />);
  expect(
    await screen.findByRole("heading", { name: "Preview expired" }),
  ).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent(
    "outcome could not be recovered",
  );
  expect(props.commit).not.toHaveBeenCalled();
});
it("checks expiry on focus and removes active controls", async () => {
  const props = setup();
  render(<ApprovalCard {...props} />);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: /Save check-in|Confirm deletion/ }),
    ).toBeEnabled(),
  );
  vi.spyOn(Date, "now").mockReturnValue(props.identity.expiresAt + 1);
  fireEvent.focus(window);
  expect(
    await screen.findByRole("heading", { name: "Preview expired" }),
  ).toBeVisible();
  expect(props.commit).not.toHaveBeenCalled();
});
it("reconciles a lost mutation response to the recorded success", async () => {
  const props = setup();
  render(<ApprovalCard {...props} />);
  const button = screen.getByRole("button", {
    name: /Save check-in|Confirm deletion/,
  });
  await waitFor(() => expect(button).toBeEnabled());
  props.commit.mockRejectedValue(new Error("private provider detail"));
  props.getStatus.mockResolvedValue({ status: "saved" });
  fireEvent.click(button);
  expect(await screen.findByRole("heading", { name: "Saved" })).toBeVisible();
  expect(props.commit).toHaveBeenCalledTimes(1);
});
it("keeps an unverified outcome locked and Check status never mutates", async () => {
  const props = setup();
  props.getStatus.mockRejectedValue(new Error("offline"));
  render(<ApprovalCard {...props} />);
  expect(
    await screen.findByRole("heading", { name: "Outcome unavailable" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Save check-in|Confirm deletion/ }),
  ).toBeNull();
  props.getStatus.mockResolvedValue({ status: "cancelled" });
  fireEvent.click(screen.getByRole("button", { name: "Check status" }));
  expect(
    await screen.findByRole("heading", { name: "Cancelled" }),
  ).toBeVisible();
  expect(props.commit).not.toHaveBeenCalled();
  expect(props.cancel).not.toHaveBeenCalled();
});
it("keeps conflicts locked even while local expiry is still in the future", async () => {
  const props = setup();
  props.commit.mockRejectedValue(new CardActionError("conflict"));
  render(<ApprovalCard {...props} />);
  const button = screen.getByRole("button", {
    name: /Save check-in|Confirm deletion/,
  });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(
    await screen.findByRole("heading", { name: "Outcome unavailable" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Save check-in|Confirm deletion/ }),
  ).toBeNull();
});
it("does not re-enable mutations if host persistence fails after success", async () => {
  const props = setup();
  props.persist.mockRejectedValue(new Error("host unavailable"));
  render(<ApprovalCard {...props} />);
  const button = screen.getByRole("button", {
    name: /Save check-in|Confirm deletion/,
  });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await act(async () => {});
  expect(await screen.findByRole("heading", { name: "Saved" })).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});
it("correlates receipts by approval, action, day and expiry, rejecting extra stored fields", () => {
  const { identity } = setup();
  const receipt = makeReceipt(identity, "saved");
  expect(readReceipt(receipt, identity)).toEqual(receipt);
  for (const other of [
    { ...identity, approvalId: crypto.randomUUID() },
    { ...identity, action: "delete" as const },
    { ...identity, day: "2026-12-25" },
    { ...identity, expiresAt: identity.expiresAt + 1 },
  ])
    expect(readReceipt(receipt, other)).toBeUndefined();
  expect(
    readReceipt({ ...receipt, ticket: "must not persist" }),
  ).toBeUndefined();
});
it("derives only legacy lookup metadata and rejects malformed or mismatched identifiers", () => {
  const { identity, preview } = setup();
  const expiresAt = Math.floor(identity.expiresAt / 1000) * 1000;
  const ticket = `e30.${btoa(JSON.stringify({ jti: id, exp: expiresAt / 1000, draft: { note: "Private" } }))}.fixture`;
  expect(approvalIdentity(preview, { approval_ticket: ticket })).toEqual({
    ...identity,
    expiresAt,
  });
  expect(
    approvalIdentity(preview, { approval_ticket: "invalid" }),
  ).toBeUndefined();
  expect(
    approvalIdentity(preview, {
      approval_ticket: ticket,
      approval_id: crypto.randomUUID(),
      approval_expires_at: new Date(expiresAt).toISOString(),
    }),
  ).toBeUndefined();
});
it("prefers native host state and falls back to synchronous ChatGPT persistence", async () => {
  const receipt = makeReceipt(setup().identity, "saved");
  const save = vi.fn().mockResolvedValue({});
  const legacy = { widgetState: receipt, setWidgetState: vi.fn() };
  const host = {
    getHostCapabilities: () => ({ viewState: {} }),
    getHostContext: () => ({ viewState: receipt }),
    setViewState: save,
  };
  const state = receiptPersistence(host, () => legacy);
  expect(state.read()).toEqual([receipt, receipt]);
  await state.save(receipt);
  expect(save).toHaveBeenCalledWith(receipt);
  expect(legacy.setWidgetState).not.toHaveBeenCalled();
  save.mockRejectedValue(new Error("unsupported"));
  await state.save(receipt);
  expect(legacy.setWidgetState).toHaveBeenCalledWith(receipt);
  const readonly = receiptPersistence(
    { ...host, getHostCapabilities: () => ({ viewState: { readOnly: true } }) },
    () => legacy,
  );
  save.mockClear();
  await readonly.save(receipt);
  expect(save).not.toHaveBeenCalled();
});

it("never enables an unexpired card when the server rejects its pending ticket", async () => {
  const props = setup();
  props.getStatus.mockResolvedValue({
    status: "not_found",
    can_confirm: false,
  });
  render(<ApprovalCard {...props} />);
  expect(
    await screen.findByRole("heading", { name: "Outcome unavailable" }),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: /Confirm|Cancel/ })).toBeNull();
  expect(props.commit).not.toHaveBeenCalled();
});

it("uses web-app wording, ordinal dates and capitalised mood descriptions", async () => {
  const props = setup("update");
  props.preview.mood = "amber";
  render(<ApprovalCard {...props} />);
  expect(
    screen.getByRole("heading", { name: "How did you feel?" }),
  ).toBeVisible();
  expect(screen.getByText("Saturday 26th December, 2026")).toBeVisible();
  expect(screen.queryByText("Journal timezone")).toBeNull();
  expect(
    screen.getByText("The colour that feels right for this day"),
  ).toBeVisible();
  expect(screen.getByText("A little note")).toBeVisible();
  expect(screen.getByText("Amber - An okay day")).toBeVisible();
  expect(screen.getByText("jus. A little time for jus.")).toBeVisible();
  const button = screen.getByRole("button", { name: "Save check-in" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await screen.findByRole("heading", { name: "Updated" });
  expect(screen.getByRole("status")).toHaveTextContent("Private fixture");
  expect(screen.getByText("Saturday 26th December, 2026")).toBeVisible();
});
it("restores the summary without the original preview, with safe text rendering", () => {
  const props = setup();
  props.preview.note = "<img src=x onerror=alert(1)>";
  const receipt = makeReceipt(props.identity, "saved", props.preview);
  expect(readReceipt(receipt)).toEqual(receipt);
  render(
    <ApprovalCard {...props} preview={undefined} initialReceipt={receipt} />,
  );
  expect(screen.getByRole("status")).toHaveTextContent(props.preview.note);
  expect(document.querySelector("img")).toBeNull();
});
it("formats ordinal suffixes without depending on the local timezone", () => {
  for (const [day, ordinal] of [
    [1, "1st"],
    [2, "2nd"],
    [3, "3rd"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [21, "21st"],
    [22, "22nd"],
    [23, "23rd"],
    [31, "31st"],
  ] as const)
    expect(displayDay(`2026-12-${String(day).padStart(2, "0")}`)).toContain(
      ` ${ordinal} December, 2026`,
    );
});
