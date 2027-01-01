import { describe, expect, it } from "vitest";
import {
  aggregateBdMushak91,
  buildGstDocumentSnapshot,
  calculateGlobalTax,
  getTaxModule,
  validateRegistrationIdentifier,
} from "./index";

describe("Bangladesh NBR VAT & Supplementary Duty localization", () => {
  it("uses legal VAT & SD terminology rather than mislabeling as GST", () => {
    const mod = getTaxModule("BD")!;
    expect(mod.definition.primaryRegime).toBe("vat");
    expect(mod.definition.officialTaxTerminology).toContain("Supplementary Duty");
    expect(mod.definition.invoiceRequirements.documentTitle).toContain("Mushak 6.3");
  });

  it("calculates compound VAT (15%) on top of Base + Supplementary Duty (20%)", () => {
    const res = calculateGlobalTax({
      businessId: "biz-bd",
      countryCode: "BD",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "BD",
      destinationJurisdictionCode: "BD",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Luxury Good",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "1000.00",
          supplementaryDutyRate: "20",
        },
      ],
    });
    const sd = res.lines[0].components.find((c) => c.code === "SD")!;
    const vat = res.lines[0].components.find((c) => c.code === "VAT")!;
    expect(sd.taxAmount).toBe("200.00");
    expect(vat.taxableBase).toBe("1200.00");
    expect(vat.taxAmount).toBe("180.00");
    expect(vat.isCompound).toBe(true);
    expect(res.taxTotal).toBe("380.00");
    expect(res.grossTotal).toBe("1380.00");
    expect(res.isJournalBalanced).toBe(true);

    const mushak = aggregateBdMushak91([
      buildGstDocumentSnapshot({
        id: "bd-1",
        documentNumber: "M63-001",
        documentType: "invoice",
        result: res,
      }),
    ]);
    expect(mushak.sdPayable).toBe("200.00");
    expect(mushak.vatOutput).toBe("180.00");
    expect(mushak.note4Standard).toBe("1000.00");
  });

  it("applies Turnover Tax (4%) with no ITC and validates 13-digit BIN", () => {
    const tt = calculateGlobalTax({
      businessId: "biz-bd",
      countryCode: "BD",
      documentDate: "2026-04-01",
      direction: "purchases",
      pricingMode: "exclusive",
      originJurisdictionCode: "BD",
      destinationJurisdictionCode: "BD",
      counterpartyKind: "b2b",
      isCompositionScheme: true,
      lines: [
        {
          lineId: "1",
          description: "Stock",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "1000.00",
        },
      ],
    });
    expect(tt.taxTotal).toBe("40.00");
    expect(tt.itcTotal).toBe("0.00");
    expect(tt.nonCreditableTaxTotal).toBe("40.00");
    expect(validateRegistrationIdentifier("BD", "bin", "001234567-0101").valid).toBe(true);
    expect(validateRegistrationIdentifier("BD", "bin", "12345").valid).toBe(false);
  });
});
