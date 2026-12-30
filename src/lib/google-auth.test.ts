import { describe, expect, it, vi } from "vitest";

import { parseOAuthCallbackError, startGoogleSignIn } from "./google-auth";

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
