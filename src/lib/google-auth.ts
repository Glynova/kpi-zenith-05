import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { getSupabaseProjectCheck } from "@/lib/env";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";
import { postAuthDestination } from "@/lib/post-auth";
import { readReferralCode, sanitizeReferralHint } from "@/lib/referral-storage";
import { isSupabaseConfigured } from "@/lib/shop-store";

export type GoogleOAuthResult = {
  error: Error | null;
  redirected?: true;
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

export const GOOGLE_OAUTH_POPUP_MESSAGE_TYPES = {
  CODE: "DARAVEN_OAUTH_CODE",
  ERROR: "DARAVEN_OAUTH_ERROR",
} as const;

export const GOOGLE_OAUTH_POPUP_NAME = "daraven_google_auth";
export const PENDING_OAUTH_NEXT_KEY = "daraven_pending_oauth_next";
const GOOGLE_OAUTH_POPUP_TIMEOUT_MS = 3 * 60 * 1000;
const GOOGLE_OAUTH_POPUP_POLL_MS = 400;

export const ALLOWED_OAUTH_NEXT_PATHS = [
  "/affiliate",
  "/affiliate/signup",
  "/dashboard",
  "/onboarding",
  "/cashier-home",
  "/time-clock",
  "/billing",
] as const;

export type AllowedOAuthNextPath = (typeof ALLOWED_OAUTH_NEXT_PATHS)[number];

/** Restricts OAuth return paths to an exact allowlist of internal relative routes. */
export function sanitizeOAuthNextPath(raw: string | null | undefined): AllowedOAuthNextPath | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || /[\\\s]/.test(trimmed)) {
    return null;
  }
  const pathname = trimmed.split(/[?#]/)[0]?.replace(/\/+$/, "") || "/";
  return (ALLOWED_OAUTH_NEXT_PATHS as readonly string[]).includes(pathname)
    ? (pathname as AllowedOAuthNextPath)
    : null;
}

export function storePendingOAuthNext(next: string | null | undefined): void {
  if (typeof window === "undefined") return;
  const safe = sanitizeOAuthNextPath(next);
  try {
    if (safe) {
      window.sessionStorage.setItem(PENDING_OAUTH_NEXT_KEY, safe);
    } else {
      window.sessionStorage.removeItem(PENDING_OAUTH_NEXT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function consumePendingOAuthNext(): AllowedOAuthNextPath | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_OAUTH_NEXT_KEY);
    window.sessionStorage.removeItem(PENDING_OAUTH_NEXT_KEY);
    return sanitizeOAuthNextPath(raw);
  } catch {
    return null;
  }
}

export type GoogleOAuthPopupMessage =
  | {
      type: typeof GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE;
      code: string;
    }
  | {
      type: typeof GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.ERROR;
      code?: string;
      description?: string;
      message: string;
    };

export interface PopupWindowLike {
  closed: boolean;
  location: { href: string };
  close: () => void;
  focus?: () => void;
}

export interface StartGoogleSignInDeps {
  isConfigured?: () => boolean;
  origin?: string;
  isIframe?: () => boolean;
  openPopup?: (url: string, target: string, features: string) => PopupWindowLike | null;
  redirectWindow?: (url: string) => void;
  requestOAuthUrl?: (opts: { redirectTo: string }) => Promise<{
    url: string | null;
    error: Error | null;
  }>;
  exchangeCode?: (code: string) => Promise<{ error: Error | null }>;
  checkExistingSession?: () => Promise<boolean>;
  signInWithGoogle?: (opts: { redirect_uri: string }) => Promise<GoogleOAuthResult>;
  getPendingInvite?: () => string | null;
  getPendingRef?: () => string | null;
  getDestination?: () => Promise<
    "/cashier-home" | "/time-clock" | "/dashboard" | "/onboarding" | "/billing"
  >;
  onPreviewSignIn?: () => Promise<GoogleSignInOutcome> | GoogleSignInOutcome;
  onError?: (message: string) => void;
  popupTimeoutMs?: number;
  popupPollMs?: number;
  next?: string | null;
  expectedOAuthOrigin?: string | null;
}

const DEFAULT_UNCONFIGURED_MESSAGE =
  "Supabase connection is not configured for this environment yet.";

const POPUP_BLOCKED_MESSAGE =
  "Popups are blocked in this browser. Please allow popups for this site and try Google sign-in again.";

const POPUP_CLOSED_MESSAGE = "Google sign-in window was closed before finishing.";
const POPUP_TIMEOUT_MESSAGE = "Google sign-in timed out. Please try again.";
const INVALID_OAUTH_URL_MESSAGE =
  "Could not start Google sign-in. Check that Google OAuth is enabled in your Supabase Auth settings.";

function readPendingInviteFromStorage(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const token = window.sessionStorage.getItem(PENDING_INVITE_KEY);
    return isInviteToken(token) ? token : null;
  } catch {
    return null;
  }
}

export function isEmbeddedInIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    // Accessing window.top throws SecurityError when embedded in a cross-origin iframe.
    return true;
  }
}

