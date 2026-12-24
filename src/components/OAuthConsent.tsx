import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authorizationId, validOAuthRedirect } from "../integrations";
import { deviceTimezone } from "../domain/journal";
import { Brand } from "./visuals";

type Consent = {
  id: string;
  clientId: string;
  name: string;
  redirect: string;
  preapprovedRedirect?: string;
};
export function OAuthConsent({ client }: { client: SupabaseClient }) {
  const id = authorizationId(useLocation().search);
  const [consent, setConsent] = useState<Consent>();
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setConsent(undefined);
    setDenied(false);
    setError("");
    setChecked(false);
    async function load() {
      try {
        if (!id) throw new Error();
        const request = await client.auth.oauth.getAuthorizationDetails(id);
        if (request.error || !request.data) throw new Error();
        const data = request.data;
        if ("redirect_url" in data) {
          // Auth may already have approved an earlier OAuth grant. Require fresh
          // journal consent, so a separately revoked journal grant can reconnect.
          const clients = await client
            .from("mcp_clients")
            .select("client_id,name,redirect_uris")
            .eq("enabled", true);
          const matches = clients.data?.filter((c) =>
            c.redirect_uris.some((r: string) =>
              validOAuthRedirect(data.redirect_url, r),
            ),
          );
          if (clients.error || matches?.length !== 1) throw new Error();
          const candidate = matches[0];
          const timezone = await client.rpc("get_or_create_journal_timezone", {
            requested_timezone: deviceTimezone(),
          });
          if (timezone.error) throw new Error();
          if (active)
            setConsent({
              id,
              clientId: candidate.client_id,
              name: candidate.name,
              redirect: candidate.redirect_uris.find((r: string) =>
                validOAuthRedirect(data.redirect_url, r),
              ),
              preapprovedRedirect: data.redirect_url,
            });
          return;
        }
        const registry = await client
          .from("mcp_clients")
          .select("client_id,name,redirect_uris")
          .eq("client_id", data.client.id)
          .eq("enabled", true)
          .maybeSingle();
        if (
          registry.error ||
          !registry.data ||
          !registry.data.redirect_uris.includes(data.redirect_uri)
        )
          throw new Error();
        const timezone = await client.rpc("get_or_create_journal_timezone", {
          requested_timezone: deviceTimezone(),
        });
        if (timezone.error || typeof timezone.data !== "string")
          throw new Error();
        if (active)
          setConsent({
            id,
            clientId: registry.data.client_id,
            name: registry.data.name,
            redirect: data.redirect_uri,
          });
      } catch {
        if (active)
          setError(
            "This connection request is unavailable or expired. Start a fresh connection from ChatGPT.",
          );
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [client, id]);
  async function decide(approve: boolean) {
    if (!consent || busy || (approve && !checked)) return;
    setBusy(true);
    setError("");
    try {
      if (approve) {
        const grant = await client.rpc("mcp_connect", {
          p_client_id: consent.clientId,
        });
        if (grant.error) throw new Error();
      }
      if (consent.preapprovedRedirect) {
        if (approve) window.location.assign(consent.preapprovedRedirect);
        else {
          setConsent(undefined);
          setDenied(true);
        }
        return;
      }
      const result = await (approve
        ? client.auth.oauth.approveAuthorization(consent.id, {
            skipBrowserRedirect: true,
          })
        : client.auth.oauth.denyAuthorization(consent.id, {
            skipBrowserRedirect: true,
          }));
      if (
        result.error ||
        !result.data ||
        !validOAuthRedirect(result.data.redirect_url, consent.redirect)
      )
        throw new Error();
      window.location.assign(result.data.redirect_url);
    } catch {
      setError(
        "The connection could not be completed. Try again or start a fresh connection from ChatGPT.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page" tabIndex={-1}>
      <section className="card auth-card">
        <Brand />
        <h1 className="text-2xl mt-6">Connect jus. to ChatGPT</h1>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!consent && !denied && !error && (
          <p role="status">Checking your connection request…</p>
        )}
        {denied && (
          <p role="status">Connection declined. You can close this window.</p>
        )}
        {consent && (
          <>
            <p>
              <strong>{consent.name}</strong> is requesting access to your
              journal.
            </p>
            <ul className="integration-permissions">
              <li>Read your moods and the notes needed for your requests.</li>
              <li>
                Calculate this week, this month and last 30 days statistics.
              </li>
              <li>
                Prepare check-in creations, edits and deletions. Each requires
                your confirmation in the card.
              </li>
            </ul>
            <p className="secondary">
              Data returned to ChatGPT becomes part of that conversation and is
              subject to your ChatGPT settings. Deleting an entry here or
              disconnecting does not erase text already shared there.
            </p>
            <label className="integration-consent">
              <input
                type="checkbox"
                checked={checked}
                disabled={busy}
                onChange={(e) => setChecked(e.target.checked)}
              />{" "}
              I agree to share the requested journal data with ChatGPT and
              understand how to disconnect.
            </label>
            <button
              className="primary-button full"
              disabled={!checked || busy}
              onClick={() => void decide(true)}
            >
              Allow connection
            </button>
            <button
              className="outline-button"
              disabled={busy}
              onClick={() => void decide(false)}
            >
              Deny connection
            </button>
          </>
        )}
        <p className="mt-5">
          <Link to="/connections">Manage connections</Link> ·{" "}
          <Link to="/privacy">Privacy</Link> ·{" "}
          <Link to="/support">Support</Link>
        </p>
      </section>
    </main>
  );
}
