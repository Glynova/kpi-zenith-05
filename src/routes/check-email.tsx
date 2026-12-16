import { useEffect, useState } from "react";
import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { normalizeCheckEmailSearch } from "@/lib/auth-flow-helpers";
import { readReferralCode, sanitizeReferralHint } from "@/lib/referral-storage";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/check-email")({
  validateSearch: (search: Record<string, unknown>) =>
    normalizeCheckEmailSearch(search, sanitizeReferralHint),
  component: CheckEmailPage,
});

function CheckEmailPage() {
  const { email: searchEmail, purpose, ref: searchRef } = useSearch({ from: "/check-email" });
  const [manualEmail, setManualEmail] = useState(searchEmail ?? "");
  const [resending, setResending] = useState(false);
  const isSignup = purpose === "signup";
  const cloudConfigured = isSupabaseConfigured();

  useEffect(() => {
    if (searchEmail) {
      setManualEmail(searchEmail);
    }
  }, [searchEmail]);

  const activeEmail = (searchEmail || manualEmail).trim();

  async function handleResend() {
    if (!cloudConfigured) {
      toast.info("Local preview mode is active. Sign in or create a preview account on /auth.");
      return;
    }
    if (!activeEmail) {
      toast.error("Enter your email address below first.");
      return;
    }
    setResending(true);
    try {
      if (isSignup) {
        const activeRef = searchRef ?? readReferralCode() ?? undefined;
        const callbackUrl = new URL(`${window.location.origin}/auth/callback`);
        if (activeRef) {
          callbackUrl.searchParams.set("ref", activeRef);
        }
        const { error } = await supabase.auth.resend({
          type: "signup",
          email: activeEmail,
          options: { emailRedirectTo: callbackUrl.toString() },
        });
        if (error) throw error;
        toast.success(`Confirmation link sent again to ${activeEmail}`);
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(activeEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        toast.success(`Reset link sent again to ${activeEmail}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not resend email link.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px]">
        <BackHeader
          title={isSignup ? "Confirm your email" : "Check your email"}
          backTo={isSignup ? "/auth" : "/forgot-password"}
        />

        {!cloudConfigured && (
          <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
            Local preview mode is active — email confirmation links are bypassed automatically.{" "}
            <Link to="/auth" className="font-bold underline">
              Continue at Sign in
            </Link>
          </div>
        )}

        <div className="rounded-[26px] bg-card p-6 text-center shadow-xs ring-1 ring-border sm:p-7">
          <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            <MailCheck className="size-8" />
          </div>
          <h2 className="mt-5 break-words font-display text-xl font-bold text-foreground">
            {searchEmail ? (
              <>
                {isSignup ? "We sent a confirmation link to " : "We sent a link to "}
                <span className="break-all text-primary dark:text-blue-400">{searchEmail}</span>
              </>
            ) : isSignup ? (
              "Check your inbox to confirm your account"
            ) : (
              "Check your inbox for your reset link"
            )}
          </h2>
          <span className="mt-2 block text-sm text-muted-foreground">
            {isSignup
              ? "Tap the confirmation link in your email to continue to Business Setup."
              : "Tap the link in your email to set a new password."}
          </span>

          {!searchEmail && (
            <div className="mt-4 text-left">
              <label className="text-xs font-semibold text-foreground">Email address</label>
              <input
                type="email"
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 h-11 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground focus:border-primary focus:bg-card focus:outline-none"
              />
            </div>
          )}

          <div className="mt-6 space-y-2.5">
            {cloudConfigured ? (
              <>
                <a
                  href="mailto:"
                  className="inline-flex h-12.5 w-full items-center justify-center rounded-full bg-primary font-display text-[15px] font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
                >
                  Open email app
                </a>
                <PrimaryButton variant="white" disabled={resending} onClick={handleResend}>
                  {resending ? "Sending..." : isSignup ? "Resend confirmation link" : "Resend link"}
                </PrimaryButton>
              </>
            ) : (
              <Link
                to="/auth"
                className="inline-flex h-12.5 w-full items-center justify-center rounded-full bg-primary font-display text-[15px] font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
              >
                Continue to sign in
              </Link>
            )}
          </div>

          <div className="mt-5">
            {isSignup ? (
              <Link
                to="/auth"
                className="text-xs font-semibold text-primary hover:underline dark:text-blue-400"
              >
                Back to sign in
              </Link>
            ) : (
              <Link
                to="/reset-password"
                className="text-xs font-semibold text-primary hover:underline dark:text-blue-400"
              >
                Set a new password now
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
