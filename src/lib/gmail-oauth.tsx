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
 * Exact set of approved Gmail OAuth scopes configured for this project.
 * Keep strictly in sync with the OAuth configuration.
 */
export const GMAIL_OAUTH_SCOPES = [
  "https://mail.google.com/",
  "https://www.googleapis.com/auth/gmail.addons.current.action.compose",
  "https://www.googleapis.com/auth/gmail.addons.current.message.action",
  "https://www.googleapis.com/auth/gmail.addons.current.message.metadata",
  "https://www.googleapis.com/auth/gmail.addons.current.message.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.insert",
  "https://www.googleapis.com/auth/gmail.labels",
  "https://www.googleapis.com/auth/gmail.metadata",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.settings.basic",
  "https://www.googleapis.com/auth/gmail.settings.sharing",
] as const;

export type GmailConnectionStatus = "disconnected" | "connecting" | "connected" | "needs_reconnect";

export type GmailAuthContextValue = {
  status: GmailConnectionStatus;
  connectedEmail: string | null;
  accessToken: string | null;
  isBusy: boolean;
  error: string | null;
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

function buildGoogleGmailProvider(loginHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_OAUTH_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: "select_account",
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
    if (typeof window === "undefined") return null;
    if (connectingRef.current) return null;
    connectingRef.current = true;
    setError(null);
    setStatus("connecting");
    try {
      const auth = getFirebaseAuthInstance();
      const provider = buildGoogleGmailProvider(hint ?? authUserEmailRef.current);
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken?.trim() || null;

      if (!token) {
        clearMemorySession();
        setAccessToken(null);
        setConnectedEmail(result.user.email ?? null);
        setStatus("needs_reconnect");
        setError(
          "Google sign-in succeeded, but no Gmail access token was returned. Please reconnect and allow Gmail access.",
        );
        return null;
      }

      let resolvedEmail = result.user.email ?? null;
      try {
        const profile = await fetchGmailProfile(token);
        if (profile.emailAddress) {
          resolvedEmail = profile.emailAddress;
        }
      } catch (profileErr) {
        if (isGmailReconnectError(profileErr)) {
          clearMemorySession();
          setAccessToken(null);
          setStatus("needs_reconnect");
          setError(
            "Gmail permission was not granted. Click Reconnect and approve Gmail access to send emails.",
          );
          return null;
        }
      }

      memoryAccessToken = token;
      memoryConnectedEmail = resolvedEmail;
      authUserEmailRef.current = resolvedEmail;
      setAccessToken(token);
      setConnectedEmail(resolvedEmail);
      setStatus("connected");
      setError(null);
      return token;
    } catch (err) {
      const message = formatGoogleAuthError(err);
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

  const clearError = useCallback(() => setError(null), []);

  const markUnauthorized = useCallback((message?: string) => {
    memoryAccessToken = null;
    setAccessToken(null);
    setStatus("needs_reconnect");
    setError(message ?? "Your Gmail session expired. Reconnect your Google account to continue.");
  }, []);

  const handleApiError = useCallback(
    (err: unknown): boolean => {
      if (isGmailReconnectError(err)) {
        markUnauthorized(
          err instanceof Error ? err.message : "Your Gmail session expired. Reconnect to continue.",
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
