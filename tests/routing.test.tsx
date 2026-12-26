import { StrictMode } from "react";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation, useNavigate } from "react-router-dom";
import type {
  AuthChangeEvent,
  Session,
  SupabaseClient,
} from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { render } from "./render";
const { repository, factory } = vi.hoisted(() => {
  const repository = {
    list: vi.fn().mockResolvedValue([]),
    save: vi.fn(),
    remove: vi.fn(),
  };
  return { repository, factory: vi.fn(() => repository) };
});
vi.mock("../src/data/repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/data/repository")>()),
  supabaseRepository: factory,
}));
import { AccountApp } from "../src/App";
const session = { user: { id: "test-owner" } } as Session;
function clientFixture() {
  let notify!: (event: AuthChangeEvent, session: Session | null) => void;
  const auth = {
    onAuthStateChange: vi.fn((callback) => {
      notify = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    updateUser: vi.fn().mockResolvedValue({ error: null }),
  };
  const client = {
    auth,
    rpc: vi.fn().mockResolvedValue({ data: "Europe/London", error: null }),
  } as unknown as SupabaseClient;
  return {
    auth,
    client,
    emit: (event: AuthChangeEvent, value: Session | null) =>
      act(() => notify(event, value)),
  };
}
function Probe() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="route">{pathname}</div>
      <button onClick={() => navigate(-1)}>Browser back</button>
    </>
  );
}
const route = () => screen.getByTestId("route").textContent;
beforeEach(() => {
  vi.clearAllMocks();
  repository.list.mockResolvedValue([]);
});
it("guards direct private URLs before and after session initialization", async () => {
  const mock = clientFixture();
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
    { route: "/notes" },
  );
  expect(screen.getByRole("status")).toHaveTextContent("Loading your session");
  expect(factory).not.toHaveBeenCalled();
  mock.emit("INITIAL_SESSION", null);
  await waitFor(() => expect(route()).toBe("/sign-in"));
  expect(screen.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(factory).not.toHaveBeenCalled();
});
it("restores a Notes deep link and ignores same-user sign-in/refresh events for navigation", async () => {
  const mock = clientFixture();
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
    { route: "/notes" },
  );
  mock.emit("INITIAL_SESSION", session);
  await screen.findByRole("heading", { name: "Your reflections." });
  expect(route()).toBe("/notes");
  mock.emit("SIGNED_IN", session);
  mock.emit("TOKEN_REFRESHED", session);
  expect(route()).toBe("/notes");
  fireEvent.click(screen.getAllByRole("link", { name: "Trends" })[0]);
  await screen.findByRole("heading", { name: "See the bigger picture." });
  expect(route()).toBe("/trends");
  expect(screen.getAllByRole("link", { name: "Trends" })[0]).toHaveAttribute(
    "aria-current",
    "page",
  );
});
it("lands a fresh sign-in on My days even after opening a private deep link", async () => {
  const mock = clientFixture();
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
    { route: "/notes" },
  );
  mock.emit("INITIAL_SESSION", null);
  await waitFor(() => expect(route()).toBe("/sign-in"));
  mock.emit("SIGNED_IN", session);
  await screen.findByRole("heading", { name: "Your days, in colour." });
  expect(route()).toBe("/");
});
it("sign-out is single-flight under StrictMode, removes the journal immediately and supports safe retries", async () => {
  const mock = clientFixture();
  let finish!: (result: { error: { message: string } | null }) => void;
  mock.auth.signOut.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(
    <StrictMode>
      <AccountApp client={mock.client} />
      <Probe />
    </StrictMode>,
    { route: "/notes" },
  );
  mock.emit("INITIAL_SESSION", session);
  await screen.findByRole("heading", { name: "Your reflections." });
  const user = userEvent.setup();
  await user.click(screen.getAllByRole("link", { name: "Sign out" })[0]);
  expect(route()).toBe("/sign-out");
  expect(
    screen.queryByRole("heading", { name: "Your reflections." }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Signing out");
  expect(mock.auth.signOut).toHaveBeenCalledTimes(1);
  mock.emit("TOKEN_REFRESHED", session);
  expect(route()).toBe("/sign-out");
  await act(async () => {
    finish({ error: { message: "private provider detail" } });
  });
  expect(await screen.findByRole("alert")).not.toHaveTextContent(
    "private provider detail",
  );
  mock.auth.signOut.mockResolvedValue({ error: null });
  await user.click(screen.getByRole("button", { name: "Retry sign out" }));
  await waitFor(() => expect(route()).toBe("/sign-in"));
  expect(mock.auth.signOut).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole("button", { name: "Browser back" }));
  await waitFor(() => expect(route()).toBe("/sign-in"));
  expect(
    screen.queryByRole("heading", { name: "Your reflections." }),
  ).not.toBeInTheDocument();
});
it("routes a valid recovery session to reset-password and supports reloading that route", async () => {
  const mock = clientFixture();
  const current = render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
  );
  mock.emit("PASSWORD_RECOVERY", session);
  await waitFor(() => expect(route()).toBe("/reset-password"));
  expect(
    screen.getByRole("heading", { name: "Choose a new password." }),
  ).toBeVisible();
  expect(repository.list).not.toHaveBeenCalled();
  current.unmount();
  const restored = clientFixture();
  render(
    <>
      <AccountApp client={restored.client} />
      <Probe />
    </>,
    { route: "/reset-password" },
  );
  restored.emit("INITIAL_SESSION", session);
  expect(
    await screen.findByRole("heading", { name: "Choose a new password." }),
  ).toBeVisible();
  expect(route()).toBe("/reset-password");
});
it("registration and forgotten-password modes have their own URLs", async () => {
  const mock = clientFixture();
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
  );
  mock.emit("INITIAL_SESSION", null);
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "New here? Create an account" }),
  );
  expect(route()).toBe("/sign-up");
  expect(
    screen.getByRole("heading", { name: "Make a little space." }),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Forgotten password?" }));
  expect(route()).toBe("/forgot-password");
  expect(
    screen.getByRole("heading", { name: "Reset your password." }),
  ).toBeVisible();
});

