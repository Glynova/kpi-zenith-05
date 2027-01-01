import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";
import { supabase } from "@/integrations/supabase/client";
import { isRecoveryCallbackUrl, parseCallbackOtpParams } from "@/lib/auth-flow-helpers";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/reset-password")({
  component: ResetPasswordPage,
});

type RecoveryState = "checking" | "ready" | "expired" | "unconfigured";

function ResetPasswordPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();
  const [recoveryState, setRecoveryState] = useState<RecoveryState>(
    configured ? "checking" : "unconfigured",
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verifyPromiseRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    if (!configured) {
      setRecoveryState("unconfigured");
      return;
    }

    let active = true;
    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
        setRecoveryState("ready");
      }
    });

    if (!verifyPromiseRef.current) {
      verifyPromiseRef.current = (async () => {
        const search = window.location.search;
        const hash = window.location.hash;
        const params = new URLSearchParams(search);
        const code = params.get("code")?.trim() || null;
        const otp = parseCallbackOtpParams(search);
        const hasRecoveryHint = isRecoveryCallbackUrl(search, hash);

        if (code) {
          await supabase.auth.exchangeCodeForSession(code).catch(() => {});
          window.history.replaceState(null, "", "/reset-password");
        } else if (otp?.type === "recovery") {
          await supabase.auth
            .verifyOtp({
              token_hash: otp.tokenHash,
              type: otp.type,
            })
            .catch(() => {});
          window.history.replaceState(null, "", "/reset-password");
        } else if (hasRecoveryHint && hash) {
          // Give Supabase's URL session detector a brief moment to parse recovery fragments.
          await new Promise((r) => setTimeout(r, 350));
          window.history.replaceState(null, "", "/reset-password");
        }
      })();
    }

    const settleState = async () => {
      await verifyPromiseRef.current;
      if (!active) return;

      const { data } = await supabase.auth.getSession().catch(() => ({
        data: { session: null },
      }));

      if (!active) return;
      if (data.session) {
        setRecoveryState("ready");
        return;
      }

      // Allow a short grace window for async PASSWORD_RECOVERY events.
      await new Promise((r) => setTimeout(r, 250));
      if (!active) return;
      const { data: retryData } = await supabase.auth.getSession().catch(() => ({
        data: { session: null },
      }));
      if (!active) return;
      setRecoveryState((prev) => (prev === "ready" || retryData.session ? "ready" : "expired"));
    };

    void settleState();

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, [configured]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!configured) return;
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        if (/session|expired|invalid|token/i.test(updateError.message)) {
          setRecoveryState("expired");
          return;
        }
        setError(updateError.message);
        return;
      }
      toast.success("Password updated.");
      await navigate({ to: "/auth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setSubmitting(false);
    }
  }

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
              {recoveryState === "expired" ? "Reset link expired" : "Set a new password"}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--dl-mute)]">
              {recoveryState === "expired"
                ? "This password reset link is invalid, expired, or has already been used."
                : "Choose a strong password with at least 8 characters."}
            </p>
          </div>

          {recoveryState === "checking" && (
            <div className="flex flex-col items-center gap-3 py-6 text-sm text-[var(--dl-mute)]">
              <Loader2 className="size-5 animate-spin text-[var(--dl-blue)]" />
              <span>Verifying your reset link...</span>
            </div>
          )}

          {recoveryState === "unconfigured" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3.5 py-2.5 text-sm text-[var(--dl-mute)]">
                Password update requires a connected backend project.
              </div>
              <Link
                to="/forgot-password"
                className="dl-btn-pri inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold"
              >
                <span>Back to reset password</span>
                <ArrowRight className="size-4" />
              </Link>
            </div>
          )}

          {recoveryState === "expired" && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>
                  Please request a fresh password reset email and open the newest link in your
                  inbox.
                </span>
              </div>
              <Link
                to="/forgot-password"
                className="dl-btn-pri inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold"
              >
                <span>Request a new reset link</span>
                <ArrowRight className="size-4" />
              </Link>
            </div>
          )}

          {recoveryState === "ready" && (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="reset-password"
                  className="mb-1.5 block text-sm font-medium text-[var(--dl-text)]"
                >
                  New password
                </label>
                <input
                  id="reset-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="New password (min. 8 characters)"
                  className="min-h-11 w-full rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3.5 text-sm text-[var(--dl-text)] outline-none focus:border-[var(--dl-blue)]"
                />
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className="mb-1.5 block text-sm font-medium text-[var(--dl-text)]"
                >
                  Confirm new password
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="min-h-11 w-full rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3.5 text-sm text-[var(--dl-text)] outline-none focus:border-[var(--dl-blue)]"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                  {error}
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
                    <span>Update password</span>
                    <ArrowRight className="size-4" />
                  </>
                )}
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-sm text-[var(--dl-mute)]">
            <Link
              to="/auth"
              className="inline-flex items-center gap-1.5 font-medium text-[var(--dl-sky)] hover:underline"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to sign in</span>
            </Link>
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
