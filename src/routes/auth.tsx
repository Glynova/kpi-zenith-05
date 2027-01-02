import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";

import {
  AuthSplitShell,
  isStrongEnoughPassword,
  PasswordChecklist,
} from "@/components/auth-split-shell";
import { AuthDivider, GoogleSignInButton } from "@/components/google-signin-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { normalizeAuthMode, type CanonicalAuthMode } from "@/lib/auth-flow-helpers";
import { isAllAccessSlug, termSpecForSlug } from "@/lib/billing";
import { sanitizeOAuthNextPath, startGoogleSignIn } from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";
import { storeReferralCode } from "@/lib/referral-storage";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { signInLocalPreviewUser, signUpLocalPreviewUser } from "@/lib/tax/local-fallback";
import { cn } from "@/lib/utils";

type AuthSearch = {
  mode?: CanonicalAuthMode;
  plan?: string;
  ref?: string;
  next?: string;
  email?: string;
};

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const mode = normalizeAuthMode(search.mode);
    const plan =
      typeof search.plan === "string" && isAllAccessSlug(search.plan) ? search.plan : undefined;
    const ref =
      typeof search.ref === "string" && search.ref.trim()
        ? search.ref.trim().slice(0, 64)
        : undefined;
    const next =
      sanitizeOAuthNextPath(typeof search.next === "string" ? search.next : null) ?? undefined;
    const email =
      typeof search.email === "string" && search.email.trim() ? search.email.trim() : undefined;
    return { mode, plan, ref, next, email };
  },
  component: AuthPage,
});

function AuthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();

  const [mode, setMode] = useState<CanonicalAuthMode>(search.mode ?? "signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState(
    search.email ?? (!configured ? "owner@demo.daraven.local" : ""),
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const selectedPlan = search.plan ? termSpecForSlug(search.plan) : null;

  useEffect(() => {
    if (search.mode) setMode(search.mode);
  }, [search.mode]);

  useEffect(() => {
    if (search.ref) {
      storeReferralCode(search.ref);
    }
  }, [search.ref]);

  function switchMode(next: CanonicalAuthMode) {
    setMode(next);
    setError(null);
    setMessage(null);
    void navigate({
      to: "/auth",
      search: {
        mode: next,
        ...(search.plan ? { plan: search.plan } : {}),
        ...(search.ref ? { ref: search.ref } : {}),
        ...(search.next ? { next: search.next } : {}),
      },
      replace: true,
    });
  }

  async function navigateAfterAuth() {
    if (search.next) {
      await navigate({ to: search.next as never, replace: true });
      return;
    }
    const dest = await postAuthDestination();
    await navigate({ to: dest as never, replace: true });
  }

  async function handleGoogle() {
    setError(null);
    setMessage(null);
    setGoogleBusy(true);
    try {
      await startGoogleSignIn(
        (opts) => void navigate({ to: opts.to as never, replace: opts.replace }),
        {
          next: search.next ?? null,
          onError: (msg) => setError(msg),
          onPreviewSignIn: async () => {
            signInLocalPreviewUser({
              email: email.trim() || "owner@demo.daraven.local",
            });
            const dest = search.next || (await postAuthDestination());
            await navigate({ to: dest as never, replace: true });
            return { status: "navigated", destination: dest };
          },
        },
      );
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Please enter your email address.");
      return;
    }

    if (mode === "signup") {
      if (!isStrongEnoughPassword(password) && configured) {
        setError("Please meet all password requirements below.");
        return;
      }
      if (configured && password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

    setBusy(true);
    try {
      if (!configured) {
        if (mode === "signup") {
          signUpLocalPreviewUser({
            email: cleanEmail,
            name: fullName.trim() || undefined,
          });
        } else {
          signInLocalPreviewUser({
            email: cleanEmail,
          });
        }
        await navigateAfterAuth();
        return;
      }

      if (mode === "signup") {
        const redirectTo =
          typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined;
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: redirectTo,
            data: {
              full_name: fullName.trim() || undefined,
              ...(search.plan ? { selected_plan: search.plan } : {}),
              ...(search.ref ? { referral_code: search.ref } : {}),
            },
          },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          await navigateAfterAuth();
          return;
        }
        setMessage(
          `We sent a confirmation link to ${cleanEmail}. Open it to activate your account.`,
        );
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) throw signInError;
        await navigateAfterAuth();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete authentication.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthSplitShell
      title={mode === "signin" ? "Sign in to Daraven" : "Create your account"}
      subtitle={
        !configured
          ? "Preview mode active — sign in locally to explore your workspace."
          : mode === "signin"
            ? "Access your POS, inventory, payroll, and tax workspace."
            : "Start your 14-day free trial with every ERP & POS module."
      }
      footer={
        <>
          <p className="text-muted-foreground">
            Staff member with a personal PIN?{" "}
            <Link
              to="/auth/staff"
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              <KeyRound className="size-3.5" />
              <span>Sign in with Staff PIN</span>
            </Link>
          </p>
        </>
      }
    >
      <div className="space-y-5">
        {selectedPlan ? (
          <div className="rounded-[10px] border border-primary/25 bg-secondary px-3.5 py-2.5 text-xs text-secondary-foreground">
            Selected plan: <span className="font-semibold">All-Access · {selectedPlan.label}</span>
          </div>
        ) : null}

        <div className="grid grid-cols-2 rounded-[10px] bg-muted p-1">
          <button
            type="button"
            onClick={() => switchMode("signin")}
            className={cn(
              "min-h-10 rounded-[8px] text-sm font-semibold transition",
              mode === "signin"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => switchMode("signup")}
            className={cn(
              "min-h-10 rounded-[8px] text-sm font-semibold transition",
              mode === "signup"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Sign up
          </button>
        </div>

        <GoogleSignInButton
          loading={googleBusy}
          disabled={busy}
          label={mode === "signin" ? "Continue with Google" : "Sign up with Google"}
          onClick={() => void handleGoogle()}
        />

        <AuthDivider label="or continue with email" />

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {mode === "signup" ? (
            <div className="space-y-1.5">
              <Label htmlFor="auth-full-name" className="text-xs">
                Full name
              </Label>
              <Input
                id="auth-full-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Alex Rivera"
                className="min-h-11"
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="auth-email" className="text-xs">
              Work email
            </Label>
            <Input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="min-h-11"
            />
          </div>

          {configured ? (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="auth-password" className="text-xs">
                    Password
                  </Label>
                  {mode === "signin" ? (
                    <Link
                      to="/forgot-password"
                      search={email.trim() ? { email: email.trim() } : {}}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Forgot password?
                    </Link>
                  ) : null}
                </div>
                <div className="relative">
                  <Input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === "signin" ? "Enter password" : "Create a password"}
                    className="min-h-11 pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {mode === "signup" ? <PasswordChecklist password={password} /> : null}
              </div>

              {mode === "signup" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-confirm-password" className="text-xs">
                    Confirm password
                  </Label>
                  <Input
                    id="auth-confirm-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="min-h-11"
                  />
                </div>
              ) : null}
            </>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-[10px] border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          {message ? (
            <p className="flex items-start gap-2 rounded-[10px] border border-success/25 bg-success/10 px-3.5 py-2.5 text-sm text-success">
              <Check className="mt-0.5 size-4 shrink-0" />
              <span>{message}</span>
            </p>
          ) : null}

          <Button type="submit" disabled={busy || googleBusy} className="min-h-11 w-full gap-2">
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                <span>
                  {mode === "signin"
                    ? configured
                      ? "Sign in"
                      : "Continue to workspace"
                    : configured
                      ? "Create account"
                      : "Create preview account"}
                </span>
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>

          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            By continuing, you agree to our{" "}
            <Link to="/terms" className="font-medium text-foreground underline">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link to="/privacy" className="font-medium text-foreground underline">
              Privacy Policy
            </Link>
            .
          </p>
        </form>

        <div className="border-t border-border pt-4">
          <Button asChild variant="outline" className="min-h-11 w-full gap-2">
            <Link to="/auth/staff">
              <KeyRound className="size-4" />
              <span>Staff PIN sign-in</span>
            </Link>
          </Button>
        </div>
      </div>
    </AuthSplitShell>
  );
}
