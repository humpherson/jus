import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeStatus, CommitResult } from "../core";
import brand from "../../brand.config.json";
import {
  CardActionError,
  displayDay,
  moodLabels,
  makeReceipt,
  type ApprovalIdentity,
  type Preview,
  type Receipt,
} from "./state";
export type { Preview } from "./state";
type Phase =
  | "checking"
  | "ready"
  | "submitting"
  | "saved"
  | "cancelled"
  | "expired"
  | "unavailable";
export function ApprovalCard({
  identity,
  preview,
  initialReceipt,
  commit,
  cancel,
  getStatus,
  persist,
}: {
  identity: ApprovalIdentity;
  preview?: Preview;
  initialReceipt?: Receipt;
  commit: () => Promise<CommitResult>;
  cancel: () => Promise<CommitResult>;
  getStatus: () => Promise<ChangeStatus>;
  persist: (receipt: Receipt) => Promise<void>;
}) {
  const [phase, setPhase] = useState<Phase>(
    initialReceipt?.status ?? "checking",
  );
  const [error, setError] = useState("");
  const mounted = useRef(false),
    inFlight = useRef(false),
    terminal = useRef(initialReceipt),
    blocked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const complete = useCallback(
    (status: Receipt["status"]) => {
      if (!mounted.current) return;
      const receipt = makeReceipt(identity, status, preview);
      terminal.current = receipt;
      setPhase(status);
      setError("");
      // A persistence failure must never turn a successful action into a retry.
      void persist(receipt).catch(() => {});
    },
    [identity, persist, preview],
  );
  const reconcile = useCallback(
    async (uncertain = false) => {
      const result = await getStatus();
      if (!mounted.current || terminal.current) return;
      if (result.status === "saved" || result.status === "cancelled")
        complete(result.status);
      else if (Date.now() >= identity.expiresAt) {
        setPhase("expired");
        setError("");
      } else if (blocked.current || !preview || result.can_confirm !== true) {
        setPhase("unavailable");
        setError("");
      } else {
        setPhase("ready");
        setError(
          uncertain
            ? "No completed action was recorded. You can retry the same action while this preview is valid."
            : "",
        );
      }
    },
    [getStatus, identity.expiresAt, preview, complete],
  );
  const check = useCallback(async () => {
    if (inFlight.current || terminal.current) return;
    inFlight.current = true;
    setPhase("checking");
    setError("");
    try {
      await reconcile();
    } catch {
      if (mounted.current && !terminal.current) {
        setPhase("unavailable");
        setError("");
      }
    } finally {
      inFlight.current = false;
    }
  }, [reconcile]);
  useEffect(() => {
    if (!initialReceipt) void check();
  }, [initialReceipt, check]);
  useEffect(() => {
    if (initialReceipt) return;
    const expired = () => {
      if (Date.now() >= identity.expiresAt && !terminal.current) void check();
    };
    const visible = () => {
      if (document.visibilityState === "visible") expired();
    };
    const timer = setTimeout(
      expired,
      Math.min(2147483647, Math.max(0, identity.expiresAt - Date.now())),
    );
    window.addEventListener("focus", expired);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", expired);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [identity.expiresAt, initialReceipt, check]);
  async function act(confirm: boolean) {
    if (inFlight.current || terminal.current || phase !== "ready") return;
    if (Date.now() >= identity.expiresAt) {
      void check();
      return;
    }
    inFlight.current = true;
    setPhase("submitting");
    setError("");
    try {
      const result = await (confirm ? commit() : cancel());
      complete(result.status);
    } catch (failure) {
      if (
        failure instanceof CardActionError &&
        ["preview_invalid", "conflict"].includes(failure.code)
      )
        blocked.current = true;
      try {
        await reconcile(true);
      } catch {
        if (mounted.current && !terminal.current) setPhase("unavailable");
      }
    } finally {
      inFlight.current = false;
    }
  }
  const completed = phase === "saved" || phase === "cancelled";
  const outcome =
    phase === "cancelled"
      ? "Cancelled"
      : identity.action === "delete"
        ? "Deleted"
        : identity.action === "update"
          ? "Updated"
          : "Saved";
  const locked = phase === "expired" || phase === "unavailable";
  return (
    <section
      aria-label={
        completed ? "Journal change receipt" : "Review journal change"
      }
    >
      <p className="eyebrow">
        {brand.name} {brand.tagline}
      </p>
      {completed ? (
        <div className={`receipt ${phase}`} role="status">
          <span className="receipt-icon" aria-hidden="true">
            {phase === "cancelled" ? "×" : "✓"}
          </span>
          <h1>{outcome}</h1>
          <p className="receipt-date">
            <time dateTime={identity.day}>{displayDay(identity.day)}</time>
          </p>
          {phase === "saved" && terminal.current?.summary && (
            <p className="receipt-summary note">
              <Mood mood={terminal.current.summary.mood} />
              {terminal.current.summary.note
                ? `, ${terminal.current.summary.note}`
                : ""}
            </p>
          )}
          <p>
            {phase === "cancelled"
              ? "No journal change was made by this preview."
              : identity.action === "delete"
                ? "Your check-in was deleted."
                : "Your check-in was saved."}
          </p>
        </div>
      ) : locked ? (
        <div className="locked" role="status">
          <h1>
            {phase === "expired" ? "Preview expired" : "Outcome unavailable"}
          </h1>
          <p>
            {phase === "expired"
              ? "This preview is no longer available and its outcome could not be recovered. Request a fresh preview in the conversation."
              : "The outcome could not be verified. Check its status again or request a fresh preview in the conversation."}
          </p>
          {phase === "unavailable" && (
            <button className="secondary" onClick={() => void check()}>
              Check status
            </button>
          )}
        </div>
      ) : (
        <>
          <h1>
            {preview?.action === "delete"
              ? "Remove this check-in?"
              : "How did you feel?"}
          </h1>
          {preview && (
            <>
              <dl>
                <dt>Date</dt>
                <dd>
                  <time dateTime={preview.day}>{displayDay(preview.day)}</time>
                </dd>
                <dt>The colour that feels right for this day</dt>
                <dd>
                  <Mood mood={preview.mood} />
                </dd>
                <dt>A little note</dt>
                <dd className="note">{preview.note || "No note"}</dd>
              </dl>
              <p>
                {preview.action === "delete"
                  ? "This removes the mood and note for this day."
                  : "Only the values shown here will be saved."}
              </p>
            </>
          )}
          <p role="status">
            {phase === "checking"
              ? "Checking this preview’s status…"
              : phase === "submitting"
                ? "Confirming…"
                : "Nothing has been changed by this preview. Confirmation is available for 10 minutes."}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button disabled={phase !== "ready"} onClick={() => void act(true)}>
              {preview?.action === "delete"
                ? "Confirm deletion"
                : "Save check-in"}
            </button>
            <button
              className="secondary"
              disabled={phase !== "ready"}
              onClick={() => void act(false)}
            >
              Cancel
            </button>
          </div>
        </>
      )}
      {phase === "saved" && identity.action !== "delete" && (
        <p className="card-footer">
          <a href={brand.siteUrl} target="_blank" rel="noopener noreferrer">
            Open in web app
          </a>
        </p>
      )}
    </section>
  );
}

function Mood({ mood }: { mood: Preview["mood"] }) {
  return (
    <span className="mood-label">
      <span className={`mood-dot ${mood}`} aria-hidden="true" />
      {moodLabels[mood]}
    </span>
  );
}
