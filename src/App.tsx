import { routePath } from "./paths";
import { brand } from "./brand";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { configuredClient, isDemo } from "./data/client";
import { demoRepository, supabaseRepository } from "./data/repository";
import { todayKey, deviceTimezone } from "./domain/journal";
import { AuthForm } from "./components/AuthForm";
import { Brand } from "./components/visuals";
import { JournalRoutes, RouteEffects, SignOutRoute } from "./routes";
import { authQuery, integrationReturn } from "./integrations";
import { OAuthConsent } from "./components/OAuthConsent";
import { Connections } from "./components/Connections";
import { PublicInfo } from "./components/PublicInfo";
import { Settings } from "./components/Settings";
import type { AccountCompletion } from "./data/account";
const client = configuredClient();
const AskPage = lazy(() => import("./ask/AskPage"));

export function App() {
  return (
    <>
      <RouteEffects />
      <Routes>
        <Route
          path="/privacy"
          element={<PublicInfo page="privacy" client={client} />}
        />
        <Route
          path="/support"
          element={<PublicInfo page="support" client={client} />}
        />
        <Route
          path="/terms"
          element={<PublicInfo page="terms" client={client} />}
        />
        <Route
          path="*"
          element={
            isDemo ? (
              <DemoApp />
            ) : client ? (
              <AccountApp client={client} />
            ) : (
              <Routes>
                <Route
                  path="/sign-in"
                  element={
                    <main className="auth-page" tabIndex={-1}>
                      <section className="card auth-card">
                        <Brand />
                        <h1 className="text-2xl mt-6">
                          Your journal needs a connection.
                        </h1>
                        <p className="secondary">
                          Account access is unavailable because this environment
                          has not been configured. No journal data has been
                          loaded.
                        </p>
                      </section>
                    </main>
                  }
                />
                <Route path="*" element={<Navigate to="/sign-in" replace />} />
              </Routes>
            )
          }
        />
      </Routes>
    </>
  );
}

function DemoApp() {
  const repository = useMemo(() => demoRepository(todayKey()), []);
  const [leftDemo, setLeftDemo] = useState(false);
  const pathname = routePath(useLocation().pathname);
  const exit = useCallback(async () => {
    setLeftDemo(true);
    return true;
  }, []);
  if (leftDemo)
    return (
      <Routes>
        <Route
          path="/sign-in"
          element={
            <main className="auth-page" tabIndex={-1}>
              <section className="card auth-card">
                <Brand />
                <h1 className="text-2xl mt-6">{brand.tagline}</h1>
                <p className="secondary">
                  You’ve left the demo. Reload to explore again.
                </p>
              </section>
            </main>
          }
        />
        <Route path="*" element={<Navigate to="/sign-in" replace />} />
      </Routes>
    );
  if (pathname === "/sign-out") return <SignOutRoute signOut={exit} />;
  return <JournalRoutes repository={repository} demo />;
}

