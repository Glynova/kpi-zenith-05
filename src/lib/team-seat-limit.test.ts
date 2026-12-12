import { describe, expect, it } from "vitest";

import { hasCurrentSeatSubscription, hasTeamSeatCapacity } from "./team-seat-limit";

describe("hasTeamSeatCapacity", () => {
  it("excludes expired trials from their paid-plan seat allowance", () => {
    expect(
      hasCurrentSeatSubscription(
        { status: "trialing", trial_ends_at: "2026-12-12T00:00:00Z" },
        Date.parse("2026-12-12T01:00:00Z"),
      ),
    ).toBe(false);
    expect(
      hasCurrentSeatSubscription(
        { status: "active", trial_ends_at: "2026-12-12T00:00:00Z" },
        Date.parse("2026-12-12T01:00:00Z"),
      ),
    ).toBe(true);
  });
  it("counts active members and pending invites against the two-seat plan", () => {
    expect(hasTeamSeatCapacity(1, 0, 2)).toBe(true);
    expect(hasTeamSeatCapacity(1, 1, 2)).toBe(false);
  });

  it("keeps unlimited plans open regardless of team size", () => {
    expect(hasTeamSeatCapacity(5000, 5000, null)).toBe(true);
  });
});
