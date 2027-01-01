/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

const { getUserMock, getSessionMock, fromMock, hasConfiguredSupabaseEnvMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  getSessionMock: vi.fn(),
  fromMock: vi.fn(),
  hasConfiguredSupabaseEnvMock: vi.fn(() => true),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    hasConfiguredSupabaseEnv: hasConfiguredSupabaseEnvMock,
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: getUserMock,
      getSession: getSessionMock,
    },
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    from: fromMock,
  },
}));

import {
  isRecoveryCallbackUrl,
  normalizeCheckEmailSearch,
  normalizeNewBusinessFlag,
  parseCallbackOtpParams,
} from "@/lib/auth-flow-helpers";
import { postAuthDestination } from "@/lib/post-auth";
import { sanitizeReferralHint } from "@/lib/referral-storage";
import {
  clearLocalPreviewTaxStorage,
  completeLocalPreviewOnboardingSetup,
  getExplicitPreviewSignedInEmail,
  getLocalPreviewAuthSession,
  isLocalPreviewAuthenticated,
  markLocalPreviewTourCompleted,
  signInLocalPreviewUser,
  signOutLocalPreviewUser,
  signUpLocalPreviewUser,
} from "@/lib/tax/local-fallback";

describe("normalizeNewBusinessFlag", () => {
  it("normalizes supported truthy query formats for /onboarding and /setup", () => {
    expect(normalizeNewBusinessFlag("1")).toBe("1");
    expect(normalizeNewBusinessFlag(1)).toBe("1");
    expect(normalizeNewBusinessFlag('"1"')).toBe("1");
    expect(normalizeNewBusinessFlag("true")).toBe("1");
    expect(normalizeNewBusinessFlag(true)).toBe("1");
    expect(normalizeNewBusinessFlag(undefined)).toBeUndefined();
    expect(normalizeNewBusinessFlag("0")).toBeUndefined();
  });
});

describe("normalizeCheckEmailSearch", () => {
  it("returns empty object when visited bare so router does not issue a 307 redirect", () => {
    expect(normalizeCheckEmailSearch({}, sanitizeReferralHint)).toEqual({});
    expect(
      normalizeCheckEmailSearch({ email: "   ", purpose: "other" }, sanitizeReferralHint),
    ).toEqual({});
  });

  it("preserves sanitized email, purpose, and referral hint when provided", () => {
    expect(
      normalizeCheckEmailSearch(
        {
          email: " owner@example.com ",
          purpose: "signup",
          ref: "MARVINSACU",
        },
        sanitizeReferralHint,
      ),
    ).toEqual({
      email: "owner@example.com",
      purpose: "signup",
      ref: "MARVINSACU",
    });
  });
});

describe("parseCallbackOtpParams", () => {
  it("extracts supported Supabase OTP verification parameters", () => {
    expect(parseCallbackOtpParams("?token_hash=hash_123&type=signup")).toEqual({
      tokenHash: "hash_123",
      type: "signup",
    });
    expect(parseCallbackOtpParams("?token_hash=hash_456&type=recovery")).toEqual({
      tokenHash: "hash_456",
      type: "recovery",
    });
    expect(parseCallbackOtpParams("?token_hash=hash_789&type=unknown")).toBeNull();
    expect(parseCallbackOtpParams("?code=pkce_123")).toBeNull();
  });
});

describe("isRecoveryCallbackUrl", () => {
  it("detects recovery intent in query string or URL hash fragment", () => {
    expect(isRecoveryCallbackUrl("?type=recovery&code=abc", "")).toBe(true);
    expect(isRecoveryCallbackUrl("?token_hash=hash_123&type=recovery", "")).toBe(true);
    expect(isRecoveryCallbackUrl("", "#access_token=tok&type=recovery")).toBe(true);
    expect(isRecoveryCallbackUrl("?type=RECOVERY", "")).toBe(true);
    expect(isRecoveryCallbackUrl("?type=signup&code=abc", "")).toBe(false);
    expect(isRecoveryCallbackUrl("?code=abc", "#access_token=tok&type=magiclink")).toBe(false);
    expect(isRecoveryCallbackUrl("", "")).toBe(false);
  });
});

