import { afterEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { changePassword } from "../src/data/account";
import {
  exportEntries,
  serializeJournal,
  type ExportEntry,
} from "../src/data/export";
import { createDeleteAccountHandler } from "../account/delete";

afterEach(() => vi.restoreAllMocks());
function deletionFixture(
  options: {
    delegated?: boolean;
    expired?: boolean;
    wrongPassword?: boolean;
    otherUser?: boolean;
    limited?: boolean;
    deletionFailure?: boolean;
  } = {},
) {
  const remove = vi.fn().mockResolvedValue({
    error: options.deletionFailure ? { message: "private detail" } : null,
  });
  const verifyPassword = vi.fn().mockResolvedValue({
    data: { user: { id: options.otherUser ? "other" : "owner" } },
    error:
      options.wrongPassword || options.limited
        ? { status: options.limited ? 429 : 400 }
        : null,
  });
  const signOut = vi.fn().mockResolvedValue({ error: null });
  const caller = {
    auth: {
      getClaims: vi.fn().mockResolvedValue({
        data: {
          claims: {
            sub: "owner",
            role: "authenticated",
            aud: "authenticated",
            ...(options.delegated ? { client_id: "oauth-client" } : {}),
          },
        },
        error: options.expired ? {} : null,
      }),
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "owner", email: "fixture@example.invalid" } },
        error: null,
      }),
    },
  } as unknown as SupabaseClient;
  const admin = vi.fn(
    () =>
      ({
        auth: { admin: { deleteUser: remove } },
      }) as unknown as SupabaseClient,
  );
  const handler = createDeleteAccountHandler({
    siteUrl: "https://journal.example",
    caller: () => caller,
    reauthenticate: () =>
      ({
        auth: { signInWithPassword: verifyPassword, signOut },
      }) as unknown as SupabaseClient,
    admin,
  });
  const request = (
    body: unknown = { password: "fixture-only", confirmation: "DELETE" },
    headers: Record<string, string> = {},
  ) =>
    new Request("https://api.example/delete-account", {
      method: "POST",
      headers: {
        origin: "https://journal.example",
        authorization: "Bearer fixture",
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  return { handler, request, admin, remove, verifyPassword, signOut, caller };
}
it("hard-deletes only the authenticated, freshly verified caller and returns no private details", async () => {
  const f = deletionFixture();
  const result = await f.handler(f.request());
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(f.verifyPassword).toHaveBeenCalledWith({
    email: "fixture@example.invalid",
    password: "fixture-only",
  });
  expect(f.remove).toHaveBeenCalledWith("owner", false);
  expect(await result.text()).not.toContain("fixture-only");
  expect(f.signOut).toHaveBeenCalledWith({ scope: "local" });
});
it.each([
  [{ delegated: true }, 401],
  [{ expired: true }, 401],
  [{ wrongPassword: true }, 403],
  [{ otherUser: true }, 403],
  [{ limited: true }, 429],
] as const)(
  "rejects invalid deletion identity/password before creating an admin client: %j",
  async (options, status) => {
    const f = deletionFixture(options);
    expect((await f.handler(f.request())).status).toBe(status);
    expect(f.admin).not.toHaveBeenCalled();
  },
);
it("rejects unknown target IDs, missing confirmation, anonymous callers, origins, and oversized bodies", async () => {
  const f = deletionFixture();
  expect(
    (
      await f.handler(
        f.request({ password: "x", confirmation: "DELETE", user_id: "victim" }),
      )
    ).status,
  ).toBe(400);
  expect(
    (await f.handler(f.request({ password: "x", confirmation: "delete" })))
      .status,
  ).toBe(400);
  expect(
    (await f.handler(f.request(undefined, { authorization: "" }))).status,
  ).toBe(401);
  expect(
    (await f.handler(f.request(undefined, { origin: "https://evil.example" })))
      .status,
  ).toBe(403);
  expect(
    (
      await f.handler(
        f.request({ password: "x".repeat(9000), confirmation: "DELETE" }),
      )
    ).status,
  ).toBe(413);
  expect(f.admin).not.toHaveBeenCalled();
});
it("sanitises deletion failures and never returns success when removal fails", async () => {
  const f = deletionFixture({ deletionFailure: true });
  const result = await f.handler(f.request());
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain("private detail");
});
it("only permits expected CORS preflights and POST requests", async () => {
  const f = deletionFixture();
  const response = await f.handler(
    new Request("https://api.example", {
      method: "OPTIONS",
      headers: { origin: "https://journal.example" },
    }),
  );
  expect(response.status).toBe(204);
  expect(response.headers.get("access-control-allow-origin")).toBe(
    "https://journal.example",
  );
  expect(
    (
      await f.handler(
        new Request("https://api.example", {
          headers: { origin: "https://journal.example" },
        }),
      )
    ).status,
  ).toBe(405);
  expect(f.admin).not.toHaveBeenCalled();
});

function pagesFixture(pages: (ExportEntry[] | null)[]) {
  let index = 0;
  const lt = vi.fn();
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    lt,
    abortSignal: vi.fn(async () => {
      const data = pages[index++];
      return { data, error: data === null ? {} : null };
    }),
  };
  for (const name of ["select", "eq", "order", "limit", "lt"] as const)
    query[name].mockReturnValue(query);
  const client = { from: vi.fn(() => query) } as unknown as SupabaseClient;
  return { client, query, lt };
}
it("exports all pages including blank notes and orders dates chronologically", async () => {
  const all = Array.from({ length: 1001 }, (_, i) => ({
    day: new Date(Date.UTC(2026, 0, 1 - i)).toISOString().slice(0, 10),
    mood: "green",
    note: i % 2 ? "" : "Reflect 🌿",
  }));
  const f = pagesFixture([
    all.slice(0, 500),
    all.slice(500, 1000),
    all.slice(1000),
  ]);
  const result = await exportEntries(
    f.client,
    "owner",
    new AbortController().signal,
  );
  expect(result).toHaveLength(1001);
  expect(result[0]).toEqual(all.at(-1));
  expect(f.query.eq).toHaveBeenCalledWith("user_id", "owner");
  expect(f.lt).toHaveBeenCalledWith("day", all[499].day);
  expect(f.query.select).toHaveBeenCalledWith("day,mood,note");
});
it("fails the whole export if any page fails or the account's request is cancelled", async () => {
  const first = Array.from({ length: 500 }, (_, i) => ({
    day: new Date(Date.UTC(2026, 0, 1 - i)).toISOString().slice(0, 10),
    mood: "amber",
    note: "",
  }));
  const f = pagesFixture([first, null]);
  await expect(
    exportEntries(f.client, "owner", new AbortController().signal),
  ).rejects.toThrow("No file");
  const controller = new AbortController();
  controller.abort();
  await expect(
    exportEntries(f.client, "owner", controller.signal),
  ).rejects.toThrow();
  const empty = pagesFixture([[]]);
  expect(
    await exportEntries(empty.client, "owner", new AbortController().signal),
  ).toEqual([]);
});
it("preserves exact JSON notes and safely quotes CSV Unicode, newlines, quotes and formulas", () => {
  const entries = [
    { day: "2026-12-26", mood: "amber", note: '=HYPERLINK("bad")\n🌿' },
    { day: "2026-12-25", mood: "red", note: "\tformula" },
  ];
  const json = JSON.parse(
    serializeJournal(entries, "Europe/London", "json", "fixed-time"),
  );
  expect(json).toEqual({
    formatVersion: 1,
    exportedAt: "fixed-time",
    timezone: "Europe/London",
    entries,
  });
  const csv = serializeJournal(entries, "Europe/London", "csv");
  expect(csv).toContain('"\'=HYPERLINK(""bad"")\n🌿"');
  expect(csv).toContain('"\'\tformula"');
});
it("requires matching password reauthentication identity before updating, and revokes refresh sessions", async () => {
  const updateUser = vi.fn().mockResolvedValue({ error: null }),
    signOut = vi.fn().mockResolvedValue({ error: null });
  const signInWithPassword = vi
    .fn()
    .mockResolvedValue({ data: { user: { id: "other" } }, error: null });
  const isolated = {
    auth: { signInWithPassword, updateUser, signOut },
  } as unknown as SupabaseClient;
  await expect(
    changePassword(
      { id: "owner", email: "fixture@example.invalid" },
      "old",
      "new",
      isolated,
    ),
  ).rejects.toThrow();
  expect(updateUser).not.toHaveBeenCalled();
  signInWithPassword.mockResolvedValue({
    data: { user: { id: "owner" } },
    error: null,
  });
  expect(
    await changePassword(
      { id: "owner", email: "fixture@example.invalid" },
      "old",
      "new",
      isolated,
    ),
  ).toEqual({ sessionsRevoked: true });
  expect(updateUser).toHaveBeenCalledWith({ password: "new" });
  expect(signOut).toHaveBeenCalledWith({ scope: "global" });
});
