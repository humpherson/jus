import { routePath } from "./paths";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { brand } from "./brand";
import type { Repository } from "./data/repository";
import { Journal } from "./components/Journal";
import { Brand } from "./components/visuals";

export function JournalRoutes({
  repository,
  timezone,
  demo = false,
}: {
  repository: Repository;
  timezone?: string;
  demo?: boolean;
}) {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <Journal
            repository={repository}
            timezone={timezone}
            demo={demo}
            view="month"
          />
        }
      />
      <Route
        path="/trends"
        element={
          <Journal
            repository={repository}
            timezone={timezone}
            demo={demo}
            view="trends"
          />
        }
      />
      <Route
        path="/notes"
        element={
          <Journal
            repository={repository}
            timezone={timezone}
            demo={demo}
            view="notes"
          />
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function RouteEffects() {
  const pathname = routePath(useLocation().pathname);
  const previous = useRef(pathname);
  useEffect(() => {
    const titles: Record<string, string> = {
      "/": "My days",
      "/trends": "Trends",
      "/notes": "Notes",
      "/ask": "Ask jus.",
      "/sign-out": "Sign out",
      "/sign-in": "Sign in",
      "/sign-up": "Create account",
      "/forgot-password": "Reset password",
      "/reset-password": "New password",
      "/oauth/consent": "Connect ChatGPT",
      "/connections": "Connections",
      "/privacy": "Privacy",
      "/support": "Support",
      "/terms": "Terms",
      "/settings": "Settings",
      "/settings/password": "Change password",
      "/settings/delete-account": "Delete account",
    };
    document.title = `${titles[pathname] ?? brand.tagline} — ${brand.name}`;
    if (previous.current !== pathname) {
      document
        .querySelector<HTMLElement>("main")
        ?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
    previous.current = pathname;
  }, [pathname]);
  return null;
}

export function SignOutRoute({ signOut }: { signOut: () => Promise<boolean> }) {
  const navigate = useNavigate();
  const started = useRef(false);
  const active = useRef(false);
  const [failed, setFailed] = useState(false);
  const run = useCallback(async () => {
    setFailed(false);
    let success = false;
    try {
      success = await signOut();
    } catch {
      /* Keep provider errors and credentials out of the UI. */
    }
    if (!active.current) return;
    if (success) navigate("/sign-in", { replace: true });
    else setFailed(true);
  }, [signOut, navigate]);
  useEffect(() => {
    active.current = true;
    // React StrictMode replays effects; the SDK operation must only run once.
    if (!started.current) {
      started.current = true;
      void run();
    }
    return () => {
      active.current = false;
    };
  }, [run]);
  return (
    <main className="auth-page" tabIndex={-1}>
      <section className="card auth-card">
        <Brand />
        {failed ? (
          <>
            <h1 className="text-2xl mt-6">Let’s try signing out again</h1>
            <p className="secondary" role="alert">
              Sign-out could not be completed. Retry before leaving a shared
              device.
            </p>
            <button className="outline-button" onClick={() => void run()}>
              Retry sign out
            </button>
          </>
        ) : (
          <p className="secondary" role="status">
            Signing out…
          </p>
        )}
      </section>
    </main>
  );
}
