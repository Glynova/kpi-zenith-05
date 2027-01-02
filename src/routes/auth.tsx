import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import {
  AuthSplitShell,
  PasswordChecklist,
  isStrongEnoughPassword,
} from "@/components/auth-split-shell";
import { AuthDivider, GoogleSignInButton } from "@/components/google-signin-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { normalizeAuthMode } from "@/lib/auth-flow-helpers";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { startGoogleSignIn } from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";
import { extractErrorMessage } from "@/lib/setup-helpers";
import {
  getExplicitPreviewSignedInEmail,
  signInLocalPreviewUser,
  signUpLocalPreviewUser,
} from "@/lib/tax/local-fallback";

export const Route = createFileRoute("/auth")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    mode?: ReturnType<typeof normalizeAuthMode>;
    plan?: string;
    ref?: string;
  } => ({
    mode: search.mode !== undefined ? normalizeAuthMode(search.mode) : undefined,
    plan: typeof search.plan === "string" ? search.plan : undefined,
    ref: typeof search.ref === "string" ? search.ref : undefined,
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const supabaseConfigured = hasConfiguredSupabaseEnv();

  const [mode, setMode] = useState<"signin" | "signup">(search.mode ?? "signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  useEffect(() => {
    if (search.mode) setMode(search.mode);
  }, [search.mode]);

  useEffect(() => {
    if (!supabaseConfigured && getExplicitPreviewSignedInEmail()) {
      void postAuthDestination().then((dest) => {
        void navigate({ to: dest === "/onboarding" ? "/dashboard" : dest, replace: true });
      });
    }
  }, [supabaseConfigured, navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      toast.error("Enter your email and password.");
      return;
    }
    if (mode === "signup" && !isStrongEnoughPassword(password)) {
      toast.error("Please meet all password requirements.");
      return;
    }

    setBusy(true);
    try {
      if (!supabaseConfigured) {
        if (mode === "signup") {
          signUpLocalPreviewUser({
            email: cleanEmail,
            name: fullName.trim() || cleanEmail.split("@")[0] || "Owner",
          });
        } else {
          signInLocalPreviewUser({
            email: cleanEmail,
            name: cleanEmail.split("@")[0] || "Owner",
            forceCompleted: true,
          });
        }
        toast.success("Signed in to local workspace preview.");
        const dest = await postAuthDestination();
        await navigate({ to: dest === "/onboarding" ? "/dashboard" : dest, replace: true });
        return;
      }

      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              full_name: fullName.trim() || undefined,
              referral_code: search.ref,
            },
          },
        });
        if (error) throw error;
        toast.success("Check your email to confirm your account.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        const dest = await postAuthDestination();
        await navigate({ to: dest === "/onboarding" ? "/dashboard" : dest, replace: true });
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, "Authentication failed."));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    if (!supabaseConfigured) {
      signInLocalPreviewUser({
        email: "demo@daraven.local",
        name: "Demo Owner",
        forceCompleted: true,
      });
      toast.success("Entered local preview workspace.");
      await navigate({ to: "/dashboard", replace: true });
      return;
    }
    setGoogleBusy(true);
    try {
      await startGoogleSignIn(navigate);
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handleInstantPreview() {
    signInLocalPreviewUser({
      email: email.trim() || "demo@daraven.local",
      name: fullName.trim() || "Demo Owner",
      forceCompleted: true,
    });
    toast.success("Opened local demo workspace.");
    await navigate({ to: "/dashboard", replace: true });
  }

  return (
    <AuthSplitShell
      title={mode === "signup" ? "Start your 14-day free trial" : "Welcome back"}
      subtitle={
        mode === "signup"
          ? "Set up your shop in minutes. Every module is unlocked during your trial."
          : "Sign in to manage sales, stock, daily close, and accounting."
      }
      footer={
        <div className="space-y-3 text-center text-xs text-muted-foreground">
          <p>
            {mode === "signup" ? "Already have an account?" : "New to Daraven?"}{" "}
            <button
              type="button"
              onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
              className="font-semibold text-primary hover:underline"
            >
              {mode === "signup" ? "Sign in" : "Create free account"}
            </button>
          </p>
          <p>
            By continuing you agree to our{" "}
            <Link to="/terms" className="underline hover:text-foreground">
              Terms
            </Link>{" "}
            and{" "}
            <Link to="/privacy" className="underline hover:text-foreground">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      }
    >
      <div className="space-y-4">
        {!supabaseConfigured && (
          <div className="rounded-xl border border-primary/25 bg-primary/8 p-3.5 text-xs text-foreground">
            <p className="font-semibold">Local preview mode active</p>
            <p className="mt-0.5 text-muted-foreground">
              Supabase credentials are not configured. Enter any email or launch the demo workspace
              directly.
            </p>
            <Button
              type="button"
              size="sm"
              className="mt-2.5 w-full"
              onClick={() => void handleInstantPreview()}
            >
              <Sparkles className="size-4" />
              Launch Demo Workspace
            </Button>
          </div>
        )}

        <GoogleSignInButton loading={googleBusy} onClick={() => void handleGoogle()} />
        <AuthDivider label="or continue with email" />

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {mode === "signup" && (
            <div className="space-y-1.5">
              <Label htmlFor="auth-name">Full name</Label>
              <Input
                id="auth-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Maria Santos"
                autoComplete="name"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="auth-email">Work email</Label>
            <Input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@myshop.com"
              autoComplete="email"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="auth-password">Password</Label>
            <Input
              id="auth-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
            />
            {mode === "signup" && <PasswordChecklist password={password} />}
          </div>

          <Button type="submit" disabled={busy} className="min-h-[46px] w-full">
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                <span>{mode === "signup" ? "Create account" : "Sign in"}</span>
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>
      </div>
    </AuthSplitShell>
  );
}
