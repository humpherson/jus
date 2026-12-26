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
    summary: z
      .object({ mood: previewSchema.shape.mood, note: z.string().max(280) })
      .strict()
      .optional(),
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
  preview?: Preview,
): Receipt {
  // Only the approved display summary joins the receipt; never persist tickets,
  // auth tokens, timezone or raw tool results. Older receipts remain valid.
  return {
    version: 1,
    approvalId: identity.approvalId,
    action: identity.action,
    day: identity.day,
    expiresAt: identity.expiresAt,
    status,
    ...(status === "saved" && identity.action !== "delete" && preview
      ? { summary: { mood: preview.mood, note: preview.note } }
      : {}),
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

export function displayDay(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  const n = date.getUTCDate();
  const suffix =
    n % 100 >= 11 && n % 100 <= 13
      ? "th"
      : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th");
  const weekday = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    timeZone: "UTC",
  }).format(date);
  const month = new Intl.DateTimeFormat("en-GB", {
    month: "long",
    timeZone: "UTC",
  }).format(date);
  return `${weekday} ${n}${suffix} ${month}, ${date.getUTCFullYear()}`;
}
export const moodLabels = {
  green: "Green - A good day",
  amber: "Amber - An okay day",
  red: "Red - A hard day",
};