export function buildGoogleCallbackUrl(
  origin: string,
  opts: {
    invite?: string | null;
    ref?: string | null;
    popup?: boolean;
    next?: string | null;
  } = {},
): string {
  const cleanOrigin = origin.replace(/\/$/, "");
  const params = new URLSearchParams();
  if (isInviteToken(opts.invite)) {
    params.set("invite", opts.invite);
  }
  const cleanRef = sanitizeReferralHint(opts.ref ?? null);
  if (cleanRef) {
    params.set("ref", cleanRef);
  }
  if (opts.popup) {
    params.set("popup", "1");
  }
  const safeNext = sanitizeOAuthNextPath(opts.next);
  if (safeNext) {
    params.set("next", safeNext);
  }
  const query = params.toString();
  return `${cleanOrigin}/auth/callback${query ? `?${query}` : ""}`;
}

export function isAllowedOAuthAuthorizationUrl(
  raw: string | null | undefined,
  expectedOrigin?: string | null,
): raw is string {
  if (!raw || typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (expectedOrigin) {
      const normalizedExpected = new URL(expectedOrigin).origin;
      if (parsed.origin !== normalizedExpected) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function defaultOpenPopup(url: string, target: string, features: string): PopupWindowLike | null {
  if (typeof window === "undefined") return null;
  return window.open(url, target, features) as PopupWindowLike | null;
}

function computePopupFeatures(): string {
  const width = 520;
  const height = 660;
  if (typeof window === "undefined") {
    return `width=${width},height=${height},noopener=no,popup=yes`;
  }
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  return `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes,popup=yes`;
}

async function defaultRequestOAuthUrl(opts: { redirectTo: string }): Promise<{
  url: string | null;
  error: Error | null;
}> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: opts.redirectTo,
      skipBrowserRedirect: true,
    },
  });
  if (error) {
    return { url: null, error: new Error(error.message || "Could not sign in with Google.") };
  }
  return { url: data?.url ?? null, error: null };
}

async function defaultExchangeCode(code: string): Promise<{ error: Error | null }> {
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return { error: error ? new Error(error.message || "Could not finish Google sign-in.") : null };
}

async function defaultCheckExistingSession(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data.session);
  } catch {
    return false;
  }
}

