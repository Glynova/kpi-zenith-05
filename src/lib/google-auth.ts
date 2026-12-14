import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { postAuthDestination } from "@/lib/post-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";

export type GoogleOAuthResult = {
  error: { message?: string } | null;
  redirected?: boolean;
  tokens?: { access_token: string; refresh_token: string };
};

export type GoogleSignInOutcome =
  | { status: "unconfigured" }
  | { status: "error"; message: string }
  | { status: "redirected" }
  | { status: "navigated"; destination: string };

export type GoogleSignInNavigator = (opts: {
  to: string;
  params?: Record<string, string>;
  replace?: boolean;
}) => unknown;

export interface StartGoogleSignInDeps {
  isConfigured?: () => boolean;
  origin?: string;
  signInWithGoogle?: (opts: { redirect_uri: string }) => Promise<GoogleOAuthResult>;
  getPendingInvite?: () => string | null;
  getDestination?: () => Promise<"/dashboard" | "/onboarding" | "/billing">;
  onError?: (message: string) => void;
}

const DEFAULT_UNCONFIGURED_MESSAGE =
  "Supabase connection is not configured for this environment yet.";

function readPendingInviteFromStorage(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const token = window.sessionStorage.getItem(PENDING_INVITE_KEY);
    return isInviteToken(token) ? token : null;
  } catch {
    return null;
  }
}

export async function startGoogleSignIn(
  navigate: GoogleSignInNavigator,
  deps: StartGoogleSignInDeps = {},
): Promise<GoogleSignInOutcome> {
  const isConfigured = deps.isConfigured ?? isSupabaseConfigured;
  const onError = deps.onError ?? ((message: string) => toast.error(message));

  if (!isConfigured()) {
    onError(DEFAULT_UNCONFIGURED_MESSAGE);
    return { status: "unconfigured" };
  }

  const origin =
    deps.origin ?? (typeof window !== "undefined" ? window.location.origin : "https://daraven.com");
  const redirectUri = `${origin.replace(/\/$/, "")}/auth/callback`;
  const signInWithGoogle =
    deps.signInWithGoogle ??
    (async (opts: { redirect_uri: string }): Promise<GoogleOAuthResult> => {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: opts.redirect_uri,
        },
      });
      if (error) {
        return { error };
      }
      return { error: null, redirected: true };
    });

  let result: GoogleOAuthResult;
  try {
    result = await signInWithGoogle({ redirect_uri: redirectUri });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not sign in with Google.";
    onError(message);
    return { status: "error", message };
  }

  if (result?.error) {
    const message = result.error.message || "Could not sign in with Google.";
    onError(message);
    return { status: "error", message };
  }

  if (result && "redirected" in result && result.redirected) {
    return { status: "redirected" };
  }

  const getPendingInvite = deps.getPendingInvite ?? readPendingInviteFromStorage;
  const pendingInvite = getPendingInvite();
  if (isInviteToken(pendingInvite)) {
    await navigate({
      to: "/invite/$token",
      params: { token: pendingInvite },
      replace: true,
    });
    return { status: "navigated", destination: `/invite/${pendingInvite}` };
  }

  const getDestination = deps.getDestination ?? postAuthDestination;
  const nextRoute = await getDestination();
  await navigate({ to: nextRoute, replace: true });
  return { status: "navigated", destination: nextRoute };
}

export interface ParsedOAuthCallbackError {
  code: string;
  description: string;
  traceId: string | null;
  title: string;
  message: string;
}

function decodeParam(raw: string | null): string {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw.replace(/\+/g, " ")).trim();
  } catch {
    return raw.replace(/\+/g, " ").trim();
  }
}

export function parseOAuthCallbackError(
  hash: string,
  search: string,
): ParsedOAuthCallbackError | null {
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const searchParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  const rawError = hashParams.get("error") ?? searchParams.get("error");
  const rawErrorCode = hashParams.get("error_code") ?? searchParams.get("error_code");
  const rawDescription =
    hashParams.get("error_description") ?? searchParams.get("error_description");
  const rawTraceId = hashParams.get("trace_id") ?? searchParams.get("trace_id");

  if (!rawError && !rawErrorCode && !rawDescription) {
    return null;
  }

  const code = decodeParam(rawErrorCode || rawError || "oauth_error").toLowerCase();
  const description = decodeParam(rawDescription);
  const traceId = decodeParam(rawTraceId) || null;
  const descLower = description.toLowerCase();

  if (descLower.includes("failed to exchange authorization code")) {
    return {
      code,
      description,
      traceId,
      title: "Google sign-in couldn't be completed",
      message:
        "The temporary sign-in code from Google could not be verified. It may have expired, already been used, or hit a temporary server issue. Please try signing in again.",
    };
  }

  if (code === "access_denied") {
    return {
      code,
      description,
      traceId,
      title: "Google sign-in was cancelled",
      message: "Access was declined before sign-in finished. You can try again or use email.",
    };
  }

  if (code === "temporarily_unavailable") {
    return {
      code,
      description,
      traceId,
      title: "Sign-in service temporarily unavailable",
      message: "Google sign-in is briefly unavailable. Please wait a moment and try again.",
    };
  }

  if (code === "server_error") {
    return {
      code,
      description,
      traceId,
      title: "Google sign-in encountered an error",
      message:
        description ||
        "We couldn't finish signing you in with Google right now. Please try again or use email.",
    };
  }

  return {
    code,
    description,
    traceId,
    title: "Could not sign in with Google",
    message:
      description || "Something interrupted your Google sign-in. Please try again or use email.",
  };
}
