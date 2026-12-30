import { describe, expect, it } from "vitest";

import { canApplyLargeDiscount } from "./discount-limit";

describe("canApplyLargeDiscount", () => {
  it("allows staff discounts through 20 percent but not above it", () => {
    expect(canApplyLargeDiscount(20, "cashier")).toBe(true);
    expect(canApplyLargeDiscount(20.01, "cashier")).toBe(false);
  });

  it("allows only manager roles to exceed the 20 percent limit", () => {
    expect(canApplyLargeDiscount(20.01, "manager")).toBe(true);
    expect(canApplyLargeDiscount(20.01, "owner")).toBe(true);
    expect(canApplyLargeDiscount(20.01, "auditor")).toBe(false);
  });

  it("rejects invalid discount percentages", () => {
    expect(canApplyLargeDiscount(Number.NaN, "manager")).toBe(false);
    expect(canApplyLargeDiscount(100.01, "manager")).toBe(false);
  });
});
