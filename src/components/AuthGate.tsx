import { FormEvent, ReactNode, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Eye, EyeOff } from "lucide-react";
import { readOfflineSession, rememberOfflineSession } from "../lib/offlineSession";
import { setOfflineAccount } from "../lib/offlineFetch";
import { supabase, supabaseConfigured } from "../lib/supabase";
import { reconcileStaleHeuresisSessions } from "../lib/sessionLifecycle";
import HeuresisMark from "./HeuresisMark";
import { BootScreen } from "./ui/LoadingState";

type Props = { children: (session: Session) => ReactNode };

export default function AuthGate({ children }: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let alive = true;
    let reconciledUserId = "";
    const reconcile = (next: Session | null) => {
      const userId = next?.user.id ?? "";
      if (!userId || reconciledUserId === userId) return;
      reconciledUserId = userId;
      void reconcileStaleHeuresisSessions().catch((reconcileError) => {
        console.warn("Could not reconcile stale Heuresis sessions", reconcileError);
      });
    };
    const acceptSession = (next: Session | null) => {
      const usable = next ?? ((typeof navigator !== "undefined" && !navigator.onLine) ? readOfflineSession() : null);
      setOfflineAccount(usable?.user.id ?? null);
      setSession(usable);
      rememberOfflineSession(usable);
      reconcile(usable);
    };

    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!alive) return;
      acceptSession(next);
    });

    void supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      acceptSession(data.session);
      setLoading(false);
    }).catch(() => {
      if (!alive) return;
      acceptSession(readOfflineSession());
      setLoading(false);
    });

    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setSubmitting(true);
    setError("");
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) {
        setError(signInError.code === "invalid_credentials" ? "That email and password do not match."
          : signInError.status === 429 ? "Too many attempts. Try again later."
          : !navigator.onLine ? "No connection. Reconnect and try again."
          : signInError.code === "email_not_confirmed" ? "Confirm your email before signing in."
          : "Could not sign in. Please try again.");
      }
    } catch { setError("Could not connect. Check your connection and try again."); }
    finally { setSubmitting(false); }
  }

  if (loading) return <BootScreen />;

  if (!supabaseConfigured || !supabase) {
    return (
      <main className="auth-shell">
        <section className="auth-panel" aria-labelledby="auth-title">
          <header className="auth-identity">
            <HeuresisMark className="auth-mark" />
            <h1 id="auth-title">Heuresis</h1>
            <p>Your library is unavailable.</p>
          </header>
          <p className="auth-note">Heuresis could not find its Supabase configuration. Check the installation settings and reopen the app.</p>
        </section>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="auth-shell">
        <section className="auth-panel" aria-labelledby="auth-title">
          <header className="auth-identity">
            <HeuresisMark className="auth-mark" />
            <h1 id="auth-title">Heuresis</h1>
            <p>A place to think and remember.</p>
          </header>

          <form className="auth-form" onSubmit={signIn} aria-label="Sign in to Heuresis">
            <label htmlFor="heuresis-sign-in-email">Email</label>
            <input id="heuresis-sign-in-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" autoCapitalize="none" placeholder="you@example.com" />
            <label htmlFor="heuresis-sign-in-password">Password</label>
            <div className="auth-password-wrap">
              <input id="heuresis-sign-in-password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" />
              <button type="button" className="auth-password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {error ? <p className="auth-error" role="alert">{error}</p> : null}
            <button className="auth-submit" disabled={submitting} type="submit">{submitting ? "Signing in…" : "Open my library"}</button>
          </form>

          <p className="auth-note">Once it has synced, this device opens your library offline.</p>
        </section>
      </main>
    );
  }

  return <>{children(session)}</>;
}
