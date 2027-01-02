import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Loader2 } from "lucide-react";

import { AuthSplitShell } from "@/components/auth-split-shell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { isRecoveryCallbackUrl, parseCallbackOtpParams } from "@/lib/auth-flow-helpers";
import {
  consumePendingOAuthNext,
  parseOAuthCallbackError,
  sanitizeOAuthNextPath,
} from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/auth_/callback")({
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const navigate = useNavigate();
  const [errorTitle, setErrorTitle] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function completeCallback() {
      if (typeof window === "undefined") return;
      const { search, hash } = window.location;

      const parsedErr = parseOAuthCallbackError(hash, search);
      if (parsedErr) {
        if (!cancelled) {
          setErrorTitle(parsedErr.title);
          setErrorMessage(parsedErr.message);
        }
        return;
      }

      if (isRecoveryCallbackUrl(search, hash)) {
        await navigate({ to: "/reset-password", replace: true });
        return;
      }

      if (!isSupabaseConfigured()) {
        const dest = await postAuthDestination();
        await navigate({ to: dest as never, replace: true });
        return;
      }

      try {
        const otp = parseCallbackOtpParams(search);
        if (otp) {
          const { error: otpErr } = await supabase.auth.verifyOtp({
            token_hash: otp.tokenHash,
            type: otp.type,
          });
          if (otpErr) throw otpErr;
          if (otp.type === "recovery") {
            await navigate({ to: "/reset-password", replace: true });
            return;
          }
        } else {
          const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
          const code = params.get("code");
          if (code) {
            const { error: exchangeErr } = await supabase.auth.exchangeCodeForSession(code);
            if (exchangeErr) throw exchangeErr;
          }
        }

        const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
        const queryNext = sanitizeOAuthNextPath(params.get("next"));
        const pendingNext = consumePendingOAuthNext();
        const safeNext = queryNext ?? pendingNext;

        if (safeNext) {
          await navigate({ to: safeNext as never, replace: true });
          return;
        }
        const dest = await postAuthDestination();
        await navigate({ to: dest as never, replace: true });
      } catch (err) {
        if (!cancelled) {
          setErrorTitle("Sign-in link couldn't be completed");
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "The verification link may have expired or already been used.",
          );
        }
      }
    }

    void completeCallback();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  return (
    <AuthSplitShell
      title={errorTitle ?? "Completing sign-in"}
      subtitle={
        errorTitle
          ? "Please try signing in again or request a fresh link."
          : "Verifying your session and opening your workspace..."
      }
    >
      {errorTitle ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-[10px] border border-destructive/25 bg-destructive/10 px-3.5 py-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <Button asChild className="min-h-11 w-full">
            <Link to="/auth">Back to sign in</Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 py-8 text-center text-sm text-muted-foreground">
          <Loader2 className="size-6 animate-spin text-primary" />
          <p>Just a moment...</p>
        </div>
      )}
    </AuthSplitShell>
  );
}
