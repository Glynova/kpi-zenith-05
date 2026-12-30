import { describe, expect, it } from "vitest";

import { RESERVED_REFERRAL_SLUGS } from "./affiliate-slug";
import {
  buildAuthRedirectSearch,
  normalizeAuthMode,
  parseSafeAdminRedirect,
  sanitizeAdminRedirectParam,
} from "./auth-flow-helpers";

describe("normalizeAuthMode", () => {
  it("normalizes supported sign-in and sign-up mode aliases", () => {
    expect(normalizeAuthMode("signin")).toBe("signin");
    expect(normalizeAuthMode("sign-in")).toBe("signin");
    expect(normalizeAuthMode("LOGIN")).toBe("signin");
    expect(normalizeAuthMode("  login ")).toBe("signin");
    expect(normalizeAuthMode("signup")).toBe("signup");
    expect(normalizeAuthMode("sign-up")).toBe("signup");
  });

  it("returns undefined for unknown or non-string mode values", () => {
    expect(normalizeAuthMode("other")).toBeUndefined();
    expect(normalizeAuthMode("")).toBeUndefined();
    expect(normalizeAuthMode(null)).toBeUndefined();
    expect(normalizeAuthMode(123)).toBeUndefined();
  });
});

describe("buildAuthRedirectSearch", () => {
  it("forwards only validated plan and sanitized ref params", () => {
    const out = buildAuthRedirectSearch(
      {
        plan: "all_access_1m",
        ref: "PARTNER1",
        redirect: "https://evil.example",
        extra: "drop-me",
      },
      "signup",
      {
        isValidPlan: (p) => p === "all_access_1m",
        sanitizeRef: (v) => (v ? v.toLowerCase() : null),
      },
    );
    expect(out).toEqual({
      mode: "signup",
      plan: "all_access_1m",
      ref: "partner1",
    });
  });

  it("omits invalid plan and ref params", () => {
    const out = buildAuthRedirectSearch({ plan: "bad-plan", ref: "!!!" }, "signin", {
      isValidPlan: () => false,
      sanitizeRef: () => null,
    });
    expect(out).toEqual({ mode: "signin" });
  });
});

describe("parseSafeAdminRedirect / sanitizeAdminRedirectParam", () => {
  it("splits safe /admin deep links into pathname, search, and hash", () => {
    expect(parseSafeAdminRedirect("/admin/businesses?status=active&page=2#top")).toEqual({
      to: "/admin/businesses",
      search: { status: "active", page: "2" },
      hash: "top",
    });
    expect(sanitizeAdminRedirectParam("/admin/businesses?status=active")).toBe(
      "/admin/businesses?status=active",
    );
    expect(parseSafeAdminRedirect("/admin")).toEqual({ to: "/admin" });
  });

  it("rejects external URLs, protocol-relative paths, login loops, and non-admin paths", () => {
    const rejected = [
      undefined,
      "",
      "//evil.example/admin",
      "https://evil.example/admin",
      "/admin/login",
      "/admin/login?invite=123",
      "/admin\\evil",
      "/dashboard",
      "/administrator",
      "/auth",
    ];
    for (const raw of rejected) {
      expect(parseSafeAdminRedirect(raw)).toBeNull();
      expect(sanitizeAdminRedirectParam(raw)).toBeUndefined();
    }
  });
});

describe("RESERVED_REFERRAL_SLUGS", () => {
  it("reserves auth alias slugs so partner usernames cannot shadow them", () => {
    for (const slug of ["auth", "login", "signin", "sign-in", "signup", "sign-up"]) {
      expect(RESERVED_REFERRAL_SLUGS.has(slug)).toBe(true);
    }
  });
});
