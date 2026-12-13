import { describe, expect, it } from "vitest";
import { ALL_ACCESS_TERMS } from "@/lib/billing";
import {
  calculateProductCosting,
  isValidWorkEmail,
  LANDING_MODULES,
  LANDING_STATS,
  POS_DEMO_PRODUCTS,
  resolveLandingPricingDisplay,
} from "@/lib/landing-data";

describe("landing-data", () => {
  it("computes selling price, landed cost, and monthly profit accurately", () => {
    const result = calculateProductCosting({
      supplierCost: 18,
      shippingCost: 4,
      feePct: 3,
      targetMarginPct: 35,
      ordersPerMonth: 500,
    });

    expect(result.landedCost).toBe(22);
    expect(result.sellingPrice).toBeCloseTo(22 / 0.62, 4);
    expect(result.profitPerOrder).toBeCloseTo((22 / 0.62) * 0.35, 4);
    expect(result.profitPerMonth).toBeCloseTo(result.profitPerOrder * 500, 2);

    const totalPct =
      result.segments.supplierPct +
      result.segments.shippingPct +
      result.segments.feePct +
      result.segments.profitPct;
    expect(totalPct).toBeCloseTo(100, 4);
  });

  it("syncs all 7 billing terms cleanly with ALL_ACCESS_TERMS", () => {
    expect(ALL_ACCESS_TERMS).toHaveLength(7);

    const monthly = resolveLandingPricingDisplay(ALL_ACCESS_TERMS[0]);
    expect(monthly.monthlyLabel).toBe("$20.00");
    expect(monthly.cadenceNote).toContain("14-day free trial");

    const oneYear = resolveLandingPricingDisplay(ALL_ACCESS_TERMS[3]);
    expect(oneYear.monthlyLabel).toBe("$18.00");
    expect(oneYear.cadenceNote).toContain("$216.00");
    expect(oneYear.cadenceNote).toContain("10% off");

    const fiveYears = resolveLandingPricingDisplay(ALL_ACCESS_TERMS[6]);
    expect(fiveYears.monthlyLabel).toBe("$16.00");
    expect(fiveYears.cadenceNote).toContain("$960.00");
    expect(fiveYears.cadenceNote).toContain("20% off");
  });

  it("validates work email addresses correctly", () => {
    expect(isValidWorkEmail("owner@daraven.com")).toBe(true);
    expect(isValidWorkEmail("  alex@store.ph  ")).toBe(true);
    expect(isValidWorkEmail("invalid")).toBe(false);
    expect(isValidWorkEmail("bad@")).toBe(false);
    expect(isValidWorkEmail("@domain.com")).toBe(false);
  });

  it("exposes expected modules, stats, and POS demo items", () => {
    expect(LANDING_MODULES).toHaveLength(6);
    expect(LANDING_STATS).toHaveLength(4);
    expect(POS_DEMO_PRODUCTS).toHaveLength(6);
  });
});
