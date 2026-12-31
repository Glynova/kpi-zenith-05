import { useEffect, useState } from "react";
import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { AlertCircle, ArrowRight } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { AuthDivider, GoogleSignInButton } from "@/components/google-signin-button";
import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { isAllAccessSlug } from "@/lib/billing";
import { normalizeAuthMode, normalizeNewBusinessFlag } from "@/lib/auth-flow-helpers";
import { getSupabaseProjectCheck } from "@/lib/env";
import { startGoogleSignIn } from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";
import { sanitizeReferralHint, storeReferralCode } from "@/lib/referral-storage";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { signInLocalPreviewUser, signUpLocalPreviewUser } from "@/lib/tax/local-fallback";

type AuthSearch = {
  mode?: "signin" | "signup";
  plan?: string;
  ref?: string;
  newBusiness?: "1";
};

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const mode = normalizeAuthMode(search.mode);
    const plan =
      typeof search.plan === "string" && isAllAccessSlug(search.plan) ? search.plan : undefined;
    const ref =
      sanitizeReferralHint(typeof search.ref === "string" ? search.ref : null) ?? undefined;
    const newBusiness = normalizeNewBusinessFlag(search.newBusiness);
    return {
      ...(mode ? { mode } : {}),
      ...(plan ? { plan } : {}),
      ...(ref ? { ref } : {}),
      ...(newBusiness ? { newBusiness } : {}),
    };
  },
  component: AuthRouteLayout,
});

function AuthRouteLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (pathname !== "/auth" && pathname !== "/auth/") {
    return <Outlet />;
  }
  return <AuthPage />;
}

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const configured = isSupabaseConfigured();
  const projectCheck = getSupabaseProjectCheck();

  const [mode, setMode] = useState<"signin" | "signup">(search.mode ?? "signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    if (search.mode) setMode(search.mode);
  }, [search.mode]);

  useEffect(() => {
    if (search.ref) storeReferralCode(search.ref);
  }, [search.ref]);

  async function handleGoogleAuth() {
    setGoogleLoading(true);
    try {
      const outcome = await startGoogleSignIn(navigate, {
        onPreviewSignIn: async () => {
          signInLocalPreviewUser({ forceCompleted: true });
          await navigate({ to: "/dashboard", replace: true });
          return { status: "navigated", destination: "/dashboard" };
        },
      });
      if (outcome.status === "redirected") return;
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      toast.error("Please enter your email and password.");
      return;
    }

    if (!configured) {
      setLoading(true);
      try {
        if (mode === "signup") {
          signUpLocalPreviewUser({ email: cleanEmail, name: fullName.trim() || undefined });
          toast.success("Preview workspace created.");
          await navigate({ to: "/onboarding", replace: true });
        } else {
          signInLocalPreviewUser({
            email: cleanEmail,
            name: fullName.trim() || undefined,
            forceCompleted: true,
          });
          toast.success("Signed in to preview workspace.");
          await navigate({ to: "/dashboard", replace: true });
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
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
        if (!data.session) {
          toast.success("Check your email to confirm your account before signing in.");
          return;
        }
        const dest = await postAuthDestination();
        await navigate({ to: dest, replace: true });
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        const dest = await postAuthDestination();
        await navigate({ to: dest, replace: true });
      }
    } finally {
      setLoading(false);
    }
  }

  const busy = loading || googleLoading;

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-5">
        <div className="flex items-center justify-between">
          <Link to="/" className="inline-flex items-center">
            <BrandIdentity />
          </Link>
          <Link
            to="/auth/staff"
            className="text-xs font-semibold text-muted-foreground transition hover:text-foreground"
          >
            Staff PIN login
          </Link>
        </div>

        <GroupCard className="space-y-4 p-5 sm:p-6">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold text-foreground">
              {mode === "signup" ? "Create your workspace" : "Sign in to Daraven"}
            </h1>
            <p className="text-xs text-muted-foreground">
              {mode === "signup"
                ? "Start your 14-day free trial with full POS, inventory, and accounting."
                : "Open your shop dashboard, POS, and live inventory."}
            </p>
          </div>

          {!configured && (
            <div className="flex items-start gap-2.5 rounded-xl border border-primary/25 bg-primary/8 p-3 text-xs leading-relaxed text-foreground">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                Running in local preview mode. Enter any email and password to explore the workspace
                without a live Supabase connection.
              </span>
            </div>
          )}

          {configured && projectCheck.mismatch && (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/10 p-3 text-xs leading-relaxed text-foreground">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
              <span>
                Connected Supabase project does not match{" "}
                <strong>{projectCheck.expectedProjectId}</strong>.
              </span>
            </div>
          )}

          <GoogleSignInButton
            loading={googleLoading}
            disabled={busy}
            onClick={() => void handleGoogleAuth()}
          />
          <AuthDivider label="or with email" />

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === "signup" && (
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                disabled={busy}
                className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
            )}
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Work email"
              disabled={busy}
              className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            <input
              type="password"
              required
              minLength={mode === "signup" ? 6 : 1}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              disabled={busy}
              className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            <PrimaryButton type="submit" disabled={busy}>
              <span className="inline-flex items-center gap-2">
                {loading
                  ? mode === "signup"
                    ? "Creating account..."
                    : "Signing in..."
                  : mode === "signup"
                    ? "Start free trial"
                    : "Sign in"}
                {!loading && <ArrowRight className="size-4" />}
              </span>
            </PrimaryButton>
          </form>

          <div className="pt-1 text-center text-xs text-muted-foreground">
            {mode === "signup" ? (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => setMode("signin")}
                  className="font-semibold text-primary hover:underline"
                >
                  Sign in
                </button>
              </>
            ) : (
              <>
                New to Daraven?{" "}
                <button
                  type="button"
                  onClick={() => setMode("signup")}
                  className="font-semibold text-primary hover:underline"
                >
                  Create an account
                </button>
              </>
            )}
          </div>
        </GroupCard>

        {!configured && (
          <button
            type="button"
            onClick={() => {
              signInLocalPreviewUser({ forceCompleted: true });
              void navigate({ to: "/dashboard", replace: true });
            }}
            className="w-full rounded-xl border border-border bg-card px-4 py-3 text-xs font-semibold text-foreground transition hover:bg-muted/60"
          >
            Continue directly to Preview Dashboard
          </button>
        )}
      </div>
    </div>
  );
}
