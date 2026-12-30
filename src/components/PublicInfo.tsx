import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, Mail, ExternalLink } from "lucide-react";
import release from "../../release.config.json";
import { Brand } from "./visuals";
export function PublicInfo({
  page,
  client,
}: {
  page: "privacy" | "terms" | "support";
  client?: SupabaseClient | null;
}) {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (!client) return;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, session) => {
      setSignedIn(!!session);
    });
    return () => subscription.unsubscribe();
  }, [client]);
  return (
    <main className="auth-page info-page" tabIndex={-1}>
      <div className="info-navigation">
        <Link className="info-back" to={signedIn ? "/settings" : "/"}>
          <ArrowLeft size={20} aria-hidden="true" />
          {signedIn ? "Back to Settings" : "Back to jus."}
        </Link>
      </div>
      <section className="card auth-card info-card">
        <Brand homeLink={signedIn} />
        <h1>
          {page === "privacy"
            ? "Privacy"
            : page === "terms"
              ? "Terms"
              : "Support"}
        </h1>
        <div className="info-copy">
          {page === "privacy" ? (
            <>
              <p>
                jus. uses your email, journal timezone, moods and optional notes
                to provide your account and journal. Supabase stores this
                information; GitHub Pages hosts the website. Your browser stores
                sign-in session information.
              </p>
              <p>
                Entries remain until you delete them or your account. Provider
                backups and logs have separate retention. You can download your
                journal in Settings and edit or remove entries in My days.
              </p>
              <p>
                Connecting ChatGPT is optional. With your approval, requested
                journal data is shared with ChatGPT under its terms and your
                account settings. Each journal change requires confirmation.
                Disconnecting does not erase information already shared with
                ChatGPT.
              </p>
              <p>
                Ask jus. is a separate, optional website feature. After explicit
                permission, your questions and requested dates, moods and notes
                are sent to OpenAI to generate responses and interfaces. API
                data is not used for training by default; abuse-monitoring
                content may be retained for up to 30 days, subject to provider
                exceptions.
              </p>
              <p>
                Ask jus. conversations and named views are stored privately in
                your account. They can retain past notes after you edit or
                remove a journal entry. Settings lets you withdraw permission or
                delete this history. Account deletion removes your stored Ask
                jus. data; provider retention follows its separate policies.
              </p>
              <p>
                For privacy questions or requests to access, correct or delete
                your data, contact <SupportContact />. You can also raise a
                concern with the{" "}
                <a href="https://ico.org.uk/make-a-complaint/">ICO</a>.
              </p>
            </>
          ) : page === "terms" ? (
            <>
              <p>
                jus. is a personal mood journal, not a medical or emergency
                service.
              </p>
              <p>
                Keep your account details private. Use the service lawfully and
                only access data you are authorised to use.
              </p>
              <p>
                The app may change or be unavailable. Download a copy of
                anything you want to keep.
              </p>
              <p>
                Questions? Contact <SupportContact />.
              </p>
            </>
          ) : (
            <>
              <p>For help with your account or journal, get in touch.</p>
              {release.supportEmail ? (
                <a
                  className="info-contact"
                  href={`mailto:${release.supportEmail}`}
                >
                  <Mail size={20} aria-hidden="true" />
                  {release.supportEmail}
                </a>
              ) : release.supportUrl ? (
                <a className="info-contact" href={release.supportUrl}>
                  <ExternalLink size={20} aria-hidden="true" />
                  Contact support
                </a>
              ) : (
                <p>Contact the person who invited you.</p>
              )}
              <p className="secondary">
                Please don’t send passwords, tokens or private journal notes.
              </p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

function SupportContact() {
  return release.supportEmail ? (
    <a href={`mailto:${release.supportEmail}`}>{release.supportEmail}</a>
  ) : (
    <Link to="/support">Support</Link>
  );
}
