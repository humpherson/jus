import { Link } from "react-router-dom";
import release from "../../release.config.json";
import { Brand } from "./visuals";
export function PublicInfo({ page }: { page: "privacy" | "support" }) {
  return (
    <main className="auth-page" tabIndex={-1}>
      <section className="card auth-card">
        <Brand />
        <h1 className="text-2xl mt-6">
          {page === "privacy" ? "Your journal and ChatGPT" : "jus. support"}
        </h1>
        {!release.privacyApproved && (
          <p role="note" className="secondary">
            ChatGPT integration release information is being prepared. Public
            plugin submission is not yet enabled.
          </p>
        )}
        {page === "privacy" ? (
          <>
            <p>
              jus. stores your account and journal in Supabase. Journal entries
              remain until you remove them or request account deletion. We do
              not store private notes offline or send them to analytics.
            </p>
            <p>
              Connecting ChatGPT is optional. It permits retrieval of your moods
              and requested notes, and preparation of check-in changes. Each
              change requires your confirmation.
            </p>
            <p>
              Requested journal data is sent to ChatGPT. Its handling there
              depends on your ChatGPT account and settings. Deleting an entry or
              disconnecting jus. does not erase text already included in a
              conversation.
            </p>
            <p>
              You can revoke future access in Connected apps. Pending previews
              expire after 10 minutes. Confirmation replay metadata, without
              note text, is retained for up to 24 hours plus the hourly cleanup
              interval. No raw notes, prompts or access tokens are written to
              application logs.
            </p>
            <p>
              jus. is a reflection tool and does not provide clinical advice or
              monitor your wellbeing.
            </p>
            <p>
              <Link to="/connections">Manage connected apps</Link>
            </p>
          </>
        ) : (
          <>
            <p>
              For account access, journal data or plugin connection support,
              contact the publisher below. Never include your password, access
              token or private journal notes in a support request.
            </p>
            {release.supportEmail ? (
              <p>
                <a href={`mailto:${release.supportEmail}`}>
                  {release.supportEmail}
                </a>
              </p>
            ) : (
              <p>
                Support contact details will be supplied before public plugin
                submission.
              </p>
            )}
          </>
        )}
        {page === "support" && release.supportUrl && (
          <p>
            <a href={release.supportUrl}>Contact jus. support</a>
          </p>
        )}
        {release.publisherName && <p>Published by {release.publisherName}.</p>}
        <p className="mt-5">
          <Link to="/">Back to jus.</Link> ·{" "}
          <Link to={page === "privacy" ? "/support" : "/privacy"}>
            {page === "privacy" ? "Support" : "Privacy"}
          </Link>
        </p>
      </section>
    </main>
  );
}
