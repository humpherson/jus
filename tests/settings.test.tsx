import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { render } from "./render";
import { act } from "@testing-library/react";
import { Settings } from "../src/components/Settings";
import { authQuery, integrationReturn } from "../src/integrations";
const { change, remove } = vi.hoisted(() => ({
  change: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("../src/data/account", () => ({
  changePassword: change,
  deleteAccount: remove,
}));
const user = { id: "owner", email: "fixture@example.invalid" } as User;
const connectionResult = vi.fn();
const query = { select: vi.fn(), eq: vi.fn(), limit: connectionResult };
query.select.mockReturnValue(query);
query.eq.mockReturnValue(query);
const client = { from: vi.fn(() => query) } as unknown as SupabaseClient;
beforeEach(() => {
  // Owner-local feature flags must not change this baseline navigation test.
  vi.stubEnv("VITE_ASK_ENABLED", "false");
  connectionResult.mockResolvedValue({
    data: [{ client_id: "chatgpt" }],
    error: null,
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
function show(
  route = "/settings",
  finishSession = vi.fn().mockResolvedValue(true),
) {
  render(
    <Settings
      client={client}
      user={user}
      timezone="Europe/London"
      finishSession={finishSession}
    />,
    { route },
  );
  return finishSession;
}
it("exposes the approved Settings links and read-only account details", async () => {
  show();
  await screen.findByRole("link", { name: "Connections" });
  expect(screen.queryByRole("link", { name: "Connect to ChatGPT" })).toBeNull();
  expect(screen.getByText(user.email!)).toBeVisible();
  expect(screen.getByText("Europe/London")).toBeVisible();
  for (const label of [
    "Connections",
    "Privacy",
    "Terms",
    "Support",
    "Change password",
  ])
    expect(screen.getByRole("link", { name: label })).toBeVisible();
  const actions = within(
    screen.getByRole("region", { name: "Account actions" }),
  );
  expect(actions.getByRole("link", { name: "Sign out" })).toBeVisible();
  expect(actions.getByRole("link", { name: "Delete account" })).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "Download journal", level: 2 }),
  ).toBeVisible();
  expect(
    screen.getByRole("navigation", { name: "Mobile journal" }).children,
  ).toHaveLength(3);
  expect(screen.getAllByRole("link", { name: "Settings" })).toHaveLength(2);
  expect(screen.queryByRole("textbox")).toBeNull();
});
it("opens the private ChatGPT plugin page without passing account data", async () => {
  connectionResult.mockResolvedValue({ data: [], error: null });
  show();
  const link = await screen.findByRole("link", { name: "Connect to ChatGPT" });
  expect(screen.queryByRole("link", { name: "Connections" })).toBeNull();
  expect(link).toHaveAttribute(
    "href",
    "https://chatgpt.com/plugins/plugin_asdk_app_6b2ccb9251648191b3274ff312c42e96",
  );
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(link).toHaveAccessibleDescription(
    /Private preview access is required/,
  );
});
it("refreshes connection status on return and handles lookup errors without guessing", async () => {
  connectionResult.mockResolvedValueOnce({
    data: null,
    error: { message: "private provider detail" },
  });
  show();
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to check");
  expect(screen.queryByRole("link", { name: "Connections" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Connect to ChatGPT" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByRole("link", { name: "Connections" });
  connectionResult.mockResolvedValue({ data: [], error: null });
  fireEvent.focus(window);
  await screen.findByRole("link", { name: "Connect to ChatGPT" });
  expect(screen.queryByRole("link", { name: "Connections" })).toBeNull();
  expect(query.eq).toHaveBeenCalledWith("user_id", user.id);
  expect(query.eq).toHaveBeenCalledWith("active", true);
});
it("preserves only fixed Settings destinations through sign-in", () => {
  expect(integrationReturn("/settings/password/", "")).toBe(
    "/settings/password",
  );
  expect(authQuery("?return_to=%2Fsettings%2Fdelete-account")).toBe(
    "?return_to=%2Fsettings%2Fdelete-account",
  );
  expect(
    integrationReturn("/sign-in", "?return_to=https://evil.example/settings"),
  ).toBeNull();
});
it("prevents mismatched new passwords and keeps verification errors private", async () => {
  show("/settings/password");
  fireEvent.change(screen.getByLabelText("Current password"), {
    target: { value: "old-password" },
  });
  fireEvent.change(screen.getByLabelText("New password", { exact: true }), {
    target: { value: "new-password" },
  });
  fireEvent.change(screen.getByLabelText("Confirm new password"), {
    target: { value: "different-password" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Save new password" }).closest("form")!,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("do not match");
  expect(change).not.toHaveBeenCalled();
  change.mockRejectedValue(new Error("private provider details"));
  fireEvent.change(screen.getByLabelText("Confirm new password"), {
    target: { value: "new-password" },
  });
  fireEvent.submit(
    screen.getByRole("button", { name: "Save new password" }).closest("form")!,
  );
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("Unable to change"),
  );
  expect(screen.getByRole("alert")).not.toHaveTextContent("private provider");
});
it("does not offer a working delete form until the separate endpoint is enabled", () => {
  vi.stubEnv("VITE_ACCOUNT_DELETION_ENABLED", "false");
  show("/settings/delete-account");
  expect(screen.getByRole("status")).toHaveTextContent("not available");
  expect(
    screen.queryByRole("button", { name: "Permanently delete my account" }),
  ).toBeNull();
});
it("requires typed confirmation and prevents repeated deletion submissions", async () => {
  vi.stubEnv("VITE_ACCOUNT_DELETION_ENABLED", "true");
  const finish = show("/settings/delete-account");
  let resolve!: () => void;
  remove.mockImplementation(
    () =>
      new Promise<void>((r) => {
        resolve = r;
      }),
  );
  const button = screen.getByRole("button", {
    name: "Permanently delete my account",
  });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Current password"), {
    target: { value: "fixture-password" },
  });
  fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), {
    target: { value: "DELETE" },
  });
  fireEvent.click(button);
  fireEvent.submit(button.closest("form")!);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(finish).not.toHaveBeenCalled();
  resolve();
  await waitFor(() => expect(finish).toHaveBeenCalledTimes(1));
});

it("does not download private results after Settings unmounts during export", async () => {
  let resolve!: (value: unknown) => void;
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    abortSignal: vi.fn(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    ),
  };
  for (const name of ["select", "eq", "order", "limit"] as const)
    query[name].mockReturnValue(query);
  const create = vi.fn();
  const previous = URL.createObjectURL;
  URL.createObjectURL = create;
  try {
    const view = render(
      <Settings
        client={{ from: () => query } as unknown as SupabaseClient}
        user={user}
        timezone="Europe/London"
        finishSession={vi.fn()}
      />,
      { route: "/settings" },
    );
    fireEvent.click(screen.getByRole("button", { name: "Download journal" }));
    view.unmount();
    await act(async () =>
      resolve({
        data: [{ day: "2026-12-26", mood: "green", note: "Synthetic" }],
        error: null,
      }),
    );
    expect(create).not.toHaveBeenCalled();
  } finally {
    URL.createObjectURL = previous;
  }
});
