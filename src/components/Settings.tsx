import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { AppLayout } from "./AppLayout";
import { AskSettings } from "../ask/AskSettings";
import release from "../../release.config.json";
import {
  ArrowLeft,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  UserRound,
  KeyRound,
  Plug,
  Download,
  Info,
  ShieldCheck,
  FileText,
  LifeBuoy,
  LogOut,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { routePath } from "../paths";
import {
  changePassword,
  deleteAccount,
  type AccountCompletion,
} from "../data/account";
import {
  downloadJournal,
  exportEntries,
  serializeJournal,
  type ExportFormat,
} from "../data/export";

export function Settings({
  client,
  user,
  timezone,
  timezoneError = false,
  finishSession,
}: {
  client: SupabaseClient;
  user: User;
  timezone?: string;
  timezoneError?: boolean;
  finishSession: (reason: AccountCompletion) => Promise<boolean>;
}) {
  const path = routePath(useLocation().pathname);
  const passwordPage = path === "/settings/password";
  const deletePage = path === "/settings/delete-account";
  const subpage = passwordPage || deletePage;
  return (
    <AppLayout mainId="settings-main" pageClassName="settings-page">
      <header className="page-header settings-header">
        <div>
          <div className="eyebrow">YOUR ACCOUNT</div>
          <h1>
            {passwordPage
              ? "Change password"
              : deletePage
                ? "Delete account"
                : "Settings"}
          </h1>
          {!subpage && <p>Manage your account, journal and connected apps.</p>}
        </div>
        <Link
          className="settings-button settings-button-secondary settings-back"
          to={subpage ? "/settings" : "/"}
        >
          <ArrowLeft size={18} aria-hidden="true" />
          {subpage ? "Back to Settings" : "Back to My days"}
        </Link>
      </header>
      {subpage ? (
        <section
          className="card settings-form-card"
          aria-label={passwordPage ? "Change password" : "Delete account"}
        >
          {passwordPage ? (
            <PasswordSettings
              key={user.id}
              user={user}
              finishSession={finishSession}
            />
          ) : (
            <DeleteSettings
              key={user.id}
              client={client}
              finishSession={finishSession}
            />
          )}
        </section>
      ) : (
        <div className="settings-grid">
          <section
            className="card settings-panel settings-account"
            aria-labelledby="account-heading"
          >
            <CardHeading id="account-heading" icon={UserRound}>
              Account
            </CardHeading>
            <dl className="settings-details">
              <div>
                <dt>Email</dt>
                <dd>{user.email ?? "Unavailable"}</dd>
              </div>
              <div>
                <dt>Journal timezone</dt>
                <dd>
                  {timezone ??
                    (timezoneError
                      ? "Unavailable. Reload to try again."
                      : "Loading…")}
                </dd>
                <dd className="secondary">
                  Your journal stays in this timezone while travelling.
                </dd>
              </div>
            </dl>
            <SettingsRow
              to="/settings/password"
              icon={KeyRound}
              label="Change password"
            />
          </section>
          <section
            className="card settings-panel"
            aria-labelledby="connections-heading"
          >
            <CardHeading id="connections-heading" icon={Plug}>
              Connections
            </CardHeading>
            <p className="secondary settings-description">
              Manage which apps can access your journal.
            </p>
            <ConnectionActions key={user.id} client={client} userId={user.id} />
          </section>
          <section
            className="card settings-panel"
            aria-labelledby="download-heading"
          >
            <CardHeading id="download-heading" icon={Download}>
              Download journal
            </CardHeading>
            <JournalDownload
              client={client}
              userId={user.id}
              timezone={timezone}
            />
          </section>
          <section
            className="card settings-panel"
            aria-labelledby="info-heading"
          >
            <CardHeading id="info-heading" icon={Info}>
              Information
            </CardHeading>
            <div className="settings-rows">
              <SettingsRow to="/privacy" icon={ShieldCheck} label="Privacy" />
              <SettingsRow to="/terms" icon={FileText} label="Terms" />
              <SettingsRow to="/support" icon={LifeBuoy} label="Support" />
            </div>
          </section>
          <section
            className="card settings-panel"
            aria-labelledby="actions-heading"
          >
            <CardHeading id="actions-heading" icon={LogOut}>
              Account actions
            </CardHeading>
            <Link
              className="settings-button settings-button-secondary settings-action"
              to="/sign-out"
            >
              <LogOut size={20} aria-hidden="true" />
              Sign out
            </Link>
            <div className="settings-delete">
              <p className="secondary">
                Permanently remove your account and journal.
              </p>
              <Link
                className="settings-button settings-button-danger settings-action"
                to="/settings/delete-account"
              >
                <Trash2 size={20} aria-hidden="true" />
                Delete account
              </Link>
            </div>
          </section>
          {import.meta.env.VITE_ASK_ENABLED === "true" && (
            <section
              className="card settings-panel settings-ask"
              aria-labelledby="ask-settings-heading"
            >
              <CardHeading id="ask-settings-heading" icon={ShieldCheck}>
                Ask jus.
              </CardHeading>
              <AskSettings client={client} />
            </section>
          )}
        </div>
      )}
    </AppLayout>
  );
}

function ConnectionActions({
  client,
  userId,
}: {
  client: SupabaseClient;
  userId: string;
}) {
  const [status, setStatus] = useState<
    "loading" | "connected" | "disconnected" | "error"
  >("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    let request = 0;
    async function refresh() {
      const current = ++request;
      setStatus("loading");
      try {
        const { data, error } = await client
          .from("mcp_connections")
          .select("client_id")
          .eq("user_id", userId)
          .eq("active", true)
          .limit(1);
        if (!active || current !== request) return;
        setStatus(
          error || !data ? "error" : data.length ? "connected" : "disconnected",
        );
      } catch {
        if (active && current === request) setStatus("error");
      }
    }
    function visible() {
      if (document.visibilityState === "visible") void refresh();
    }
    void refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [client, userId, retry]);
  if (status === "loading")
    return (
      <p role="status" className="secondary">
        Checking connection…
      </p>
    );
  if (status === "error")
    return (
      <div className="settings-rows">
        <p role="alert" className="secondary">
          Unable to check your ChatGPT connection.
        </p>
        <button
          className="settings-button settings-button-secondary settings-action"
          onClick={() => setRetry((x) => x + 1)}
        >
          Retry
        </button>
      </div>
    );
  if (status === "connected")
    return <SettingsRow to="/connections" icon={Plug} label="Connections" />;
  return (
    <div className="settings-rows">
      {release.chatgptPluginUrl && (
        <a
          className="settings-button settings-button-primary settings-action"
          href={release.chatgptPluginUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby="chatgpt-connect-help"
        >
          <ExternalLink size={20} aria-hidden="true" />
          Connect to ChatGPT
        </a>
      )}
      <p id="chatgpt-connect-help" className="secondary">
        Opens ChatGPT in a new tab. Private preview access is required. Review
        and approve journal access in ChatGPT.
      </p>
    </div>
  );
}

function CardHeading({
  id,
  icon: Icon,
  children,
}: {
  id: string;
  icon: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <div className="settings-card-heading">
      <span className="settings-card-icon">
        <Icon size={22} aria-hidden="true" />
      </span>
      <h2 id={id}>{children}</h2>
    </div>
  );
}
function SettingsRow({
  to,
  icon: Icon,
  label,
}: {
  to: string;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <Link className="settings-row" to={to}>
      <Icon size={20} aria-hidden="true" />
      <span>{label}</span>
      <ChevronRight
        className="settings-row-arrow"
        size={20}
        aria-hidden="true"
      />
    </Link>
  );
}

function JournalDownload({
  client,
  userId,
  timezone,
}: {
  client: SupabaseClient;
  userId: string;
  timezone?: string;
}) {
  const [format, setFormat] = useState<ExportFormat>("json");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client, userId]);
  async function download() {
    if (request.current || !timezone) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const entries = await exportEntries(client, userId, controller.signal);
      controller.signal.throwIfAborted();
      downloadJournal(serializeJournal(entries, timezone, format), format);
      setMessage("Your journal download is ready.");
    } catch {
      if (!controller.signal.aborted)
        setMessage("Download failed. No file was created. Please try again.");
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        request.current = null;
      }
    }
  }
  return (
    <div className="journal-download">
      <p className="secondary">
        Includes all recorded days and notes. Keep your download private.
      </p>
      <label htmlFor="export-format">File format</label>
      <div className="settings-select">
        <select
          id="export-format"
          className="auth-input"
          value={format}
          disabled={busy}
          onChange={(e) => setFormat(e.target.value as ExportFormat)}
        >
          <option value="json">JSON</option>
          <option value="csv">CSV</option>
        </select>
        <ChevronDown
          className="settings-select-chevron"
          size={20}
          aria-hidden="true"
        />
      </div>
      <button
        className="settings-button settings-button-primary settings-action"
        disabled={busy || !timezone}
        onClick={() => void download()}
      >
        <Download size={20} aria-hidden="true" />
        {busy ? "Preparing download…" : "Download journal"}
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

function PasswordSettings({
  user,
  finishSession,
}: {
  user: User;
  finishSession: (reason: AccountCompletion) => Promise<boolean>;
}) {
  const [current, setCurrent] = useState(""),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const pending = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending.current || !user.email) return;
    if (password !== confirmation) {
      setError("The new passwords do not match.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await changePassword(
        { id: user.id, email: user.email },
        current,
        password,
      );
      if (alive.current) {
        setCurrent("");
        setPassword("");
        setConfirmation("");
        setSaved(true);
      }
      if (!result.sessionsRevoked) {
        if (alive.current)
          setError(
            "Your password changed, but signing out all sessions could not be confirmed. Sign out below; sessions on other devices may still need attention.",
          );
        return;
      }
      await finishSession("password-changed");
    } catch {
      if (alive.current) {
        setCurrent("");
        setError(
          "Unable to change your password. Check your current password and the new password requirements, or request a recovery email. If extra verification is required, complete account recovery. Please wait before retrying if rate limited.",
        );
      }
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <>
      <p className="secondary">
        Confirm your current password. After saving, sign in again with your new
        password. Existing access tokens can remain valid until they expire.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {saved ? (
        <>
          <p role="status">Your password has changed.</p>
          <Link
            className="settings-button settings-button-secondary"
            to="/sign-out"
          >
            Sign out and continue
          </Link>
        </>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="settings-form">
          <label>
            Current password
            <input
              className="auth-input"
              type="password"
              autoComplete="current-password"
              required
              maxLength={4096}
              value={current}
              disabled={busy}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </label>
          <label>
            New password
            <input
              className="auth-input"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label>
            Confirm new password
            <input
              className="auth-input"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              value={confirmation}
              disabled={busy}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          <button
            className="settings-button settings-button-primary settings-action"
            disabled={busy || !user.email}
          >
            {busy ? "Saving…" : "Save new password"}
          </button>
          <Link to="/forgot-password">Forgotten password?</Link>
        </form>
      )}
    </>
  );
}

