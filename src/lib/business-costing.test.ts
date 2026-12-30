import { describe, expect, it } from "vitest";

import {
  BUSINESS_COSTING_PRESETS,
  POPULAR_COSTING_CURRENCY_CODES,
  buildCostingCsv,
  buildPresetInput,
  calculateBusinessCosting,
  formatCostingMoney,
  formatCostingSummaryReport,
  getCurrencyFractionDigits,
  resolveSupportedCostingCurrency,
} from "./business-costing";
import { getAllCurrencyOptions } from "./locale-catalog";

describe("business-costing engine", () => {
  it("resolves all world ISO currencies and falls back to USD when blank or invalid", () => {
    expect(resolveSupportedCostingCurrency("php")).toBe("PHP");
    expect(resolveSupportedCostingCurrency("jpy")).toBe("JPY");
    expect(resolveSupportedCostingCurrency("bhd")).toBe("BHD");
    expect(resolveSupportedCostingCurrency("ngn")).toBe("NGN");
    expect(resolveSupportedCostingCurrency("aed")).toBe("AED");
    expect(resolveSupportedCostingCurrency("brl")).toBe("BRL");
    expect(resolveSupportedCostingCurrency("")).toBe("USD");
    expect(resolveSupportedCostingCurrency("12")).toBe("USD");
    expect(resolveSupportedCostingCurrency(null)).toBe("USD");
  });

  it("formats zero-, two-, and three-decimal world currencies cleanly", () => {
    expect(getCurrencyFractionDigits("JPY")).toBe(0);
    expect(getCurrencyFractionDigits("USD")).toBe(2);
    expect(getCurrencyFractionDigits("BHD")).toBe(3);

    expect(formatCostingMoney(1520, "JPY")).not.toContain(".");
    expect(formatCostingMoney(12.5, "USD")).toContain("12.50");
    expect(formatCostingMoney(1.234, "BHD")).toContain("1.234");
  });

  it("produces finite positive outputs across every world currency in the catalog", () => {
    const allCurrencies = getAllCurrencyOptions();
    expect(allCurrencies.length).toBeGreaterThan(100);

    for (const currency of allCurrencies) {
      const input = buildPresetInput("retail", currency.code);
      const result = calculateBusinessCosting(input);
      expect(Number.isFinite(result.stickerPrice)).toBe(true);
      expect(Number.isFinite(result.netMarginPct)).toBe(true);
      expect(Number.isFinite(result.monthlyNetProfit)).toBe(true);
      expect(result.infeasibleMargin).toBe(false);
      expect(result.stickerPrice).toBeGreaterThan(0);
      expect(formatCostingMoney(result.stickerPrice, currency.code).length).toBeGreaterThan(0);
    }
  });

  it("produces finite positive outputs across all presets and popular currencies", () => {
    for (const preset of BUSINESS_COSTING_PRESETS) {
      for (const code of POPULAR_COSTING_CURRENCY_CODES) {
        const input = buildPresetInput(preset.key, code);
        const result = calculateBusinessCosting(input);
        expect(result.infeasibleMargin).toBe(false);
        expect(result.stickerPrice).toBeGreaterThan(0);
        expect(result.posChannel.profitPerUnit).toBeGreaterThan(0);
      }
    }
  });

  it("matches margin mode and direct selling price mode symmetrically", () => {
    const marginInput = {
      ...buildPresetInput("retail", "USD"),
      pricingMode: "margin" as const,
      targetMarginPct: 35,
      taxMode: "inclusive" as const,
      taxRatePct: 12,
      discountPct: 10,
      paymentFeePct: 2.9,
      wastagePct: 4,
      returnsPct: 2,
    };
    const marginResult = calculateBusinessCosting(marginInput);
    expect(marginResult.netMarginPct).toBeCloseTo(35, 2);

    const priceInput = {
      ...marginInput,
      pricingMode: "price" as const,
      directSellingPrice: marginResult.stickerPrice,
    };
    const priceResult = calculateBusinessCosting(priceInput);
    expect(priceResult.stickerPrice).toBeCloseTo(marginResult.stickerPrice, 4);
    expect(priceResult.netMarginPct).toBeCloseTo(35, 2);
    expect(priceResult.contributionPerUnit).toBeCloseTo(marginResult.contributionPerUnit, 4);
  });

  it("handles inclusive, exclusive, and non-VAT tax modes accurately", () => {
    const base = {
      ...buildPresetInput("retail", "PHP"),
      pricingMode: "price" as const,
      directSellingPrice: 112,
      discountPct: 0,
      taxRatePct: 12,
      paymentFeePct: 0,
      returnsPct: 0,
      wastagePct: 0,
      marketingCostPerOrder: 0,
    };

    const inclusive = calculateBusinessCosting({ ...base, taxMode: "inclusive" });
    expect(inclusive.customerPrice).toBeCloseTo(112, 2);
    expect(inclusive.netRevenue).toBeCloseTo(100, 2);
    expect(inclusive.taxAmount).toBeCloseTo(12, 2);

    const exclusive = calculateBusinessCosting({
      ...base,
      directSellingPrice: 100,
      taxMode: "exclusive",
    });
    expect(exclusive.netRevenue).toBeCloseTo(100, 2);
    expect(exclusive.taxAmount).toBeCloseTo(12, 2);
    expect(exclusive.customerPrice).toBeCloseTo(112, 2);

    const nonVat = calculateBusinessCosting({
      ...base,
      directSellingPrice: 100,
      taxMode: "non_vat",
    });
    expect(nonVat.netRevenue).toBeCloseTo(100, 2);
    expect(nonVat.taxAmount).toBe(0);
    expect(nonVat.customerPrice).toBeCloseTo(100, 2);
  });

  it("applies yield-adjusted wastage and return drag without NaN", () => {
    const input = {
      ...buildPresetInput("cafe", "USD"),
      pricingMode: "price" as const,
      unitCost: 4,
      packagingCost: 0,
      laborCost: 0,
      shippingCost: 0,
      marketingCostPerOrder: 0,
      wastagePct: 20,
      returnsPct: 5,
      discountPct: 0,
      paymentFeePct: 0,
      taxMode: "non_vat" as const,
      directSellingPrice: 10,
    };
    const result = calculateBusinessCosting(input);
    expect(result.effectiveUnitCost).toBeCloseTo(5, 4);
    expect(result.wastageCost).toBeCloseTo(1, 4);
    expect(result.returnDrag).toBeCloseTo(0.5, 4);
    expect(result.contributionPerUnit).toBeCloseTo(4.5, 4);
  });

  it("calculates monthly break-even units/day, units/month, and unachievable loss state", () => {
    const profitable = {
      ...buildPresetInput("retail", "USD"),
      pricingMode: "price" as const,
      directSellingPrice: 100,
      unitCost: 40,
      packagingCost: 0,
      laborCost: 0,
      shippingCost: 0,
      wastagePct: 0,
      returnsPct: 0,
      discountPct: 0,
      paymentFeePct: 0,
      marketingCostPerOrder: 0,
      taxMode: "non_vat" as const,
      ordersPerMonth: 100,
      operatingDaysPerMonth: 30,
      overheadRent: 1000,
      overheadUtilities: 200,
      overheadSalaries: 600,
      overheadSoftwareOther: 0,
    };
    const profitRes = calculateBusinessCosting(profitable);
    expect(profitRes.monthlyOverhead).toBe(1800);
    expect(profitRes.contributionPerUnit).toBeCloseTo(60, 4);
    expect(profitRes.breakEvenUnitsMonth).toBe(30);
    expect(profitRes.breakEvenUnitsDay).toBe(1);
    expect(profitRes.breakEvenRevenueMonth).toBeCloseTo(3000, 2);

    const lossRes = calculateBusinessCosting({
      ...profitable,
      directSellingPrice: 20,
    });
    expect(lossRes.isLossPerUnit).toBe(true);
    expect(lossRes.breakEvenUnitsMonth).toBeNull();
    expect(lossRes.breakEvenUnitsDay).toBeNull();
    expect(lossRes.breakEvenRevenueMonth).toBeNull();
  });

  it("flags infeasible target margin when variable fee/return load exceeds budget", () => {
    const input = {
      ...buildPresetInput("dropship", "USD"),
      pricingMode: "margin" as const,
      targetMarginPct: 80,
      paymentFeePct: 15,
      returnsPct: 10,
      taxMode: "non_vat" as const,
    };
    const res = calculateBusinessCosting(input);
    expect(res.infeasibleMargin).toBe(true);
    expect(Number.isFinite(res.stickerPrice)).toBe(true);
  });

  it("supports uncapped target margins above 90% and down to 0% when fees allow", () => {
    const base = {
      ...buildPresetInput("retail", "USD"),
      pricingMode: "margin" as const,
      unitCost: 10,
      packagingCost: 0,
      laborCost: 0,
      shippingCost: 0,
      marketingCostPerOrder: 0,
      wastagePct: 0,
      returnsPct: 0,
      discountPct: 0,
      paymentFeePct: 0,
      taxMode: "non_vat" as const,
    };

    const margin95 = calculateBusinessCosting({ ...base, targetMarginPct: 95 });
    expect(margin95.infeasibleMargin).toBe(false);
    expect(margin95.stickerPrice).toBeCloseTo(200, 4);
    expect(margin95.netMarginPct).toBeCloseTo(95, 2);

    const margin99 = calculateBusinessCosting({ ...base, targetMarginPct: 99 });
    expect(margin99.infeasibleMargin).toBe(false);
    expect(margin99.stickerPrice).toBeCloseTo(1000, 4);
    expect(margin99.netMarginPct).toBeCloseTo(99, 2);

    const margin0 = calculateBusinessCosting({ ...base, targetMarginPct: 0 });
    expect(margin0.infeasibleMargin).toBe(false);
    expect(margin0.stickerPrice).toBeCloseTo(10, 4);
    expect(margin0.netMarginPct).toBeCloseTo(0, 2);

    const margin120 = calculateBusinessCosting({ ...base, targetMarginPct: 120 });
    expect(margin120.infeasibleMargin).toBe(true);
    expect(Number.isFinite(margin120.stickerPrice)).toBe(true);
  });

  it("compares in-store vs online apps profit accurately", () => {
    const input = {
      ...buildPresetInput("retail", "USD"),
      marketplaceCommissionPct: 10,
      marketplaceExtraFeePct: 2,
      marketplaceSubsidyPerOrder: 1,
    };
    const res = calculateBusinessCosting(input);
    expect(res.marketplaceChannel.feePctTotal).toBeGreaterThan(res.posChannel.feePctTotal);
    expect(res.marketplaceChannel.profitPerUnit).toBeLessThan(res.posChannel.profitPerUnit);
    expect(res.monthlyChannelDiff).toBeCloseTo(
      res.marketplaceChannel.monthlyProfit - res.posChannel.monthlyProfit,
      4,
    );
  });

  it("formats plain-language summary reports and currency-aware formula-safe CSV exports", () => {
    const input = buildPresetInput("dropship", "JPY");
    const result = calculateBusinessCosting(input);
    const report = formatCostingSummaryReport(input, result);
    expect(report).toContain("Daraven Price & Profit Summary");
    expect(report).toContain("In-store vs Online Apps");
    expect(report).toContain("Sales needed to cover bills");
    expect(report).toContain(formatCostingMoney(result.stickerPrice, "JPY"));

    const csv = buildCostingCsv(input, result);
    expect(csv).toContain('"Section","Item","Value"');
    expect(csv).toContain("Sales Needed / Month");
    expect(csv).toContain("In-store Profit / Sale");
    expect(csv).toContain("Online Apps Profit / Sale");
  });
});
