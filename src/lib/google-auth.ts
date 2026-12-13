import { toast } from "sonner";

import { lovable } from "@/integrations/lovable";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { postAuthDestination } from "@/lib/post-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";

export type GoogleOAuthResult = Awaited<ReturnType<typeof lovable.auth.signInWithOAuth>>;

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
    deps.signInWithGoogle ?? ((opts) => lovable.auth.signInWithOAuth("google", opts));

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