async function runPopupGoogleOAuth(args: {
  origin: string;
  redirectTo: string;
  openPopup: (url: string, target: string, features: string) => PopupWindowLike | null;
  requestOAuthUrl: (opts: { redirectTo: string }) => Promise<{
    url: string | null;
    error: Error | null;
  }>;
  exchangeCode: (code: string) => Promise<{ error: Error | null }>;
  checkExistingSession: () => Promise<boolean>;
  timeoutMs: number;
  pollMs: number;
  expectedOAuthOrigin?: string | null;
}): Promise<GoogleOAuthResult> {
  // Open synchronously inside the click gesture so browsers do not block the popup.
  const popup = args.openPopup("", GOOGLE_OAUTH_POPUP_NAME, computePopupFeatures());
  if (!popup) {
    return { error: new Error(POPUP_BLOCKED_MESSAGE) };
  }

  let authUrl: string | null = null;
  let requestError: Error | null = null;
  try {
    const res = await args.requestOAuthUrl({ redirectTo: args.redirectTo });
    authUrl = res.url;
    requestError = res.error;
  } catch (err) {
    requestError = err instanceof Error ? err : new Error("Could not sign in with Google.");
  }

  if (requestError || !isAllowedOAuthAuthorizationUrl(authUrl, args.expectedOAuthOrigin)) {
    try {
      popup.close();
    } catch {
      // ignore close errors
    }
    return { error: requestError ?? new Error(INVALID_OAUTH_URL_MESSAGE) };
  }

  try {
    popup.location.href = authUrl;
    popup.focus?.();
  } catch {
    try {
      popup.close();
    } catch {
      // ignore close errors
    }
    return { error: new Error(POPUP_BLOCKED_MESSAGE) };
  }

  return new Promise<GoogleOAuthResult>((resolve) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("message", onMessage);
      }
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };

    const finish = (result: GoogleOAuthResult, closePopup = false) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (closePopup) {
        try {
          if (!popup.closed) popup.close();
        } catch {
          // ignore close errors
        }
      }
      resolve(result);
    };

    const onMessage = (event: MessageEvent<unknown>) => {
      // Validate exact same origin and exact popup window reference.
      if (
        event.origin !== args.origin ||
        event.source !== (popup as unknown as MessageEventSource)
      ) {
        return;
      }
      const payload = event.data as Partial<GoogleOAuthPopupMessage> | null;
      if (!payload || typeof payload !== "object") return;

      if (payload.type === GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE) {
        const code = typeof payload.code === "string" ? payload.code.trim() : "";
        if (!code) {
          finish({ error: new Error("Missing authorization code from Google sign-in.") }, true);
          return;
        }
        cleanup();
        try {
          if (!popup.closed) popup.close();
        } catch {
          // ignore close errors
        }
        void args.exchangeCode(code).then(
          (res) => {
            if (res.error) {
              finish({ error: res.error });
            } else {
              finish({ error: null });
            }
          },
          (err) => {
            finish({
              error: err instanceof Error ? err : new Error("Could not finish Google sign-in."),
            });
          },
        );
        return;
      }

      if (payload.type === GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.ERROR) {
        const msg =
          typeof payload.message === "string" && payload.message.trim()
            ? payload.message.trim()
            : "Could not sign in with Google.";
        finish({ error: new Error(msg) }, true);
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("message", onMessage);
    }

    pollTimer = setInterval(() => {
      if (!popup.closed) return;
      cleanup();
      // If COOP severed window.opener, the popup may have completed the session in shared storage.
      void args.checkExistingSession().then(
        (hasSession) => {
          if (hasSession) {
            finish({ error: null });
          } else {
            finish({ error: new Error(POPUP_CLOSED_MESSAGE) });
          }
        },
        () => finish({ error: new Error(POPUP_CLOSED_MESSAGE) }),
      );
    }, args.pollMs);

    timeoutTimer = setTimeout(() => {
      finish({ error: new Error(POPUP_TIMEOUT_MESSAGE) }, true);
    }, args.timeoutMs);
  });
}

async function runRedirectGoogleOAuth(args: {
  redirectTo: string;
  requestOAuthUrl: (opts: { redirectTo: string }) => Promise<{
    url: string | null;
    error: Error | null;
  }>;
  redirectWindow: (url: string) => void;
  expectedOAuthOrigin?: string | null;
}): Promise<GoogleOAuthResult> {
  const { url, error } = await args.requestOAuthUrl({ redirectTo: args.redirectTo });
  if (error) {
    return { error };
  }
  if (!isAllowedOAuthAuthorizationUrl(url, args.expectedOAuthOrigin)) {
    return { error: new Error(INVALID_OAUTH_URL_MESSAGE) };
  }
  args.redirectWindow(url);
  return { error: null, redirected: true };
}

