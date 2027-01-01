import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { GroupCard, ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { isRecoveryCallbackUrl, parseCallbackOtpParams } from "@/lib/auth-flow-helpers";
import { consumePendingGmailConnect, syncSessionGmailGrantToServer } from "@/lib/gmail-broker";
import { GOOGLE_OAUTH_POPUP_MESSAGE_TYPES, parseOAuthCallbackError } from "@/lib/google-auth";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { postAuthDestination } from "@/lib/post-auth";
import { storeReferralCode } from "@/lib/referral-storage";
import { isSupabaseConfigured } from "@/lib/shop-store";

type CallbackErrorState = {
  title: string;
  message: string;
  traceId?: string | null;
  actionTo?: "/auth" | "/forgot-password";
  actionLabel?: string;
};

type CallbackOutcome =
  | { kind: "error"; error: CallbackErrorState }
  | {
      kind: "navigate";
      to: string;
      search?: Record<string, unknown>;
      params?: Record<string, string>;
    }
  | { kind: "done"; statusLabel?: string };

function readAndClearStoredInvite(): string | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_INVITE_KEY);
    if (isInviteToken(raw)) {
      window.sessionStorage.removeItem(PENDING_INVITE_KEY);
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

function clearStoredInvite() {
  try {
    window.sessionStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // ignore storage errors
  }
}

function CallbackHandler() {
  const navigate = useNavigate();
  const callbackPromiseRef = useRef<Promise<CallbackOutcome> | null>(null);
  const [statusLabel, setStatusLabel] = useState("Completing sign in...");
  const [errorState, setErrorState] = useState<CallbackErrorState | null>(null);

  useEffect(() => {
    let active = true;

    const finish = async (): Promise<CallbackOutcome> => {
      const search = window.location.search;
      const hash = window.location.hash;
      const params = new URLSearchParams(search);
      const isPopup = params.get("popup") === "1";
      const code = params.get("code")?.trim() || null;
      const refParam = params.get("ref");
      const inviteParam = params.get("invite");
      const isGmailConnect = params.get("gmail_connect") === "1";
      let isRecovery = isRecoveryCallbackUrl(search, hash);
      const oauthError = parseOAuthCallbackError(hash, search);

      const opener = window.opener as Window | null;
      let canPostToOpener = false;
      try {
        canPostToOpener = Boolean(opener && !opener.closed);
      } catch {
        canPostToOpener = false;
      }

      // Handle popup mode before touching the lazy `supabase` client Proxy so
      // `detectSessionInUrl: true` does not race-consume the single-use PKCE code.
      if (isPopup && canPostToOpener) {
        if (oauthError) {
          try {
            opener?.postMessage(
              {
                type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.ERROR,
                code: oauthError.code,
                description: oauthError.description,
                message: oauthError.message,
              },
              window.location.origin,
            );
          } catch {
            canPostToOpener = false;
          }
          if (canPostToOpener) {
            return {
              kind: "error",
              error: {
                title: oauthError.title,
                message: oauthError.message,
                traceId: oauthError.traceId,
              },
            };
          }
        }

        if (code) {
          try {
            opener?.postMessage(
              {
                type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE,
                code,
              },
              window.location.origin,
            );
          } catch {
            canPostToOpener = false;
          }
          if (canPostToOpener) {
            try {
              window.close();
            } catch {
              // ignore close restriction
            }
            return { kind: "done", statusLabel: "Finishing sign-in in the main window..." };
          }
        }
      }

      if (oauthError) {
        return {
          kind: "error",
          error: {
            title: oauthError.title,
            message: oauthError.message,
            traceId: oauthError.traceId,
          },
        };
      }

      if (refParam) {
        storeReferralCode(refParam);
      }

      if (!isSupabaseConfigured()) {
        return { kind: "navigate", to: "/auth" };
      }

      const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
        if (event === "PASSWORD_RECOVERY") {
          isRecovery = true;
        }
      });

      try {
        if (code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) {
            const { data: sessionData } = await supabase.auth.getSession().catch(() => ({
              data: { session: null },
            }));
            if (!sessionData.session) {
              return {
                kind: "error",
                error: isRecovery
                  ? {
                      title: "Reset link expired or invalid",
                      message:
                        exchangeError.message ||
                        "This password reset link may have expired or already been used. Request a new one to continue.",
                      actionTo: "/forgot-password",
                      actionLabel: "Request a new reset link",
                    }
                  : {
                      title: "Google sign-in couldn't be completed",
                      message:
                        exchangeError.message ||
                        "The temporary sign-in code from Google could not be verified. Please try signing in again.",
                    },
              };
            }
          }
        } else {
          const otp = parseCallbackOtpParams(search);
          if (otp?.type === "recovery") {
            isRecovery = true;
          }
          if (otp) {
            const { error: otpError } = await supabase.auth.verifyOtp({
              token_hash: otp.tokenHash,
              type: otp.type,
            });
            if (otpError) {
              const { data: sessionData } = await supabase.auth.getSession().catch(() => ({
                data: { session: null },
              }));
              if (!sessionData.session) {
                return {
                  kind: "error",
                  error: isRecovery
                    ? {
                        title: "Reset link expired or invalid",
                        message:
                          otpError.message ||
                          "This password reset link may have expired or already been used. Request a new one to continue.",
                        actionTo: "/forgot-password",
                        actionLabel: "Request a new reset link",
                      }
                    : {
                        title: "Sign-in link couldn't be verified",
                        message:
                          otpError.message || "This sign-in link may have expired or been used.",
                      },
                };
              }
            }
          }
        }
      } finally {
        authSub.subscription.unsubscribe();
      }

      const { data: currentSession } = await supabase.auth.getSession().catch(() => ({
        data: { session: null },
      }));

      if (!currentSession.session) {
        return { kind: "navigate", to: "/auth" };
      }

      // If COOP severed window.opener during popup auth, the session is now saved
      // in shared storage so the opener's poll loop can resume; close this tab if allowed.
      if (isPopup && !canPostToOpener) {
        try {
          window.close();
        } catch {
          // fall through to normal routing if browser blocks closing
        }
      }

      if (isGmailConnect) {
        if (active) setStatusLabel("Connecting Gmail draft permission...");
        const pendingGmail = consumePendingGmailConnect();
        const poId = params.get("po")?.trim() || pendingGmail?.poId || undefined;
        try {
          const syncOutcome = await syncSessionGmailGrantToServer();
          const gmailReady = syncOutcome.status === "connected" ? "1" : "pending";
          if (syncOutcome.status === "error") {
            toast.error(syncOutcome.message);
          }
          return {
            kind: "navigate",
            to: "/purchase-orders",
            search: {
              ...(poId ? { po: poId } : {}),
              gmail_ready: gmailReady,
            },
          };
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not finish connecting Gmail.");
          return {
            kind: "navigate",
            to: "/purchase-orders",
            search: {
              ...(poId ? { po: poId } : {}),
              gmail_ready: "pending",
            },
          };
        }
      }

      const inviteToken = isInviteToken(inviteParam) ? inviteParam : readAndClearStoredInvite();
      if (inviteToken) {
        if (isInviteToken(inviteParam)) {
          clearStoredInvite();
        }
        return {
          kind: "navigate",
          to: "/invite/$token",
          params: { token: inviteToken },
        };
      }

      if (isRecovery) {
        return { kind: "navigate", to: "/reset-password" };
      }

      const dest = await postAuthDestination().catch(() => "/auth" as const);
      return { kind: "navigate", to: dest };
    };

    if (!callbackPromiseRef.current) {
      callbackPromiseRef.current = finish().catch((err): CallbackOutcome => ({
        kind: "error",
        error: {
          title: "Could not complete sign in",
          message:
            err instanceof Error
              ? err.message
              : "Something interrupted your sign-in. Please try again.",
        },
      }));
    }

    void callbackPromiseRef.current.then((outcome) => {
      if (!active) return;
      if (outcome.kind === "error") {
        setErrorState(outcome.error);
        return;
      }
      if (outcome.kind === "done") {
        if (outcome.statusLabel) setStatusLabel(outcome.statusLabel);
        return;
      }
      void navigate({
        to: outcome.to as never,
        ...(outcome.params ? { params: outcome.params as never } : {}),
        ...(outcome.search ? { search: outcome.search as never } : {}),
        replace: true,
      });
    });

    return () => {
      active = false;
    };
  }, [navigate]);

  if (errorState) {
    return (
      <div className="public-jakarta flex min-h-dvh items-center justify-center bg-background px-5 py-10">
        <div className="w-full max-w-[440px] space-y-5">
          <div className="flex justify-center">
            <BrandIdentity />
          </div>
          <GroupCard className="space-y-4 p-6">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertCircle className="size-5" />
              </div>
              <div className="space-y-1">
                <h1 className="text-base font-bold text-foreground">{errorState.title}</h1>
                <p className="text-sm text-muted-foreground">{errorState.message}</p>
                {errorState.traceId && (
                  <p className="pt-1 text-xs text-muted-foreground">
                    Reference: {errorState.traceId}
                  </p>
                )}
              </div>
            </div>
            <Link
              to={errorState.actionTo ?? "/auth"}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              {errorState.actionTo === "/forgot-password" ? null : <ArrowLeft className="size-4" />}
              <span>{errorState.actionLabel ?? "Back to sign in"}</span>
            </Link>
            {errorState.actionTo === "/forgot-password" && (
              <Link
                to="/auth"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted/60"
              >
                <ArrowLeft className="size-4" />
                <span>Back to sign in</span>
              </Link>
            )}
          </GroupCard>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5">
      <ShopLoadingState label={statusLabel} />
    </div>
  );
}

export const Route = createFileRoute("/auth_/callback")({
  component: CallbackHandler,
});
