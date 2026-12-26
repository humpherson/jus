import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, Unplug, RotateCw } from "lucide-react";
import { Brand } from "./visuals";

type Connection = { client_id: string; active: boolean; connected_at: string };
export function Connections({ client }: { client: SupabaseClient }) {
  const [connections, setConnections] = useState<Connection[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    client
      .from("mcp_connections")
      .select("client_id,active,connected_at")
      .eq("active", true)
      .then(({ data, error }) => {
        if (!active) return;
        if (error)
          setError(
            "Connections are unavailable in this environment. Try again later.",
          );
        else {
          setConnections(data ?? []);
          setError("");
        }
      });
    return () => {
      active = false;
    };
  }, [client, retry]);
  async function disconnect(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await client.rpc("mcp_disconnect", { p_client_id: id });
      if (result.error) throw new Error();
      setConnections((previous) => previous?.filter((c) => c.client_id !== id));
      // Database access is already revoked even if Auth is temporarily offline.
      const revoked = await client.auth.oauth.revokeGrant({ clientId: id });
      if (revoked.error)
        setError(
          "Journal access is disconnected. OAuth grant removal could not finish; disconnect the plugin in ChatGPT too.",
        );
    } catch {
      setError("Disconnection could not be confirmed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page info-page" tabIndex={-1}>
      <div className="info-navigation">
        <Link className="info-back" to="/settings">
          <ArrowLeft size={20} aria-hidden="true" />
          Back to Settings
        </Link>
      </div>
      <section className="card auth-card info-card">
        <Brand homeLink />
        <h1>Connections</h1>
        <div className="info-copy">
          <p className="secondary">
            Manage access to your jus. journal. Disconnecting stops future
            access and invalidates pending previews. It does not remove entries
            already shared in a ChatGPT conversation.
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {!connections && !error && <p role="status">Loading connections…</p>}
          {connections?.length === 0 && <p>No apps are connected.</p>}
          {connections?.map((c) => (
            <section
              key={c.client_id}
              className="connection-item"
              aria-label="jus. for ChatGPT"
            >
              <h2>jus. for ChatGPT</h2>
              <p className="secondary">
                Connected {new Date(c.connected_at).toLocaleDateString("en-GB")}
              </p>
              <button
                className="info-button info-button-danger"
                disabled={busy}
                onClick={() => void disconnect(c.client_id)}
              >
                <Unplug size={20} aria-hidden="true" />
                Disconnect ChatGPT
              </button>
            </section>
          ))}
          {error && (
            <button
              className="info-button"
              disabled={busy}
              onClick={() => setRetry((x) => x + 1)}
            >
              <RotateCw size={20} aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
