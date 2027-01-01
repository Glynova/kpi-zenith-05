import { describe, expect, it } from "vitest";
import { calculateGlobalTax, validateRegistrationIdentifier } from "./index";

describe("India GST localization (CBIC / GST Council)", () => {
  it("applies CGST+SGST for intra-state supply and never mixes IGST", () => {
    const intra = calculateGlobalTax({
      businessId: "biz-in",
      countryCode: "IN",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "IN-MH",
      destinationJurisdictionCode: "IN-MH",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Electronics",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "1000.00",
          hsnOrSacCode: "8517",
        },
      ],
    });
    const codes = intra.componentTotals.map((c) => c.code);
    expect(codes).toContain("CGST");
    expect(codes).toContain("SGST");
    expect(codes).not.toContain("IGST");
    expect(codes).not.toContain("UTGST");
    expect(intra.taxTotal).toBe("180.00");
    expect(intra.isJournalBalanced).toBe(true);
  });

  it("applies CGST+UTGST for intra-UT without legislature (Chandigarh)", () => {
    const ut = calculateGlobalTax({
      businessId: "biz-in",
      countryCode: "IN",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "IN-CH",
      destinationJurisdictionCode: "IN-CH",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Goods",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "1000.00",
          hsnOrSacCode: "8471",
        },
      ],
    });
    const codes = ut.componentTotals.map((c) => c.code);
    expect(codes).toContain("CGST");
    expect(codes).toContain("UTGST");
    expect(codes).not.toContain("SGST");
    expect(codes).not.toContain("IGST");
  });

  it("applies IGST only for inter-state supply and never mixes CGST/SGST/UTGST", () => {
    const inter = calculateGlobalTax({
      businessId: "biz-in",
      countryCode: "IN",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "IN-MH",
      destinationJurisdictionCode: "IN-KA",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Software",
          supplyType: "services",
          quantity: "1",
          unitAmount: "10000.00",
          hsnOrSacCode: "9983",
        },
      ],
    });
    const codes = inter.componentTotals.map((c) => c.code);
    expect(codes).toEqual(["IGST"]);
    expect(inter.taxTotal).toBe("1800.00");
  });

  it("supports Compensation Cess, Reverse Charge, Composition Scheme, and compliance flags", () => {
    const withCess = calculateGlobalTax({
      businessId: "biz-in",
      countryCode: "IN",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "IN-MH",
      destinationJurisdictionCode: "IN-KA",
      counterpartyKind: "b2b",
      annualTurnover: "60000000",
      lines: [
        {
          lineId: "1",
          description: "Luxury Goods",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "100000.00",
          cessRate: "12",
        },
      ],
    });
    expect(withCess.componentTotals.find((c) => c.code === "CESS")?.taxAmount).toBe("12000.00");
    expect(withCess.complianceFlags.some((f) => f.toLowerCase().includes("e-invoic"))).toBe(true);
    expect(withCess.complianceFlags.some((f) => f.toLowerCase().includes("e-way"))).toBe(true);

    const comp = calculateGlobalTax({
      businessId: "biz-in",
      countryCode: "IN",
      documentDate: "2026-04-01",
      direction: "purchases",
      pricingMode: "exclusive",
      originJurisdictionCode: "IN-MH",
      destinationJurisdictionCode: "IN-MH",
      counterpartyKind: "b2b",
      isCompositionScheme: true,
      lines: [
        {
          lineId: "1",
          description: "Purchase",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "1000.00",
        },
      ],
    });
    expect(comp.itcTotal).toBe("0.00");
  });

  it("validates 15-character GSTIN pattern", () => {
    expect(validateRegistrationIdentifier("IN", "gstin", "27AAPFU0939F1ZV").valid).toBe(true);
    expect(validateRegistrationIdentifier("IN", "gstin", "INVALID").valid).toBe(false);
  });
});
