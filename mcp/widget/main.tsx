import { App } from "@modelcontextprotocol/ext-apps";
import { createRoot } from "react-dom/client";
import { z } from "zod";
import { ApprovalCard } from "./ApprovalCard";
import type { ChangeStatus, CommitResult } from "../core";
import {
  approvalIdentity,
  CardActionError,
  previewSchema,
  readReceipt,
  type ApprovalIdentity,
  type Receipt,
} from "./state";
import { receiptPersistence, type OpenAiHost } from "./persistence";

const app = new App({ name: "jus. confirmation", version: "1.1.0" }, {});
const root = createRoot(document.getElementById("root")!);
const openAI = () => (window as unknown as { openai?: OpenAiHost }).openai;
const persistence = receiptPersistence(app, openAI);
const completed = new Map<string, Receipt>();
const resultSchema = z.object({
  result: z.object({ status: z.enum(["saved", "cancelled"]) }).passthrough(),
});
const statusSchema = z.object({
  result: z.object({
    status: z.enum(["saved", "cancelled", "not_found"]),
    can_confirm: z.boolean().optional(),
  }),
});
const envelopeSchema = z.object({
  structuredContent: z.object({ result: previewSchema }),
  _meta: z.record(z.string(), z.unknown()).optional(),
});
let connected = false,
  rendered = false;
let latest: unknown, currentIdentity: ApprovalIdentity | undefined;
const unavailable = () => {
  rendered = true;
  root.render(
    <p role="alert">
      This preview is unavailable. Request a fresh preview in the conversation.
    </p>,
  );
};
const startup = setTimeout(() => {
  if (!rendered) unavailable();
}, 5000);
root.render(<p role="status">Loading your preview…</p>);
const persist = async (receipt: Receipt) => {
  completed.set(receipt.approvalId, receipt);
  await persistence.save(receipt);
};
function saved(identity?: ApprovalIdentity) {
  if (identity && completed.has(identity.approvalId))
    return readReceipt(completed.get(identity.approvalId), identity);
  for (const candidate of persistence.read()) {
    const receipt = readReceipt(candidate, identity);
    if (receipt) return receipt;
  }
}
function showReceipt(receipt: Receipt) {
  rendered = true;
  clearTimeout(startup);
  currentIdentity = receipt;
  completed.set(receipt.approvalId, receipt);
  root.render(
    <ApprovalCard
      key={`${receipt.approvalId}:receipt`}
      identity={receipt}
      initialReceipt={receipt}
      commit={async () => {
        throw new Error("Completed");
      }}
      cancel={async () => {
        throw new Error("Completed");
      }}
      getStatus={async () => ({ status: receipt.status })}
      persist={persist}
    />,
  );
}
function showEnvelope(value: unknown): boolean {
  const parsed = envelopeSchema.safeParse(value);
  if (!parsed.success) return false;
  const preview = parsed.data.structuredContent.result,
    meta = parsed.data._meta ?? {};
  const identity = approvalIdentity(preview, meta);
  if (!identity) {
    unavailable();
    return true;
  }
  currentIdentity = identity;
  const receipt = saved(identity);
  if (receipt) {
    showReceipt(receipt);
    return true;
  }
  const ticket = meta.approval_ticket;
  const call = async (name: string): Promise<CommitResult> => {
    const result = await app.callServerTool(
      { name, arguments: { ticket } },
      { timeout: 10000 },
    );
    if (result.isError) {
      let code = "request_failed";
      for (const block of result.content ?? []) {
        if (block.type !== "text") continue;
        try {
          const parsedError = z
            .object({ code: z.string().regex(/^[a-z_]{1,64}$/) })
            .safeParse(JSON.parse(block.text));
          if (parsedError.success) code = parsedError.data.code;
        } catch {
          /* Provider messages never enter the UI. */
        }
      }
      throw new CardActionError(code);
    }
    return resultSchema.parse(result.structuredContent).result as CommitResult;
  };
  const getStatus = async (): Promise<ChangeStatus> => {
    const result = await app.callServerTool(
      {
        name: "get_change_status",
        arguments: {
          approval_id: identity.approvalId,
          ...(typeof ticket === "string" ? { ticket } : {}),
        },
      },
      { timeout: 10000 },
    );
    if (result.isError) throw new Error("Status unavailable");
    return statusSchema.parse(result.structuredContent).result;
  };
  rendered = true;
  clearTimeout(startup);
  root.render(
    <ApprovalCard
      key={`${identity.approvalId}:preview`}
      identity={identity}
      preview={typeof ticket === "string" ? preview : undefined}
      commit={() => call("confirm_change")}
      cancel={() => call("cancel_change")}
      getStatus={getStatus}
      persist={persist}
    />,
  );
  return true;
}
function bootstrap() {
  if (!connected) return;
  if (latest !== undefined && showEnvelope(latest)) return;
  // Some ChatGPT restores expose the original result only through the documented
  // compatibility metadata. Treat all carriers as untrusted, validated input.
  const metadata = openAI()?.toolResponseMetadata;
  if (metadata && typeof metadata === "object") {
    const carriers = metadata as Record<string, unknown>;
    for (const candidate of [
      carriers.mcp_tool_result,
      carriers.call_tool_result,
    ]) {
      if (showEnvelope(candidate)) return;
    }
    if (
      showEnvelope({ structuredContent: openAI()?.toolOutput, _meta: metadata })
    )
      return;
  }
  const receipt = saved();
  if (receipt) showReceipt(receipt);
}
app.ontoolresult = (params) => {
  latest = params;
  if (connected && !showEnvelope(params)) unavailable();
};
window.addEventListener("openai:set_globals", () => {
  if (!connected) return;
  const receipt = saved(currentIdentity);
  if (receipt) showReceipt(receipt);
  else if (!rendered) bootstrap();
});
app
  .connect()
  .then(() => {
    connected = true;
    bootstrap();
  })
  .catch(() => {
    clearTimeout(startup);
    root.render(
      <p role="alert">Open this card inside ChatGPT to check its outcome.</p>,
    );
  });
