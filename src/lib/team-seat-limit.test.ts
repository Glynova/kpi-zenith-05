import { describe, expect, it } from "vitest";

import { hasTeamSeatCapacity } from "./team-seat-limit";

describe("hasTeamSeatCapacity", () => {
  it("counts active members and pending invites against the two-seat plan", () => {
    expect(hasTeamSeatCapacity(1, 0, 2)).toBe(true);
    expect(hasTeamSeatCapacity(1, 1, 2)).toBe(false);
  });

  it("keeps unlimited plans open regardless of team size", () => {
    expect(hasTeamSeatCapacity(5000, 5000, null)).toBe(true);
  });
});