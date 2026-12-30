import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Eye, EyeOff, AlertTriangle, AlertCircle, KeyRound, WifiOff } from "lucide-react";
import { toast } from "sonner";

import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { BackHeader, PrimaryButton } from "@/components/shop-ui";
import { startGoogleSignIn } from "@/lib/google-auth";
import { normalizeAuthMode } from "@/lib/auth-flow-helpers";
import { isAllAccessSlug, termSpecForSlug } from "@/lib/billing";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { loadOfflineAuthUser, type OfflineAuthUser } from "@/lib/offline-store";
import { useOnlineStatus } from "@/lib/pwa";
import { readReferralCode, sanitizeReferralHint, storeReferralCode } from "@/lib/referral-storage";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { buildBreadcrumbSchema, buildPublicPageHead } from "@/lib/seo";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { postAuthDestination } from "@/lib/post-auth";
import {
  PREVIEW_AUTH_USER,
  signInLocalPreviewUser,
  signUpLocalPreviewUser,
} from "@/lib/tax/local-fallback";
import { supabase } from "@/integrations/supabase/client";

type AuthSearch = {
  mode?: "signin" | "signup";
  plan?: string;
  ref?: string;
};

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    mode: normalizeAuthMode(search.mode),
    plan: typeof search.plan === "string" && isAllAccessSlug(search.plan) ? search.plan : undefined,
    ref: sanitizeReferralHint(typeof search.ref === "string" ? search.ref : null) ?? undefined,
  }),
  head: () =>
    buildPublicPageHead({
      title: "Sign in or Start Free Trial — Daraven ERP & POS",
      description:
        "Sign in to your Daraven shop workspace or start your 14-day free trial with offline POS, FIFO/AVCO inventory, accounting, and supplier tools.",
      path: "/auth",
      structuredData: [
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Sign in", path: "/auth" },
        ]),
      ],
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
  const [authError, setAuthError] = useState<string | null>(null);
  const [cachedUser, setCachedUser] = useState<OfflineAuthUser | null>(null);
  const isOnline = useOnlineStatus();
  const configured = isSupabaseConfigured();

  useEffect(() => {
    let active = true;
    void loadOfflineAuthUser().then(async (u) => {
      if (!active) return;
      setCachedUser(u);
      if (u?.id && configured && !isOnline) {
        const dest = await postAuthDestination();
        if (active) {
          void navigate({ to: dest, replace: true });
        }
      }
    });
    return () => {
      active = false;
    };
  }, [configured, isOnline, navigate]);

  useEffect(() => {
    if (searchMode === "signup" || searchMode === "signin") {
      setMode(searchMode);
      setAuthError(null);
    }
  }, [searchMode]);

  useEffect(() => {
    if (searchRef) {
      storeReferralCode(searchRef);
    }
  }, [searchRef]);

  function getPendingInviteToken(): string | null {
    try {
      const token = sessionStorage.getItem(PENDING_INVITE_KEY);
      return isInviteToken(token) ? token : null;
    } catch {
      return null;
    }
  }

  async function completePreviewAuth(targetMode: "signin" | "signup", emailOverride?: string) {
    const cleanEmail = (emailOverride ?? email).trim();
    if (targetMode === "signup") {
      signUpLocalPreviewUser({
        email: cleanEmail || PREVIEW_AUTH_USER.email,
        name: name.trim() || undefined,
      });
      toast.success("Account created! Let's set up your shop.");
    } else {
      signInLocalPreviewUser({
        email: cleanEmail || undefined,
        name: name.trim() || undefined,
      });
      toast.success("Signed in to local preview workspace.");
    }
    const pendingInvite = getPendingInviteToken();
    if (pendingInvite) {
      navigate({ to: "/invite/$token", params: { token: pendingInvite }, replace: true });
      return;
    }
    const nextRoute = await postAuthDestination();
    navigate({ to: nextRoute, replace: true });
  }

  async function handleGoogle() {
    setAuthError(null);
    setLoadingGoogle(true);
    let redirecting = false;
    try {
      const outcome = await startGoogleSignIn(navigate, {
        getPendingRef: () => searchRef ?? readReferralCode(),
        onPreviewSignIn: async () => {
          await completePreviewAuth(mode, email.trim() || PREVIEW_AUTH_USER.email);
          return { status: "navigated", destination: "/onboarding" };
        },
        onError: (msg) => {
          setAuthError(msg);
          toast.error(msg);
        },
      });
      redirecting = outcome.status === "redirected";
    } finally {
      if (!redirecting) {
        setLoadingGoogle(false);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password.trim()) {
      const msg = "Please enter your email and password.";
      setAuthError(msg);
      toast.error(msg);
      return;
    }
    if (mode === "signup" && password.length < 6) {
      const msg = "Create a password of at least 6 characters.";
      setAuthError(msg);
      toast.error(msg);
      return;
    }

    setSubmitting(true);
    try {
      const activeRef = searchRef ?? readReferralCode() ?? undefined;
      if (activeRef) {
        storeReferralCode(activeRef);
      }

      if (!configured) {
        await completePreviewAuth(mode, trimmedEmail);
        return;
      }

      const pendingInvite = getPendingInviteToken();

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
          setAuthError(error.message);
          toast.error(error.message);
          return;
        }
        if (pendingInvite) {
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
        if (pendingInvite) {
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
          setAuthError(error.message);
          toast.error(error.message);
          return;
        }
        if (
          !data.session &&
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          const msg = "An account with this email already exists. Please sign in instead.";
          setAuthError(msg);
          toast.error(msg);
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
        if (pendingInvite) {
          navigate({ to: "/invite/$token", params: { token: pendingInvite }, replace: true });
          return;
        }
        toast.success("Account created! Let's set up your shop.");
        const nextRoute = await postAuthDestination();
        navigate({ to: nextRoute, replace: true });
      }
    } catch (err) {
      const msg = extractErrorMessage(err, "Could not complete sign in. Please try again.");
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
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

        {!isOnline && configured && (
          <div className="mb-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
            <div className="flex items-start gap-3">
              <WifiOff className="mt-0.5 size-4 shrink-0" />
              <span>
                {cachedUser
                  ? `You're offline. Open the saved workspace for ${cachedUser.name || cachedUser.email} to keep selling and recording updates on this device.`
                  : "You're offline. Connect to WiFi or mobile data the first time you sign in on this device."}
              </span>
            </div>
            {cachedUser && (
              <PrimaryButton
                type="button"
                onClick={() => {
                  void postAuthDestination().then((dest) => {
                    void navigate({ to: dest, replace: true });
                  });
                }}
              >
                Open saved workspace offline
              </PrimaryButton>
            )}
          </div>
        )}

        {!configured && (
          <div className="mb-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                Local preview mode is active because cloud credentials are not configured in this
                environment. Sign in or create an account to open and test your shop in local
                browser storage.
              </span>
            </div>
            <PrimaryButton
              type="button"
              onClick={() => void completePreviewAuth(mode, PREVIEW_AUTH_USER.email)}
            >
              {mode === "signup" ? "Open preview shop setup" : "Continue in local preview mode"}
            </PrimaryButton>
          </div>
        )}

        {/* Segmented toggle */}
        <div className="mb-4 grid grid-cols-2 rounded-2xl bg-card p-1.5 shadow-sm ring-1 ring-border">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setAuthError(null);
            }}
            className={
              mode === "signin"
                ? "h-11 rounded-xl bg-pill-active text-sm font-semibold text-pill-active-foreground sm:h-10"
                : "h-11 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground sm:h-10"
            }
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setAuthError(null);
            }}
            className={
              mode === "signup"
                ? "h-11 rounded-xl bg-pill-active text-sm font-semibold text-pill-active-foreground sm:h-10"
                : "h-11 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground sm:h-10"
            }
          >
            New account
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6"
        >
          {authError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {mode === "signup" && (
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-foreground">Your name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (authError) setAuthError(null);
                }}
                placeholder="Enter your full name"
                className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground focus:border-primary focus:bg-card focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground">Email address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (authError) setAuthError(null);
              }}
              placeholder="you@example.com"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground focus:border-primary focus:bg-card focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-semibold text-foreground">Password</label>
              <Link
                to="/forgot-password"
                className="inline-flex min-h-[44px] items-center text-xs font-semibold text-primary dark:text-blue-400"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (authError) setAuthError(null);
                }}
                placeholder="Enter your password"
                className="h-12 w-full rounded-2xl border border-border bg-input-bg pl-4 pr-12 text-base text-foreground focus:border-primary focus:bg-card focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label="Toggle password visibility"
                className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground hover:text-foreground"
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

          {mode === "signin" && (
            <div className="border-t border-border pt-3 text-center">
              <Link
                to="/auth/staff"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 text-xs font-semibold text-primary hover:underline dark:text-blue-400 sm:min-h-8"
              >
                <KeyRound className="size-3.5 shrink-0" />
                <span>Staff member? Sign in with PIN</span>
              </Link>
            </div>
          )}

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
