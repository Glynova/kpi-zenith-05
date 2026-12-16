/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

const { getUserMock, fromMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: getUserMock,
    },
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    from: fromMock,
  },
}));

import {
  normalizeCheckEmailSearch,
  normalizeNewBusinessFlag,
  parseCallbackOtpParams,
} from "@/lib/auth-flow-helpers";
import { postAuthDestination } from "@/lib/post-auth";
import { sanitizeReferralHint } from "@/lib/referral-storage";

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
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mockMemberships([]);
    await expect(postAuthDestination()).resolves.toBe("/onboarding");

    mockMemberships([
      { business_id: "biz-old", businesses: { id: "biz-old", status: "deactivated" } },
    ]);
    await expect(postAuthDestination()).resolves.toBe("/onboarding");
  });

  it("falls back safely to /onboarding if user or membership lookup throws", async () => {
    getUserMock.mockRejectedValue(new Error("Temporary network error"));
    await expect(postAuthDestination()).resolves.toBe("/onboarding");
  });

  it("routes users with active business membership to /dashboard", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-2" } }, error: null });
    mockMemberships([{ business_id: "biz-1", businesses: { id: "biz-1", status: "active" } }]);
    await expect(postAuthDestination()).resolves.toBe("/dashboard");
  });
});
