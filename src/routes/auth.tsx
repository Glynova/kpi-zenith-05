import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Lock } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { normalizeAuthMode, type CanonicalAuthMode } from "@/lib/auth-flow-helpers";
import { startGoogleSignIn } from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";
import { storeReferralCode } from "@/lib/referral-storage";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { signInLocalPreviewUser, signUpLocalPreviewUser } from "@/lib/tax/local-fallback";

type AuthSearch = {
  mode?: CanonicalAuthMode;
  plan?: string;
  ref?: string;
};

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    mode: normalizeAuthMode(search.mode),
    plan: typeof search.plan === "string" && search.plan.trim() ? search.plan.trim() : undefined,
    ref: typeof search.ref === "string" && search.ref.trim() ? search.ref.trim() : undefined,
  }),
  component: AuthPage,
});

function AuthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();

  const [mode, setMode] = useState<CanonicalAuthMode>(search.mode ?? "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const busy = loading || googleLoading;

  useEffect(() => {
    if (search.ref) {
      storeReferralCode(search.ref);
    }
  }, [search.ref]);

  useEffect(() => {
    const handlePageShow = () => {
      setGoogleLoading(false);
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  async function handleGoogleSignIn() {
    if (busy) return;
    setGoogleLoading(true);
    try {
      if (search.ref) {
        storeReferralCode(search.ref);
      }
      const outcome = await startGoogleSignIn(
        (opts) =>
          navigate({
            to: opts.to,
            ...(opts.params ? { params: opts.params } : {}),
            replace: opts.replace,
          } as never),
        {
          onPreviewSignIn: async () => {
            signInLocalPreviewUser({
              email: email.trim() || "owner@daraven.local",
              name: name.trim() || "Demo Owner",
              forceCompleted: true,
            });
            toast.success("Signed in with Google (preview mode).");
            await navigate({ to: "/dashboard", replace: true });
            return { status: "navigated", destination: "/dashboard" };
          },
        },
      );
      if (outcome.status === "redirected") {
        return;
      }
      setGoogleLoading(false);
    } catch (err) {
      toast.error(extractErrorMessage(err));
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const cleanEmail = email.trim();

    if (!configured) {
      setLoading(true);
      try {
        if (mode === "signup") {
          signUpLocalPreviewUser({
            email: cleanEmail || "owner@daraven.local",
            name: name.trim() || undefined,
          });
          toast.success("Preview workspace created.");
          void navigate({ to: "/onboarding" });
        } else {
          signInLocalPreviewUser({
            email: cleanEmail || "owner@daraven.local",
            name: name.trim() || undefined,
            forceCompleted: true,
          });
          toast.success("Signed in to preview workspace.");
          void navigate({ to: "/dashboard" });
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!cleanEmail || !password) {
      toast.error("Please enter your email and password.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: name.trim() ? { full_name: name.trim() } : undefined,
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        toast.success("Check your email to confirm your account.");
        void navigate({
          to: "/check-email",
          search: {
            email: cleanEmail,
            purpose: "signup",
            ...(search.ref ? { ref: search.ref } : {}),
          },
        });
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
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  function handleContinuePreview() {
    signInLocalPreviewUser({
      email: email.trim() || "owner@daraven.local",
      name: name.trim() || "Demo Owner",
      forceCompleted: true,
    });
    toast.success("Opened local preview workspace.");
    void navigate({ to: "/dashboard" });
  }

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-5">
        <BackHeader title={mode === "signup" ? "Create account" : "Sign in"} backTo="/" />

        <div className="flex justify-center">
          <BrandIdentity size="md" />
        </div>

        <GroupCard className="space-y-4 p-5 sm:p-6">
          <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-muted p-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode("signin")}
              className={`h-9 rounded-[8px] text-sm font-semibold transition disabled:opacity-60 ${
                mode === "signin"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode("signup")}
              className={`h-9 rounded-[8px] text-sm font-semibold transition disabled:opacity-60 ${
                mode === "signup"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Create account
            </button>
          </div>

          {!configured && (
            <div className="rounded-[10px] border border-primary/20 bg-secondary px-3.5 py-2.5 text-xs text-secondary-foreground">
              Supabase is not configured in this environment. Sign in uses local preview mode.
            </div>
          )}

          <GoogleSignInButton
            loading={googleLoading}
            disabled={loading}
            onClick={() => void handleGoogleSignIn()}
            label="Continue with Google"
            loadingLabel={configured ? "Connecting to Google..." : "Opening preview..."}
          />

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-border" />
            <span className="text-xs font-medium text-muted-foreground">
              or continue with email
            </span>
            <div className="h-px flex-1 bg-border" />
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {mode === "signup" && (
              <div className="space-y-1.5">
                <label htmlFor="auth-name" className="text-xs font-semibold text-foreground">
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  disabled={busy}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Santos"
                  className="h-11 w-full rounded-[10px] border border-border bg-input-bg px-3.5 text-sm text-foreground disabled:opacity-60"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="text-xs font-semibold text-foreground">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                disabled={busy}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                className="h-11 w-full rounded-[10px] border border-border bg-input-bg px-3.5 text-sm text-foreground disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="text-xs font-semibold text-foreground">
                  Password
                </label>
                {mode === "signin" && (
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Forgot password?
                  </Link>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                disabled={busy}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={configured ? "Enter password" : "Optional in preview mode"}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                className="h-11 w-full rounded-[10px] border border-border bg-input-bg px-3.5 text-sm text-foreground disabled:opacity-60"
              />
            </div>

            <PrimaryButton type="submit" disabled={busy}>
              <Lock className="size-4" />
              <span>
                {loading
                  ? "Please wait..."
                  : mode === "signup"
                    ? configured
                      ? "Create account"
                      : "Start preview workspace"
                    : configured
                      ? "Sign in"
                      : "Open preview workspace"}
              </span>
            </PrimaryButton>
          </form>

          {!configured && (
            <button
              type="button"
              disabled={busy}
              onClick={handleContinuePreview}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] border border-border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted/60 disabled:opacity-60"
            >
              <span>Enter demo dashboard directly</span>
              <ArrowRight className="size-4" />
            </button>
          )}
        </GroupCard>

        <p className="text-center text-xs text-muted-foreground">
          By continuing, you agree to our{" "}
          <Link to="/terms" className="font-semibold text-primary hover:underline">
            Terms
          </Link>{" "}
          and{" "}
          <Link to="/privacy" className="font-semibold text-primary hover:underline">
            Privacy Policy
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
