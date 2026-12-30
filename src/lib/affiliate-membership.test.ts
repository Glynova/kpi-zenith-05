import { describe, expect, it } from "vitest";

import { hasActiveBusinessMembership } from "@/lib/affiliate.server";

describe("hasActiveBusinessMembership", () => {
  it("allows attribution only for an active business member", () => {
    expect(hasActiveBusinessMembership({ status: "active" })).toBe(true);
    expect(hasActiveBusinessMembership({ status: "suspended" })).toBe(false);
    expect(hasActiveBusinessMembership({ status: "removed" })).toBe(false);
    expect(hasActiveBusinessMembership(null)).toBe(false);
    expect(hasActiveBusinessMembership(undefined)).toBe(false);
  });
});
