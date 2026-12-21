import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type Auth,
} from "firebase/auth";

import firebaseConfig from "../../firebase-applet-config.json";
import { fetchGmailProfile, isGmailReconnectError } from "@/lib/gmail-api";

/**
 * Minimum Gmail OAuth scope required to create and update formatted HTML drafts.
 * Keep strictly in sync with the OAuth configuration.
 */
export const GMAIL_OAUTH_SCOPES = ["https://www.googleapis.com/auth/gmail.compose"] as const;

export type GmailConnectionStatus = "disconnected" | "connecting" | "connected" | "needs_reconnect";

export type GmailAuthContextValue = {
  status: GmailConnectionStatus;
  connectedEmail: string | null;
  accessToken: string | null;
  isBusy: boolean;
  error: string | null;
  getLastError: () => string | null;
  connect: () => Promise<string | null>;
  reconnect: () => Promise<string | null>;
  disconnect: () => Promise<void>;
  clearError: () => void;
  markUnauthorized: (message?: string) => void;
  handleApiError: (err: unknown) => boolean;
};

const GmailAuthContext = createContext<GmailAuthContextValue | null>(null);

// Access token lives strictly in JS memory — never localStorage or sessionStorage.
let memoryAccessToken: string | null = null;
let memoryConnectedEmail: string | null = null;
let memoryLastAuthError: string | null = null;
let memoryNeedsConsentPrompt = false;
let cachedFirebaseApp: FirebaseApp | null = null;
let cachedFirebaseAuth: Auth | null = null;

function isConfiguredFirebaseConfig(): boolean {
  return Boolean(
    firebaseConfig &&
    typeof firebaseConfig.apiKey === "string" &&
    firebaseConfig.apiKey.trim() &&
    typeof firebaseConfig.authDomain === "string" &&
    firebaseConfig.authDomain.trim() &&
    typeof firebaseConfig.projectId === "string" &&
    firebaseConfig.projectId.trim(),
  );
}

function getFirebaseAuthInstance(): Auth {
  if (cachedFirebaseAuth) return cachedFirebaseAuth;
  if (!isConfiguredFirebaseConfig()) {
    throw new Error("Google sign-in is not configured for this workspace yet.");
  }
  cachedFirebaseApp =
    cachedFirebaseApp ?? (getApps().length > 0 ? getApp() : initializeApp(firebaseConfig));
  cachedFirebaseAuth = getAuth(cachedFirebaseApp);
  return cachedFirebaseAuth;
}

function buildGoogleGmailProvider(
  loginHint?: string | null,
  forceConsent = false,
): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_OAUTH_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: forceConsent ? "consent select_account" : "select_account",
    ...(loginHint ? { login_hint: loginHint } : {}),
  });
  return provider;
}

function clearMemorySession() {
  memoryAccessToken = null;
  memoryConnectedEmail = null;
}

function formatGoogleAuthError(err: unknown): string {
  const code =
    err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code) : "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return "Google sign-in window was closed before finishing.";
  }
  if (code === "auth/popup-blocked") {
    return "Your browser blocked the Google sign-in popup. Allow popups for this site and try again.";
  }
  if (code === "auth/network-request-failed") {
    return "Network error while contacting Google. Check your connection and try again.";
  }
  if (code === "auth/unauthorized-domain") {
    return "This domain is not yet authorized for Google sign-in.";
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return "Could not connect your Gmail account. Please try again.";
}

