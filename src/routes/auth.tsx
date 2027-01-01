import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { signInLocalPreviewUser, signUpLocalPreviewUser } from "@/lib/tax/local-fallback";

export const Route = createFileRoute("/auth")({
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError("Please enter your email address.");
      return;
    }

    setSubmitting(true);
    try {
      if (!configured) {
        if (mode === "signup") {
          signUpLocalPreviewUser({ email: cleanEmail, name: name.trim() || undefined });
        } else {
          signInLocalPreviewUser({
            email: cleanEmail,
            name: name.trim() || undefined,
            forceCompleted: true,
          });
        }
        toast.success("Opened local preview workspace");
        await navigate({ to: "/dashboard" });
        return;
      }

      if (!password) {
        setError("Please enter your password.");
        return;
      }

      if (mode === "signup") {
        const { error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: name.trim() ? { full_name: name.trim() } : undefined,
          },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        setMessage("Account created. Check your email to confirm your account before signing in.");
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) {
          setError(signInError.message);
          return;
        }
        await navigate({ to: "/dashboard" });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete sign-in.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setOauthLoading(true);
    try {
      if (!configured) {
        signInLocalPreviewUser({ forceCompleted: true });
        toast.success("Opened local preview workspace");
        await navigate({ to: "/dashboard" });
        return;
      }
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/dashboard` : undefined;
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (oauthError) {
        setError(oauthError.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setOauthLoading(false);
    }
  };

  const handleOpenPreview = async () => {
    signInLocalPreviewUser({ forceCompleted: true });
    toast.success("Opened local preview workspace");
    await navigate({ to: "/dashboard" });
  };

  return (
    <div className="public-jakarta daraven-landing flex min-h-dvh w-full flex-col overflow-x-clip bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        showPromo={false}
      />
      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6 sm:py-16">
        <div className="w-full max-w-md rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-6 shadow-sm sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <BrandIdentity />
            <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[var(--dl-text)]">
              {mode === "signin" ? "Sign in to Daraven" : "Create your Daraven account"}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--dl-mute)]">
              {configured
                ? "Manage your POS, inventory, accounting, and team from one workspace."
                : "Running in offline preview mode — enter an email or launch the workspace directly."}
            </p>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-[var(--dl-line)] bg-[var(--dl-bg)] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError(null);
                setMessage(null);
              }}
              className={`min-h-10 rounded-lg text-sm font-semibold transition-colors ${
                mode === "signin"
                  ? "bg-[var(--dl-surface)] text-[var(--dl-text)] shadow-xs"
                  : "text-[var(--dl-mute)] hover:text-[var(--dl-text)]"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
                setMessage(null);
              }}
              className={`min-h-10 rounded-lg text-sm font-semibold transition-colors ${
                mode === "signup"
                  ? "bg-[var(--dl-surface)] text-[var(--dl-text)] shadow-xs"
                  : "text-[var(--dl-mute)] hover:text-[var(--dl-text)]"
              }`}
            >
              Create account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="mb-1.5 block text-sm font-medium text-[var(--dl-text)]"
                >
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Santos"
                  className="min-h-11 w-full rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3.5 text-sm text-[var(--dl-text)] outline-none focus:border-[var(--dl-blue)]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-sm font-medium text-[var(--dl-text)]"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@business.com"
                className="min-h-11 w-full rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3.5 text-sm text-[var(--dl-text)] outline-none focus:border-[var(--dl-blue)]"
              />
            </div>

            {configured && (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-password"
                    className="block text-sm font-medium text-[var(--dl-text)]"
                  >
                    Password
                  </label>
                  {mode === "signin" && (
                    <Link
                      to="/forgot-password"
                      className="text-xs font-medium text-[var(--dl-sky)] hover:underline"
                    >
                      Forgot password?
                    </Link>
                  )}
                </div>
                <input
                  id="auth-password"
                  type="password"
                  required
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="min-h-11 w-full rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3.5 text-sm text-[var(--dl-text)] outline-none focus:border-[var(--dl-blue)]"
                />
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                {error}
              </div>
            )}

            {message && (
              <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 px-3.5 py-2.5 text-sm text-success">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                <span>{message}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="dl-btn-pri inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <>
                  <span>
                    {configured
                      ? mode === "signin"
                        ? "Sign in"
                        : "Create account"
                      : "Open preview workspace"}
                  </span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-[var(--dl-mute)]">
            <span className="h-px flex-1 bg-[var(--dl-line)]" />
            <span>or</span>
            <span className="h-px flex-1 bg-[var(--dl-line)]" />
          </div>

          <div className="space-y-2.5">
            <GoogleSignInButton
              loading={oauthLoading}
              onClick={() => void handleGoogleSignIn()}
              label={configured ? "Continue with Google" : "Launch preview workspace"}
            />
            {!configured && (
              <button
                type="button"
                onClick={() => void handleOpenPreview()}
                className="inline-flex min-h-10 w-full items-center justify-center rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-4 text-sm font-medium text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)]"
              >
                Explore dashboard without signing in
              </button>
            )}
          </div>

          <p className="mt-6 text-center text-xs leading-relaxed text-[var(--dl-mute)]">
            By continuing, you agree to our{" "}
            <Link to="/terms" className="font-medium text-[var(--dl-sky)] hover:underline">
              Terms
            </Link>{" "}
            and{" "}
            <Link to="/privacy" className="font-medium text-[var(--dl-sky)] hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
