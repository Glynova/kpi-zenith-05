import { describe, expect, it } from "vitest";
import { buildTaxPostingArtifacts, calculateTax, determineTax } from "./engine";
import {
  buildPresetBusinessTaxCodes,
  createDefaultBusinessTaxProfile,
  getCountryPack,
  reconcileTaxStatusWithCompliance,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./packs";
import { getTaxProviderForCountry, registerTaxProvider, unregisterTaxProvider } from "./provider";
import type {
  BusinessTaxCode,
  TaxCalculationContext,
  TaxOverride,
  TaxProvider,
  TaxRule,
} from "./types";

const BIZ_ID = "biz-test-001";

function makeCtx(
  countryCode: "PH" | "SG" | "US" | "XX",
  overrides: Partial<TaxCalculationContext> = {},
): TaxCalculationContext {
  const profile = createDefaultBusinessTaxProfile(BIZ_ID, {
    countryCode,
    taxStatus:
      countryCode === "PH"
        ? "vat_registered"
        : countryCode === "SG"
          ? "gst_registered"
          : countryCode === "US"
            ? "sales_tax_registered"
            : "vat_registered",
    tin: "123-456-789",
    legalEntityName: "Test Corp",
    registeredAddress: "Makati City",
    statusEffectiveFrom: "2024-01-01",
    ...(overrides.profile ?? {}),
  });

  return {
    businessId: BIZ_ID,
    documentType: "sale",
    documentDate: "2026-06-15",
    scope: "sales",
    profile,
    countryPack: getCountryPack(countryCode),
    regimes: SEEDED_REGIMES,
    rules: SEEDED_RULES,
    withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
    businessTaxCodes: buildPresetBusinessTaxCodes(BIZ_ID, countryCode),
    overrides: [],
    ...overrides,
  };
}

describe("Multi-Country Golden Tax Engine", () => {
  it("PH VAT 12% inclusive golden calculation", () => {
    const ctx = makeCtx("PH", {
      profile: {
        ...createDefaultBusinessTaxProfile(BIZ_ID, {
          countryCode: "PH",
          taxStatus: "vat_registered",
          tin: "123-456-789",
          statusEffectiveFrom: "2024-01-01",
          priceIncludesTax: true,
        }),
      },
    });
    const res = calculateTax(ctx, [
      { lineId: "l1", description: "Coffee", quantity: 1, unitPrice: 112 },
    ]);
    expect(res.totals.vatableSales).toBe(100);
    expect(res.totals.taxAmount).toBe(12);
    expect(res.totals.total).toBe(112);
  });

  it("PH VAT 12% exclusive golden calculation", () => {
    const ctx = makeCtx("PH", {
      profile: createDefaultBusinessTaxProfile(BIZ_ID, {
        countryCode: "PH",
        taxStatus: "vat_registered",
        tin: "123-456-789",
        statusEffectiveFrom: "2024-01-01",
        priceIncludesTax: false,
      }),
    });
    const res = calculateTax(ctx, [
      { lineId: "l1", description: "Hardware", quantity: 2, unitPrice: 100 },
    ]);
    expect(res.totals.vatableSales).toBe(200);
    expect(res.totals.taxAmount).toBe(24);
    expect(res.totals.total).toBe(224);
  });

  it("PH Senior Citizen / PWD removes 12% VAT and applies 20% discount", () => {
    const ctx = makeCtx("PH", {
      statutoryDiscountType: "senior_citizen",
      statutoryBuyerId: "SC-99881",
      profile: createDefaultBusinessTaxProfile(BIZ_ID, {
        countryCode: "PH",
        taxStatus: "vat_registered",
        tin: "123-456-789",
        statusEffectiveFrom: "2024-01-01",
        priceIncludesTax: true,
      }),
    });
    const res = calculateTax(ctx, [
      { lineId: "l1", description: "Meal", quantity: 1, unitPrice: 112 },
    ]);
    expect(res.totals.vatableSales).toBe(0);
    expect(res.totals.taxAmount).toBe(0);
    expect(res.totals.statutoryDiscount).toBe(20);
    expect(res.totals.exemptSales).toBe(80);
    expect(res.totals.total).toBe(80);
  });

  it("PH Non-VAT Percentage Tax (3%) computes 3% tax without charging VAT", () => {
    const ctx = makeCtx("PH", {
      profile: createDefaultBusinessTaxProfile(BIZ_ID, {
        countryCode: "PH",
        taxStatus: "non_vat",
        statusEffectiveFrom: "2024-01-01",
        priceIncludesTax: false,
      }),
    });
    const res = calculateTax(ctx, [
      { lineId: "l1", description: "Service", quantity: 1, unitPrice: 1000 },
    ]);
    expect(res.lines[0].taxCode).toBe("PT3");
    expect(res.totals.vatableSales).toBe(1000);
    expect(res.totals.taxAmount).toBe(30);
    expect(res.totals.total).toBe(1030);
  });

  it("PH Expanded Withholding Tax separates EWT from VAT base cleanly", () => {
    const ctx = makeCtx("PH", {
      profile: createDefaultBusinessTaxProfile(BIZ_ID, {
        countryCode: "PH",
        taxStatus: "vat_registered",
        tin: "123-456-789",
        statusEffectiveFrom: "2024-01-01",
        priceIncludesTax: false,
        isWithholdingAgent: true,
        enabledWithholdingCategoryIds: ["30000000-0000-4000-8000-000000000103"], // WC160 2%
      }),
    });
    const res = calculateTax(ctx, [
      {
        lineId: "l1",
        description: "Consulting",
        quantity: 1,
        unitPrice: 1000,
        withholdingAtcCode: "WC160",
      },
    ]);
    expect(res.totals.vatableSales).toBe(1000);
    expect(res.totals.taxAmount).toBe(120);
    expect(res.totals.withholdingAmount).toBe(20);
    expect(res.totals.total).toBe(1120);
    expect(res.totals.netPayable).toBe(1100);
  });

  it("SG 9% GST and US 8.25% Sales Tax + XX 10% prove global non-PH engine execution", () => {
    const sg = calculateTax(makeCtx("SG"), [
      { lineId: "l1", description: "SG Item", quantity: 1, unitPrice: 109 },
    ]);
    expect(sg.lines[0].taxCode).toBe("SR");
    expect(sg.totals.vatableSales).toBe(100);
    expect(sg.totals.taxAmount).toBe(9);

    const us = calculateTax(
      makeCtx("US", {
        profile: createDefaultBusinessTaxProfile(BIZ_ID, {
          countryCode: "US",
          taxStatus: "sales_tax_registered",
          priceIncludesTax: false,
          statusEffectiveFrom: "2024-01-01",
        }),
      }),
      [{ lineId: "l1", description: "US Retail Item", quantity: 1, unitPrice: 100 }],
    );
    expect(us.lines[0].taxCode).toBe("US_SHIP_TO");
    expect(us.totals.taxAmount).toBe(8.25);
    expect(us.totals.total).toBe(108.25);

    const xx = calculateTax(
      makeCtx("XX", {
        profile: createDefaultBusinessTaxProfile(BIZ_ID, {
          countryCode: "XX",
          taxStatus: "vat_registered",
          priceIncludesTax: false,
          statusEffectiveFrom: "2024-01-01",
        }),
      }),
      [{ lineId: "l1", description: "Generic Item", quantity: 1, unitPrice: 200 }],
    );
    expect(xx.lines[0].taxCode).toBe("STD");
    expect(xx.totals.taxAmount).toBe(20);
    expect(xx.totals.total).toBe(220);
  });

  it("Reconciles per-line vs per-document rounding differences", () => {
    const lines = [
      { lineId: "1", description: "A", quantity: 1, unitPrice: 10.04 },
      { lineId: "2", description: "B", quantity: 1, unitPrice: 10.04 },
    ];
    // Exclusive 12%: raw tax per line = 1.2048 -> rounds per line to 1.20 + 1.20 = 2.40
    // Document sum raw = 2.4096 -> rounds to 2.41!
    const perLine = calculateTax(
      makeCtx("PH", {
        profile: createDefaultBusinessTaxProfile(BIZ_ID, {
          countryCode: "PH",
          taxStatus: "vat_registered",
          tin: "123-456-789",
          statusEffectiveFrom: "2024-01-01",
          priceIncludesTax: false,
          roundingMode: "line",
        }),
      }),
      lines,
    );
    const perDoc = calculateTax(
      makeCtx("PH", {
        profile: createDefaultBusinessTaxProfile(BIZ_ID, {
          countryCode: "PH",
          taxStatus: "vat_registered",
          tin: "123-456-789",
          statusEffectiveFrom: "2024-01-01",
          priceIncludesTax: false,
          roundingMode: "document",
        }),
      }),
      lines,
    );
    expect(perLine.totals.taxAmount).toBe(2.4);
    expect(perDoc.totals.taxAmount).toBe(2.41);
  });

  it("Enforces strict 5-layer precedence: transaction > customer > item/category > business > country", () => {
    const codes: BusinessTaxCode[] = [
      ...buildPresetBusinessTaxCodes(BIZ_ID, "PH"),
      {
        id: "cust-5",
        businessId: BIZ_ID,
        presetRuleId: null,
        code: "CUST5",
        name: "Custom 5%",
        rate: 5,
        customRate: 5,
        taxCategory: "output_tax",
        scope: "sales",
        validFrom: "2024-01-01",
        isActive: true,
        isDefaultSales: false,
        isDefaultPurchase: false,
        isLocked: false,
        isArchived: false,
      },
      {
        id: "txn-2",
        businessId: BIZ_ID,
        presetRuleId: null,
        code: "TXN2",
        name: "Txn Override 2%",
        rate: 2,
        customRate: 2,
        taxCategory: "output_tax",
        scope: "sales",
        validFrom: "2024-01-01",
        isActive: true,
        isDefaultSales: false,
        isDefaultPurchase: false,
        isLocked: false,
        isArchived: false,
      },
    ];

    const zeroCode = codes.find((c) => c.code === "VAT0")!;
    const exemptCode = codes.find((c) => c.code === "VATEX")!;

    const overrides: TaxOverride[] = [
      {
        id: "ov-cat",
        businessId: BIZ_ID,
        targetType: "category",
        targetId: "cat-food",
        taxCodeId: exemptCode.id,
        reason: "Basic food exempt",
        validFrom: "2024-01-01",
        isArchived: false,
      },
      {
        id: "ov-item",
        businessId: BIZ_ID,
        targetType: "item",
        targetId: "item-1",
        taxCodeId: "cust-5",
        reason: "Item special rate",
        validFrom: "2024-01-01",
        isArchived: false,
      },
      {
        id: "ov-cust",
        businessId: BIZ_ID,
        targetType: "customer",
        targetId: "cust-ecozone",
        taxCodeId: zeroCode.id,
        exemptionCertificateNumber: "PEZA-2026-01",
        exemptionCertificateExpiry: "2026-12-31",
        reason: "Zero-rated ecozone enterprise",
        validFrom: "2024-01-01",
        isArchived: false,
      },
    ];

    const ctx = makeCtx("PH", {
      customerId: "cust-ecozone",
      businessTaxCodes: codes,
      overrides,
    });

    const det = determineTax(ctx, [
      {
        lineId: "line-txn",
        productId: "item-1",
        categoryId: "cat-food",
        description: "Transaction overridden",
        quantity: 1,
        unitPrice: 100,
        transactionOverrideCodeId: "txn-2",
      },
      {
        lineId: "line-cust",
        productId: "item-1",
        categoryId: "cat-food",
        description: "Customer overridden",
        quantity: 1,
        unitPrice: 100,
      },
    ]);

    expect(det[0].resolutionLayer).toBe("transaction_override");
    expect(det[0].taxCode).toBe("TXN2");
    expect(det[1].resolutionLayer).toBe("customer_override");
    expect(det[1].taxCode).toBe("VAT0");
    expect(det[1].exemptionCertificateNumber).toBe("PEZA-2026-01");

    // Expired customer cert falls back to item override
    const expiredDet = determineTax({ ...ctx, documentDate: "2027-01-05" }, [
      {
        lineId: "line-item",
        productId: "item-1",
        categoryId: "cat-food",
        description: "Fallback to item",
        quantity: 1,
        unitPrice: 100,
      },
    ]);
    expect(expiredDet[0].resolutionLayer).toBe("item_category_override");
    expect(expiredDet[0].taxCode).toBe("CUST5");
  });

  it("Respects effective-date boundaries across versioned rules & preserves immutable snapshots", () => {
    const v2Rule: TaxRule = {
      id: "rule-xx-v2",
      regimeId: "10000000-0000-4000-8000-000000000401",
      ruleGroupKey: "xx_vat_10",
      code: "STD",
      name: "Standard VAT Revised (15%)",
      rate: 15,
      taxCategory: "output_tax",
      scope: "both",
      appliesTo: "all",
      validFrom: "2026-07-01",
      version: 2,
      isLocked: true,
      isArchived: false,
      issuanceNote: "Effective Jul 1 2026",
    };

    const baseCtx = makeCtx("XX", {
      rules: [...SEEDED_RULES, v2Rule],
      businessTaxCodes: [
        {
          id: "preset-xx-STD",
          businessId: BIZ_ID,
          presetRuleId: "20000000-0000-4000-8000-000000000401",
          code: "STD",
          name: "Standard rate",
          rate: 10,
          taxCategory: "output_tax",
          scope: "both",
          validFrom: "2024-01-01",
          isActive: true,
          isDefaultSales: true,
          isDefaultPurchase: true,
          isLocked: true,
          isArchived: false,
        },
      ],
      profile: createDefaultBusinessTaxProfile(BIZ_ID, {
        countryCode: "XX",
        taxStatus: "vat_registered",
        priceIncludesTax: false,
        statusEffectiveFrom: "2024-01-01",
      }),
    });

    const beforeCtx = { ...baseCtx, documentDate: "2026-06-30", documentId: "doc-june" };
    const beforeCalc = calculateTax(beforeCtx, [
      { lineId: "l1", description: "Item", quantity: 1, unitPrice: 100 },
    ]);
    const beforeSnap = buildTaxPostingArtifacts(beforeCtx, beforeCalc);

    const afterCtx = { ...baseCtx, documentDate: "2026-07-01", documentId: "doc-july" };
    const afterCalc = calculateTax(afterCtx, [
      { lineId: "l1", description: "Item", quantity: 1, unitPrice: 100 },
    ]);
    const afterSnap = buildTaxPostingArtifacts(afterCtx, afterCalc);

    expect(beforeSnap.snapshots[0].rate).toBe(10);
    expect(beforeSnap.snapshots[0].taxAmount).toBe(10);
    expect(beforeSnap.snapshots[0].ruleVersion).toBe(1);

    expect(afterSnap.snapshots[0].rate).toBe(15);
    expect(afterSnap.snapshots[0].taxAmount).toBe(15);
    expect(afterSnap.snapshots[0].ruleVersion).toBe(2);
    // Earlier posted snapshot stays unchanged
    expect(beforeSnap.snapshots[0].taxAmount).toBe(10);
  });

  it("Allows plugging a custom external TaxProvider per country without changing callers", () => {
    const mockExternal: TaxProvider = {
      id: "external_api_mock",
      name: "External US Tax Engine",
      supportsCountry: (c) => c === "US",
      determineTax: () => [
        {
          lineId: "l1",
          ruleId: null,
          ruleVersion: 99,
          businessTaxCodeId: null,
          taxCode: "AVALARA_NY",
          taxCategory: "output_tax",
          rate: 8.875,
          resolutionLayer: "country_preset",
          resolutionReason: "External provider NY lookup",
          statutoryDiscountRate: 0,
          withholdingRate: 0,
        },
      ],
      calculateTax: (ctx, lines) => ({
        countryCode: ctx.profile.countryCode,
        roundingMode: "document",
        priceIncludesTax: false,
        lines: lines.map((l) => ({
          lineId: l.lineId,
          ruleId: null,
          ruleVersion: 99,
          businessTaxCodeId: null,
          taxCode: "AVALARA_NY",
          taxCategory: "output_tax",
          rate: 8.875,
          resolutionLayer: "country_preset",
          resolutionReason: "External provider",
          statutoryDiscountRate: 0,
          withholdingRate: 0,
          description: l.description,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          grossAmount: 100,
          regularDiscount: 0,
          statutoryDiscountAmount: 0,
          taxableBase: 100,
          exemptAmount: 0,
          zeroRatedAmount: 0,
          taxAmount: 8.88,
          withholdingAmount: 0,
          lineTotal: 108.88,
          netPayable: 108.88,
        })),
        totals: {
          gross: 100,
          regularDiscount: 0,
          statutoryDiscount: 0,
          vatableSales: 100,
          exemptSales: 0,
          zeroRatedSales: 0,
          taxAmount: 8.88,
          withholdingAmount: 0,
          total: 108.88,
          netPayable: 108.88,
        },
      }),
      postTax: (ctx, calc) => buildTaxPostingArtifacts(ctx, calc),
    };

    registerTaxProvider("US", mockExternal);
    try {
      const p = getTaxProviderForCountry("US");
      expect(p.id).toBe("external_api_mock");
      const out = p.calculateTax(makeCtx("US"), [
        { lineId: "l1", description: "NY Shirt", quantity: 1, unitPrice: 100 },
      ]);
      expect(out.totals.taxAmount).toBe(8.88);
    } finally {
      unregisterTaxProvider("US");
    }
  });

  it("Reconciles stale vat_registered profile rows against non_vat business_compliance", () => {
    expect(
      reconcileTaxStatusWithCompliance({
        countryCode: "PH",
        profileRow: { tax_status: "vat_registered" },
        complianceRow: { vat_registration_type: "non_vat", is_vat_registered: false },
      }),
    ).toBe("non_vat");

    expect(
      reconcileTaxStatusWithCompliance({
        countryCode: "PH",
        profileRow: { tax_status: "vat_registered", updated_at: "2026-12-01T00:00:00Z" },
        complianceRow: {
          vat_registration_type: "non_vat",
          is_vat_registered: false,
          updated_at: "2026-12-10T00:00:00Z",
        },
      }),
    ).toBe("non_vat");

    expect(
      reconcileTaxStatusWithCompliance({
        countryCode: "PH",
        profileRow: { tax_status: "vat_registered", updated_at: "2026-12-11T00:00:00Z" },
        complianceRow: {
          vat_registration_type: "non_vat",
          is_vat_registered: false,
          updated_at: "2026-12-10T00:00:00Z",
        },
      }),
    ).toBe("non_vat");

    expect(
      reconcileTaxStatusWithCompliance({
        countryCode: "PH",
        profileRow: { tax_status: "vat_registered", updated_at: "2026-12-11T00:00:00Z" },
        complianceRow: {
          vat_registration_type: "vat_exempt",
          is_vat_registered: false,
          updated_at: "2026-12-10T00:00:00Z",
        },
      }),
    ).toBe("exempt");
  });

  it("Suppresses VAT12 item/default overrides when a PH business is Non-VAT or VAT-exempt", () => {
    const phCodes = buildPresetBusinessTaxCodes(BIZ_ID, "PH");
    const vat12Code = phCodes.find((c) => c.code === "VAT12")!;
    const nonVatCtx = makeCtx("PH", {
      businessTaxCodes: phCodes,
      overrides: [
        {
          id: "ov-vat-item",
          businessId: BIZ_ID,
          targetType: "item",
          targetId: "item-seeded-vat",
          taxCodeId: vat12Code.id,
          reason: "Seeded 12% VAT product",
          validFrom: "2024-01-01",
          isArchived: false,
        },
      ],
      profile: createDefaultBusinessTaxProfile(BIZ_ID, {
        countryCode: "PH",
        taxStatus: "non_vat",
        statusEffectiveFrom: "2099-01-01",
        priceIncludesTax: true,
        defaultSalesTaxCodeId: vat12Code.id,
      }),
    });

    const out = calculateTax(nonVatCtx, [
      {
        lineId: "l1",
        productId: "item-seeded-vat",
        description: "Bottled Water",
        quantity: 1,
        unitPrice: 100,
      },
    ]);
    expect(out.lines[0].taxCode).toBe("PT3");
    expect(out.totals.vatableSales).toBe(100);
    expect(out.totals.taxAmount).toBe(3);
  });
});
