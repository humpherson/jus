// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { batchProposalSchema, requestSchema } from "../ask/contracts";
import { createAskHandler } from "../ask/handler";

const owner = "00000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000001";
const changes = [
  { action: "create", day: "2000-01-01", mood: "green", note: "First" },
  { action: "update", day: "2000-01-02", mood: "amber", note: "Second" },
];

it("validates bounded, distinct bulk check-ins and preserves Unicode notes", () => {
  expect(batchProposalSchema.parse({ changes }).changes).toEqual(changes);
  for (const invalid of [
    [],
    [...changes, changes[0]],
    [{ ...changes[0], action: "delete" }],
    [{ ...changes[0], note: "😀".repeat(281) }],
    [{ ...changes[0], user_id: owner }],
  ])
    expect(batchProposalSchema.safeParse({ changes: invalid }).success).toBe(
      false,
    );
  const month = Array.from({ length: 31 }, (_, i) => ({
    ...changes[0],
    day: `2000-01-${String(i + 1).padStart(2, "0")}`,
    note: "😀".repeat(280),
  }));
  expect(batchProposalSchema.parse({ changes: month }).changes).toHaveLength(
    31,
  );
  expect(
    batchProposalSchema.safeParse({
      changes: [...month, { ...changes[0], day: "2000-02-01" }],
    }).success,
  ).toBe(false);
  expect(
    requestSchema.safeParse({ action: "proposeBatch", changes, owner }).success,
  ).toBe(false);
});

function setup(consent = true, error = false, code = "P0001") {
  const rpc = vi.fn(async (name: string) => ({
    data: name === "ask_propose_batch" ? { id, changes } : null,
    error: error ? { message: "private database details", code } : null,
  }));
  const client = {
    auth: {
      getClaims: async () => ({
        data: {
          claims: { sub: owner, role: "authenticated", aud: "authenticated" },
        },
        error: null,
      }),
      getUser: async () => ({ data: { user: { id: owner } }, error: null }),
    },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data: { enabled: consent, version: id },
          error: null,
        }),
      };
      return q;
    },
    rpc,
  } as unknown as SupabaseClient;
  const admin = vi.fn(),
    openai = vi.fn();
  const handler = createAskHandler({
    enabled: true,
    siteUrl: "https://poshgravy.com",
    caller: () => client,
    admin,
    openai,
    model: "gpt-6.2-sol",
    waitUntil: vi.fn(),
  });
  const request = (body: unknown) =>
    handler(
      new Request("https://test.invalid/ask-jus", {
        method: "POST",
        headers: {
          origin: "https://poshgravy.com",
          authorization: "Bearer synthetic",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  return { rpc, request, admin, openai };
}

it("previews a batch without confirming or invoking the model, then confirms through one atomic RPC", async () => {
  const { rpc, request, admin, openai } = setup();
  expect((await request({ action: "proposeBatch", changes })).status).toBe(200);
  expect(rpc).toHaveBeenCalledExactlyOnceWith("ask_propose_batch", { changes });
  expect((await request({ action: "confirmBatch", intent: id })).status).toBe(
    200,
  );
  expect(rpc).toHaveBeenLastCalledWith("ask_confirm_batch", { intent: id });
  expect(admin).not.toHaveBeenCalled();
  expect(openai).not.toHaveBeenCalled();
});

it("accepts a full month of maximum Unicode notes within the bounded request limit", async () => {
  const { request } = setup();
  const month = Array.from({ length: 31 }, (_, i) => ({
    ...changes[0],
    day: `2000-01-${String(i + 1).padStart(2, "0")}`,
    note: "😀".repeat(280),
  }));
  expect(
    (await request({ action: "proposeBatch", changes: month })).status,
  ).toBe(200);
});

it("blocks batches without consent and rejects invalid payloads before any mutation", async () => {
  const { rpc, request } = setup(false);
  expect((await request({ action: "proposeBatch", changes })).status).toBe(403);
  expect((await request({ action: "confirmBatch", intent: id })).status).toBe(
    403,
  );
  expect(
    (
      await request({
        action: "proposeBatch",
        changes: [changes[0], changes[0]],
      })
    ).status,
  ).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});

it("returns safe actionable errors for batch conflicts without exposing database details", async () => {
  const { request } = setup(true, true);
  const preview = await request({ action: "proposeBatch", changes });
  expect(preview.status).toBe(409);
  const confirmed = await request({ action: "confirmBatch", intent: id });
  expect(confirmed.status).toBe(409);
  const text = await confirmed.text();
  expect(text).toContain("No days were saved");
  expect(text).not.toContain("private database");
});

it("does not claim a failed save when the database response is uncertain", async () => {
  const { request } = setup(true, true, "");
  const response = await request({ action: "confirmBatch", intent: id });
  expect(response.status).toBe(503);
  const text = await response.text();
  expect(text).toContain("Saving could not be verified");
  expect(text).not.toContain("No days were saved");
});
