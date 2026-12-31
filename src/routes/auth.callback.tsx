import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { BackHeader, GroupCard, PrimaryButton, ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { parseCallbackOtpParams } from "@/lib/auth-flow-helpers";
import { consumePendingOAuthNext, GOOGLE_OAUTH_POPUP_MESSAGE_TYPES } from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";

export const Route = createFileRoute("/auth/callback")({
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const navigate = useNavigate();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function completeAuth() {
      const search = window.location.search;
      const params = new URLSearchParams(search);
      const oauthError = params.get("error_description") || params.get("error");
      const code = params.get("code");

      if (window.opener && window.opener !== window) {
        if (oauthError) {
          window.opener.postMessage(
            {
              type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.ERROR,
              code: params.get("error") ?? undefined,
              description: params.get("error_description") ?? undefined,
              message: oauthError,
            },
            window.location.origin,
          );
          window.close();
          return;
        }
        if (code) {
          window.opener.postMessage(
            { type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE, code },
            window.location.origin,
          );
          window.close();
          return;
        }
      }

      if (oauthError) {
        if (active) setErrorMessage(oauthError);
        return;
      }

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          if (active) setErrorMessage(error.message);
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
            if (active) setErrorMessage(error.message);
            return;
          }
        }
      }

      const pendingNext = consumePendingOAuthNext();
      const destination = pendingNext ?? (await postAuthDestination());
      if (active) {
        void navigate({ to: destination as never, replace: true });
      }
    }

    void completeAuth().catch((err: unknown) => {
      if (active) {
        setErrorMessage(err instanceof Error ? err.message : "Could not complete sign-in.");
      }
    });

    return () => {
      active = false;
    };
  }, [navigate]);

  if (errorMessage) {
    return (
      <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
        <div className="mx-auto w-full max-w-[440px] space-y-4">
          <BackHeader title="Sign-in could not complete" backTo="/auth" />
          <GroupCard className="space-y-4 p-6 text-center">
            <p className="text-sm text-muted-foreground">{errorMessage}</p>
            <PrimaryButton type="button" onClick={() => void navigate({ to: "/auth" })}>
              Back to sign in
            </PrimaryButton>
          </GroupCard>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px]">
        <ShopLoadingState label="Completing sign-in..." />
      </div>
    </div>
  );
}
