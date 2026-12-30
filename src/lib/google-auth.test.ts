import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildGoogleCallbackUrl,
  GOOGLE_OAUTH_POPUP_MESSAGE_TYPES,
  isAllowedOAuthAuthorizationUrl,
  isEmbeddedInIframe,
  parseOAuthCallbackError,
  startGoogleSignIn,
  type PopupWindowLike,
} from "./google-auth";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildGoogleCallbackUrl", () => {
  it("builds a clean /auth/callback URL without trailing slash duplication", () => {
    expect(buildGoogleCallbackUrl("https://daraven.com/")).toBe(
      "https://daraven.com/auth/callback",
    );
  });

  it("preserves valid invite token, referral hint, and popup flag", () => {
    const token = "b".repeat(64);
    expect(
      buildGoogleCallbackUrl("https://preview.example.com", {
        invite: token,
        ref: "partner123",
        popup: true,
      }),
    ).toBe(`https://preview.example.com/auth/callback?invite=${token}&ref=partner123&popup=1`);
  });

  it("omits invalid invite tokens", () => {
    expect(
      buildGoogleCallbackUrl("https://daraven.com", {
        invite: "not-a-valid-token",
        popup: false,
      }),
    ).toBe("https://daraven.com/auth/callback");
  });
});

describe("isAllowedOAuthAuthorizationUrl", () => {
  it("allows http and https provider URLs and rejects unsafe schemes", () => {
    expect(isAllowedOAuthAuthorizationUrl("https://accounts.google.com/o/oauth2/v2/auth")).toBe(
      true,
    );
    expect(isAllowedOAuthAuthorizationUrl("http://localhost:54321/auth/v1/authorize")).toBe(true);
    expect(isAllowedOAuthAuthorizationUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedOAuthAuthorizationUrl("")).toBe(false);
    expect(isAllowedOAuthAuthorizationUrl(null)).toBe(false);
  });

  it("enforces expectedOrigin when validating Supabase OAuth authorization URLs", () => {
    expect(
      isAllowedOAuthAuthorizationUrl(
        "https://pjbnnblwmwnijfhgqyeq.supabase.co/auth/v1/authorize?provider=google",
        "https://pjbnnblwmwnijfhgqyeq.supabase.co",
      ),
    ).toBe(true);
    expect(
      isAllowedOAuthAuthorizationUrl(
        "https://evil-project.supabase.co/auth/v1/authorize?provider=google",
        "https://pjbnnblwmwnijfhgqyeq.supabase.co",
      ),
    ).toBe(false);
  });
});

describe("isEmbeddedInIframe", () => {
  it("returns false when window.self === window.top", () => {
    const win = {} as Window;
    Object.assign(win, { self: win, top: win });
    vi.stubGlobal("window", win);
    expect(isEmbeddedInIframe()).toBe(false);
  });

  it("returns true when window.self !== window.top", () => {
    vi.stubGlobal("window", { self: {}, top: {} });
    expect(isEmbeddedInIframe()).toBe(true);
  });

  it("returns true when accessing window.top throws SecurityError", () => {
    const win = { self: {} } as Record<string, unknown>;
    Object.defineProperty(win, "top", {
      get() {
        throw new Error("Blocked cross-origin access");
      },
    });
    vi.stubGlobal("window", win);
    expect(isEmbeddedInIframe()).toBe(true);
  });
});

