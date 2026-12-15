import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { consumePendingGmailConnect, syncSessionGmailGrantToServer } from "@/lib/gmail-broker";
import {
  parseOAuthCallbackError,
  startGoogleSignIn,
  type ParsedOAuthCallbackError,
} from "@/lib/google-auth";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { postAuthDestination } from "@/lib/post-auth";
import { sanitizeReferralHint, storeReferralCode } from "@/lib/referral-storage";

export type AuthCallbackSearch = {
  invite?: string;
  gmail_connect?: "1";
  po?: string;
  ref?: string;
};

export const Route = createFileRoute("/auth_/callback")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): AuthCallbackSearch => {
    const out: AuthCallbackSearch = {};
    if (isInviteToken(search.invite)) out.invite = search.invite;
    if (search.gmail_connect === "1" || search.gmail_connect === true) out.gmail_connect = "1";
    if (typeof search.po === "string" && search.po.trim()) out.po = search.po.trim();
    const cleanRef = sanitizeReferralHint(typeof search.ref === "string" ? search.ref : null);
    if (cleanRef) out.ref = cleanRef;
    return out;
  },
  head: () => ({
    meta: [
      { title: "Signing you in — Daraven ERP" },
      { name: "description", content: "Finishing sign-in to your Daraven ERP workspace." },
      { property: "og:title", content: "Signing you in — Daraven ERP" },
      { property: "og:description", content: "Finishing sign-in to your Daraven ERP workspace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthCallback,
});

const attemptedPkceCodes = new Set<string>();

function AuthCallback() {
  const navigate = useNavigate();
  const {
    invite: returnedInvite,
    gmail_connect: returnedGmailConnect,
    po: returnedPoId,
    ref: returnedRef,
  } = Route.useSearch();
  const [callbackError, setCallbackError] = useState<ParsedOAuthCallbackError | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const parsedError = parseOAuthCallbackError(window.location.hash, window.location.search);
    if (parsedError) {
      setCallbackError(parsedError);
      // Clear stale error fragment from the URL while preserving query params like ?invite=...
      if (window.location.hash) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}`,
        );
      }
      return;
    }

    let done = false;
    const go = async () => {
      if (done) return;
      const { data } = await supabase.auth.getSession();
      if (!data.session) return;
      done = true;

      const metaRef = sanitizeReferralHint(
        typeof data.session.user?.user_metadata?.referral_code === "string"
          ? data.session.user.user_metadata.referral_code
          : null,
      );
      const activeRef = sanitizeReferralHint(returnedRef) ?? metaRef;
      if (activeRef) {
        storeReferralCode(activeRef);
      }

      const pendingGmail = consumePendingGmailConnect();
      if (returnedGmailConnect === "1" || pendingGmail) {
        const outcome = await syncSessionGmailGrantToServer(
          data.session as {
            provider_token?: string | null;
            provider_refresh_token?: string | null;
            user?: { email?: string | null } | null;
          },
        );
        const targetPo = returnedPoId ?? pendingGmail?.poId ?? undefined;
        navigate({
          to: "/purchase-orders",
          search: {
            ...(targetPo ? { po: targetPo } : {}),
            gmail_ready: outcome.status === "connected" ? "1" : "pending",
          },
          replace: true,
        });
        return;
      }

      const invite = returnedInvite ?? sessionStorage.getItem(PENDING_INVITE_KEY);
      if (isInviteToken(invite)) {
        navigate({ to: "/invite/$token", params: { token: invite }, replace: true });
        return;
      }
      navigate({ to: await postAuthDestination(), replace: true });
    };

    const params = new URLSearchParams(window.location.search);
    const pkceCode = params.get("code");
    if (pkceCode && !attemptedPkceCodes.has(pkceCode)) {
      attemptedPkceCodes.add(pkceCode);
      void (async () => {
        const { error } = await supabase.auth.exchangeCodeForSession(pkceCode);
        params.delete("code");
        const nextSearch = params.toString();
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`,
        );
        if (error) {
          if (!done) {
            setCallbackError({
              code: "exchange_error",
              description: error.message,
              traceId: null,
              title: "Google sign-in couldn't be completed",
              message:
                error.message ||
                "The temporary sign-in code from Google could not be verified. Please try signing in again.",
            });
          }
          return;
        }
        await go();
      })();
    } else {
      void go();
    }
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session) void go();
    });
    const timeout = window.setTimeout(() => {
      if (!done) {
        setCallbackError({
          code: "timeout",
          description: "",
          traceId: null,
          title: "Sign-in took too long",
          message:
            "We couldn't confirm your session in time. Please try Google sign-in again or return to the sign-in page.",
        });
      }
    }, 10000);
    return () => {
      sub.subscription.unsubscribe();
      window.clearTimeout(timeout);
    };
  }, [navigate, returnedInvite, returnedGmailConnect, returnedPoId, returnedRef]);

  async function handleRetryGoogle() {
    setRetrying(true);
    try {
      const outcome = await startGoogleSignIn(navigate);
      if (outcome.status === "error" || outcome.status === "unconfigured") {
        setRetrying(false);
      }
    } catch {
      setRetrying(false);
    }
  }

  if (callbackError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="surface-card w-full max-w-md rounded-2xl p-6 text-center shadow-[var(--shadow-card)] sm:p-7">
          <div className="mx-auto grid size-12 place-items-center rounded-xl bg-destructive/12 text-destructive">
            <AlertCircle className="size-6" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold tracking-tight text-foreground">
            {callbackError.title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {callbackError.message}
          </p>
          {callbackError.traceId && (
            <p className="mt-3 font-mono text-[11px] text-muted-foreground/80 break-all">
              Reference: {callbackError.traceId}
            </p>
          )}
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Button type="button" onClick={handleRetryGoogle} disabled={retrying} className="gap-2">
              {retrying ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              Try Google sign-in again
            </Button>
            <Button asChild variant="outline">
              <Link to="/auth">Back to sign in</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center gap-3 text-sm text-muted-foreground">
      <Loader2 className="size-5 animate-spin" /> Signing you in…
    </div>
  );
}
