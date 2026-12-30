import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { AuthDivider, GoogleSignInButton } from "@/components/google-signin-button";
import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { getSupabaseProjectCheck } from "@/lib/env";
import { sanitizeOAuthNextPath, startGoogleSignIn } from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";
import { storeReferralCode } from "@/lib/referral-storage";
import { isSupabaseConfigured } from "@/lib/shop-store";

type AuthSearch = {
  mode?: "login" | "signup";
  ref?: string;
  error?: string;
  next?: string;
};

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    mode: search.mode === "signup" ? "signup" : search.mode === "login" ? "login" : undefined,
    ref: typeof search.ref === "string" && search.ref.trim() ? search.ref.trim() : undefined,
    error:
      typeof search.error === "string" && search.error.trim() ? search.error.trim() : undefined,
    next:
      sanitizeOAuthNextPath(typeof search.next === "string" ? search.next : undefined) ?? undefined,
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const configured = isSupabaseConfigured();
  const projectCheck = getSupabaseProjectCheck();

  const [mode, setMode] = useState<"login" | "signup">(search.mode ?? "login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(search.error ?? null);
  const [emailSentMessage, setEmailSentMessage] = useState<string | null>(null);

  useEffect(() => {
    if (search.mode) setMode(search.mode);
  }, [search.mode]);

  useEffect(() => {
    if (search.ref) {
      storeReferralCode(search.ref);
    }
  }, [search.ref]);

  useEffect(() => {
    if (search.error) {
      setInlineError(search.error);
    }
  }, [search.error]);

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (cancelled || !data.session) return;
        const target = search.next ?? (await postAuthDestination());
        if (!cancelled) {
          navigate({ to: target, replace: true });
        }
      })
      .catch(() => {
        // stay on auth screen if session check fails
      });
    return () => {
      cancelled = true;
    };
  }, [configured, navigate, search.next]);

  async function handleGoogleSignIn() {
    setInlineError(null);
    setEmailSentMessage(null);
    setGoogleLoading(true);
    try {
      const outcome = await startGoogleSignIn(navigate, {
        next: search.next ?? null,
        onError: (msg) => setInlineError(msg),
      });
      if (outcome.status === "redirected") {
        // Keep spinner active while browser navigates to Google.
        return;
      }
      if (outcome.status === "unconfigured") {
        setInlineError(
          `Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for project ${projectCheck.expectedProjectId} in Settings > Secrets to enable Google sign-in.`,
        );
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setInlineError(null);
    setEmailSentMessage(null);

    if (!configured) {
      setInlineError(
        "Supabase is not configured yet. Add your project URL and publishable key to sign in.",
      );
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setInlineError("Please enter your email address.");
      return;
    }
    if (mode === "signup" && !fullName.trim()) {
      setInlineError("Please enter your full name.");
      return;
    }
    if (password.length < 6) {
      setInlineError("Password must be at least 6 characters.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "signup") {
        const callbackUrl = `${window.location.origin}/auth/callback${
          search.next ? `?next=${encodeURIComponent(search.next)}` : ""
        }`;
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { full_name: fullName.trim() },
            emailRedirectTo: callbackUrl,
          },
        });
        if (error) {
          setInlineError(error.message || "Could not create your account.");
          return;
        }
        if (!data.session) {
          setEmailSentMessage(
            `We sent a confirmation link to ${cleanEmail}. Verify your email, then come back here to sign in.`,
          );
          toast.success("Account created! Check your email to confirm.");
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          setInlineError(error.message || "Invalid email or password.");
          return;
        }
      }

      const destination = search.next ?? (await postAuthDestination());
      navigate({ to: destination, replace: true });
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Could not complete sign-in.");
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || googleLoading;

  return (
    <div className="min-h-dvh bg-background px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-8 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-12">
      <div className="mx-auto w-full max-w-[440px] space-y-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandIdentity />
          </Link>
          <div className="space-y-1">
            <h1 className="shop-title-fluid font-display font-extrabold text-foreground">
              {mode === "signup" ? "Create your Daraven account" : "Sign in to Daraven"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {mode === "signup"
                ? "Start your 14-day free trial. No credit card required."
                : "Access your POS, inventory, payroll, and accounting workspace."}
            </p>
          </div>
        </div>

        <GroupCard className="space-y-4 p-5 sm:p-6">
          {(!configured || projectCheck.mismatch) && (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/10 p-3 text-xs leading-relaxed text-foreground">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
              <span>
                {projectCheck.mismatch ? (
                  <>
                    Connected Supabase project does not match{" "}
                    <strong>{projectCheck.expectedProjectId}</strong>. Update{" "}
                    <strong>VITE_SUPABASE_URL</strong> and <strong>SUPABASE_URL</strong> in{" "}
                    <strong>Settings &gt; Secrets</strong>.
                  </>
                ) : (
                  <>
                    Supabase project <strong>{projectCheck.expectedProjectId}</strong> is not
                    connected yet. Set <strong>VITE_SUPABASE_URL</strong> and{" "}
                    <strong>VITE_SUPABASE_PUBLISHABLE_KEY</strong> in{" "}
                    <strong>Settings &gt; Secrets</strong> to enable live sign-in and Google OAuth.
                  </>
                )}
              </span>
            </div>
          )}

          {inlineError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{inlineError}</span>
            </div>
          )}

          {emailSentMessage && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-success/35 bg-success/10 p-3 text-xs leading-relaxed text-foreground"
            >
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
              <span>{emailSentMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-2 rounded-xl border border-border bg-muted p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setInlineError(null);
              }}
              className={`min-h-[40px] cursor-pointer rounded-lg text-sm font-semibold transition ${
                mode === "login"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setInlineError(null);
              }}
              className={`min-h-[40px] cursor-pointer rounded-lg text-sm font-semibold transition ${
                mode === "signup"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Create account
            </button>
          </div>

          <GoogleSignInButton
            loading={googleLoading}
            disabled={busy}
            label={mode === "signup" ? "Sign up with Google" : "Continue with Google"}
            onClick={handleGoogleSignIn}
          />

          <AuthDivider label="or with email" />

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === "signup" && (
              <div className="space-y-1">
                <label htmlFor="auth-name" className="text-xs font-semibold text-foreground">
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Juan Dela Cruz"
                  autoComplete="name"
                  disabled={busy}
                  className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                />
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="auth-email" className="text-xs font-semibold text-foreground">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@yourshop.com"
                autoComplete="email"
                disabled={busy}
                className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="auth-password" className="text-xs font-semibold text-foreground">
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "signup" ? "At least 6 characters" : "Enter your password"}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  disabled={busy}
                  className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 pr-12 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-1 top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <PrimaryButton type="submit" disabled={busy} className="mt-1">
              {submitting ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" />
                  {mode === "signup" ? "Creating account..." : "Signing in..."}
                </span>
              ) : mode === "signup" ? (
                "Create account"
              ) : (
                "Sign in"
              )}
            </PrimaryButton>
          </form>
        </GroupCard>

        <div className="flex flex-col items-center gap-2.5 text-center text-xs text-muted-foreground">
          <Link
            to="/auth/staff"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 font-semibold text-foreground transition hover:bg-muted/60"
          >
            <KeyRound className="size-3.5 text-primary" />
            Staff PIN sign in
          </Link>
          <p>
            Looking for the partner program?{" "}
            <Link to="/affiliate/login" className="font-semibold text-primary hover:underline">
              Partner sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
