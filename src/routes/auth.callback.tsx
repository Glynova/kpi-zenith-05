import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle } from "lucide-react";

import { GroupCard, ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { parseCallbackOtpParams } from "@/lib/auth-flow-helpers";
import {
  consumePendingOAuthNext,
  GOOGLE_OAUTH_POPUP_MESSAGE_TYPES,
  parseOAuthCallbackError,
  sanitizeOAuthNextPath,
} from "@/lib/google-auth";
import { isInviteToken } from "@/lib/invite-links";
import { postAuthDestination } from "@/lib/post-auth";
import { storeReferralCode } from "@/lib/referral-storage";

export const Route = createFileRoute("/auth/callback")({
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const navigate = useNavigate();
  const [errorState, setErrorState] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    let active = true;

    async function completeCallback() {
      const search = window.location.search;
      const hash = window.location.hash;
      const params = new URLSearchParams(search);
      const isPopup = params.get("popup") === "1";
      const ref = params.get("ref");
      const invite = params.get("invite");
      const next = sanitizeOAuthNextPath(params.get("next"));

      if (ref) storeReferralCode(ref);

      const oauthError = parseOAuthCallbackError(hash, search);
      if (oauthError) {
        if (isPopup && window.opener) {
          window.opener.postMessage(
            {
              type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.ERROR,
              code: oauthError.code,
              description: oauthError.description,
              message: oauthError.message,
            },
            window.location.origin,
          );
          window.close();
          return;
        }
        if (active) setErrorState({ title: oauthError.title, message: oauthError.message });
        return;
      }

      const code = params.get("code")?.trim();
      if (code) {
        if (isPopup && window.opener) {
          window.opener.postMessage(
            { type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE, code },
            window.location.origin,
          );
          return;
        }
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          if (active) {
            setErrorState({
              title: "Could not complete sign-in",
              message: error.message || "The sign-in link may have expired. Please try again.",
            });
          }
          return;
        }
      } else {
        const otp = parseCallbackOtpParams(search);
        if (otp) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: otp.tokenHash,
            type: otp.type,
          });
          if (error) {
            if (active) {
              setErrorState({
                title: "Verification link expired",
                message: error.message || "Please request a new link and try again.",
              });
            }
            return;
          }
        }
      }

      if (!active) return;
      if (isInviteToken(invite)) {
        await navigate({
          to: "/invite/$token" as never,
          params: { token: invite } as never,
          replace: true,
        });
        return;
      }
      const target = next ?? consumePendingOAuthNext();
      if (target) {
        await navigate({ to: target, replace: true });
        return;
      }
      const dest = await postAuthDestination();
      await navigate({ to: dest, replace: true });
    }

    void completeCallback();
    return () => {
      active = false;
    };
  }, [navigate]);

  if (errorState) {
    return (
      <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8">
        <div className="mx-auto w-full max-w-[440px]">
          <GroupCard className="space-y-4 p-6 text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-xl bg-destructive/10 text-destructive">
              <AlertCircle className="size-6" />
            </div>
            <h1 className="font-display text-lg font-bold text-foreground">{errorState.title}</h1>
            <p className="text-xs leading-relaxed text-muted-foreground">{errorState.message}</p>
            <Link
              to="/auth"
              className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              Back to sign in
            </Link>
          </GroupCard>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5">
      <ShopLoadingState label="Finishing sign in..." />
    </div>
  );
}
