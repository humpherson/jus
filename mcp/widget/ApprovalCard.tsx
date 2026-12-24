import { useRef, useState } from "react";
import type { CommitResult } from "../core";
import brand from "../../brand.config.json";
export type Preview = {
  action: "create" | "update" | "delete";
  day: string;
  timezone: string;
  mood: string;
  note: string;
};
export function ApprovalCard({
  preview,
  commit,
  cancel,
}: {
  preview: Preview;
  commit: () => Promise<CommitResult>;
  cancel: () => Promise<CommitResult>;
}) {
  const [status, setStatus] = useState<
    "ready" | "busy" | "saved" | "cancelled"
  >("ready");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  async function act(confirm: boolean) {
    if (inFlight.current || status === "saved" || status === "cancelled")
      return;
    inFlight.current = true;
    setStatus("busy");
    setError("");
    try {
      const result = await (confirm ? commit() : cancel());
      setStatus(result.status);
    } catch {
      setError(
        "The request could not be confirmed. Retry the same button, or request a fresh preview if it has expired.",
      );
      setStatus("ready");
    } finally {
      inFlight.current = false;
    }
  }
  return (
    <section aria-label="Review journal change">
      <p className="eyebrow">
        {brand.name} · {brand.tagline}
      </p>
      <h1>
        {preview.action === "delete"
          ? "Remove this check-in?"
          : "Save this check-in?"}
      </h1>
      <dl>
        <dt>Date</dt>
        <dd>{preview.day}</dd>
        <dt>Journal timezone</dt>
        <dd>{preview.timezone}</dd>
        <dt>Mood</dt>
        <dd>{preview.mood}</dd>
        <dt>Note</dt>
        <dd className="note">{preview.note || "No note"}</dd>
      </dl>
      <p>
        {preview.action === "delete"
          ? "This removes the mood and note for this day."
          : "Only the values shown here will be saved."}
      </p>
      <p role="status">
        {status === "saved"
          ? "Your change is saved."
          : status === "cancelled"
            ? "Cancelled. No journal change was made by this preview."
            : status === "busy"
              ? "Confirming…"
              : "Nothing has been changed. This preview expires after 10 minutes."}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button disabled={status !== "ready"} onClick={() => void act(true)}>
          Confirm {preview.action === "delete" ? "deletion" : "save"}
        </button>
        <button
          className="secondary"
          disabled={status !== "ready"}
          onClick={() => void act(false)}
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
