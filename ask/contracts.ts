import { z } from "zod";

export const artifactSchema = z
  .object({
    initialHeight: z.number().min(200).max(1600).optional(),
    placeholderMessages: z.array(z.string().max(120)).max(5).optional(),
    css: z.string().max(40000),
    html: z.string().max(80000),
    jsFunctions: z.string().max(40000),
    jsExpressions: z.array(z.string().max(16000)).max(20),
  })
  .strict();
export type Artifact = z.infer<typeof artifactSchema>;
export const querySchema = z
  .object({
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    before: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .strict()
  .refine(
    (q) => q.start <= q.end && (!q.before || q.before > q.start),
    "Invalid date range",
  );
export const proposalSchema = z
  .object({
    action: z.enum(["create", "update", "delete"]),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    mood: z.enum(["green", "amber", "red"]).optional(),
    note: z
      .string()
      .refine((s) => Array.from(s).length <= 280)
      .default(""),
  })
  .strict();
// Bulk submissions save check-ins; deletions retain their individual confirmation.
export const changesSchema = z
  .array(
    proposalSchema.refine(
      (p) => p.action !== "delete",
      "Bulk removal is not supported",
    ),
  )
  .min(1)
  .max(31)
  .refine(
    (changes) => new Set(changes.map((p) => p.day)).size === changes.length,
    "Choose each date once",
  );
export const batchProposalSchema = z
  .object({ changes: changesSchema })
  .strict();
export const idSchema = z.string().uuid();
const name = z.string().trim().min(1).max(80);
export const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("state") }).strict(),
  z.object({ action: z.literal("consent"), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal("createThread"), name }).strict(),
  z.object({ action: z.literal("thread"), id: idSchema }).strict(),
  z
    .object({
      action: z.literal("rename"),
      kind: z.enum(["thread", "view"]),
      id: idSchema,
      name,
    })
    .strict(),
  z
    .object({
      action: z.literal("delete"),
      kind: z.enum(["thread", "view"]),
      id: idSchema,
    })
    .strict(),
  z.object({ action: z.literal("clearHistory") }).strict(),
  z.object({ action: z.literal("saveView"), runId: idSchema, name }).strict(),
  z
    .object({
      action: z.literal("generate"),
      threadId: idSchema,
      prompt: z.string().trim().min(1).max(4000),
      viewId: idSchema.optional(),
    })
    .strict(),
  z.object({ action: z.literal("stop"), runId: idSchema }).strict(),
  z.object({ action: z.literal("query"), query: querySchema }).strict(),
  z.object({ action: z.literal("propose"), proposal: proposalSchema }).strict(),
  z.object({ action: z.literal("confirm"), intent: idSchema }).strict(),
  z
    .object({ action: z.literal("proposeBatch"), changes: changesSchema })
    .strict(),
  z.object({ action: z.literal("confirmBatch"), intent: idSchema }).strict(),
]);

export type AskEvent = { type: string; [key: string]: unknown };
export type RunRecord = {
  id: string;
  prompt: string;
  status: string;
  created_at: string;
  deadline: string;
  events: AskEvent[];
  messages: unknown[];
  artifact: Artifact | null;
};
export type NamedView = { id: string; name: string; artifact: Artifact };
export type AskState = {
  consent: { enabled: boolean; version: string } | null;
  threads: { id: string; name: string }[];
  views: NamedView[];
  remainingTurns: number;
};

// Activity events contain partial code. Only a completed, validated tool call
// may become a saved artifact or execute generated JavaScript.
export function previewFromEvents(
  events: AskEvent[],
): Partial<Artifact> | null {
  let content: Record<string, unknown> | null = null;
  for (const e of events) {
    if (
      e.type === "ACTIVITY_SNAPSHOT" &&
      e.activityType === "open-generative-ui"
    )
      content = { ...(e.content as Record<string, unknown>) };
    if (
      e.type === "ACTIVITY_DELTA" &&
      e.activityType === "open-generative-ui" &&
      content &&
      Array.isArray(e.patch)
    ) {
      for (const p of e.patch as {
        op: string;
        path: string;
        value: unknown;
      }[]) {
        const key = p.path.slice(1);
        if (p.op === "add" && p.path === "/html/-") {
          content.html = [
            ...(Array.isArray(content.html) ? content.html : []),
            p.value,
          ];
        } else if (["add", "replace"].includes(p.op) && !key.includes("/"))
          content[key] = p.value;
      }
    }
  }
  if (!content) return null;
  return {
    css: typeof content.css === "string" ? content.css : "",
    html: Array.isArray(content.html)
      ? content.html.join("")
      : typeof content.html === "string"
        ? content.html
        : "",
  };
}