export function GmailAuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GmailConnectionStatus>(() =>
    memoryAccessToken ? "connected" : "disconnected",
  );
  const [connectedEmail, setConnectedEmail] = useState<string | null>(() => memoryConnectedEmail);
  const [accessToken, setAccessToken] = useState<string | null>(() => memoryAccessToken);
  const [error, setError] = useState<string | null>(null);
  const authUserEmailRef = useRef<string | null>(null);
  const connectingRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || !isConfiguredFirebaseConfig()) return;
    let unsubscribe: (() => void) | undefined;
    try {
      const auth = getFirebaseAuthInstance();
      unsubscribe = onAuthStateChanged(auth, (user) => {
        if (!user) {
          authUserEmailRef.current = null;
          clearMemorySession();
          setAccessToken(null);
          setConnectedEmail(null);
          setStatus("disconnected");
          return;
        }
        authUserEmailRef.current = user.email ?? null;
        if (memoryAccessToken) {
          setAccessToken(memoryAccessToken);
          setConnectedEmail(memoryConnectedEmail ?? user.email ?? null);
          setStatus("connected");
        } else {
          setConnectedEmail(user.email ?? null);
          setAccessToken(null);
          setStatus("needs_reconnect");
        }
      });
    } catch {
      // Keep disconnected gracefully if Firebase cannot initialize in SSR/test environments.
    }
    return () => {
      unsubscribe?.();
    };
  }, []);

  const performConnect = useCallback(async (hint?: string | null): Promise<string | null> => {
    if (typeof window === "undefined") {
      memoryLastAuthError = "Google sign-in is only available in the browser.";
      return null;
    }
    if (connectingRef.current) {
      memoryLastAuthError = "A Google sign-in window is already open. Finish or close it first.";
      return null;
    }
    connectingRef.current = true;
    memoryLastAuthError = null;
    setError(null);
    setStatus("connecting");
    try {
      const auth = getFirebaseAuthInstance();
      const provider = buildGoogleGmailProvider(
        hint ?? authUserEmailRef.current,
        memoryNeedsConsentPrompt,
      );
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken?.trim() || null;

      if (!token) {
        clearMemorySession();
        memoryNeedsConsentPrompt = true;
        const msg =
          "Google sign-in finished, but no Gmail draft access token was returned. Click Send again and approve Gmail draft permission.";
        memoryLastAuthError = msg;
        setAccessToken(null);
        setConnectedEmail(result.user.email ?? null);
        setStatus("needs_reconnect");
        setError(msg);
        return null;
      }

      // Best-effort profile enrichment: never discard a valid gmail.compose token
      // if /users/me/profile returns 403 or is unavailable under compose-only scope.
      let resolvedEmail = result.user.email ?? null;
      try {
        const profile = await fetchGmailProfile(token);
        if (profile.emailAddress) {
          resolvedEmail = profile.emailAddress;
        }
      } catch {
        // Keep token active and use the signed-in Google account email.
      }

      memoryAccessToken = token;
      memoryConnectedEmail = resolvedEmail;
      memoryLastAuthError = null;
      memoryNeedsConsentPrompt = false;
      authUserEmailRef.current = resolvedEmail;
      setAccessToken(token);
      setConnectedEmail(resolvedEmail);
      setStatus("connected");
      setError(null);
      return token;
    } catch (err) {
      const message = formatGoogleAuthError(err);
      memoryLastAuthError = message;
      setError(message);
      setStatus(authUserEmailRef.current ? "needs_reconnect" : "disconnected");
      return null;
    } finally {
      connectingRef.current = false;
    }
  }, []);

  const connect = useCallback(() => performConnect(null), [performConnect]);
  const reconnect = useCallback(
    () => performConnect(connectedEmail ?? authUserEmailRef.current),
    [connectedEmail, performConnect],
  );

  const disconnect = useCallback(async () => {
    setError(null);
    clearMemorySession();
    authUserEmailRef.current = null;
    setAccessToken(null);
    setConnectedEmail(null);
    setStatus("disconnected");
    if (typeof window !== "undefined" && isConfiguredFirebaseConfig()) {
      try {
        const auth = getFirebaseAuthInstance();
        await firebaseSignOut(auth);
      } catch {
        // Memory token is already cleared.
      }
    }
  }, []);

  const clearError = useCallback(() => {
    memoryLastAuthError = null;
    setError(null);
  }, []);

  const getLastError = useCallback(() => memoryLastAuthError, []);

  const markUnauthorized = useCallback((message?: string) => {
    memoryAccessToken = null;
    memoryNeedsConsentPrompt = true;
    const msg =
      message ?? "Your Gmail session expired. Click Send again to reconnect and continue.";
    memoryLastAuthError = msg;
    setAccessToken(null);
    setStatus("needs_reconnect");
    setError(msg);
  }, []);

  const handleApiError = useCallback(
    (err: unknown): boolean => {
      if (isGmailReconnectError(err)) {
        markUnauthorized(
          err instanceof Error
            ? err.message
            : "Your Gmail session expired. Click Send again to reconnect.",
        );
        return true;
      }
      return false;
    },
    [markUnauthorized],
  );

  const value = useMemo<GmailAuthContextValue>(
    () => ({
      status,
      connectedEmail,
      accessToken,
      isBusy: status === "connecting",
      error,
      getLastError,
      connect,
      reconnect,
      disconnect,
      clearError,
      markUnauthorized,
      handleApiError,
    }),
    [
      status,
      connectedEmail,
      accessToken,
      error,
      getLastError,
      connect,
      reconnect,
      disconnect,
      clearError,
      markUnauthorized,
      handleApiError,
    ],
  );

  return <GmailAuthContext.Provider value={value}>{children}</GmailAuthContext.Provider>;
}

export function useGmailAuth(): GmailAuthContextValue {
  const ctx = useContext(GmailAuthContext);
  if (!ctx) {
    throw new Error("useGmailAuth must be used inside GmailAuthProvider");
  }
  return ctx;
}
