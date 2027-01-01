import { describe, expect, it } from "vitest";
import {
  aggregateSgGstF5,
  buildGstDocumentSnapshot,
  calculateGlobalTax,
  validateRegistrationIdentifier,
} from "./index";

describe("Singapore GST localization (IRAS)", () => {
  it("resolves historical 8% (2023) vs current 9% (2024+)", () => {
    const y2023 = calculateGlobalTax({
      businessId: "biz-sg",
      countryCode: "SG",
      documentDate: "2023-12-31",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "SG",
      destinationJurisdictionCode: "SG",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Svc",
          supplyType: "services",
          quantity: "1",
          unitAmount: "100.00",
        },
      ],
    });
    expect(y2023.taxTotal).toBe("8.00");

    const y2026 = calculateGlobalTax({
      businessId: "biz-sg",
      countryCode: "SG",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "SG",
      destinationJurisdictionCode: "SG",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Svc",
          supplyType: "services",
          quantity: "1",
          unitAmount: "100.00",
        },
      ],
    });
    expect(y2026.taxTotal).toBe("9.00");
    expect(y2026.isJournalBalanced).toBe(true);
  });

  it("enforces OVR threshold, pay-only B2C LVG, and B2B Reverse Charge for partially exempt", () => {
    const ovr = calculateGlobalTax({
      businessId: "biz-sg",
      countryCode: "SG",
      documentDate: "2026-04-01",
      direction: "purchases",
      pricingMode: "exclusive",
      originJurisdictionCode: "SG",
      destinationJurisdictionCode: "SG",
      counterpartyKind: "b2c",
      isImport: true,
      isLowValueGoods: true,
      globalTurnover: "2000000",
      localB2cTurnover: "150000",
      lines: [
        {
          lineId: "1",
          description: "LVG",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "200.00",
        },
      ],
    });
    expect(ovr.taxTotal).toBe("18.00");
    expect(ovr.itcTotal).toBe("0.00");
    expect(ovr.complianceFlags.some((f) => f.includes("OVR"))).toBe(true);

    const rc = calculateGlobalTax({
      businessId: "biz-sg",
      countryCode: "SG",
      documentDate: "2026-04-01",
      direction: "purchases",
      pricingMode: "exclusive",
      originJurisdictionCode: "SG",
      destinationJurisdictionCode: "SG",
      counterpartyKind: "b2b",
      isReverseCharge: true,
      isPartiallyExemptBusiness: true,
      lines: [
        {
          lineId: "1",
          description: "Imported SaaS",
          supplyType: "services",
          quantity: "1",
          unitAmount: "1000.00",
        },
      ],
    });
    expect(rc.taxTotal).toBe("90.00");
    expect(rc.isJournalBalanced).toBe(true);

    const f5 = aggregateSgGstF5([
      buildGstDocumentSnapshot({
        id: "sg-rc1",
        documentNumber: "RC-1",
        documentType: "purchase",
        result: rc,
      }),
    ]);
    expect(f5.box14ReverseChargeValue).toBe("1000.00");
  });

  it("validates UEN and GST registration number formats", () => {
    expect(validateRegistrationIdentifier("SG", "uen", "201234567A").valid).toBe(true);
    expect(validateRegistrationIdentifier("SG", "gst_reg_no", "M90345678X").valid).toBe(true);
    expect(validateRegistrationIdentifier("SG", "uen", "BAD").valid).toBe(false);
  });
});
