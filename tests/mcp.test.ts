// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  ApprovalTickets,
  JournalService,
  JournalError,
  type Identity,
  type JournalStore,
  type StoredEntry,
  type CommitResult,
  type ChangeStatus,
} from "../mcp/core";
import { createMcpHandler } from "../mcp/server";
import { loadMcpConfig, tokenVerifier, type McpConfig } from "../mcp/auth";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createClient } from "@supabase/supabase-js";
import { scopedClient, loadIdentity, SupabaseJournalStore } from "../mcp/store";

const user = "00000000-0000-4000-8000-000000000001",
  client = "10000000-0000-4000-8000-000000000001";
const identity: Identity = {
  userId: user,
  clientId: client,
  version: "20000000-0000-4000-8000-000000000001",
  timezone: "Europe/London",
};
const resource = "https://api.example.com/functions/v1/jus-mcp";
const key = crypto.getRandomValues(new Uint8Array(32));
const instant = Date.parse("2026-12-23T14:00:00Z");
function fixture(entries: StoredEntry[] = []) {
  let active = true;
  const receipts = new Map<string, CommitResult>();
  const store: JournalStore = {
    guard: vi.fn(async () => {
      if (!active) throw new JournalError("connection_required", "Reconnect.");
    }),
    changeStatus: vi.fn(async (id): Promise<ChangeStatus> => ({
      status: receipts.get(id)?.status ?? "not_found",
    })),
    get: vi.fn(async (day) => entries.find((e) => e.day === day) ?? null),
    list: vi.fn(async (q) =>
      entries
        .filter(
          (e) =>
            (!q.before || e.day < q.before) &&
            (!q.start || e.day >= q.start) &&
            (!q.end || e.day <= q.end) &&
            (!q.notes || e.note !== ""),
        )
        .sort((a, b) => b.day.localeCompare(a.day))
        .slice(0, q.limit),
    ),
    commit: vi.fn(async (_id, draft, ticket) => {
      if (!receipts.has(ticket.id))
        receipts.set(ticket.id, {
          status: "saved",
          action: draft.action,
          day: draft.day,
          revision: 1,
        });
      return receipts.get(ticket.id)!;
    }),
    cancel: vi.fn(async (_id, ticket) => {
      if (!receipts.has(ticket.id))
        receipts.set(ticket.id, { status: "cancelled" });
      return receipts.get(ticket.id)!;
    }),
  };
  const tickets = new ApprovalTickets(key, resource, () => instant);
  return {
    store,
    tickets,
    service: new JournalService(identity, store, tickets, () => instant),
    revoke: () => {
      active = false;
    },
  };
}
it("previews without mutations, preserves omitted notes, and commits only the exact signed draft", async () => {
  const previous: StoredEntry = {
    day: "2026-12-23",
    mood: "red",
    note: "Keep my private note",
    revision: 3,
    created_at: "2026-12-23T09:00:00.000Z",
  };
  const { service, store, tickets } = fixture([previous]);
  const preview = await service.preview({
    action: "update",
    day: previous.day,
    mood: "amber",
  });
  expect(store.commit).not.toHaveBeenCalled();
  const decoded = await tickets.verify(preview.ticket, identity);
  expect(decoded.draft).toMatchObject({
    note: previous.note,
    mood: "amber",
    revision: 3,
    created_at: previous.created_at,
  });
  await service.confirm(preview.ticket);
  expect(store.commit).toHaveBeenCalledWith(
    identity,
    decoded.draft,
    expect.objectContaining({ id: decoded.id }),
  );
  const clear = await service.preview({
    action: "update",
    day: previous.day,
    note: "",
  });
  expect((await tickets.verify(clear.ticket, identity)).draft).toMatchObject({
    mood: "red",
    note: "",
  });
});
it("rejects invalid dates, future days, ambiguous writes, duplicate creation and overlength notes", async () => {
  const { service } = fixture([
    {
      day: "2026-12-22",
      mood: "red",
      note: "",
      revision: 1,
      created_at: "2026-12-22T00:00:00Z",
    },
  ]);
  for (const input of [
    { action: "create", day: "2026-02-30", mood: "green" },
    { action: "create", day: "2026-12-24", mood: "green" },
    { action: "create", day: "2026-12-23" },
    { action: "create", day: "2026-12-22", mood: "green" },
    { action: "update", day: "2026-12-22" },
    { action: "delete", day: "2026-12-22", note: "hidden change" },
    {
      action: "create",
      day: "2026-12-23",
      mood: "green",
      note: "x".repeat(281),
    },
  ])
    await expect(
      service.preview(input as Parameters<typeof service.preview>[0]),
    ).rejects.toThrow();
});
it("rejects expired, tampered, cross-user, cross-client and stale-grant approval tickets", async () => {
  const { service, tickets, store } = fixture();
  const preview = await service.preview({
    action: "create",
    day: "2026-12-23",
    mood: "green",
    note: "Private",
  });
  for (const altered of [
    { ...identity, userId: crypto.randomUUID() },
    { ...identity, clientId: crypto.randomUUID() },
    { ...identity, version: crypto.randomUUID() },
  ]) {
    await expect(tickets.verify(preview.ticket, altered)).rejects.toMatchObject(
      { code: "preview_invalid" },
    );
  }
  const expired = new ApprovalTickets(key, resource, () => instant + 601000);
  await expect(expired.verify(preview.ticket, identity)).rejects.toThrow();
  const parts = preview.ticket.split(".");
  parts[1] = btoa(JSON.stringify({ sub: user, draft: { action: "delete" } }));
  await expect(service.confirm(parts.join("."))).rejects.toThrow();
  expect(store.commit).not.toHaveBeenCalled();
});
it("revocation blocks reads and confirmations; cancellation prevents later commit", async () => {
  const { service, store, revoke } = fixture();
  const preview = await service.preview({
    action: "create",
    day: "2026-12-23",
    mood: "green",
  });
  expect(await service.cancel(preview.ticket)).toEqual({ status: "cancelled" });
  expect(await service.confirm(preview.ticket)).toEqual({
    status: "cancelled",
  });
  revoke();
  await expect(service.context()).rejects.toMatchObject({
    code: "connection_required",
  });
  await expect(service.confirm(preview.ticket)).rejects.toThrow();
  expect(store.guard).toHaveBeenCalledWith("confirm");
});
it("paginates history and notes and never returns note text in calculated trends", async () => {
  const entries = Array.from({ length: 31 }, (_, i) => ({
    day: `2026-12-${String(i + 1).padStart(2, "0")}`,
    mood: "red" as const,
    note: "Private note",
    revision: 1,
    created_at: "2026-12-01T00:00:00Z",
  }));
  const { service, store } = fixture(entries);
  const page = await service.history();
  expect(page.entries).toHaveLength(25);
  expect(page.next_before).toBe("2026-12-07");
  expect(JSON.stringify(page)).not.toContain("Private note");
  expect((await service.history(page.next_before!, true)).entries).toHaveLength(
    6,
  );
  const narrowed = await service.history(undefined, true, {
    start: "2026-12-20",
    end: "2026-12-22",
  });
  expect(narrowed.entries.map((e) => e.day)).toEqual([
    "2026-12-22",
    "2026-12-21",
    "2026-12-20",
  ]);
  expect(narrowed.next_before).toBeNull();
  await expect(
    service.history(undefined, true, {
      start: "2026-12-22",
      end: "2026-12-20",
    }),
  ).rejects.toMatchObject({ code: "invalid_range" });
  for (const period of ["This week", "This month", "Last 30 days"] as const) {
    const result = await service.trends(period);
    expect(result.counts.red).toBe(result.logged_days);
    expect(result.today?.includes_today).toBe(true);
    expect(JSON.stringify(result)).not.toContain("Private note");
  }
  expect(store.list).toHaveBeenLastCalledWith(
    expect.objectContaining({
      start: "2026-11-24",
      end: "2026-12-23",
      limit: 31,
    }),
  );
});
it("uses the account timezone for relative dates across a year boundary", async () => {
  const { store, tickets } = fixture();
  const service = new JournalService(
    { ...identity, timezone: "Pacific/Kiritimati" },
    store,
    tickets,
    () => Date.parse("2026-12-31T12:00:00Z"),
  );
  expect(await service.context()).toMatchObject({ today: "2027-01-01" });
});

