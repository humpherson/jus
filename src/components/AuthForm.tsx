import { routePath } from "../paths";
import { useLocation, useNavigate } from "react-router-dom";
import { brand } from "../brand";
import { useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Brand } from "./visuals";
import { authQuery } from "../integrations";
type Mode = "signin" | "signup" | "forgot" | "reset";
export function AuthForm({
  client,
  recovery = false,
  recovered,
  initialNotice = "",
}: {
  client: SupabaseClient;
  recovery?: boolean;
  recovered: () => void;
  initialNotice?: string;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = routePath(location.pathname);
  const mode: Mode = recovery
    ? "reset"
    : pathname === "/sign-up"
      ? "signup"
      : pathname === "/forgot-password"
        ? "forgot"
        : "signin";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(initialNotice);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const titles = {
    signin: "A little time for you.",
    signup: "Make a little space.",
    forgot: "Reset your password.",
    reset: "Choose a new password.",
  };
  const labels = {
    signin: "Sign in",
    signup: "Create account",
    forgot: "Send recovery email",
    reset: "Save new password",
  };
  async function submit() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const redirectTo = new URL(import.meta.env.BASE_URL, window.location.origin)
      .href;
    try {
      const result =
        mode === "signup"
          ? await client.auth.signUp({
              email,
              password,
              options: { emailRedirectTo: redirectTo },
            })
          : mode === "forgot"
            ? await client.auth.resetPasswordForEmail(email, { redirectTo })
            : mode === "reset"
              ? await client.auth.updateUser({ password })
              : await client.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      setPassword("");
      if (mode === "signup")
        setNotice(
          "If your address is eligible, check your email to confirm your account, then sign in.",
        );
      if (mode === "forgot")
        setNotice(
          "If an account exists for that address, you’ll receive a recovery email.",
        );
      if (mode === "reset") recovered();
    } catch {
      setError(
        mode === "signin"
          ? "Unable to sign in. Check your details and email confirmation, then try again."
          : "Unable to complete this request. Try again, or request a fresh recovery link.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const switchMode = (next: Mode) => {
    navigate(
      {
        signin: "/sign-in",
        signup: "/sign-up",
        forgot: "/forgot-password",
        reset: "/reset-password",
      }[next] + authQuery(location.search),
    );
    setPassword("");
    setNotice("");
    setError("");
  };
  return (
    <main className="auth-page" tabIndex={-1}>
      <section className="card auth-card">
        <Brand homeLink={recovery} />
        <p className="secondary mb-6">{brand.tagline}</p>
        <h1 className="text-3xl font-bold tracking-tight">{titles[mode]}</h1>
        <p className="secondary">A private place for your days, in colour.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={busy}>
            {mode !== "reset" && (
              <>
                <label className="label" htmlFor="email">
                  Email
                </label>
                <input
                  className="auth-input"
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </>
            )}
            {mode !== "forgot" && (
              <>
                <label className="label" htmlFor="password">
                  {mode === "reset" ? "New password" : "Password"}
                </label>
                <input
                  className="auth-input"
                  id="password"
                  type="password"
                  autoComplete={
                    mode === "signin" ? "current-password" : "new-password"
                  }
                  required
                  minLength={mode === "signin" ? 1 : 12}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {mode !== "signin" && (
                  <p className="secondary">Use at least 12 characters.</p>
                )}
              </>
            )}
            <button className="primary-button full">
              {busy ? "Please wait…" : labels[mode]}
            </button>
          </fieldset>
        </form>
        {notice && (
          <p className="secondary" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {mode !== "reset" && (
          <div className="flex flex-col items-start gap-3 mt-5">
            <button
              className="text-btn"
              disabled={busy}
              onClick={() =>
                switchMode(mode === "signup" ? "signin" : "signup")
              }
            >
              {mode === "signup"
                ? "Already have an account? Sign in"
                : "New here? Create an account"}
            </button>
            <button
              className="text-btn"
              disabled={busy}
              onClick={() =>
                switchMode(mode === "forgot" ? "signin" : "forgot")
              }
            >
              {mode === "forgot" ? "Back to sign in" : "Forgotten password?"}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
