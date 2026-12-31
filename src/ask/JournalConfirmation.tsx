import type { BatchIntent, Intent } from "./api";
import { Dialog } from "../components/Dialog";
import { formatAskDate } from "../../ask/date-format";
import { moods } from "../domain/journal";

export function JournalConfirmation({
  intent,
  error = "",
  busy,
  close,
  confirm,
}: {
  intent: Intent | BatchIntent;
  error?: string;
  busy: boolean;
  close: () => void;
  confirm: () => void;
}) {
  const batch = "changes" in intent;
  const changes = batch ? intent.changes : [intent];
  const dayCount = `${changes.length} ${changes.length === 1 ? "day" : "days"}`;
  return (
    <Dialog
      title={batch ? "Confirm journal changes" : "Confirm journal change"}
      close={close}
      busy={busy}
      className={`ask-journal-confirm${batch ? " ask-batch-confirm" : ""}`}
    >
      <h2>
        {batch
          ? `Review ${dayCount}`
          : intent.operation === "delete"
            ? "Confirm removal"
            : "Confirm check-in"}
      </h2>
      {batch && (
        <p>
          Review every check-in below. Existing entries show what will change.
        </p>
      )}
      <div className={batch ? "ask-batch-entries" : undefined}>
        {changes.map((change) => (
          <section
            key={change.day}
            className={batch ? "ask-batch-entry" : undefined}
            aria-label={formatAskDate(change.day)}
          >
            <p className={batch ? "ask-batch-date" : "ask-confirm-date"}>
              {formatAskDate(change.day)}
            </p>
            {batch && (
              <span className="ask-batch-operation">
                {change.operation === "create"
                  ? "New check-in"
                  : "Update existing check-in"}
              </span>
            )}
            {change.previous && (
              <div className="ask-confirm-entry">
                <h3>Currently recorded</h3>
                <p>{moods[change.previous.mood].meaning}</p>
                <p className="ask-confirm-note">
                  {change.previous.note || "No note"}
                </p>
              </div>
            )}
            {change.operation !== "delete" && (
              <div className="ask-confirm-entry">
                <h3>
                  {change.previous ? "After this change" : "Your check-in"}
                </h3>
                <p>{change.mood && moods[change.mood].meaning}</p>
                <p className="ask-confirm-note">{change.note || "No note"}</p>
              </div>
            )}
          </section>
        ))}
      </div>
      <p className="secondary ask-confirm-description">
        {batch
          ? "All listed days will be saved together. If an entry has changed, nothing will be saved; reload and review again."
          : "Only this change will be saved to your journal."}
      </p>
      {error && (
        <p role="alert" className="ask-confirm-error">
          {error}
        </p>
      )}
      <div className="ask-confirm-actions">
        <button className="ask-confirm-cancel" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button className="primary-button" disabled={busy} onClick={confirm}>
          {busy
            ? "Saving…"
            : batch
              ? `Save ${dayCount}`
              : intent.operation === "delete"
                ? "Confirm removal"
                : "Save check-in"}
        </button>
      </div>
    </Dialog>
  );
}
