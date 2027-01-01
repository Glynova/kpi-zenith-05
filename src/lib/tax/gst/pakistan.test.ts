import { describe, expect, it } from "vitest";
import { calculateGlobalTax } from "./index";

describe("Pakistan FBR goods & provincial services sales tax", () => {
  it("routes goods to federal FBR (18%) and services separately to provincial authorities", () => {
    const mixed = calculateGlobalTax({
      businessId: "biz-pk",
      countryCode: "PK",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "PK-FBR",
      destinationJurisdictionCode: "PK-SRB",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "g1",
          description: "Machinery",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "1000.00",
        },
        {
          lineId: "s1",
          description: "Consulting",
          supplyType: "services",
          quantity: "1",
          unitAmount: "1000.00",
        },
      ],
    });

    const goodsLine = mixed.lines.find((l) => l.lineId === "g1")!;
    const svcLine = mixed.lines.find((l) => l.lineId === "s1")!;

    expect(goodsLine.jurisdictionCode).toBe("PK-FBR");
    expect(goodsLine.authorityAcronym).toBe("FBR");
    expect(goodsLine.taxAmount).toBe("180.00");
    expect(goodsLine.components[0].code).toBe("SALES_TAX");

    expect(svcLine.jurisdictionCode).toBe("PK-SRB");
    expect(svcLine.authorityAcronym).toBe("SRB");
    expect(svcLine.taxAmount).toBe("130.00");
    expect(svcLine.components[0].code).toBe("SERVICE_TAX");

    expect(mixed.taxTotal).toBe("310.00");
    expect(mixed.isJournalBalanced).toBe(true);
    expect(mixed.complianceFlags.some((f) => f.includes("Split Regime"))).toBe(true);
  });

  it("applies distinct rates across PRA, KPRA, and BRA", () => {
    for (const jur of ["PK-PRA", "PK-KPRA", "PK-BRA"]) {
      const res = calculateGlobalTax({
        businessId: "biz-pk",
        countryCode: "PK",
        documentDate: "2026-04-01",
        direction: "sales",
        pricingMode: "exclusive",
        originJurisdictionCode: jur,
        destinationJurisdictionCode: jur,
        counterpartyKind: "b2b",
        lines: [
          {
            lineId: "1",
            description: "Service",
            supplyType: "services",
            quantity: "1",
            unitAmount: "100.00",
          },
        ],
      });
      expect(res.taxTotal, `Failed for ${jur}`).toBe("15.00");
      expect(res.lines[0].jurisdictionCode).toBe(jur);
    }
  });
});
