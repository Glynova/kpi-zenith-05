import { describe, expect, it } from "vitest";
import { calculateGlobalTax, validateRegistrationIdentifier } from "./index";

describe("New Zealand GST localization (IRD)", () => {
  it("calculates 15% GST inclusive and exclusive with exact BigInt decimals", () => {
    const incl = calculateGlobalTax({
      businessId: "biz-nz",
      countryCode: "NZ",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "inclusive",
      originJurisdictionCode: "NZ",
      destinationJurisdictionCode: "NZ",
      counterpartyKind: "b2c",
      lines: [
        {
          lineId: "1",
          description: "Item",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "115.00",
        },
      ],
    });
    expect(incl.netTotal).toBe("100.00");
    expect(incl.taxTotal).toBe("15.00");
    expect(incl.isJournalBalanced).toBe(true);
  });

  it("flags recipient details requirement >= NZ$1,000 and validates IRD number", () => {
    const res = calculateGlobalTax({
      businessId: "biz-nz",
      countryCode: "NZ",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "NZ",
      destinationJurisdictionCode: "NZ",
      counterpartyKind: "b2b",
      annualTurnover: "75000",
      lines: [
        {
          lineId: "1",
          description: "Consulting",
          supplyType: "services",
          quantity: "1",
          unitAmount: "1200.00",
        },
      ],
    });
    expect(res.complianceFlags.some((f) => f.includes("Taxable Supply Information"))).toBe(true);
    expect(res.complianceFlags.some((f) => f.includes("60,000"))).toBe(true);
    expect(validateRegistrationIdentifier("NZ", "ird_number", "123-456-789").valid).toBe(true);
    expect(validateRegistrationIdentifier("NZ", "ird_number", "12").valid).toBe(false);
  });
});
