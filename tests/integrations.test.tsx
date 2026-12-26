import { expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "./render";
import { useLocation } from "react-router-dom";
import {
  authQuery,
  integrationReturn,
  validOAuthRedirect,
} from "../src/integrations";
import { ApprovalCard } from "../mcp/widget/ApprovalCard";
import { PublicInfo } from "../src/components/PublicInfo";
import { OAuthConsent } from "../src/components/OAuthConsent";
import type { SupabaseClient } from "@supabase/supabase-js";
function CurrentPath() {
  return <span data-testid="current-path">{useLocation().pathname}</span>;
}
vi.mock("../release.config.json", () => ({
  default: {
    publisherName: "",
    supportEmail: "",
    supportUrl: "",
    privacyApproved: false,
  },
}));

it("preserves only a bounded authorization ID or fixed connection destination, never an arbitrary return URL", () => {
  expect(
    integrationReturn(
      "/sign-in",
      "?authorization_id=abc-123&next=https://evil.example",
    ),
  ).toBe("/oauth/consent?authorization_id=abc-123");
  expect(integrationReturn("/sign-in", "?return_to=connections")).toBe(
    "/connections",
  );
  expect(
    integrationReturn(
      "/sign-in",
      "?authorization_id=../bad&next=https://evil.example",
    ),
  ).toBeNull();
  expect(authQuery("?authorization_id=a&authorization_id=b")).toBe("");
  expect(
    validOAuthRedirect(
      "https://chatgpt.com/callback?code=123&state=abc",
      "https://chatgpt.com/callback",
    ),
  ).toBe(true);
  for (const url of [
    "javascript:alert(1)",
    "https://evil.example/callback?code=123",
    "https://chatgpt.com/other",
    "https://chatgpt.com/callback?next=evil",
  ])
    expect(validOAuthRedirect(url, "https://chatgpt.com/callback")).toBe(false);
});
const preview = {
  action: "delete" as const,
  day: "2026-12-22",
  mood: "red" as const,
  note: '<img src=x onerror="alert(1)">',
  timezone: "Europe/London",
};
const cardDefaults = {
  identity: {
    approvalId: "30000000-0000-4000-8000-000000000001",
    action: "delete" as const,
    day: "2026-12-22",
    expiresAt: Date.now() + 600000,
  },
  getStatus: async () => ({ status: "not_found" as const, can_confirm: true }),
  persist: async () => {},
};
it("requires an explicit card click, renders notes literally and prevents duplicate confirmation", async () => {
  let finish!: (v: { status: "saved" }) => void;
  const commit = vi.fn(
      () =>
        new Promise<{ status: "saved" }>((resolve) => {
          finish = resolve;
        }),
    ),
    cancel = vi.fn();
  const { container } = render(
    <ApprovalCard
      {...cardDefaults}
      preview={preview}
      commit={commit}
      cancel={cancel}
    />,
  );
  expect(commit).not.toHaveBeenCalled();
  expect(container.querySelector("img")).toBeNull();
  const button = screen.getByRole("button", { name: "Confirm deletion" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  fireEvent.click(button);
  expect(commit).toHaveBeenCalledTimes(1);
  finish({ status: "saved" });
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your check-in was deleted.",
    ),
  );
  expect(cancel).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Confirm deletion" })).toBeNull();
});
it("cancels through the card without saving and redacts backend failures", async () => {
  const commit = vi.fn().mockRejectedValue(new Error("Private token detail")),
    cancel = vi.fn().mockResolvedValue({ status: "cancelled" });
  render(
    <ApprovalCard
      {...cardDefaults}
      preview={preview}
      commit={commit}
      cancel={cancel}
    />,
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Confirm deletion" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm deletion" }));
  expect(await screen.findByRole("alert")).not.toHaveTextContent(
    "Private token",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("Cancelled"),
  );
  expect(cancel).toHaveBeenCalledTimes(1);
});
it("keeps invalid OAuth requests inert and handles expired server details privately", async () => {
  const getAuthorizationDetails = vi.fn().mockResolvedValue({
    data: null,
    error: { message: "Private auth error" },
  });
  const client = {
    auth: { oauth: { getAuthorizationDetails } },
  } as unknown as SupabaseClient;
  const first = render(<OAuthConsent client={client} />, {
    route: "/oauth/consent?authorization_id=../bad",
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "unavailable or expired",
  );
  expect(getAuthorizationDetails).not.toHaveBeenCalled();
  first.unmount();
  render(<OAuthConsent client={client} />, {
    route: "/oauth/consent?authorization_id=valid-id",
  });
  expect(await screen.findByRole("alert")).not.toHaveTextContent(
    "Private auth",
  );
});

it("requires explicit consent for a registered client and never automatically approves", async () => {
  const approveAuthorization = vi.fn();
  const from = vi.fn(() => ({
    select: () => ({
      eq: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              client_id: "client",
              name: "jus. ChatGPT",
              redirect_uris: ["https://chatgpt.com/callback"],
            },
            error: null,
          }),
        }),
      }),
    }),
  }));
  const client = {
    from,
    rpc: vi.fn().mockResolvedValue({ data: "Europe/London", error: null }),
    auth: {
      oauth: {
        getAuthorizationDetails: vi.fn().mockResolvedValue({
          data: {
            authorization_id: "request",
            client: { id: "client" },
            redirect_uri: "https://chatgpt.com/callback",
          },
          error: null,
        }),
        approveAuthorization,
      },
    },
  } as unknown as SupabaseClient;
  render(<OAuthConsent client={client} />, {
    route: "/oauth/consent?authorization_id=request",
  });
  const allow = await screen.findByRole("button", { name: "Allow connection" });
  expect(allow).toBeDisabled();
  expect(approveAuthorization).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(allow).toBeEnabled();
  expect(screen.getByText(/does not erase text already shared/)).toBeVisible();
});
it("keeps concise privacy disclosures without review or release notices", () => {
  render(<PublicInfo page="privacy" />);
  expect(
    screen.getByRole("heading", { name: "Privacy", level: 1 }),
  ).toBeVisible();
  expect(screen.queryByRole("note")).toBeNull();
  expect(
    screen.queryByText(
      /Draft for owner review|Published by|Public plugin submission/,
    ),
  ).toBeNull();
  expect(
    screen.getByText(/Disconnecting does not erase information already shared/),
  ).toBeVisible();
});

it("consent Back falls back to Settings when there is no previous history entry", async () => {
  const length = vi.spyOn(window.history, "length", "get").mockReturnValue(1);
  const request = vi.fn();
  const client = {
    auth: { oauth: { getAuthorizationDetails: request } },
  } as unknown as SupabaseClient;
  try {
    render(
      <>
        <OAuthConsent client={client} />
        <CurrentPath />
      </>,
      { route: "/oauth/consent" },
    );
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("current-path")).toHaveTextContent("/settings");
    expect(request).not.toHaveBeenCalled();
  } finally {
    length.mockRestore();
  }
});
