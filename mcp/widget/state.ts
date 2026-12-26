import { z } from "zod";

const action = z.enum(["create", "update", "delete"]);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const previewSchema = z.object({
  action,
  day,
  timezone: z.string(),
  mood: z.enum(["green", "amber", "red"]),
  note: z.string(),
});
export type Preview = z.infer<typeof previewSchema>;
const identitySchema = z.object({
  approvalId: z.uuid(),
  action,
  day,
  expiresAt: z.number().positive().finite(),
});
export type ApprovalIdentity = z.infer<typeof identitySchema>;
const receiptSchema = identitySchema
  .extend({
    version: z.literal(1),
    status: z.enum(["saved", "cancelled"]),
  })
  .strict();
export type Receipt = z.infer<typeof receiptSchema>;
export class CardActionError extends Error {
  constructor(public code: string) {
    super("Action not confirmed");
  }
}
export function readReceipt(
  value: unknown,
  identity?: ApprovalIdentity,
): Receipt | undefined {
  const parsed = receiptSchema.safeParse(value);
  if (!parsed.success) return;
  const receipt = parsed.data;
  if (
    identity &&
    (receipt.approvalId !== identity.approvalId ||
      receipt.action !== identity.action ||
      receipt.day !== identity.day ||
      receipt.expiresAt !== identity.expiresAt)
  )
    return;
  return receipt;
}
export function makeReceipt(
  identity: ApprovalIdentity,
  status: Receipt["status"],
): Receipt {
  // Deliberate allowlist: never persist a ticket, mood, note, token or raw result.
  return {
    version: 1,
    approvalId: identity.approvalId,
    action: identity.action,
    day: identity.day,
    expiresAt: identity.expiresAt,
    status,
  };
}
export function approvalIdentity(
  preview: Preview,
  meta: Record<string, unknown>,
): ApprovalIdentity | undefined {
  const ticket = meta.approval_ticket;
  if (typeof ticket === "string" && ticket.length > 8192) return;
  let id: unknown, expiry: unknown;
  // Older tool results lack explicit metadata. These unverified fields identify
  // a read-only, owner-scoped status lookup, NEVER authorization for a mutation.
  try {
    const parts = typeof ticket === "string" ? ticket.split(".") : [];
    if (parts.length === 3) {
      const binary = atob(parts[1].replaceAll("-", "+").replaceAll("_", "/"));
      const payload = JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(binary, (c) => c.charCodeAt(0)),
        ),
      );
      id = payload.jti;
      expiry = typeof payload.exp === "number" ? payload.exp * 1000 : undefined;
    }
  } catch {
    /* Invalid legacy metadata stays locked. */
  }
  if (
    meta.approval_id !== undefined ||
    meta.approval_expires_at !== undefined
  ) {
    const metadataId = z.uuid().safeParse(meta.approval_id);
    const metadataExpiry = z.iso.datetime().safeParse(meta.approval_expires_at);
    if (!metadataId.success || !metadataExpiry.success) return;
    const expiresAt = Date.parse(metadataExpiry.data);
    if (
      (id !== undefined && id !== metadataId.data) ||
      (expiry !== undefined && expiry !== expiresAt)
    )
      return;
    id = metadataId.data;
    expiry = expiresAt;
  }
  const parsed = identitySchema.safeParse({
    approvalId: id,
    expiresAt: expiry,
    action: preview.action,
    day: preview.day,
  });
  return parsed.success ? parsed.data : undefined;
}
