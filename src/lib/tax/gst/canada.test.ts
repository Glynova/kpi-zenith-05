import { describe, expect, it } from "vitest";
import { calculateGlobalTax } from "./index";

describe("Canada GST / HST / PST / QST localization (CRA & Revenu Québec)", () => {
  it("applies exact historical NS HST 15% before 2025-04-01 and 14% from 2025-04-01", () => {
    const before = calculateGlobalTax({
      businessId: "biz-ca",
      countryCode: "CA",
      documentDate: "2025-03-31",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "CA-NS",
      destinationJurisdictionCode: "CA-NS",
      counterpartyKind: "b2c",
      lines: [
        {
          lineId: "1",
          description: "Item",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "100.00",
        },
      ],
    });
    expect(before.taxTotal).toBe("15.00");
    expect(before.componentTotals[0].code).toBe("HST");

    const after = calculateGlobalTax({
      businessId: "biz-ca",
      countryCode: "CA",
      documentDate: "2025-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "CA-NS",
      destinationJurisdictionCode: "CA-NS",
      counterpartyKind: "b2c",
      lines: [
        {
          lineId: "1",
          description: "Item",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "100.00",
        },
      ],
    });
    expect(after.taxTotal).toBe("14.00");
    expect(after.componentTotals[0].code).toBe("HST");
  });

  it("calculates Quebec non-compound QST (9.975%) separately from GST (5%)", () => {
    const qc = calculateGlobalTax({
      businessId: "biz-ca",
      countryCode: "CA",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "CA-QC",
      destinationJurisdictionCode: "CA-QC",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Service",
          supplyType: "services",
          quantity: "1",
          unitAmount: "1000.00",
        },
      ],
    });
    const gst = qc.componentTotals.find((c) => c.code === "GST");
    const qst = qc.componentTotals.find((c) => c.code === "QST");
    expect(gst?.taxAmount).toBe("50.00");
    expect(qst?.taxAmount).toBe("99.75"); // NOT 104.74 (non-compound since 2013)
    expect(qc.taxTotal).toBe("149.75");
    expect(qc.isJournalBalanced).toBe(true);
  });

  it("treats BC PST as non-creditable while GST remains creditable on purchases", () => {
    const bc = calculateGlobalTax({
      businessId: "biz-ca",
      countryCode: "CA",
      documentDate: "2026-04-01",
      direction: "purchases",
      pricingMode: "exclusive",
      originJurisdictionCode: "CA-BC",
      destinationJurisdictionCode: "CA-BC",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Equipment",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "100.00",
        },
      ],
    });
    expect(bc.itcTotal).toBe("5.00");
    expect(bc.nonCreditableTaxTotal).toBe("7.00");
    expect(bc.isJournalBalanced).toBe(true);
  });

  it("covers all 13 provinces and territories with correct regimes", () => {
    const expected: Record<string, string> = {
      "CA-AB": "5.00",
      "CA-NT": "5.00",
      "CA-NU": "5.00",
      "CA-YT": "5.00",
      "CA-ON": "13.00",
      "CA-NS": "14.00",
      "CA-NB": "15.00",
      "CA-NL": "15.00",
      "CA-PE": "15.00",
      "CA-BC": "12.00",
      "CA-MB": "12.00",
      "CA-SK": "11.00",
      "CA-QC": "14.98",
    };
    for (const [prov, expectedTax] of Object.entries(expected)) {
      const res = calculateGlobalTax({
        businessId: "biz-ca",
        countryCode: "CA",
        documentDate: "2026-04-01",
        direction: "sales",
        pricingMode: "exclusive",
        originJurisdictionCode: prov,
        destinationJurisdictionCode: prov,
        counterpartyKind: "b2c",
        lines: [
          {
            lineId: "1",
            description: "Test",
            supplyType: "goods",
            quantity: "1",
            unitAmount: "100.00",
          },
        ],
      });
      expect(res.taxTotal, `Failed for ${prov}`).toBe(expectedTax);
    }
  });
});
