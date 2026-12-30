import { describe, expect, it } from "vitest";

import {
  extractTrailingSequence,
  formatSequencePreview,
  normalizeSequencePrefix,
} from "@/lib/live-doc-sequences";
import {
  COMPLIANCE_PACK_LIST,
  COMPLIANCE_PACKS,
  formatMoneyInCurrency,
  getCompliancePack,
  getEffectiveTaxIdLabel,
  normalizeComplianceCountryCode,
} from "@/lib/tax/compliance-packs";

describe("5-country compliance pack config", () => {
  it("exposes all 5 packs in one normalized schema", () => {
    expect(COMPLIANCE_PACK_LIST.map((p) => p.code)).toEqual(["PH", "US", "EU_UK", "SG", "GLOBAL"]);

    expect(COMPLIANCE_PACKS.PH.defaultCurrency).toBe("PHP");
    expect(COMPLIANCE_PACKS.PH.taxIdLabel).toBe("TIN");
    expect(COMPLIANCE_PACKS.PH.secondaryIdLabel).toBe("Branch Code");
    expect(COMPLIANCE_PACKS.PH.complianceDrawerTitle).toContain("BIR");
    expect(COMPLIANCE_PACKS.PH.accountingTools.showBirEis).toBe(true);

    expect(COMPLIANCE_PACKS.US.defaultCurrency).toBe("USD");
    expect(COMPLIANCE_PACKS.US.taxIdLabel).toBe("EIN / State Tax ID");
    expect(COMPLIANCE_PACKS.US.accountingTools.showBirEis).toBe(false);
    expect(COMPLIANCE_PACKS.US.accountingTools.showUsSalesTax).toBe(true);

    expect(COMPLIANCE_PACKS.EU_UK.currencyOptions.map((c) => c.code)).toEqual(["EUR", "GBP"]);
    expect(COMPLIANCE_PACKS.EU_UK.taxIdLabel).toBe("VAT Registration No.");
    expect(COMPLIANCE_PACKS.EU_UK.accountingTools.showVatReverseCharge).toBe(true);

    expect(COMPLIANCE_PACKS.SG.defaultCurrency).toBe("SGD");
    expect(COMPLIANCE_PACKS.SG.taxIdLabel).toBe("UEN / GST Reg. No.");
    expect(COMPLIANCE_PACKS.SG.accountingTools.showInvoiceNow).toBe(true);

    expect(COMPLIANCE_PACKS.GLOBAL.currencySelectable).toBe(true);
    expect(COMPLIANCE_PACKS.GLOBAL.complianceDrawerTitle).toBeNull();
    expect(COMPLIANCE_PACKS.GLOBAL.optionalFields).toEqual([]);
    expect(COMPLIANCE_PACKS.GLOBAL.accountingTools.showBirEis).toBe(false);
  });

  it("maps legacy country codes safely to the 5 packs", () => {
    expect(normalizeComplianceCountryCode("XX")).toBe("GLOBAL");
    expect(
      normalizeComplianceCountryCode("XX", {
        other: {
          vatGstNumber: "GB123456789",
          jurisdictionName: "United Kingdom",
          rateTable: { standard: 20, reduced: 5, zero: 0, exempt: 0 },
          reverseCharge: false,
          optionalEInvoiceId: "",
        },
      }),
    ).toBe("EU_UK");
    expect(normalizeComplianceCountryCode("GB")).toBe("EU_UK");
    expect(normalizeComplianceCountryCode("EU")).toBe("EU_UK");
    expect(normalizeComplianceCountryCode("SG")).toBe("SG");
    expect(normalizeComplianceCountryCode("US")).toBe("US");
    expect(normalizeComplianceCountryCode("PH")).toBe("PH");
  });

  it("supports editable tax ID labels in Global Standard mode", () => {
    const globalPack = getCompliancePack("GLOBAL");
    expect(getEffectiveTaxIdLabel(globalPack, null)).toBe("Tax Registration ID");
    expect(
      getEffectiveTaxIdLabel(globalPack, {
        invoiceTemplateConfig: {
          title: "Invoice",
          showVatBreakdown: true,
          customTaxIdLabel: "ABN",
        } as never,
      }),
    ).toBe("ABN");
  });

  it("formats currency amounts accurately across global currencies", () => {
    expect(formatMoneyInCurrency(1234.5, "PHP")).toContain("1,234.50");
    expect(formatMoneyInCurrency(1234.5, "USD")).toBe("$1,234.50");
    expect(formatMoneyInCurrency(1234.5, "EUR")).toContain("1,234.50");
    expect(formatMoneyInCurrency(1234.5, "GBP")).toBe("£1,234.50");
    expect(formatMoneyInCurrency(1234.5, "SGD")).toContain("1,234.50");
  });
});

describe("live document sequence helpers", () => {
  it("normalizes prefixes with clean trailing hyphens", () => {
    expect(normalizeSequencePrefix("INV")).toBe("INV-");
    expect(normalizeSequencePrefix("QT")).toBe("QT-");
    expect(normalizeSequencePrefix("POS1")).toBe("POS1-");
    expect(normalizeSequencePrefix("INV-2026")).toBe("INV-2026-");
    expect(normalizeSequencePrefix("INV-")).toBe("INV-");
    expect(normalizeSequencePrefix(" INV 2026 ")).toBe("INV2026-");
    expect(normalizeSequencePrefix("", "QT-")).toBe("QT-");
    expect(normalizeSequencePrefix(null, "POS1-")).toBe("POS1-");
  });

  it("extracts trailing numbers and formats previews cleanly", () => {
    expect(extractTrailingSequence("INV-2026-000017")).toBe(17);
    expect(extractTrailingSequence("POS1-000042")).toBe(42);
    expect(extractTrailingSequence("QT-2026-000003")).toBe(3);
    expect(extractTrailingSequence("")).toBe(0);
    expect(formatSequencePreview("POS1-", 1, 6)).toBe("POS1-000001");
    expect(formatSequencePreview("INV", 19, 6)).toBe("INV-000019");
    expect(formatSequencePreview("QT", 2, 6)).toBe("QT-000002");
    expect(formatSequencePreview("INV-2026-", 18, 6)).toBe("INV-2026-000018");
  });
});