const config: McpConfig = {
  supabaseUrl: "https://project.example.com",
  publishableKey: "public-test",
  serviceKey: "backend-test",
  resource,
  issuer: "https://project.example.com/auth/v1",
  clientId: client,
  ticketKey: key,
  siteUrl: "https://example.com",
};
it("keeps the canonical Auth issuer separate from the custom API domain and rejects incomplete configuration", () => {
  const values: Record<string, string> = {
    SUPABASE_URL: "https://api.example.com",
    JUS_AUTH_ISSUER: config.issuer,
    SUPABASE_PUBLISHABLE_KEY: "public-test",
    SUPABASE_SERVICE_ROLE_KEY: "backend-test",
    JUS_MCP_RESOURCE: resource,
    JUS_MCP_CLIENT_ID: client,
    JUS_MCP_TICKET_KEY: Buffer.from(key).toString("base64url"),
  };
  expect(loadMcpConfig((k) => values[k]).issuer).toBe(config.issuer);
  expect(() =>
    loadMcpConfig((k) => (k === "JUS_AUTH_ISSUER" ? undefined : values[k])),
  ).toThrow("JUS_AUTH_ISSUER");
  expect(() =>
    loadMcpConfig((k) =>
      k === "SUPABASE_URL" ? "http://insecure.example" : values[k],
    ),
  ).toThrow("HTTPS");
  expect(() =>
    loadMcpConfig((k) => (k === "JUS_MCP_TICKET_KEY" ? "d2Vhaw" : values[k])),
  ).toThrow("32 random bytes");
});
it("validates normal issued test tokens and rejects wrong issuer/audience, expiry, website sessions and other clients", async () => {
  const pair = await generateKeyPair("ES256");
  const jwk = await exportJWK(pair.publicKey);
  jwk.kid = "test";
  const verify = tokenVerifier(config, createLocalJWKSet({ keys: [jwk] }));
  const token = async (
    claims: Record<string, unknown> = {},
    issuer = config.issuer,
  ) =>
    new SignJWT({
      role: "authenticated",
      client_id: client,
      jus_connection_version: identity.version,
      ...claims,
    })
      .setProtectedHeader({ alg: "ES256", kid: "test" })
      .setSubject(user)
      .setIssuer(issuer)
      .setAudience(resource)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(pair.privateKey);
  expect(await verify(await token())).toEqual({
    userId: user,
    clientId: client,
    version: identity.version,
  });
  for (const claims of [
    { client_id: undefined },
    { client_id: crypto.randomUUID() },
    { role: "service_role" },
  ])
    await expect(verify(await token(claims))).rejects.toMatchObject({
      code: "unauthorized",
    });
  const wrong = await new SignJWT({ role: "authenticated", client_id: client })
    .setProtectedHeader({ alg: "ES256", kid: "test" })
    .setSubject(user)
    .setIssuer(config.issuer)
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(pair.privateKey);
  await expect(verify(wrong)).rejects.toThrow();
  const expired = await new SignJWT({
    role: "authenticated",
    client_id: client,
    jus_connection_version: identity.version,
  })
    .setProtectedHeader({ alg: "ES256", kid: "test" })
    .setSubject(user)
    .setIssuer(config.issuer)
    .setAudience(resource)
    .setIssuedAt(1)
    .setExpirationTime(2)
    .sign(pair.privateKey);
  await expect(verify(expired)).rejects.toThrow();
  await expect(
    verify(await token({}, "https://different.example/auth/v1")),
  ).rejects.toThrow();
});
it("serves OAuth discovery/challenges, limits requests, and keeps approval tickets out of model-visible results", async () => {
  const { service } = fixture();
  const handler = createMcpHandler(config, "<p>Test card</p>", {
    verify: async (token) => {
      if (token !== "valid") throw new Error();
      return { userId: user, clientId: client, version: identity.version };
    },
    service: async () => service,
  });
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    handler(
      new Request(resource, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: "Bearer valid",
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
  const discovery = await handler(
    new Request(resource + "/.well-known/oauth-protected-resource"),
  );
  expect(await discovery.json()).toMatchObject({
    resource,
    authorization_servers: [config.issuer],
  });
  const challenge = await handler(new Request(resource));
  expect(challenge.status).toBe(401);
  expect(challenge.headers.get("WWW-Authenticate")).toContain(
    "resource_metadata",
  );
  expect((await post({}, { origin: "https://evil.example" })).status).toBe(403);
  expect((await post({ data: "x".repeat(33000) })).status).toBe(413);
  const listed = await post({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {},
  });
  const list = await listed.json();
  expect(list.result.tools).toHaveLength(9);
  const statusTool = list.result.tools.find(
    (t: { name: string }) => t.name === "get_change_status",
  );
  expect(statusTool._meta.ui.visibility).toEqual(["app"]);
  expect(statusTool.annotations.readOnlyHint).toBe(true);
  const trendsResponse = await post({
    jsonrpc: "2.0",
    id: 11,
    method: "tools/call",
    params: { name: "get_trends", arguments: { period: "This week" } },
  });
  expect(
    (await trendsResponse.json()).result.structuredContent.result.mood_labels,
  ).toEqual({
    green: "Green - A good day",
    amber: "Amber - An okay day",
    red: "Red - A hard day",
  });

  const previewTool = list.result.tools.find(
    (t: { name: string }) => t.name === "preview_change",
  );
  expect(previewTool._meta.ui.resourceUri).toBe("ui://jus/confirm-v1.2.2.html");
  for (const uri of [
    "ui://jus/confirm-v1.2.2.html",
    "ui://jus/confirm-v1.2.1.html",
    "ui://jus/confirm-v1.2.0.html",
    "ui://jus/confirm.html",
  ]) {
    const resourceResponse = await post({
      jsonrpc: "2.0",
      id: 10,
      method: "resources/read",
      params: { uri },
    });
    expect((await resourceResponse.json()).result.contents[0]).toMatchObject({
      uri,
      text: "<p>Test card</p>",
    });
  }

  const confirm = list.result.tools.find(
    (t: { name: string }) => t.name === "confirm_change",
  );
  expect(confirm._meta.ui.visibility).toEqual(["app"]);
  const preview = await post({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "preview_change",
      arguments: {
        action: "create",
        day: "2026-12-23",
        mood: "green",
        note: "<script>not executable</script>",
      },
    },
  });
  const response = await preview.json();
  expect(response.result.structuredContent.result.status).toBe(
    "awaiting_confirmation",
  );
  expect(response.result._meta.approval_ticket).toEqual(expect.any(String));
  const approval = await fixture().tickets.verify(
    response.result._meta.approval_ticket,
    identity,
  );
  expect(response.result._meta.approval_id).toBe(approval.id);
  expect(Date.parse(response.result._meta.approval_expires_at)).toBe(
    approval.expires * 1000,
  );
  expect(
    JSON.stringify(response.result.structuredContent) +
      JSON.stringify(response.result.content),
  ).not.toContain(response.result._meta.approval_ticket);
});

it("uses the caller token for bounded reads and uses backend privileges only for the confirmed RPC", async () => {
  const requests: { url: URL; authorization: string | null }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      requests.push({
        url,
        authorization: request.headers.get("authorization"),
      });
      const path = url.pathname;
      const data = path.endsWith("mcp_connections")
        ? { active: true, version: identity.version }
        : path.endsWith("journal_settings")
          ? { timezone: identity.timezone }
          : path.endsWith("mcp_clients")
            ? { enabled: true, resource }
            : path.endsWith("mcp_take_rate")
              ? true
              : path.endsWith("mcp_commit")
                ? {
                    status: "saved",
                    action: "create",
                    day: "2026-12-23",
                    revision: 1,
                  }
                : [];
      return new Response(JSON.stringify(data), {
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  try {
    const caller = scopedClient(
      config.supabaseUrl,
      config.publishableKey,
      "caller-token",
    );
    const backend = createClient(config.supabaseUrl, config.serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const resolved = await loadIdentity(
      caller,
      user,
      client,
      resource,
      identity.version,
    );
    const store = new SupabaseJournalStore(caller, backend, resolved);
    await store.guard("read");
    await store.list({ start: "2026-12-01", end: "2026-12-23", limit: 31 });
    const moods = requests.at(-1)!;
    expect(moods.url.searchParams.get("select")).toBe("day,mood");
    expect(moods.url.searchParams.get("user_id")).toBe(`eq.${user}`);
    expect(moods.url.searchParams.getAll("day")).toEqual([
      "gte.2026-12-01",
      "lte.2026-12-23",
    ]);
    await store.list({ notes: true, before: "2026-12-20", limit: 26 });
    expect(requests.at(-1)!.url.searchParams.get("note")).toBe("neq.");
    expect(
      requests.every((r) => r.authorization === "Bearer caller-token"),
    ).toBe(true);
    await store.commit(
      identity,
      {
        action: "create",
        day: "2026-12-23",
        mood: "green",
        note: "Requested note",
        revision: null,
        created_at: null,
      },
      { id: crypto.randomUUID(), expires: instant / 1000 + 600 },
    );
    expect(requests.at(-1)!.url.pathname).toBe("/rest/v1/rpc/mcp_commit");
    expect(requests.at(-1)!.authorization).toBe(`Bearer ${config.serviceKey}`);
    expect(
      requests.filter((r) => r.authorization !== "Bearer caller-token"),
    ).toHaveLength(1);
    await expect(
      loadIdentity(caller, user, client, resource, crypto.randomUUID()),
    ).rejects.toMatchObject({ code: "connection_required" });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("reads retained approval outcomes without mutating and rejects revoked status reads", async () => {
  const { service, store, revoke } = fixture();
  const preview = await service.preview({
    action: "create",
    day: "2026-12-23",
    mood: "green",
  });
  expect(await service.changeStatus(preview.approvalId)).toEqual({
    status: "not_found",
    can_confirm: false,
  });
  expect(
    await service.changeStatus(preview.approvalId, preview.ticket),
  ).toEqual({ status: "not_found", can_confirm: true });
  expect(
    await service.changeStatus(crypto.randomUUID(), preview.ticket),
  ).toEqual({ status: "not_found", can_confirm: false });
  await service.confirm(preview.ticket);
  expect(await service.changeStatus(preview.approvalId)).toEqual({
    status: "saved",
  });
  expect(store.commit).toHaveBeenCalledTimes(1);
  expect(store.cancel).not.toHaveBeenCalled();
  await expect(service.changeStatus("invalid")).rejects.toThrow();
  revoke();
  await expect(service.changeStatus(preview.approvalId)).rejects.toMatchObject({
    code: "connection_required",
  });
});

it("scopes backend receipt reads to the authenticated owner and returns only status", async () => {
  const filters: Record<string, string> = {};
  const foreignApproval = crypto.randomUUID();
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(async () => ({
      data:
        filters.ticket_id === foreignApproval
          ? null
          : {
              result: {
                status: "saved",
                day: "2026-12-23",
                note: "Never return this",
              },
            },
      error: null,
    })),
  };
  query.select.mockReturnValue(query);
  query.eq.mockImplementation((key: string, value: string) => {
    filters[key] = value;
    return query;
  });
  const from = vi.fn(() => query);
  const store = new SupabaseJournalStore(
    {} as never,
    { from } as never,
    identity,
  );
  expect(await store.changeStatus(crypto.randomUUID())).toEqual({
    status: "saved",
  });
  expect(from).toHaveBeenCalledWith("mcp_replays");
  expect(query.select).toHaveBeenCalledWith("result");
  expect(filters.user_id).toBe(user);
  expect(await store.changeStatus(foreignApproval)).toEqual({
    status: "not_found",
  });
  query.maybeSingle.mockRejectedValueOnce(new Error("network"));
  await expect(store.changeStatus(foreignApproval)).rejects.toThrow();
});

it("does not mark an old grant's pending card actionable after reconnecting", async () => {
  const { service, store, tickets } = fixture();
  const preview = await service.preview({
    action: "create",
    day: "2026-12-23",
    mood: "green",
  });
  const reconnected = new JournalService(
    { ...identity, version: crypto.randomUUID() },
    store,
    tickets,
    () => instant,
  );
  expect(
    await reconnected.changeStatus(preview.approvalId, preview.ticket),
  ).toEqual({ status: "not_found", can_confirm: false });
  const expired = new JournalService(
    identity,
    store,
    new ApprovalTickets(key, resource, () => instant + 601000),
    () => instant + 601000,
  );
  expect(
    await expired.changeStatus(preview.approvalId, preview.ticket),
  ).toEqual({ status: "not_found", can_confirm: false });
  expect(store.commit).not.toHaveBeenCalled();
  expect(store.cancel).not.toHaveBeenCalled();
});
