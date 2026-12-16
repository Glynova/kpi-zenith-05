import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Eye, EyeOff, AlertTriangle } from "lucide-react";
import { toast } from "sonner";

import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { BackHeader, PrimaryButton } from "@/components/shop-ui";
import { startGoogleSignIn } from "@/lib/google-auth";
import { isAllAccessSlug, termSpecForSlug } from "@/lib/billing";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { readReferralCode, sanitizeReferralHint, storeReferralCode } from "@/lib/referral-storage";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { postAuthDestination } from "@/lib/post-auth";
import { supabase } from "@/integrations/supabase/client";

type AuthSearch = {
  mode?: "signin" | "signup";
  plan?: string;
  ref?: string;
};

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    mode: search.mode === "signup" ? "signup" : search.mode === "signin" ? "signin" : undefined,
    plan: typeof search.plan === "string" && isAllAccessSlug(search.plan) ? search.plan : undefined,
    ref: sanitizeReferralHint(typeof search.ref === "string" ? search.ref : null) ?? undefined,
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const { mode: searchMode, plan: searchPlan, ref: searchRef } = useSearch({ from: "/auth" });
  const selectedPlanSpec = termSpecForSlug(searchPlan);

  const [mode, setMode] = useState<"signin" | "signup">(searchMode ?? "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    if (searchMode === "signup" || searchMode === "signin") {
      setMode(searchMode);
    }
  }, [searchMode]);

  useEffect(() => {
    if (searchRef) {
      storeReferralCode(searchRef);
    }
  }, [searchRef]);

  async function handleGoogle() {
    setLoadingGoogle(true);
    let redirecting = false;
    try {
      const outcome = await startGoogleSignIn(navigate);
      redirecting = outcome.status === "redirected";
    } finally {
      if (!redirecting) {
        setLoadingGoogle(false);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!configured) {
      toast.error("Supabase environment keys are not configured yet.");
      return;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password.trim()) {
      toast.error("Please enter your email and password.");
      return;
    }
    if (mode === "signup" && password.length < 6) {
      toast.error("Create a password of at least 6 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const activeRef = searchRef ?? readReferralCode() ?? undefined;
      if (activeRef) {
        storeReferralCode(activeRef);
      }

      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          if (error.message.toLowerCase().includes("email not confirmed")) {
            toast.error("Please confirm your email address before signing in.");
            navigate({
              to: "/check-email",
              search: {
                email: trimmedEmail,
                purpose: "signup",
                ...(activeRef ? { ref: activeRef } : {}),
              },
            });
            return;
          }
          toast.error(error.message);
          return;
        }
        const pendingInvite = sessionStorage.getItem(PENDING_INVITE_KEY);
        if (isInviteToken(pendingInvite)) {
          navigate({ to: "/invite/$token", params: { token: pendingInvite }, replace: true });
          return;
        }
        const nextRoute = await postAuthDestination();
        navigate({ to: nextRoute, replace: true });
      } else {
        const callbackUrl = new URL(`${window.location.origin}/auth/callback`);
        if (activeRef) {
          callbackUrl.searchParams.set("ref", activeRef);
        }
        const pendingInvite = sessionStorage.getItem(PENDING_INVITE_KEY);
        if (isInviteToken(pendingInvite)) {
          callbackUrl.searchParams.set("invite", pendingInvite);
        }
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: name.trim() || undefined,
              preferred_plan_slug: selectedPlanSpec?.slug,
              referral_code: activeRef,
            },
            emailRedirectTo: callbackUrl.toString(),
          },
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        if (
          !data.session &&
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          toast.error("An account with this email already exists. Please sign in instead.");
          setMode("signin");
          return;
        }
        if (!data.session) {
          toast.success("Account created! Check your email to confirm before signing in.");
          navigate({
            to: "/check-email",
            search: {
              email: trimmedEmail,
              purpose: "signup",
              ...(activeRef ? { ref: activeRef } : {}),
            },
          });
          return;
        }
        if (isInviteToken(pendingInvite)) {
          navigate({ to: "/invite/$token", params: { token: pendingInvite }, replace: true });
          return;
        }
        toast.success("Account created! Let's set up your shop.");
        const nextRoute = await postAuthDestination();
        navigate({ to: nextRoute, replace: true });
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not complete sign in. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px]">
        <BackHeader
          title={mode === "signin" ? "Sign in" : "Create account"}
          subtitle={
            selectedPlanSpec && mode === "signup"
              ? `14-day free trial · ${selectedPlanSpec.name}`
              : "Load or start your shop workspace."
          }
          backTo="/"
        />

        {!configured && (
          <div className="mb-4 space-y-3 rounded-2xl bg-amber-50 p-4 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                Supabase project credentials (VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY)
                are not set. Test Tax settings and Receipts in local browser storage instead.
              </span>
            </div>
            <PrimaryButton type="button" onClick={() => navigate({ to: "/tax" })}>
              Continue in local preview mode
            </PrimaryButton>
          </div>
        )}

        {/* Segmented toggle */}
        <div className="mb-4 grid grid-cols-2 rounded-2xl bg-card p-1.5 shadow-sm ring-1 ring-border">
          <button
            type="button"
            onClick={() => setMode("signin")}
            className={
              mode === "signin"
                ? "h-10 rounded-xl bg-pill-active text-sm font-semibold text-pill-active-foreground"
                : "h-10 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground"
            }
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={
              mode === "signup"
                ? "h-10 rounded-xl bg-pill-active text-sm font-semibold text-pill-active-foreground"
                : "h-10 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground"
            }
          >
            New account
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6"
        >
          {mode === "signup" && (
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-foreground">Your name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your full name"
                className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground">Email address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-semibold text-foreground">Password</label>
              <Link
                to="/forgot-password"
                className="text-xs font-semibold text-primary dark:text-blue-400"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="h-12 w-full rounded-2xl border border-border bg-input-bg pl-4 pr-12 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label="Toggle password visibility"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              >
                {showPass ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
              </button>
            </div>
          </div>

          <PrimaryButton type="submit" disabled={submitting || loadingGoogle}>
            {submitting
              ? "Please wait..."
              : mode === "signin"
                ? "Sign in to my shop"
                : selectedPlanSpec
                  ? "Start 14-day free trial"
                  : "Create account"}
          </PrimaryButton>

          <div className="flex items-center gap-3 py-0.5">
            <div className="h-px flex-1 bg-border" />
            <span className="text-xs font-medium text-muted-foreground">or</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          <GoogleSignInButton
            loading={loadingGoogle}
            disabled={submitting}
            onClick={handleGoogle}
          />

          <span className="block text-center text-xs text-muted-foreground">
            By continuing, you agree to our{" "}
            <Link to="/terms" className="font-semibold text-primary dark:text-blue-400">
              Terms and Privacy Policy
            </Link>
            .
          </span>
        </form>
      </div>
    </div>
  );
}
