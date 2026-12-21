import { render } from "./render";
import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  AuthChangeEvent,
  Session,
  SupabaseClient,
} from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { AccountApp } from "../src/App";
import { AuthForm } from "../src/components/AuthForm";
function mockClient() {
  let notify!: (event: AuthChangeEvent, session: Session | null) => void;
  const auth = {
    onAuthStateChange: vi.fn((callback) => {
      notify = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
    signUp: vi.fn().mockResolvedValue({ error: null }),
    resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
    updateUser: vi.fn().mockResolvedValue({ error: null }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
  };
  return {
    auth,
    client: {
      auth,
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: "setup unavailable" },
      }),
    } as unknown as SupabaseClient,
    emit: (event: AuthChangeEvent, session: Session | null) =>
      act(() => notify(event, session)),
  };
}
it("keeps the journal absent until the initial session has been resolved", () => {
  const mock = mockClient();
  render(<AccountApp client={mock.client} />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading your session");
  mock.emit("INITIAL_SESSION", null);
  expect(screen.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(screen.queryByText("Your days, in colour.")).not.toBeInTheDocument();
});
it("handles recovery events before showing a journal", async () => {
  const mock = mockClient();
  render(<AccountApp client={mock.client} />);
  mock.emit("PASSWORD_RECOVERY", { user: { id: "test-user" } } as Session);
  expect(
    screen.getByRole("heading", { name: "Choose a new password." }),
  ).toBeVisible();
  expect(screen.queryByText("Your days, in colour.")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("New password"), {
    target: { value: "a-new-password-123" },
  });
  // Update failure keeps recovery mode and never reveals provider error details.
  mock.auth.updateUser.mockResolvedValue({
    error: { message: "sensitive provider error" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
  expect(await screen.findByRole("alert")).not.toHaveTextContent("sensitive");
  expect(mock.auth.updateUser).toHaveBeenCalledWith({
    password: "a-new-password-123",
  });
});
it("uses neutral signup confirmation and recovery responses", async () => {
  const mock = mockClient(),
    user = userEvent.setup();
  render(<AuthForm client={mock.client} recovered={vi.fn()} />);
  await user.click(
    screen.getByRole("button", { name: "New here? Create an account" }),
  );
  await user.type(screen.getByLabelText("Email"), "test@example.com");
  await user.type(screen.getByLabelText("Password"), "a-long-password-123");
  await user.click(screen.getByRole("button", { name: "Create account" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "check your email",
  );
  await user.click(screen.getByRole("button", { name: "Forgotten password?" }));
  await user.click(screen.getByRole("button", { name: "Send recovery email" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "If an account exists",
  );
  expect(mock.auth.resetPasswordForEmail).toHaveBeenCalledWith(
    "test@example.com",
    { redirectTo: expect.any(String) },
  );
});

it.each([
  ["/sign-up/", "Create account", "signUp"],
  ["/forgot-password/", "Send recovery email", "resetPasswordForEmail"],
] as const)(
  "selects the correct auth operation at %s",
  async (route, button, operation) => {
    const mock = mockClient();
    render(<AuthForm client={mock.client} recovered={vi.fn()} />, { route });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "test@example.com" },
    });
    if (operation === "signUp")
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "a-long-password-123" },
      });
    fireEvent.click(screen.getByRole("button", { name: button }));
    await screen.findByRole("status");
    expect(mock.auth[operation]).toHaveBeenCalledTimes(1);
    expect(mock.auth.signInWithPassword).not.toHaveBeenCalled();
  },
);

it("keeps account-settings failures private and ignores late refresh after sign-out", async () => {
  const mock = mockClient();
  render(<AccountApp client={mock.client} />);
  const session = { user: { id: "test-user" } } as Session;
  mock.emit("SIGNED_IN", session);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "couldn’t load your account settings",
  );
  expect(screen.queryByText("Your days, in colour.")).not.toBeInTheDocument();
  mock.auth.signOut.mockResolvedValue({
    error: { message: "internal detail" },
  });
  fireEvent.click(screen.getByRole("link", { name: "Sign out" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Sign-out could not be completed",
  );
  mock.emit("TOKEN_REFRESHED", session);
  expect(screen.getByRole("button", { name: "Retry sign out" })).toBeVisible();
  expect(
    screen.queryByText("Your journal isn’t ready yet."),
  ).not.toBeInTheDocument();
});