describe("startGoogleSignIn", () => {
  it("shows setup error and aborts when Supabase is unconfigured", async () => {
    const navigate = vi.fn();
    const onError = vi.fn();
    const signInWithGoogle = vi.fn();

    const outcome = await startGoogleSignIn(navigate, {
      isConfigured: () => false,
      onError,
      signInWithGoogle,
    });

    expect(outcome).toEqual({ status: "unconfigured" });
    expect(onError).toHaveBeenCalledWith(
      "Supabase connection is not configured for this environment yet.",
    );
    expect(signInWithGoogle).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("reports error when managed Google OAuth fails or is cancelled", async () => {
    const navigate = vi.fn();
    const onError = vi.fn();
    const signInWithGoogle = vi.fn(async () => ({
      error: new Error("Sign in was cancelled"),
    }));

    const outcome = await startGoogleSignIn(navigate, {
      isConfigured: () => true,
      origin: "https://daraven.com",
      isIframe: () => false,
      signInWithGoogle,
      onError,
    });

    expect(signInWithGoogle).toHaveBeenCalledWith({
      redirect_uri: "https://daraven.com/auth/callback",
    });
    expect(outcome).toEqual({ status: "error", message: "Sign in was cancelled" });
    expect(onError).toHaveBeenCalledWith("Sign in was cancelled");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("returns redirected without navigating when browser performs full-page redirect", async () => {
    const navigate = vi.fn();
    const onError = vi.fn();
    const signInWithGoogle = vi.fn(async () => ({
      error: null,
      redirected: true as const,
    }));

    const outcome = await startGoogleSignIn(navigate, {
      isConfigured: () => true,
      origin: "https://daraven.com",
      isIframe: () => false,
      signInWithGoogle,
      onError,
    });

    expect(outcome).toEqual({ status: "redirected" });
    expect(onError).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("navigates via postAuthDestination when popup OAuth resolves with session tokens", async () => {
    const navigate = vi.fn();
    const onError = vi.fn();
    const signInWithGoogle = vi.fn(async () => ({
      tokens: { access_token: "at", refresh_token: "rt" },
      error: null,
    }));

    const outcome = await startGoogleSignIn(navigate, {
      isConfigured: () => true,
      origin: "https://preview.example.com",
      isIframe: () => false,
      signInWithGoogle,
      getPendingInvite: () => null,
      getDestination: async () => "/dashboard",
      onError,
    });

    expect(outcome).toEqual({ status: "navigated", destination: "/dashboard" });
    expect(navigate).toHaveBeenCalledWith({ to: "/dashboard", replace: true });
    expect(onError).not.toHaveBeenCalled();
  });

  it("preserves pending staff invite token after popup OAuth completion", async () => {
    const navigate = vi.fn();
    const token = "a".repeat(64);
    const signInWithGoogle = vi.fn(async () => ({
      tokens: { access_token: "at", refresh_token: "rt" },
      error: null,
    }));

    const outcome = await startGoogleSignIn(navigate, {
      isConfigured: () => true,
      origin: "https://daraven.com",
      isIframe: () => false,
      signInWithGoogle,
      getPendingInvite: () => token,
    });

    expect(outcome).toEqual({ status: "navigated", destination: `/invite/${token}` });
    expect(navigate).toHaveBeenCalledWith({
      to: "/invite/$token",
      params: { token },
      replace: true,
    });
  });

  it("uses full-page redirect when outside an iframe and validates provider URL", async () => {
    const navigate = vi.fn();
    const redirectWindow = vi.fn();
    const onError = vi.fn();

    const outcome = await startGoogleSignIn(navigate, {
      isConfigured: () => true,
      origin: "https://daraven.com",
      isIframe: () => false,
      getPendingInvite: () => null,
      getPendingRef: () => "ref42",
      requestOAuthUrl: async ({ redirectTo }) => {
        expect(redirectTo).toBe("https://daraven.com/auth/callback?ref=ref42");
        return {
          url: "https://new-proj.supabase.co/auth/v1/authorize?provider=google",
          error: null,
        };
      },
      redirectWindow,
      onError,
    });

    expect(outcome).toEqual({ status: "redirected" });
    expect(redirectWindow).toHaveBeenCalledWith(
      "https://new-proj.supabase.co/auth/v1/authorize?provider=google",
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports a clear error when redirect OAuth URL is missing", async () => {
    const navigate = vi.fn();
    const redirectWindow = vi.fn();
    const onError = vi.fn();

    const outcome = await startGoogleSignIn(navigate, {
      isConfigured: () => true,
      origin: "https://daraven.com",
      isIframe: () => false,
      requestOAuthUrl: async () => ({ url: null, error: null }),
      redirectWindow,
      onError,
    });

    expect(outcome.status).toBe("error");
    expect(redirectWindow).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalled();
  });

  it("opens a popup inside iframes, ignores untrusted messages, and exchanges the PKCE code", async () => {
    const listeners = new Set<(event: MessageEvent<unknown>) => void>();
    vi.stubGlobal("window", {
      addEventListener: (_type: string, fn: (event: MessageEvent<unknown>) => void) =>
        listeners.add(fn),
      removeEventListener: (_type: string, fn: (event: MessageEvent<unknown>) => void) =>
        listeners.delete(fn),
      screenX: 0,
      screenY: 0,
      outerWidth: 1280,
      outerHeight: 720,
    });

    const popup: PopupWindowLike = {
      closed: false,
      location: { href: "" },
      close: vi.fn(() => {
        popup.closed = true;
      }),
      focus: vi.fn(),
    };
    const openPopup = vi.fn(() => popup);
    const exchangeCode = vi.fn(async () => ({ error: null }));
    const navigate = vi.fn();
    const onError = vi.fn();
    const origin = "https://ais-dev.example.run.app";

    const promise = startGoogleSignIn(navigate, {
      isConfigured: () => true,
      origin,
      isIframe: () => true,
      openPopup,
      getPendingInvite: () => null,
      getPendingRef: () => null,
      requestOAuthUrl: async ({ redirectTo }) => {
        expect(redirectTo).toBe(`${origin}/auth/callback?popup=1`);
        return {
          url: "https://new-proj.supabase.co/auth/v1/authorize?provider=google",
          error: null,
        };
      },
      exchangeCode,
      checkExistingSession: async () => false,
      getDestination: async () => "/onboarding",
      onError,
      popupPollMs: 500,
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(openPopup).toHaveBeenCalledTimes(1);
    expect(popup.location.href).toBe(
      "https://new-proj.supabase.co/auth/v1/authorize?provider=google",
    );

    // Wrong origin and wrong source must be ignored
    for (const fn of listeners) {
      fn({
        origin: "https://evil.example.com",
        source: popup as unknown as MessageEventSource,
        data: { type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE, code: "bad-origin" },
      } as MessageEvent<unknown>);
      fn({
        origin,
        source: {} as MessageEventSource,
        data: { type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE, code: "bad-source" },
      } as MessageEvent<unknown>);
    }
    expect(exchangeCode).not.toHaveBeenCalled();

    // Legitimate same-origin message from the opened popup completes sign-in
    for (const fn of listeners) {
      fn({
        origin,
        source: popup as unknown as MessageEventSource,
        data: { type: GOOGLE_OAUTH_POPUP_MESSAGE_TYPES.CODE, code: "valid-pkce-code" },
      } as MessageEvent<unknown>);
    }

    const outcome = await promise;
    expect(exchangeCode).toHaveBeenCalledWith("valid-pkce-code");
    expect(popup.closed).toBe(true);
    expect(outcome).toEqual({ status: "navigated", destination: "/onboarding" });
    expect(navigate).toHaveBeenCalledWith({ to: "/onboarding", replace: true });
    expect(onError).not.toHaveBeenCalled();
  });

  it("returns a helpful error when popup is blocked inside an iframe", async () => {
    const navigate = vi.fn();
    const onError = vi.fn();
    const requestOAuthUrl = vi.fn();

    const outcome = await startGoogleSignIn(navigate, {
      isConfigured: () => true,
      origin: "https://ais-dev.example.run.app",
      isIframe: () => true,
      openPopup: () => null,
      requestOAuthUrl,
      onError,
    });

    expect(outcome.status).toBe("error");
    expect(requestOAuthUrl).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/popups are blocked/i));
  });

  it("recovers when popup closes manually without an active session", async () => {
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      screenX: 0,
      screenY: 0,
      outerWidth: 1280,
      outerHeight: 720,
    });

    const popup: PopupWindowLike = {
      closed: false,
      location: { href: "" },
      close: vi.fn(),
    };
    const onError = vi.fn();

    const promise = startGoogleSignIn(vi.fn(), {
      isConfigured: () => true,
      origin: "https://ais-dev.example.run.app",
      isIframe: () => true,
      openPopup: () => popup,
      requestOAuthUrl: async () => ({
        url: "https://new-proj.supabase.co/auth/v1/authorize",
        error: null,
      }),
      checkExistingSession: async () => false,
      onError,
      popupPollMs: 15,
    });

    setTimeout(() => {
      popup.closed = true;
    }, 20);

    const outcome = await promise;
    expect(outcome.status).toBe("error");
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/closed before finishing/i));
  });
});

describe("parseOAuthCallbackError", () => {
  it("parses hash fragment exchange failures and preserves trace_id", () => {
    const parsed = parseOAuthCallbackError(
      "#error=server_error&error_description=failed+to+exchange+authorization+code&state=35a3fe2d4123f730f2688d34660ac8d4&trace_id=4ae3702d0252000c1627cb0526d156ef",
      "",
    );

    expect(parsed).toEqual({
      code: "server_error",
      description: "failed to exchange authorization code",
      traceId: "4ae3702d0252000c1627cb0526d156ef",
      title: "Google sign-in couldn't be completed",
      message:
        "The temporary sign-in code from Google could not be verified. It may have expired, already been used, or hit a temporary server issue. Please try signing in again.",
    });
  });

  it("parses query string access_denied errors", () => {
    const parsed = parseOAuthCallbackError(
      "",
      "?error=access_denied&error_description=User+cancelled",
    );
    expect(parsed).toMatchObject({
      code: "access_denied",
      description: "User cancelled",
      traceId: null,
      title: "Google sign-in was cancelled",
    });
  });

  it("returns null when no OAuth error parameters exist", () => {
    expect(
      parseOAuthCallbackError("#access_token=abc&refresh_token=def", "?invite=123"),
    ).toBeNull();
    expect(parseOAuthCallbackError("", "")).toBeNull();
  });
});