export async function startGoogleSignIn(
  navigate: GoogleSignInNavigator,
  deps: StartGoogleSignInDeps = {},
): Promise<GoogleSignInOutcome> {
  const isConfigured = deps.isConfigured ?? isSupabaseConfigured;
  const onError = deps.onError ?? ((message: string) => toast.error(message));

  if (!isConfigured()) {
    if (deps.onPreviewSignIn) {
      return deps.onPreviewSignIn();
    }
    onError(DEFAULT_UNCONFIGURED_MESSAGE);
    return { status: "unconfigured" };
  }

  const origin =
    deps.origin ?? (typeof window !== "undefined" ? window.location.origin : "https://daraven.com");
  const getPendingInvite = deps.getPendingInvite ?? readPendingInviteFromStorage;
  const pendingInvite = getPendingInvite();
  const getPendingRef = deps.getPendingRef ?? readReferralCode;
  const pendingRef = getPendingRef();
  const inIframe = deps.isIframe ? deps.isIframe() : isEmbeddedInIframe();

  const safeNext = sanitizeOAuthNextPath(deps.next);
  storePendingOAuthNext(safeNext);

  const redirectUri = buildGoogleCallbackUrl(origin, {
    invite: pendingInvite,
    ref: pendingRef,
    popup: !deps.signInWithGoogle && inIframe,
    next: safeNext,
  });

  const projectCheck =
    !deps.requestOAuthUrl && !deps.signInWithGoogle ? getSupabaseProjectCheck() : null;
  if (projectCheck?.mismatch) {
    const message = `Google sign-in is restricted to Supabase project ${projectCheck.expectedProjectId}. Update VITE_SUPABASE_URL and SUPABASE_URL in Settings > Secrets.`;
    onError(message);
    return { status: "error", message };
  }
  const expectedOAuthOrigin =
    deps.expectedOAuthOrigin !== undefined
      ? deps.expectedOAuthOrigin
      : (projectCheck?.origin ?? null);

  let result: GoogleOAuthResult;
  try {
    if (deps.signInWithGoogle) {
      result = await deps.signInWithGoogle({ redirect_uri: redirectUri });
    } else if (inIframe) {
      result = await runPopupGoogleOAuth({
        origin: origin.replace(/\/$/, ""),
        redirectTo: redirectUri,
        openPopup: deps.openPopup ?? defaultOpenPopup,
        requestOAuthUrl: deps.requestOAuthUrl ?? defaultRequestOAuthUrl,
        exchangeCode: deps.exchangeCode ?? defaultExchangeCode,
        checkExistingSession: deps.checkExistingSession ?? defaultCheckExistingSession,
        timeoutMs: deps.popupTimeoutMs ?? GOOGLE_OAUTH_POPUP_TIMEOUT_MS,
        pollMs: deps.popupPollMs ?? GOOGLE_OAUTH_POPUP_POLL_MS,
        expectedOAuthOrigin,
      });
    } else {
      result = await runRedirectGoogleOAuth({
        redirectTo: redirectUri,
        requestOAuthUrl: deps.requestOAuthUrl ?? defaultRequestOAuthUrl,
        expectedOAuthOrigin,
        redirectWindow:
          deps.redirectWindow ??
          ((url: string) => {
            if (typeof window !== "undefined") {
              window.location.assign(url);
            }
          }),
      });
    }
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

  if (isInviteToken(pendingInvite)) {
    await navigate({
      to: "/invite/$token",
      params: { token: pendingInvite },
      replace: true,
    });
    return { status: "navigated", destination: `/invite/${pendingInvite}` };
  }

  const returnTarget = safeNext ?? consumePendingOAuthNext();
  if (returnTarget) {
    await navigate({ to: returnTarget, replace: true });
    return { status: "navigated", destination: returnTarget };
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