describe("postAuthDestination", () => {
  function mockMemberships(rows: any[], error: any = null) {
    fromMock.mockImplementation(() => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        then: (resolve: any) => resolve({ data: rows, error }),
      };
      return chain;
    });
  }

  it("routes brand-new users without active shops to /onboarding", async () => {
    hasConfiguredSupabaseEnvMock.mockReturnValue(true);
    getSessionMock.mockResolvedValue({ data: { session: null } });
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mockMemberships([]);
    await expect(postAuthDestination()).resolves.toBe("/onboarding");

    mockMemberships([
      { business_id: "biz-old", businesses: { id: "biz-old", status: "deactivated" } },
    ]);
    await expect(postAuthDestination()).resolves.toBe("/onboarding");
  });

  it("falls back safely to /onboarding if user or membership lookup throws", async () => {
    hasConfiguredSupabaseEnvMock.mockReturnValue(true);
    getUserMock.mockRejectedValue(new Error("Temporary network error"));
    await expect(postAuthDestination()).resolves.toBe("/onboarding");
  });

  it("falls back to getSession when getUser transiently returns null", async () => {
    hasConfiguredSupabaseEnvMock.mockReturnValue(true);
    getUserMock.mockResolvedValue({ data: { user: null }, error: { message: "retry" } });
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: "user-fallback" } } } });
    mockMemberships([{ business_id: "biz-1", businesses: { id: "biz-1", status: "active" } }]);
    await expect(postAuthDestination()).resolves.toBe("/dashboard");
  });

  it("does not fall back to getSession when getUser returns explicit 401/403 rejection", async () => {
    hasConfiguredSupabaseEnvMock.mockReturnValue(true);
    getUserMock.mockResolvedValue({
      data: { user: null },
      error: { status: 401, message: "JWT expired" },
    });
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: "user-stale" } } } });
    mockMemberships([{ business_id: "biz-1", businesses: { id: "biz-1", status: "active" } }]);
    await expect(postAuthDestination()).resolves.toBe("/onboarding");
  });

  it("routes users with active business membership to /dashboard", async () => {
    hasConfiguredSupabaseEnvMock.mockReturnValue(true);
    getSessionMock.mockResolvedValue({ data: { session: null } });
    getUserMock.mockResolvedValue({ data: { user: { id: "user-2" } }, error: null });
    mockMemberships([{ business_id: "biz-1", businesses: { id: "biz-1", status: "active" } }]);
    await expect(postAuthDestination()).resolves.toBe("/dashboard");
  });

  it("routes cashier staff with active membership to /cashier-home", async () => {
    hasConfiguredSupabaseEnvMock.mockReturnValue(true);
    getSessionMock.mockResolvedValue({ data: { session: null } });
    getUserMock.mockResolvedValue({ data: { user: { id: "user-cashier" } }, error: null });
    mockMemberships([
      {
        business_id: "biz-1",
        role: "cashier",
        businesses: { id: "biz-1", status: "active" },
      },
    ]);
    await expect(postAuthDestination()).resolves.toBe("/cashier-home");
  });

  it("routes Regular staff strictly to /time-clock", async () => {
    hasConfiguredSupabaseEnvMock.mockReturnValue(true);
    getSessionMock.mockResolvedValue({ data: { session: null } });
    getUserMock.mockResolvedValue({
      data: { user: { id: "user-regular", email: "leo@shop.com" } },
      error: null,
    });
    fromMock.mockImplementation((table: string) => {
      if (table === "employees") {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          ilike: () => chain,
          maybeSingle: () => Promise.resolve({ data: { position: "Regular" }, error: null }),
        };
        return chain;
      }
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        then: (resolve: any) =>
          resolve({
            data: [
              {
                business_id: "biz-1",
                role: "employee",
                businesses: { id: "biz-1", status: "active" },
              },
            ],
            error: null,
          }),
      };
      return chain;
    });
    await expect(postAuthDestination()).resolves.toBe("/time-clock");
  });

  it("supports full local preview signup, setup, tour, sign-out, and sign-in end-to-end when cloud env is unconfigured", async () => {
    hasConfiguredSupabaseEnvMock.mockReturnValue(false);
    clearLocalPreviewTaxStorage();

    expect(getExplicitPreviewSignedInEmail()).toBeNull();

    const signedUp = signUpLocalPreviewUser({
      email: "newowner@shop.ph",
      name: "New Owner",
    });
    expect(signedUp.signedIn).toBe(true);
    expect(signedUp.onboardingCompleted).toBe(false);
    expect(getExplicitPreviewSignedInEmail()).toBe("newowner@shop.ph");
    await expect(postAuthDestination()).resolves.toBe("/onboarding");

    completeLocalPreviewOnboardingSetup({
      businessType: "Store or shop",
      shopName: "Sunrise Mart",
      country: "PH",
      countryName: "Philippines",
      packCountryCode: "PH",
      taxStatus: "non_vat",
      currencyCode: "PHP",
      timezone: "Asia/Manila",
      city: "Manila",
    });
    const afterSetup = getLocalPreviewAuthSession();
    expect(afterSetup.onboardingCompleted).toBe(true);
    expect(afterSetup.tourCompleted).toBe(false);
    await expect(postAuthDestination()).resolves.toBe("/dashboard");

    const afterTour = markLocalPreviewTourCompleted();
    expect(afterTour.tourCompleted).toBe(true);

    signOutLocalPreviewUser();
    expect(isLocalPreviewAuthenticated()).toBe(false);
    expect(getExplicitPreviewSignedInEmail()).toBeNull();

    signInLocalPreviewUser({ email: "newowner@shop.ph" });
    expect(isLocalPreviewAuthenticated()).toBe(true);
    expect(getExplicitPreviewSignedInEmail()).toBe("newowner@shop.ph");
    await expect(postAuthDestination()).resolves.toBe("/dashboard");
  });
});