export function AccountApp({ client }: { client: SupabaseClient }) {
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = routePath(location.pathname);
  const returnPath = integrationReturn(pathname, location.search);
  const returnRef = useRef(returnPath);
  useEffect(() => {
    returnRef.current = returnPath;
  }, [returnPath]);
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);
  const [auth, setAuth] = useState<{
    session: Session | null;
    recovery: boolean;
    generation: number;
  }>();
  const [settings, setSettings] = useState<{ key: string; timezone: string }>();
  const [settingsError, setSettingsError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [exiting, setExiting] = useState(false);
  const [accountNotice, setAccountNotice] = useState("");
  const signingOut = useRef(false);
  const previousUser = useRef<string | null>(null);
  const sessionReady = useRef(false);
  const logoutRequest = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, session) => {
      if (signingOut.current && event !== "SIGNED_IN" && event !== "SIGNED_OUT")
        return;
      const freshSignIn =
        sessionReady.current &&
        event === "SIGNED_IN" &&
        session &&
        previousUser.current !== session.user.id;
      if (event === "INITIAL_SESSION") sessionReady.current = true;
      if (event === "SIGNED_IN") {
        signingOut.current = false;
        setAccountNotice("");
      }
      previousUser.current = session?.user.id ?? null;
      setAuth((previous) => ({
        session,
        recovery:
          !!session &&
          (event === "PASSWORD_RECOVERY" ||
            (event !== "SIGNED_OUT" && previous?.recovery === true)),
        generation:
          (previous?.generation ?? 0) +
          (event === "SIGNED_OUT" ||
          previous?.session?.user.id !== session?.user.id
            ? 1
            : 0),
      }));
      // INITIAL_SESSION restores deep links. Repeated SIGNED_IN/refresh events
      // for the same user must not drag a reader away from Trends or Notes.
      if (event === "PASSWORD_RECOVERY" && session)
        navigateRef.current("/reset-password", { replace: true });
      else if (freshSignIn)
        navigateRef.current(returnRef.current ?? "/", { replace: true });
    });
    return () => subscription.unsubscribe();
  }, [client]);
  const userId = auth?.session?.user.id;
  const identity = `${userId}:${auth?.generation}`;
  // A valid recovery session may resume on this route after a browser reload.
  const recovery =
    auth?.recovery || (!!userId && pathname === "/reset-password");
  const signOutPage = pathname === "/sign-out";
  useEffect(() => {
    if (!userId || recovery || signOutPage) return;
    let active = true;
    client
      .rpc("get_or_create_journal_timezone", {
        requested_timezone: deviceTimezone(),
      })
      .then(({ data, error }) => {
        if (!active) return;
        if (error || typeof data !== "string") setSettingsError(true);
        else {
          setSettings({ key: identity, timezone: data });
          setSettingsError(false);
        }
      });
    return () => {
      active = false;
    };
  }, [client, userId, identity, recovery, signOutPage, retry]);
  const timezone = settings?.key === identity ? settings.timezone : undefined;
  const repository = useMemo(
    () =>
      userId && timezone ? supabaseRepository(client, userId, timezone) : null,
    [client, userId, timezone],
  );
  const signOut = useCallback((): Promise<boolean> => {
    if (logoutRequest.current) return logoutRequest.current;
    signingOut.current = true;
    previousUser.current = null;
    setExiting(true);
    // Clear all private UI before waiting for the SDK/network.
    setAuth((previous) => ({
      session: null,
      recovery: false,
      generation: (previous?.generation ?? 0) + 1,
    }));
    const request = Promise.resolve()
      .then(async () => {
        try {
          const result = await client.auth.signOut({ scope: "local" });
          return !result.error;
        } catch {
          return false;
        }
      })
      .finally(() => {
        logoutRequest.current = null;
        setExiting(false);
      });
    logoutRequest.current = request;
    return request;
  }, [client]);
  const finishAccountSession = useCallback(
    async (reason: AccountCompletion) => {
      // A late account-operation result must never sign out a different account.
      if (!userId || previousUser.current !== userId) return false;
      setAccountNotice(
        reason === "account-deleted"
          ? "Your account and active journal data have been deleted."
          : "Your password has changed. Sign in with your new password.",
      );
      const success = await signOut();
      if (success && previousUser.current === null)
        navigateRef.current("/sign-in", { replace: true });
      return success;
    },
    [userId, signOut],
  );
  if (!auth)
    return (
      <main className="auth-page" tabIndex={-1}>
        <p role="status">Loading your session…</p>
      </main>
    );
  if (signOutPage) return <SignOutRoute signOut={signOut} />;
  if (exiting) return <Navigate to="/sign-out" replace />;
  if (recovery) {
    if (pathname !== "/reset-password")
      return <Navigate to="/reset-password" replace />;
    return (
      <AuthForm
        client={client}
        recovery
        recovered={() => {
          setAuth((previous) =>
            previous ? { ...previous, recovery: false } : previous,
          );
          navigate("/", { replace: true });
        }}
      />
    );
  }
  if (!auth.session)
    return (
      <Routes>
        {["/sign-in", "/sign-up", "/forgot-password"].map((path) => (
          <Route
            key={path}
            path={path}
            element={
              <AuthForm
                key={path}
                client={client}
                initialNotice={path === "/sign-in" ? accountNotice : ""}
                recovered={() => {}}
              />
            }
          />
        ))}
        <Route
          path="/oauth/consent"
          element={
            <Navigate to={`/sign-in${authQuery(location.search)}`} replace />
          }
        />
        <Route
          path="/connections"
          element={<Navigate to="/sign-in?return_to=connections" replace />}
        />
        <Route
          path="/settings/*"
          element={
            <Navigate
              to={`/sign-in${authQuery(`?return_to=${pathname}`)}`}
              replace
            />
          }
        />
        <Route
          path="/reset-password"
          element={<Navigate to="/forgot-password" replace />}
        />
        <Route path="*" element={<Navigate to="/sign-in" replace />} />
      </Routes>
    );
  if (pathname === "/oauth/consent")
    return <OAuthConsent key={identity} client={client} />;
  if (pathname === "/connections")
    return <Connections key={identity} client={client} />;
  if (
    ["/settings", "/settings/password", "/settings/delete-account"].includes(
      pathname,
    )
  )
    return (
      <Settings
        key={identity}
        client={client}
        user={auth.session.user}
        timezone={timezone}
        timezoneError={settingsError}
        finishSession={finishAccountSession}
      />
    );
  if (!repository)
    return (
      <main className="auth-page" tabIndex={-1}>
        <section className="card auth-card">
          <Brand homeLink />
          {settingsError ? (
            <>
              <h1 className="text-2xl mt-6">Your journal isn’t ready yet.</h1>
              <p className="secondary" role="alert">
                We couldn’t load your account settings. Check your connection
                and try again.
              </p>
              <button
                className="outline-button"
                onClick={() => {
                  setSettingsError(false);
                  setRetry((value) => value + 1);
                }}
              >
                Retry
              </button>
            </>
          ) : (
            <p className="secondary" role="status">
              Preparing your private journal…
            </p>
          )}
          <Link to="/sign-out" className="text-btn mt-5">
            Sign out
          </Link>
        </section>
      </main>
    );
  return pathname === "/ask" && import.meta.env.VITE_ASK_ENABLED === "true" ? (
    <Suspense
      fallback={
        <main className="auth-page">
          <p role="status">Opening Ask jus.…</p>
        </main>
      }
    >
      <AskPage key={identity} client={client} timezone={timezone!} />
    </Suspense>
  ) : (
    <JournalRoutes key={identity} repository={repository} timezone={timezone} />
  );
}
