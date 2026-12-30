import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { askApi, type AskState } from "./api";

export function AskSettings({ client }: { client: SupabaseClient }) {
  const api = useMemo(() => askApi(client), [client]);
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void api.call<AskState>({ action: "state" }).then(
      (s) => {
        if (active) setEnabled(!!s.consent?.enabled);
      },
      () => {
        if (active) setMessage("Ask jus. settings could not load.");
      },
    );
    return () => {
      active = false;
    };
  }, [api]);
  async function change(clear = false) {
    if (busy) return;
    if (
      clear &&
      !window.confirm(
        "Delete all Ask jus. conversations and saved views? This also withdraws journal-sharing permission.",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      await api.call(
        clear
          ? { action: "clearHistory" }
          : { action: "consent", enabled: false },
      );
      setEnabled(false);
      setMessage(
        clear
          ? "Ask jus. history deleted and sharing disabled."
          : "Sharing disabled. New AI requests and generated-view journal access are blocked.",
      );
    } catch {
      setMessage(
        "This change could not be confirmed. Check your connection and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="settings-rows">
      <p className="secondary">
        Journal sharing with OpenAI:{" "}
        {enabled === undefined ? "checking…" : enabled ? "enabled" : "disabled"}
        . Saved conversations and views remain private until you delete them.
        They may retain past notes after journal edits.
      </p>
      {enabled && (
        <button
          className="settings-button settings-button-secondary"
          disabled={busy}
          onClick={() => void change()}
        >
          Withdraw Ask jus. permission
        </button>
      )}
      <button
        className="settings-button settings-button-danger"
        disabled={busy || enabled === undefined}
        onClick={() => void change(true)}
      >
        Delete Ask jus. history and views
      </button>
      <p className="secondary">
        Your journal download includes moods and notes only, not Ask jus.
        conversations or views.
      </p>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