function DeleteSettings({
  client,
  finishSession,
}: {
  client: SupabaseClient;
  finishSession: (reason: AccountCompletion) => Promise<boolean>;
}) {
  const enabled = import.meta.env.VITE_ACCOUNT_DELETION_ENABLED === "true";
  const [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false),
    [deleted, setDeleted] = useState(false),
    [error, setError] = useState("");
  const pending = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!enabled || pending.current || confirmation !== "DELETE") return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await deleteAccount(client, password, confirmation);
      if (alive.current) {
        setPassword("");
        setConfirmation("");
        setDeleted(true);
      }
      await finishSession("account-deleted");
    } catch {
      if (alive.current) {
        setPassword("");
        setError(
          "Deletion could not be confirmed. Check your password and connection. If the request was interrupted, check whether you can still sign in before retrying, or contact support.",
        );
      }
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <>
      <p>
        This permanently removes your jus. account, moods, notes, journal
        settings, Ask jus. conversations and views, and connected-app access.
        You cannot undo it.
      </p>
      <p className="secondary">
        Previously shared ChatGPT conversations and downloaded files are not
        erased. Provider backups and operational logs follow their separate
        retention schedules.
      </p>
      <Link className="settings-row" to="/settings">
        <Download size={20} aria-hidden="true" />
        <span>Download your journal first</span>
        <ChevronRight
          size={20}
          aria-hidden="true"
          className="settings-row-arrow"
        />
      </Link>
      {!enabled && (
        <p role="status">
          Self-service deletion is not available in this environment yet.
          Contact <Link to="/support">Support</Link> to request deletion.
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {deleted ? (
        <p role="status">
          Your account has been deleted.{" "}
          <Link to="/sign-out">Clear this session</Link>
        </p>
      ) : (
        enabled && (
          <form className="settings-form" onSubmit={(e) => void submit(e)}>
            <label>
              Current password
              <input
                className="auth-input"
                autoComplete="current-password"
                type="password"
                required
                maxLength={4096}
                disabled={busy}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label>
              Type DELETE to confirm
              <input
                className="auth-input"
                autoComplete="off"
                spellCheck={false}
                required
                disabled={busy}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
            <button
              className="settings-button settings-button-danger-filled settings-action"
              disabled={busy || !password || confirmation !== "DELETE"}
            >
              {busy ? "Deleting…" : "Permanently delete my account"}
            </button>
          </form>
        )
      )}
      {!busy && (
        <Link
          className="settings-button settings-button-secondary"
          to="/settings"
        >
          {deleted ? "Settings" : "Cancel and return to Settings"}
        </Link>
      )}
    </>
  );
}
