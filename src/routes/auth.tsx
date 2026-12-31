import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";

import { AuthDivider, GoogleSignInButton } from "@/components/google-signin-button";
import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { normalizeAuthMode, type CanonicalAuthMode } from "@/lib/auth-flow-helpers";
import { isAllAccessSlug } from "@/lib/billing";
import { getSupabaseProjectCheck } from "@/lib/env";
import { startGoogleSignIn } from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";
import { sanitizeReferralHint, storeReferralCode } from "@/lib/referral-storage";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/auth")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { mode?: CanonicalAuthMode; plan?: string; ref?: string } => ({
    mode: normalizeAuthMode(search.mode),
    plan: typeof search.plan === "string" && isAllAccessSlug(search.plan) ? search.plan : undefined,
    ref: sanitizeReferralHint(typeof search.ref === "string" ? search.ref : null) ?? undefined,
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const configured = isSupabaseConfigured();
  const projectCheck = getSupabaseProjectCheck();

  const [mode, setMode] = useState<CanonicalAuthMode>(search.mode ?? "signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  if (search.ref) {
    storeReferralCode(search.ref);
  }

  async function handleGoogleAuth() {
    setGoogleLoading(true);
    try {
      const outcome = await startGoogleSignIn(navigate);
      if (outcome.status === "redirected") return;
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isSupabaseConfigured()) {
      toast.error("Supabase connection is not configured yet.");
      return;
    }
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      toast.error("Please enter your email and password.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        if (password.length < 8) {
          toast.error("Password must be at least 8 characters.");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: fullName.trim() ? { full_name: fullName.trim() } : undefined,
          },
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        if (data.session) {
          const dest = await postAuthDestination();
          void navigate({ to: dest, replace: true });
          return;
        }
        toast.success("Check your email to confirm your account before signing in.");
        setMode("signin");
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      const dest = await postAuthDestination();
      void navigate({ to: dest, replace: true });
    } finally {
      setLoading(false);
    }
  }

  const busy = loading || googleLoading;

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader
          title={mode === "signup" ? "Create your Daraven account" : "Sign in to Daraven"}
          subtitle={
            mode === "signup"
              ? "Start your 14-day free trial — no per-user fees."
              : "Access your POS, inventory, and accounting workspace."
          }
          backTo="/"
        />

        <form onSubmit={handleSubmit} className="space-y-4">
          <GroupCard className="space-y-4 p-5 sm:p-6">
            {(!configured || projectCheck.mismatch) && (
              <div className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/10 p-3 text-xs leading-relaxed text-foreground">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  {projectCheck.mismatch ? (
                    <>
                      Connected Supabase project does not match{" "}
                      <strong>{projectCheck.expectedProjectId}</strong>.
                    </>
                  ) : (
                    <>
                      Supabase is not connected yet. Add <strong>VITE_SUPABASE_URL</strong> and{" "}
                      <strong>VITE_SUPABASE_PUBLISHABLE_KEY</strong> to enable live sign-in.
                    </>
                  )}
                </span>
              </div>
            )}

            <GoogleSignInButton
              loading={googleLoading}
              disabled={busy}
              onClick={handleGoogleAuth}
            />
            <AuthDivider label="or with email" />

            {mode === "signup" && (
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                disabled={busy}
                className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
            )}
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Work email"
              autoComplete="email"
              disabled={busy}
              className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              disabled={busy}
              className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
          </GroupCard>

          <PrimaryButton type="submit" disabled={busy}>
            {loading
              ? mode === "signup"
                ? "Creating account..."
                : "Signing in..."
              : mode === "signup"
                ? "Create account"
                : "Sign in"}
          </PrimaryButton>

          <div className="space-y-2 text-center text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
              className="font-semibold text-primary hover:underline dark:text-blue-400"
            >
              {mode === "signup"
                ? "Already have an account? Sign in"
                : "New to Daraven? Create a free trial account"}
            </button>
            <div>
              Staff member?{" "}
              <Link to="/auth/staff" className="font-semibold text-foreground hover:underline">
                Sign in with PIN
              </Link>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
