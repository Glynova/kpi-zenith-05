import { describe, expect, it } from "vitest";
import {
  aggregateUsSalesTaxSummary,
  buildUsTaxSettingsFromPreset,
  calculateUsOrderSalesTax,
  computeCombinedRate,
  createBlankUsTaxSettings,
  formatUsRatePercent,
  isItemTaxableInUs,
  resolveRecommendedUsPresetForState,
  roundHalfUp2,
  US_TAX_PRESETS,
} from "@/lib/tax/us-sales-tax";
import { evaluatePosOrderTax } from "@/lib/pos-tax";

describe("U.S. Multi-Jurisdiction Sales Tax Engine", () => {
  it("computes starter preset combined rates accurately including 0.375% NYC MCTD", () => {
    const tx = buildUsTaxSettingsFromPreset("tx_major_metro");
    expect(tx.activeGroup.combinedRate).toBe(8.25);
    expect(tx.sourcingRule).toBe("ORIGIN");
    expect(tx.taxInclusivePricing).toBe(false);

    const ca = buildUsTaxSettingsFromPreset("ca_base_district");
    expect(ca.activeGroup.combinedRate).toBe(8.25);
    expect(ca.sourcingRule).toBe("DESTINATION");

    const ny = buildUsTaxSettingsFromPreset("ny_nyc_combined");
    expect(ny.activeGroup.combinedRate).toBe(8.875);
    expect(formatUsRatePercent(ny.activeGroup.combinedRate)).toBe("8.875%");
    expect(ny.sourcingRule).toBe("DESTINATION");

    const noTax = buildUsTaxSettingsFromPreset("no_sales_tax");
    expect(noTax.activeGroup.combinedRate).toBe(0);

    const custom = createBlankUsTaxSettings("FL");
    expect(custom.activeGroup.combinedRate).toBe(0);
    expect(custom.stateCode).toBe("FL");
    expect(US_TAX_PRESETS.length).toBe(5);
  });

  it("auto-selects recommended starter presets by U.S. state code", () => {
    expect(resolveRecommendedUsPresetForState("TX")).toBe("tx_major_metro");
    expect(resolveRecommendedUsPresetForState("CA")).toBe("ca_base_district");
    expect(resolveRecommendedUsPresetForState("NY")).toBe("ny_nyc_combined");
    expect(resolveRecommendedUsPresetForState("OR")).toBe("no_sales_tax");
    expect(resolveRecommendedUsPresetForState("DE")).toBe("no_sales_tax");
    expect(resolveRecommendedUsPresetForState("MT")).toBe("no_sales_tax");
    expect(resolveRecommendedUsPresetForState("NH")).toBe("no_sales_tax");
    expect(resolveRecommendedUsPresetForState("AK")).toBe("no_sales_tax");
    expect(resolveRecommendedUsPresetForState("FL")).toBe("custom_us");
    expect(resolveRecommendedUsPresetForState("")).toBe("custom_us");
  });

  it("uses half-up rounding and reconciles stacked components to the combined tax total", () => {
    expect(roundHalfUp2(1.005)).toBe(1.01);
    expect(roundHalfUp2(2.644)).toBe(2.64);
    expect(roundHalfUp2(2.645)).toBe(2.65);

    const ny = buildUsTaxSettingsFromPreset("ny_nyc_combined");
    const result = calculateUsOrderSalesTax({
      settings: ny,
      lines: [
        {
          itemId: "p1",
          name: "Jacket",
          lineTotalAfterDiscount: 100,
          taxabilityCategory: "TAXABLE_GOODS",
        },
      ],
    });
    expect(result.combinedRate).toBe(8.875);
    expect(result.totalTax).toBe(8.88);
    const componentSum = roundHalfUp2(result.components.reduce((s, c) => s + c.taxAmount, 0));
    expect(componentSum).toBe(result.totalTax);
    // Shows BOTH combined line AND itemized component lines
    expect(result.receiptLines[0]?.code).toBe("US_COMBINED");
    expect(result.receiptLines[0]?.label).toBe("Sales Tax (8.875%)");
    expect(result.receiptLines.some((l) => l.code === "US_STATE")).toBe(true);
    expect(result.receiptLines.some((l) => l.code === "US_CITY")).toBe(true);
    expect(result.receiptLines.some((l) => l.code === "US_SPECIAL_DISTRICT")).toBe(true);
  });

  it("handles product taxability categories and no-sales-tax states", () => {
    expect(isItemTaxableInUs("TAXABLE_GOODS", "TX")).toBe(true);
    expect(isItemTaxableInUs("EXEMPT_GROCERY", "TX")).toBe(false);
    expect(isItemTaxableInUs("CLOTHING_EXEMPT", "NY")).toBe(false);
    expect(isItemTaxableInUs("CLOTHING_EXEMPT", "TX")).toBe(true);
    expect(isItemTaxableInUs("NON_TAXABLE_SERVICE", "CA")).toBe(false);
    expect(isItemTaxableInUs("TAXABLE_GOODS", "OR")).toBe(false);

    const tx = buildUsTaxSettingsFromPreset("tx_major_metro");
    const mixed = calculateUsOrderSalesTax({
      settings: tx,
      lines: [
        {
          itemId: "1",
          name: "Widget",
          lineTotalAfterDiscount: 50,
          taxabilityCategory: "TAXABLE_GOODS",
        },
        {
          itemId: "2",
          name: "Milk",
          lineTotalAfterDiscount: 20,
          taxabilityCategory: "EXEMPT_GROCERY",
        },
        {
          itemId: "3",
          name: "Consulting",
          lineTotalAfterDiscount: 30,
          taxabilityCategory: "NON_TAXABLE_SERVICE",
        },
      ],
    });
    expect(mixed.grossAmount).toBe(100);
    expect(mixed.taxableAmount).toBe(50);
    expect(mixed.exemptAmount).toBe(50);
    expect(mixed.totalTax).toBe(4.13); // roundHalfUp2(50 * 0.0825 = 4.125)
  });

  it("supports tax-exempt override with certificate number in POS checkout", () => {
    const tx = buildUsTaxSettingsFromPreset("tx_major_metro");
    const evaluation = evaluatePosOrderTax({
      businessId: "biz-us-1",
      fallbackShop: { businessId: "biz-us-1", country: "US", taxStatus: "sales_tax_registered" },
      lines: [{ itemId: "p1", name: "Bulk Supply", qty: 2, price: 50 }],
      items: [{ id: "p1", taxabilityCategory: "TAXABLE_GOODS" }],
      usTaxConfig: tx,
      taxExemptOverride: true,
      exemptionCertificateNo: "RESALE-TX-991",
    });

    expect(evaluation.subtotal).toBe(100);
    expect(evaluation.taxAmount).toBe(0);
    expect(evaluation.total).toBe(100);
    expect(evaluation.priceIncludesTax).toBe(false);
    expect(evaluation.summaryLabel).toContain("Exempt");
    expect(evaluation.summaryLabel).toContain("RESALE-TX-991");
    expect(evaluation.buyerTaxId).toBe("RESALE-TX-991");
  });

  it("aggregates U.S. Sales Tax Summary Report grouped by jurisdiction component without double-counting sales", () => {
    const tx = buildUsTaxSettingsFromPreset("tx_major_metro");
    const sale1 = calculateUsOrderSalesTax({
      settings: tx,
      lines: [{ itemId: "p1", name: "Desk", lineTotalAfterDiscount: 100 }],
    });
    const records = sale1.components.map((c) => ({
      documentId: "sale-1",
      documentDate: "2026-12-10",
      ...c,
    }));
    // Add an exempt sale in range
    records.push({
      documentId: "sale-2",
      documentDate: "2026-12-12",
      componentType: "STATE",
      label: "Texas State Sales Tax",
      ratePercent: 6.25,
      grossAmount: 40,
      exemptAmount: 40,
      taxableAmount: 0,
      taxAmount: 0,
      sourcingRule: "ORIGIN",
      stateCode: "TX",
      taxExempt: true,
      exemptionCertificateNo: "NP-123",
    });

    const report = aggregateUsSalesTaxSummary(records, "2026-12-01", "2026-12-31");
    expect(report.grossSales).toBe(140);
    expect(report.exemptSales).toBe(40);
    expect(report.taxableSales).toBe(100);
    expect(report.stateTaxCollected).toBe(6.25);
    expect(report.localTaxCollected).toBe(2.0);
    expect(report.totalTaxCollected).toBe(8.25);
    expect(report.transactionCount).toBe(2);
    expect(computeCombinedRate(tx.activeGroup.components)).toBe(8.25);
  });
});
