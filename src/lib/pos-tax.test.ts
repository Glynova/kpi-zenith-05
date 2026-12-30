import { describe, expect, it } from "vitest";

import { evaluatePosOrderTax } from "./pos-tax";
import { orderTotals } from "./sales";
import {
  buildPackTaxCodesForProfile,
  createDefaultBusinessTaxProfile,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./tax/packs";

function makeWorkspace(profile: ReturnType<typeof createDefaultBusinessTaxProfile>) {
  return {
    profile,
    regimes: SEEDED_REGIMES,
    rules: SEEDED_RULES,
    withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
    businessTaxCodes: buildPackTaxCodesForProfile(profile, [], SEEDED_RULES, SEEDED_REGIMES),
    overrides: [],
  };
}

describe("evaluatePosOrderTax", () => {
  it("calculates PH VAT inclusive and SC/PWD exemption with VAT stripping and reconciles with orderTotals", () => {
    const profile = createDefaultBusinessTaxProfile("b-ph", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "123-456-789",
      tinBranchCode: "000",
      priceIncludesTax: true,
    });
    const ws = makeWorkspace(profile);

    const standardEval = evaluatePosOrderTax({
      businessId: "b-ph",
      taxWorkspace: ws,
      lines: [{ itemId: "item-1", name: "Latte", qty: 1, price: 112 }],
    });
    expect(standardEval.subtotal).toBe(112);
    expect(standardEval.taxAmount).toBe(12);
    expect(standardEval.total).toBe(112);
    expect(standardEval.itemTaxCodes).toEqual(["VAT12"]);
    expect(standardEval.summaryLabel).toBe("Tax (12% VAT incl.)");
    expect(
      orderTotals(standardEval.dbCartLines, { taxInclusive: standardEval.priceIncludesTax }).total,
    ).toBe(standardEval.total);

    const scEval = evaluatePosOrderTax({
      businessId: "b-ph",
      taxWorkspace: ws,
      lines: [{ itemId: "item-1", name: "Latte", qty: 1, price: 112 }],
      customer: { id: "cust-1", name: "Lolo Jose", notes: "TIN: 987-654-321" },
      activeDiscount: { pct: 20, label: "Senior Citizen", idNumber: "SC-2026-001" },
    });
    expect(scEval.statutoryDiscountType).toBe("senior_citizen");
    expect(scEval.statutoryBuyerId).toBe("SC-2026-001");
    expect(scEval.buyerTaxId).toBe("987-654-321");
    expect(scEval.taxAmount).toBe(0);
    expect(scEval.total).toBe(80);
    expect(scEval.itemTaxCodes).toEqual(["SCPWD_EX"]);
    expect(scEval.summaryLabel).toBe("Tax (VAT-exempt SC/PWD)");
    expect(orderTotals(scEval.dbCartLines, { taxInclusive: scEval.priceIncludesTax }).total).toBe(
      80,
    );
    expect(scEval.dbOrderDiscount).toBe(20);
    expect(scEval.dbOrderDiscountType).toBe("percent");
    expect(scEval.dbStatutoryDiscountAmount).toBe(20);
    expect(scEval.dbSubmissionLines[0]?.tax_type).toBe("VAT_EXEMPT");
    expect(scEval.dbSubmissionLines[0]?.unit_price).toBe(100);
    expect(
      orderTotals(scEval.dbSubmissionLines, {
        taxInclusive: scEval.priceIncludesTax,
        orderDiscount: scEval.dbOrderDiscount,
        orderDiscountType: scEval.dbOrderDiscountType,
      }),
    ).toMatchObject({
      subtotal: 100,
      orderDiscount: 20,
      discount: 20,
      tax: 0,
      total: 80,
    });
  });

  it("handles PH Non-VAT 3% percentage tax vs 8% income tax option without adding 12% VAT", () => {
    const ptProfile = createDefaultBusinessTaxProfile("b-ph-nv", {
      countryCode: "PH",
      taxStatus: "non_vat",
      priceIncludesTax: true,
      eightPercentIncomeTaxOption: false,
    });
    const ptEval = evaluatePosOrderTax({
      businessId: "b-ph-nv",
      taxWorkspace: makeWorkspace(ptProfile),
      lines: [{ itemId: "item-1", name: "Americano", qty: 1, price: 100 }],
    });
    expect(ptEval.summaryLabel).toBe("Non-VAT (3% PT)");
    expect(ptEval.itemTaxCodes).toEqual(["PT3"]);
    expect(ptEval.total).toBe(100);
    expect(orderTotals(ptEval.dbCartLines, { taxInclusive: ptEval.priceIncludesTax }).total).toBe(
      100,
    );

    const opt8Profile = createDefaultBusinessTaxProfile("b-ph-8", {
      countryCode: "PH",
      taxStatus: "non_vat",
      priceIncludesTax: true,
      eightPercentIncomeTaxOption: true,
    });
    const opt8Eval = evaluatePosOrderTax({
      businessId: "b-ph-8",
      taxWorkspace: makeWorkspace(opt8Profile),
      lines: [{ itemId: "item-1", name: "Americano", qty: 1, price: 100 }],
    });
    expect(opt8Eval.summaryLabel).toBe("Non-VAT (8% tax option)");
    expect(opt8Eval.taxAmount).toBe(0);
    expect(opt8Eval.total).toBe(100);
  });

  it("calculates SG GST inclusive and US exclusive sales tax with order discounts", () => {
    const sgProfile = createDefaultBusinessTaxProfile("b-sg", {
      countryCode: "SG",
      taxStatus: "gst_registered",
      priceIncludesTax: true,
    });
    const sgEval = evaluatePosOrderTax({
      businessId: "b-sg",
      taxWorkspace: makeWorkspace(sgProfile),
      lines: [{ itemId: "item-sg", name: "Kaya Set", qty: 1, price: 109 }],
    });
    expect(sgEval.summaryLabel).toBe("Tax (9% GST incl.)");
    expect(sgEval.taxAmount).toBe(9);
    expect(sgEval.total).toBe(109);
    expect(sgEval.itemTaxCodes).toEqual(["SR"]);

    const usProfile = createDefaultBusinessTaxProfile("b-us", {
      countryCode: "US",
      taxStatus: "sales_tax_registered",
      priceIncludesTax: false,
      us: {
        ein: "12-3456789",
        homeState: "TX",
        permits: [{ id: "p-tx", state: "TX", permitNumber: "TX-001", effectiveDate: "2024-01-01" }],
        calculateTaxByShipTo: true,
        track1099Vendors: false,
      },
    });
    const usEval = evaluatePosOrderTax({
      businessId: "b-us",
      taxWorkspace: makeWorkspace(usProfile),
      lines: [{ itemId: "item-us", name: "Filter Roast", qty: 1, price: 100 }],
      activeDiscount: { pct: 10, label: "Member 10%", source: "promo" },
    });
    expect(usEval.priceIncludesTax).toBe(false);
    expect(usEval.discountAmount).toBe(10);
    expect(usEval.taxAmount).toBe(7.43);
    expect(usEval.total).toBe(97.43);
    expect(orderTotals(usEval.dbCartLines, { taxInclusive: usEval.priceIncludesTax }).total).toBe(
      97.43,
    );
  });

  it("ignores product-level seeded 12% VAT metadata when the PH business is Non-VAT", () => {
    const nonVatEval = evaluatePosOrderTax({
      businessId: "b-ph-nv-seeded",
      taxWorkspace: null,
      fallbackShop: {
        businessId: "b-ph-nv-seeded",
        country: "PH",
        taxStatus: "non_vat",
        vatRegistered: false,
      },
      items: [
        {
          id: "item-grocery",
          taxRate: 12,
          defaultTaxType: "VAT",
        },
      ],
      lines: [{ itemId: "item-grocery", name: "Bottled Drink", qty: 1, price: 112 }],
    });
    expect(nonVatEval.summaryLabel).toBe("Non-VAT (3% PT)");
    expect(nonVatEval.itemTaxCodes).toEqual(["PT3"]);
    expect(nonVatEval.dbCartLines[0].tax_type).toBe("VAT_EXEMPT");
    expect(nonVatEval.dbCartLines[0].tax_rate).toBe(0);
    expect(nonVatEval.taxBreakdown).toEqual([
      { label: "Percentage tax (3%)", amount: 3.36, taxCode: "PT3" },
    ]);
  });
});
