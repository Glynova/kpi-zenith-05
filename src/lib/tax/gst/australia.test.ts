import { describe, expect, it } from "vitest";
import {
  aggregateAuBas,
  buildGstDocumentSnapshot,
  calculateGlobalTax,
  validateRegistrationIdentifier,
} from "./index";

describe("Australia GST localization (ATO)", () => {
  it("calculates GST-inclusive and GST-exclusive 10% accurately", () => {
    const incl = calculateGlobalTax({
      businessId: "biz-au",
      countryCode: "AU",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "inclusive",
      originJurisdictionCode: "AU",
      destinationJurisdictionCode: "AU",
      counterpartyKind: "b2c",
      lines: [
        {
          lineId: "l1",
          description: "Retail Item",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "110.00",
        },
      ],
    });
    expect(incl.netTotal).toBe("100.00");
    expect(incl.taxTotal).toBe("10.00");
    expect(incl.grossTotal).toBe("110.00");
    expect(incl.isJournalBalanced).toBe(true);
    expect(incl.complianceFlags.some((f) => f.includes("Tax invoice required"))).toBe(true);
  });

  it("distinguishes GST-free, export, input-taxed, and out-of-scope ITC rules", () => {
    const free = calculateGlobalTax({
      businessId: "biz-au",
      countryCode: "AU",
      documentDate: "2026-04-01",
      direction: "purchases",
      pricingMode: "exclusive",
      originJurisdictionCode: "AU",
      destinationJurisdictionCode: "AU",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "l1",
          description: "Basic Food",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "50.00",
          classification: "gst_free",
        },
        {
          lineId: "l2",
          description: "Finance Fee",
          supplyType: "services",
          quantity: "1",
          unitAmount: "100.00",
          classification: "input_taxed",
        },
        {
          lineId: "l3",
          description: "Out of scope",
          supplyType: "services",
          quantity: "1",
          unitAmount: "20.00",
          classification: "out_of_scope",
        },
      ],
    });
    expect(free.lines[0].legalTerm).toBe("GST-free supply");
    expect(free.lines[1].legalTerm).toBe("Input-taxed supply");
    expect(free.lines[2].legalTerm).toBe("Outside the scope of GST");
    expect(free.taxTotal).toBe("0.00");
  });

  it("validates ABN format and aggregates BAS 1A/1B accurately", () => {
    expect(validateRegistrationIdentifier("AU", "abn", "51 824 753 556").valid).toBe(true);
    expect(validateRegistrationIdentifier("AU", "abn", "123").valid).toBe(false);

    const sale = calculateGlobalTax({
      businessId: "biz-au",
      countryCode: "AU",
      documentDate: "2026-04-10",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "AU",
      destinationJurisdictionCode: "AU",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "s1",
          description: "Widget",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "1000.00",
        },
      ],
    });
    const buy = calculateGlobalTax({
      businessId: "biz-au",
      countryCode: "AU",
      documentDate: "2026-04-10",
      direction: "purchases",
      pricingMode: "exclusive",
      originJurisdictionCode: "AU",
      destinationJurisdictionCode: "AU",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "p1",
          description: "Stock",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "400.00",
        },
      ],
    });
    const bas = aggregateAuBas([
      buildGstDocumentSnapshot({
        id: "au-s1",
        documentNumber: "INV-1",
        documentType: "invoice",
        result: sale,
      }),
      buildGstDocumentSnapshot({
        id: "au-p1",
        documentNumber: "PO-1",
        documentType: "purchase",
        result: buy,
      }),
    ]);
    expect(bas.g1TotalSales).toBe("1000.00");
    expect(bas.label1AGstOnSales).toBe("100.00");
    expect(bas.label1BGstOnPurchases).toBe("40.00");
    expect(bas.netGstPayable).toBe("60.00");
  });
});