it("preserves a deep link when startup emits SIGNED_IN before INITIAL_SESSION", async () => {
  const mock = clientFixture();
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
    { route: "/notes" },
  );
  mock.emit("SIGNED_IN", session);
  await screen.findByRole("heading", { name: "Your reflections." });
  expect(route()).toBe("/notes");
  mock.emit("INITIAL_SESSION", session);
  expect(route()).toBe("/notes");
});

it("signs out from a trailing-slash route", async () => {
  const mock = clientFixture();
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
    { route: "/sign-out/" },
  );
  mock.emit("INITIAL_SESSION", session);
  await waitFor(() => expect(route()).toBe("/sign-in"));
  expect(mock.auth.signOut).toHaveBeenCalledTimes(1);
  expect(repository.list).not.toHaveBeenCalled();
});

it("restores a recovery form at a trailing-slash route without exposing journal data", async () => {
  const mock = clientFixture();
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
    { route: "/reset-password/" },
  );
  mock.emit("INITIAL_SESSION", session);
  expect(
    await screen.findByRole("heading", { name: "Choose a new password." }),
  ).toBeVisible();
  expect(repository.list).not.toHaveBeenCalled();
});

it("preserves a bounded OAuth request through sign-in instead of landing on My days", async () => {
  const mock = clientFixture();
  mock.client.auth.oauth = {
    getAuthorizationDetails: vi
      .fn()
      .mockResolvedValue({ data: null, error: { message: "expired" } }),
  } as unknown as SupabaseClient["auth"]["oauth"];
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
    { route: "/oauth/consent/?authorization_id=request-123" },
  );
  mock.emit("INITIAL_SESSION", null);
  await waitFor(() => expect(route()).toBe("/sign-in"));
  mock.emit("SIGNED_IN", session);
  await waitFor(() => expect(route()).toBe("/oauth/consent"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "unavailable or expired",
  );
  expect(repository.list).not.toHaveBeenCalled();
});

it("restores an authenticated Settings deep link and clears account details on sign-out", async () => {
  const mock = clientFixture();
  render(
    <>
      <AccountApp client={mock.client} />
      <Probe />
    </>,
    { route: "/settings/password/" },
  );
  mock.emit("INITIAL_SESSION", null);
  await waitFor(() => expect(route()).toBe("/sign-in"));
  mock.emit("SIGNED_IN", {
    user: { id: "test-owner", email: "fixture@example.invalid" },
  } as Session);
  await screen.findByRole("heading", { name: "Change password" });
  expect(route()).toBe("/settings/password");
  fireEvent.click(screen.getByRole("link", { name: "Back to Settings" }));
  await screen.findByText("fixture@example.invalid");
  fireEvent.click(
    within(screen.getByRole("region", { name: "Account actions" })).getByRole(
      "link",
      { name: "Sign out" },
    ),
  );
  await waitFor(() => expect(route()).toBe("/sign-in"));
  expect(screen.queryByText("fixture@example.invalid")).toBeNull();
});

it("renders Settings navigation without querying journal entries", async () => {
  const mock = clientFixture();
  render(<AccountApp client={mock.client} />, { route: "/settings" });
  mock.emit("INITIAL_SESSION", {
    user: { id: "test-owner", email: "fixture@example.invalid" },
  } as Session);
  await screen.findByText("Europe/London");
  expect(repository.list).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Settings" })).toBeVisible();
  expect(
    screen
      .getByRole("navigation", { name: "Journal" })
      .querySelector('[aria-current="page"]'),
  ).toHaveTextContent("Settings");
});
