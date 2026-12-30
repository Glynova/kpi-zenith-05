import { supabase } from "@/integrations/supabase/client";
import type { GmailConnectorStatus } from "@/lib/gmail-connector.server";
import {
  disconnectGmailBrokerConnection,
  getGmailConnectorStatus,
  saveGmailBrokerConnection,
} from "@/lib/gmail-connector.functions";
import { hasConfiguredSupabaseEnv } from "@/lib/env";

const GMAIL_CONNECT_CONTEXT_KEY = "daraven.gmailConnectContext";
const GMAIL_CONNECT_TTL_MS = 10 * 60 * 1000;
const GMAIL_COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose";

export type PendingGmailConnectContext = {
  poId: string | null;
  startedAt: number;
};

export type StartGmailBrokerConnectOutcome =
  | { status: "unconfigured"; message: string }
  | { status: "redirected" }
  | { status: "connected"; statusInfo: GmailConnectorStatus }
  | { status: "no_grant"; message: string; statusInfo?: GmailConnectorStatus }
  | { status: "error"; message: string };

export function markPendingGmailConnect(poId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const payload: PendingGmailConnectContext = {
      poId: poId?.trim() || null,
      startedAt: Date.now(),
    };
    window.sessionStorage.setItem(GMAIL_CONNECT_CONTEXT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage unavailability in restricted browser profiles
  }
}

export function peekPendingGmailConnect(): PendingGmailConnectContext | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(GMAIL_CONNECT_CONTEXT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingGmailConnectContext>;
    if (!parsed || typeof parsed.startedAt !== "number") return null;
    if (Date.now() - parsed.startedAt > GMAIL_CONNECT_TTL_MS) {
      window.sessionStorage.removeItem(GMAIL_CONNECT_CONTEXT_KEY);
      return null;
    }
    return {
      poId: typeof parsed.poId === "string" && parsed.poId.trim() ? parsed.poId.trim() : null,
      startedAt: parsed.startedAt,
    };
  } catch {
    return null;
  }
}

export function consumePendingGmailConnect(): PendingGmailConnectContext | null {
  const ctx = peekPendingGmailConnect();
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(GMAIL_CONNECT_CONTEXT_KEY);
    } catch {
      // Ignore storage error
    }
  }
  return ctx;
}

export async function fetchUserGmailStatus(): Promise<GmailConnectorStatus> {
  if (!hasConfiguredSupabaseEnv()) {
    return {
      configured: false,
      connected: false,
      email: null,
      mode: "unconfigured",
      scope: null,
      gatewayConfigured: false,
      reason: "Preview mode is running without a live cloud connection.",
    };
  }
  try {
    return await getGmailConnectorStatus();
  } catch (err) {
    return {
      configured: false,
      connected: false,
      email: null,
      mode: "unconfigured",
      scope: null,
      gatewayConfigured: false,
      reason: err instanceof Error ? err.message : "Could not check Gmail connector status.",
    };
  }
}

export async function disconnectUserGmail(): Promise<void> {
  if (!hasConfiguredSupabaseEnv()) return;
  await disconnectGmailBrokerConnection();
}

export async function syncSessionGmailGrantToServer(
  sessionOverride?: {
    provider_token?: string | null;
    provider_refresh_token?: string | null;
    user?: { email?: string | null } | null;
  } | null,
): Promise<StartGmailBrokerConnectOutcome> {
  if (!hasConfiguredSupabaseEnv()) {
    return {
      status: "unconfigured",
      message: "Gmail OAuth requires a configured Supabase environment.",
    };
  }

  let session = sessionOverride ?? null;
  if (!session) {
    const { data } = await supabase.auth.getSession();
    session = data.session as typeof session;
  }

  const providerToken = session?.provider_token ?? null;
  const providerRefreshToken = session?.provider_refresh_token ?? null;
  const googleEmail = session?.user?.email ?? null;

  const statusInfo = await saveGmailBrokerConnection({
    data: {
      providerToken,
      providerRefreshToken,
      googleEmail,
      scope: GMAIL_COMPOSE_SCOPE,
      useGatewayProbe: false,
    },
  });

  if (statusInfo.connected) {
    return { status: "connected", statusInfo };
  }

  return {
    status: "no_grant",
    statusInfo,
    message:
      statusInfo.reason ||
      "Google sign-in succeeded, but Gmail draft permission is not active yet. Use Gmail web compose below.",
  };
}

export type GmailOAuthResult = {
  error: Error | null;
  redirected?: true;
  tokens?: { access_token: string; refresh_token: string };
};

export type StartLovableGmailConnectDeps = {
  isConfigured?: () => boolean;
  origin?: string;
  signInWithOAuth?: (
    provider: "google",
    opts?: { redirect_uri?: string; extraParams?: Record<string, string> },
  ) => Promise<GmailOAuthResult>;
  syncGrant?: typeof syncSessionGmailGrantToServer;
};

async function startSupabaseGmailOAuth(
  _provider: "google",
  opts?: { redirect_uri?: string; extraParams?: Record<string, string> },
): Promise<GmailOAuthResult> {
  const { scopes, ...queryParams } = opts?.extraParams ?? {};
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: opts?.redirect_uri,
      scopes: scopes ?? GMAIL_COMPOSE_SCOPE,
      queryParams: {
        access_type: "offline",
        prompt: "consent",
        ...queryParams,
      },
    },
  });
  if (error) {
    return { error: new Error(error.message || "Could not connect Gmail via Google.") };
  }
  return { error: null, redirected: true };
}

export async function startLovableGmailConnect(
  poId?: string | null,
  deps: StartLovableGmailConnectDeps = {},
): Promise<StartGmailBrokerConnectOutcome> {
  const isConfigured = deps.isConfigured ?? hasConfiguredSupabaseEnv;
  if (!isConfigured()) {
    return {
      status: "unconfigured",
      message:
        "Gmail OAuth is not configured in preview mode. Continue with Gmail web compose below.",
    };
  }

  markPendingGmailConnect(poId);

  const origin =
    deps.origin ?? (typeof window !== "undefined" ? window.location.origin : "https://daraven.com");
  const callbackParams = new URLSearchParams({ gmail_connect: "1" });
  if (poId?.trim()) {
    callbackParams.set("po", poId.trim());
  }
  const redirectUri = `${origin.replace(/\/$/, "")}/auth/callback?${callbackParams.toString()}`;
  const signInWithOAuth = deps.signInWithOAuth ?? startSupabaseGmailOAuth;

  try {
    const result = await signInWithOAuth("google", {
      redirect_uri: redirectUri,
      extraParams: {
        scopes: GMAIL_COMPOSE_SCOPE,
        scope: `openid email profile ${GMAIL_COMPOSE_SCOPE}`,
        access_type: "offline",
        prompt: "consent",
      },
    });

    if (result && "redirected" in result && result.redirected) {
      return { status: "redirected" };
    }

    if (result?.error) {
      consumePendingGmailConnect();
      return {
        status: "error",
        message: result.error.message || "Could not connect Gmail with Google.",
      };
    }

    const syncGrant = deps.syncGrant ?? syncSessionGmailGrantToServer;
    const syncOutcome = await syncGrant();
    consumePendingGmailConnect();
    return syncOutcome;
  } catch (err) {
    consumePendingGmailConnect();
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Could not connect Gmail with Google.",
    };
  }
}

export const startGmailConnect = startLovableGmailConnect;
