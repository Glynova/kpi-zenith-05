import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { consumePendingGmailConnect, syncSessionGmailGrantToServer } from "@/lib/gmail-broker";
import {
  consumePendingOAuthNext,
  GOOGLE_OAUTH_POPUP_MESSAGE_TYPES,
  parseOAuthCallbackError,
  sanitizeOAuthNextPath,
  type GoogleOAuthPopupMessage,
} from "@/lib/google-auth";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { postAuthDestination } from "@/lib/post-auth";
import { storeReferralCode } from "@/lib/referral-storage";

export const Route = createFileRoute("/auth/callback")({
  component: AuthCallbackPage,
});

type CallbackStatus = "loading" | "popup_done" | "error";

function notifyOpenerAndClose(payload: GoogleOAuthPopupMessage): boolean {
  if (typeof window === "undefined") return false;
  try {
    const opener = window.opener as Window | null;
    if (!opener || opener.closed) return false;
    opener.postMessage(payload, window.location.origin);
    window.close();
    return true;
  } catch {
    return false;
  }
}

function AuthCallbackPage() {
  const navigate = useNavigate();
  const startedRef = useRef(false);
  const [status, setStatus] = useState<CallbackStatus>("loading");
  const [title, setTitle] = useState("Finishing sign-in...");
  const [message, setMessage] = useState("Please wait while we verify your account.");

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    async function handleCallback() {
      const searchStr = window.location.search;
      const hashStr = window.location.hash;
      const params = new URLSearchParams(searchStr);
      const isPopup = params.get("popup") === "1";
      const code = params.get("code")?.trim() || null;
      const refCode = params.get("ref")?.trim() || null;
      const inviteToken = params.get("invite")?.trim() || null;
      const nextParam = sanitizeOAuthNextPath(params.get("next"));
      const isGmailConnect = params.get("gmail_connect") === "1";
      const poId = params.get("po")?.trim() || null;

      if (refCode) {
        storeReferralCode(refCode);
      }
      if (isInviteToken(inviteToken)) {
        try {
          window.sessionStorage.setItem(PENDING_INVITE_KEY, inviteToken);
        } catch {
          // ignore storage errors
        }
      }

      const oauthError = parseOAuthCallbackError(hashStr, searchStr);
      if (oauthError) {
        if (isPopup) {
          const posted = notifyOpenerAndClose({
            type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.ERROR,
            code: oauthError.code,
            description: oauthError.description,
            message: oauthError.message,
          });
          if (posted) {
            setStatus("popup_done");
            setTitle(oauthError.title);
            setMessage("You can close this window and return to Daraven.");
            return;
          }
        }
        setStatus("error");
        setTitle(oauthError.title);
        setMessage(oauthError.message);
        return;
      }

      if (isPopup && code) {
        const posted = notifyOpenerAndClose({
          type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE,
          code,
        });
        if (posted) {
          setStatus("popup_done");
          setTitle("Google sign-in verified");
          setMessage("You can close this window and continue in Daraven.");
          return;
        }
      }

      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          // If another tab/opener already consumed the single-use PKCE code, check for an active session.
          const { data: existing } = await supabase.auth.getSession();
          if (!existing.session) {
            setStatus("error");
            setTitle("Could not finish Google sign-in");
            setMessage(
              exchangeError.message ||
                "The sign-in code could not be verified or has expired. Please try again.",
            );
            return;
          }
        }
      }

      if (isPopup) {
        setStatus("popup_done");
        setTitle("You're signed in");
        setMessage("You can close this window and return to Daraven.");
        try {
          window.close();
        } catch {
          // browser kept tab open; user can close manually
        }
        return;
      }

      if (isGmailConnect) {
        try {
          await syncSessionGmailGrantToServer();
        } finally {
          consumePendingGmailConnect();
        }
        if (poId) {
          navigate({ to: "/purchase-orders", replace: true });
        } else {
          navigate({ to: "/gmail", replace: true });
        }
        return;
      }

      const { data: sessionRes } = await supabase.auth.getSession();
      if (!sessionRes.session) {
        setStatus("error");
        setTitle("Sign-in session not found");
        setMessage("We could not establish your session. Please try signing in again.");
        return;
      }

      const returnTarget = nextParam ?? consumePendingOAuthNext();
      if (returnTarget) {
        navigate({ to: returnTarget, replace: true });
        return;
      }

      const destination = await postAuthDestination();
      navigate({ to: destination, replace: true });
    }

    void handleCallback().catch((err: unknown) => {
      setStatus("error");
      setTitle("Could not finish sign-in");
      setMessage(
        err instanceof Error
          ? err.message
          : "Something interrupted the sign-in redirect. Please try again.",
      );
    });
  }, [navigate]);

  return (
    <div className="min-h-dvh bg-background px-5 py-10 sm:flex sm:flex-col sm:items-center sm:justify-center sm:px-8">
      <div className="mx-auto w-full max-w-[420px] space-y-5 text-center">
        <div className="flex justify-center">
          <BrandIdentity />
        </div>

        <GroupCard className="space-y-4 p-6 sm:p-8">
          <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-muted">
            {status === "loading" && <Loader2 className="size-6 animate-spin text-primary" />}
            {status === "popup_done" && <CheckCircle2 className="size-6 text-success" />}
            {status === "error" && <AlertCircle className="size-6 text-destructive" />}
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-extrabold text-foreground">{title}</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{message}</p>
          </div>

          {status === "popup_done" && (
            <PrimaryButton type="button" onClick={() => window.close()}>
              Close window
            </PrimaryButton>
          )}

          {status === "error" && (
            <div className="flex flex-col gap-2.5 pt-1">
              <Link
                to="/auth"
                replace
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
              >
                Back to sign in
              </Link>
              <Link
                to="/"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-border bg-card px-5 text-sm font-semibold text-foreground transition hover:bg-muted/60"
              >
                Go home
              </Link>
            </div>
          )}
        </GroupCard>
      </div>
    </div>
  );
}
