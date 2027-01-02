import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, MailCheck } from "lucide-react";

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
import { startGoogleSignIn } from "@/lib/google-auth";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { postAuthDestination } from "@/lib/post-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { signUpLocalPreviewUser } from "@/lib/tax/local-fallback";
import { inviteSignup } from "@/lib/team.functions";

export const Route = createFileRoute("/invite/$token")({
  component: InviteSignupPage,
});

function InviteSignupPage() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const tokenValid = isInviteToken(token);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!tokenValid) {
      setError("This invitation link is not valid.");
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();
    if (!cleanName) {
      setError("Please enter your full name.");
      return;
    }
    if (configured && !isStrongEnoughPassword(password)) {
      setError("Please meet all password requirements below.");
      return;
    }

    setBusy(true);
    try {
      if (!configured) {
        signUpLocalPreviewUser({ email: cleanEmail, name: cleanName });
        const dest = await postAuthDestination();
        await navigate({ to: dest as never, replace: true });
        return;
      }

      const result = await inviteSignup({
        data: {
          token,
          email: cleanEmail,
          password,
          fullName: cleanName,
        },
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInErr) throw signInErr;
      const dest = await postAuthDestination();
      await navigate({ to: dest as never, replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setError(null);
    if (typeof window !== "undefined" && tokenValid) {
      window.localStorage.setItem(PENDING_INVITE_KEY, token);
    }
    setGoogleBusy(true);
    try {
      await startGoogleSignIn(
        (opts) => void navigate({ to: opts.to as never, replace: opts.replace }),
        {
          getPendingInvite: () => (tokenValid ? token : null),
          onError: (msg) => setError(msg),
        },
      );
    } finally {
      setGoogleBusy(false);
    }
  }

  return (
    <AuthSplitShell
      title="Join your team"
      subtitle="Accept your workspace invitation by creating your account with the invited email address."
      footer={
        <p className="text-muted-foreground">
          Already have an account?{" "}
          <Link to="/auth" className="font-semibold text-primary hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      {!tokenValid ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-[10px] border border-destructive/25 bg-destructive/10 px-3.5 py-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              This invitation link is invalid or incomplete. Ask the owner to send a new link.
            </span>
          </div>
          <Button asChild className="min-h-11 w-full">
            <Link to="/auth">Go to sign in</Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 rounded-[10px] border border-primary/25 bg-secondary px-3.5 py-2.5 text-xs text-secondary-foreground">
            <MailCheck className="size-4 shrink-0" />
            <span>Use the exact email address where you received this invitation.</span>
          </div>

          <GoogleSignInButton
            loading={googleBusy}
            disabled={busy}
            label="Accept with Google"
            onClick={() => void handleGoogle()}
          />

          <AuthDivider label="or set a password" />

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="invite-name" className="text-xs">
                Full name
              </Label>
              <Input
                id="invite-name"
                type="text"
                required
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jordan Cruz"
                className="min-h-11"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="invite-email" className="text-xs">
                Invited email
              </Label>
              <Input
                id="invite-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="min-h-11"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="invite-password" className="text-xs">
                Password
              </Label>
              <div className="relative">
                <Input
                  id="invite-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a password"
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
              <PasswordChecklist password={password} />
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-[10px] border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
              >
                {error}
              </p>
            ) : null}

            <Button type="submit" disabled={busy || googleBusy} className="min-h-11 w-full gap-2">
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <>
                  <span>Create account &amp; join</span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>

            <p className="text-center text-xs leading-relaxed text-muted-foreground">
              By joining, you agree to our{" "}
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
        </div>
      )}
    </AuthSplitShell>
  );
}
