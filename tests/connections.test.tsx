import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { Connections } from "../src/components/Connections";
import { render } from "./render";

const clientId = "10000000-0000-4000-8000-000000000001";
function fixture() {
  const load = vi.fn().mockResolvedValue({
    data: [
      {
        client_id: clientId,
        active: true,
        connected_at: "2026-12-20T12:00:00Z",
      },
    ],
    error: null,
  });
  const rpc = vi.fn().mockResolvedValue({ error: null });
  const revokeGrant = vi.fn().mockResolvedValue({ error: null });
  const client = {
    from: () => ({ select: () => ({ eq: load }) }),
    rpc,
    auth: { oauth: { revokeGrant } },
  } as unknown as SupabaseClient;
  render(<Connections client={client} />, { route: "/connections" });
  return { rpc, revokeGrant };
}

it("revokes journal access before sign-in permission and explains the separate ChatGPT entry", async () => {
  const { rpc, revokeGrant } = fixture();
  fireEvent.click(
    await screen.findByRole("button", { name: "Disconnect ChatGPT" }),
  );
  await waitFor(() => expect(revokeGrant).toHaveBeenCalledWith({ clientId }));
  expect(rpc).toHaveBeenCalledWith("mcp_disconnect", { p_client_id: clientId });
  expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(
    revokeGrant.mock.invocationCallOrder[0],
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "No apps have access to your journal.",
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "ChatGPT’s plugin settings",
  );
  expect(
    screen.getByRole("link", { name: "Open jus. in ChatGPT" }),
  ).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.queryByRole("alert")).toBeNull();
});

for (const throws of [false, true]) {
  it(`keeps journal revocation confirmed and retries only sign-in permission when OAuth ${throws ? "throws" : "returns an error"}`, async () => {
    const { rpc, revokeGrant } = fixture();
    if (throws)
      revokeGrant.mockRejectedValueOnce(new Error("private provider detail"));
    else
      revokeGrant.mockResolvedValueOnce({
        error: { message: "private provider detail" },
      });
    fireEvent.click(
      await screen.findByRole("button", { name: "Disconnect ChatGPT" }),
    );
    const error = await screen.findByRole("alert");
    expect(error).toHaveTextContent("Journal access is disconnected");
    expect(error).not.toHaveTextContent("private provider detail");
    expect(
      screen.queryByRole("button", { name: "Disconnect ChatGPT" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry revocation" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(revokeGrant).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
}

it("does not claim disconnection or revoke OAuth permission if journal revocation fails", async () => {
  const { rpc, revokeGrant } = fixture();
  rpc.mockResolvedValueOnce({ error: { message: "private database detail" } });
  fireEvent.click(
    await screen.findByRole("button", { name: "Disconnect ChatGPT" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Disconnection could not be confirmed",
  );
  expect(
    screen.getByRole("button", { name: "Disconnect ChatGPT" }),
  ).toBeEnabled();
  expect(screen.queryByText("No apps have access to your journal.")).toBeNull();
  expect(revokeGrant).not.toHaveBeenCalled();
});

it("blocks repeated disconnect actions while the request is pending", async () => {
  const { rpc, revokeGrant } = fixture();
  let finish!: (value: { error: null }) => void;
  rpc.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const button = await screen.findByRole("button", {
    name: "Disconnect ChatGPT",
  });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(button).toBeDisabled();
  expect(rpc).toHaveBeenCalledTimes(1);
  finish({ error: null });
  await waitFor(() => expect(revokeGrant).toHaveBeenCalledTimes(1));
});
