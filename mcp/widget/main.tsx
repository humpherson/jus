import { App } from "@modelcontextprotocol/ext-apps";
import { createRoot } from "react-dom/client";
import { z } from "zod";
import { ApprovalCard } from "./ApprovalCard";
import type { CommitResult } from "../core";

const app = new App({ name: "jus. confirmation", version: "1.0.0" }, {});
const root = createRoot(document.getElementById("root")!);
const previewSchema = z.object({
  action: z.enum(["create", "update", "delete"]),
  day: z.string(),
  timezone: z.string(),
  mood: z.enum(["green", "amber", "red"]),
  note: z.string(),
});
const resultSchema = z
  .object({ status: z.enum(["saved", "cancelled"]) })
  .passthrough();
root.render(<p role="status">Loading your preview…</p>);
app.ontoolresult = (params) => {
  const envelope = z
    .object({ result: previewSchema })
    .safeParse(params.structuredContent);
  const parsed = envelope.success
    ? { success: true as const, data: envelope.data.result }
    : { success: false as const };
  const ticket = params._meta?.approval_ticket;
  if (!parsed.success || typeof ticket !== "string") {
    root.render(
      <p role="alert">
        This preview is unavailable. Request a fresh preview in the
        conversation.
      </p>,
    );
    return;
  }
  const call = async (name: string): Promise<CommitResult> => {
    const result = await app.callServerTool({ name, arguments: { ticket } });
    if (result.isError) throw new Error("Change not confirmed");
    return z.object({ result: resultSchema }).parse(result.structuredContent)
      .result as CommitResult;
  };
  // No widget state, storage, telemetry or follow-up prompt receives the ticket.
  root.render(
    <ApprovalCard
      key={ticket}
      preview={parsed.data}
      commit={() => call("confirm_change")}
      cancel={() => call("cancel_change")}
    />,
  );
};
app
  .connect()
  .catch(() =>
    root.render(
      <p role="alert">Open this card inside ChatGPT to confirm a change.</p>,
    ),
  );
