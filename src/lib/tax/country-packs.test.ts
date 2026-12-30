import { describe, expect, it } from "vitest";
import { buildTaxPostingArtifacts, calculateTax } from "./engine";
import {
  applyCountryPackSwitch,
  buildPackTaxCodesForProfile,
  COUNTRY_PACKS,
  createDefaultBusinessTaxProfile,
  getCountryPack,
  getTaxAdviceDisclaimer,
  resolveInvoiceTitleForPack,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./packs";
import { toAdminCountryPackSummary } from "./admin.functions";
import { buildSanitizedTaxProfilePayload } from "./service";
import { validateTaxProfileSave } from "./validation";

const FUTURE_DATE = "2099-01-01";
const TODAY_FIXED = "2026-12-09";

describe("Country Pack Config-Driven Tax Profiles", () => {
  it("Defines declarative configs for PH, SG, US, and Other country with correct defaults and code locking", () => {
    const ph = getCountryPack("PH");
    expect(ph.defaultPriceIncludesTax).toBe(true);
    expect(ph.defaultRoundingMode).toBe("line");
    expect(ph.codesEditable).toBe(false);
    expect(ph.statuses.map((s) => s.label)).toEqual([
      "VAT-registered",
      "Non-VAT (percentage tax)",
      "VAT-exempt",
    ]);
    expect(ph.invoiceTitleOptions.map((o) => o.label)).toEqual([
      "Sales invoice",
      "Service invoice",
    ]);
    expect(ph.preloadedTaxCodes.map((c) => c.code)).toContain("VAT12");
    expect(ph.preloadedTaxCodes.map((c) => c.code)).toContain("PT3");
    expect(getTaxAdviceDisclaimer("PH")).toContain("the BIR");

    const sg = getCountryPack("SG");
    expect(sg.defaultPriceIncludesTax).toBe(true);
    expect(sg.defaultRoundingMode).toBe("line");
    expect(sg.codesEditable).toBe(false);
    expect(sg.statuses.map((s) => s.label)).toEqual(["GST-registered", "Not GST-registered"]);
    expect(sg.preloadedTaxCodes.map((c) => c.code)).toEqual(["SR", "ZR", "ES", "OS", "TX", "IM"]);
    expect(getTaxAdviceDisclaimer("SG")).toContain("IRAS");

    const us = getCountryPack("US");
    expect(us.defaultPriceIncludesTax).toBe(false);
    expect(us.defaultRoundingMode).toBe("document");
    expect(us.codesEditable).toBe(false);
    expect(us.statuses.map((s) => s.label)).toEqual([
      "Collecting sales tax",
      "Not collecting (resale only)",
    ]);
    expect(us.preloadedTaxCodes.map((c) => c.code)).toEqual([
      "US_SHIP_TO",
      "US_EXEMPT",
      "US_RESALE",
      "US_NO_TAX",
    ]);
    expect(getTaxAdviceDisclaimer("US")).toContain("state tax agency");

    const xx = getCountryPack("XX");
    expect(xx.codesEditable).toBe(true);
    expect(xx.statuses.map((s) => s.label)).toEqual(["Registered", "Not registered", "Exempt"]);
    expect(xx.preloadedTaxCodes.map((c) => c.code)).toEqual(["STD", "RED", "ZERO", "EXEMPT"]);
    expect(getTaxAdviceDisclaimer("XX")).toContain("local tax authority");

    expect(Object.keys(COUNTRY_PACKS)).toEqual(["PH", "SG", "US", "XX"]);
  });

  it("returns callback-free, serializable country-pack summaries for platform admin", () => {
    const summaries = Object.values(COUNTRY_PACKS).map(toAdminCountryPackSummary);

    expect(() => JSON.stringify(summaries)).not.toThrow();
    expect(summaries.map((pack) => pack.countryCode)).toEqual(["PH", "SG", "US", "XX"]);
    expect(summaries.find((pack) => pack.countryCode === "PH")).toMatchObject({
      countryName: "Philippines",
      currencyCode: "PHP",
      eisAdapterKey: "ph_bir_eis",
    });
    expect(summaries[0]).not.toHaveProperty("fields");
  });

  it("maps hosted country-pack rows into the same serializable display shape", () => {
    expect(
      toAdminCountryPackSummary({
        country_code: "SG",
        country_name: "Singapore",
        currency_code: "SGD",
        timezone: "Asia/Singapore",
        eis_adapter_key: "peppol_stub",
        verification_disclaimer: "Review local requirements.",
        version: 3,
      }),
    ).toEqual({
      countryCode: "SG",
      countryName: "Singapore",
      currencyCode: "SGD",
      timezone: "Asia/Singapore",
      eisAdapterKey: "peppol_stub",
      verificationDisclaimer: "Review local requirements.",
      version: 3,
    });
  });

  it("Evaluates SG showWhen conditions and dynamic invoice title cleanly", () => {
    const sg = getCountryPack("SG");
    const gstReg = createDefaultBusinessTaxProfile("b1", {
      countryCode: "SG",
      taxStatus: "gst_registered",
    });
    const notGstReg = createDefaultBusinessTaxProfile("b1", {
      countryCode: "SG",
      taxStatus: "other",
    });

    const visibleForGst = sg.fields.filter((f) => !f.showWhen || f.showWhen(gstReg));
    const visibleForNonGst = sg.fields.filter((f) => !f.showWhen || f.showWhen(notGstReg));

    expect(visibleForGst.some((f) => f.key === "sg.gstRegistrationNumber")).toBe(true);
    expect(visibleForGst.some((f) => f.key === "sg.invoiceNow")).toBe(true);
    expect(visibleForNonGst.some((f) => f.key === "sg.gstRegistrationNumber")).toBe(false);
    expect(visibleForNonGst.some((f) => f.key === "sg.invoiceNow")).toBe(false);

    // Must not expose any PH fields in SG
    expect(visibleForGst.some((f) => f.key === "tin" || f.key === "rdoCode")).toBe(false);
    expect(visibleForGst.some((f) => f.kind === "ewt_block" || f.kind === "bir_eis_block")).toBe(
      false,
    );

    expect(resolveInvoiceTitleForPack(gstReg)).toBe("Tax invoice");
    expect(resolveInvoiceTitleForPack(notGstReg)).toBe("Invoice");
  });

  it("Clears incompatible fields when switching country packs and strips foreign fields on save", () => {
    const phProfile = createDefaultBusinessTaxProfile("b1", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      legalEntityName: "Daraven Foods Inc.",
      registeredAddress: "Makati City",
      tin: "123-456-789",
      tinBranchCode: "001",
      rdoCode: "047",
      isWithholdingAgent: true,
      enabledWithholdingCategoryIds: ["30000000-0000-4000-8000-000000000103"],
      eisConfig: {
        enabled: true,
        hasPtiPermit: true,
        ptiNumber: "PTI-99",
        casPermitNumber: "CAS-88",
        eisCertificationStatus: "certified",
        rmc982026Deadline: "2026-12-31",
      },
    });

    const switchedToSg = applyCountryPackSwitch(phProfile, "SG");
    expect(switchedToSg.countryCode).toBe("SG");
    expect(switchedToSg.legalEntityName).toBe("Daraven Foods Inc.");
    expect(switchedToSg.registeredAddress).toBe("Makati City");
    expect(switchedToSg.tin).toBe("");
    expect(switchedToSg.tinBranchCode).toBe("");
    expect(switchedToSg.rdoCode).toBe("");
    expect(switchedToSg.isWithholdingAgent).toBe(false);
    expect(switchedToSg.enabledWithholdingCategoryIds).toEqual([]);
    expect(switchedToSg.eisConfig.casPermitNumber).toBe("");
    expect(switchedToSg.eisConfig.ptiNumber).toBe("");
    expect(switchedToSg.eisConfig.enabled).toBe(false);
    expect(switchedToSg.priceIncludesTax).toBe(true);
    expect(switchedToSg.roundingMode).toBe("line");
    expect(switchedToSg.invoiceTemplateConfig.title).toBe("Tax invoice");

    // Switching to US applies exclusive + document rounding defaults and clears SG fields
    const switchedToUs = applyCountryPackSwitch(
      {
        ...switchedToSg,
        sg: {
          uen: "202012345A",
          gstRegistrationNumber: "M90123456X",
          invoiceNow: {
            providerName: "Test",
            peppolId: "0195:SG123",
            startDate: "2026-12-09",
            status: "active",
          },
        },
      },
      "US",
    );
    expect(switchedToUs.sg).toBeUndefined();
    expect(switchedToUs.priceIncludesTax).toBe(false);
    expect(switchedToUs.roundingMode).toBe("document");
    expect(switchedToUs.invoiceTemplateConfig.title).toBe("Invoice");

    // Save sanitization strips any leaked fields from foreign packs
    const dirtySg = {
      ...switchedToSg,
      tin: "999-999-999",
      rdoCode: "050",
      isWithholdingAgent: true,
      sg: {
        uen: "202012345A",
        gstRegistrationNumber: "M90123456X",
        invoiceNow: {
          providerName: "Storecove",
          peppolId: "0195:SG202012345A",
          startDate: FUTURE_DATE,
          status: "active" as const,
        },
      },
    };
    const { dbPayload, sanitized } = buildSanitizedTaxProfilePayload(dirtySg);
    expect(sanitized.tin).toBe("");
    expect(dbPayload.tin).toBeNull();
    expect(dbPayload.tin_branch_code).toBeNull();
    expect(dbPayload.rdo_code).toBeNull();
    expect(dbPayload.is_withholding_agent).toBe(false);
    expect(dbPayload.eis_config).toEqual({ sg: sanitized.sg });
  });

  it("Enforces per-pack validation rules and returns inline fieldErrors", () => {
    // PH: TIN format & 3-digit branch code + past date
    const badPh = createDefaultBusinessTaxProfile("b1", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      legalEntityName: "Juan Store",
      registeredAddress: "Manila",
      tin: "1234",
      tinBranchCode: "12",
      statusEffectiveFrom: "2025-01-01",
    });
    const phRes = validateTaxProfileSave(badPh, null, null, TODAY_FIXED);
    expect(phRes.valid).toBe(false);
    expect(phRes.fieldErrors.tin).toBeTruthy();
    expect(phRes.fieldErrors.tinBranchCode).toBeTruthy();
    expect(phRes.fieldErrors.statusEffectiveFrom).toContain("past");

    // SG: UEN + GST registration number required when GST-registered, not required when Not GST-registered
    const badSg = createDefaultBusinessTaxProfile("b1", {
      countryCode: "SG",
      taxStatus: "gst_registered",
      legalEntityName: "Lion City Pte Ltd",
      registeredAddress: "1 Raffles Place",
      statusEffectiveFrom: FUTURE_DATE,
      sg: {
        uen: "",
        gstRegistrationNumber: "",
        invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
      },
    });
    const sgRes = validateTaxProfileSave(badSg, null, null, TODAY_FIXED);
    expect(sgRes.valid).toBe(false);
    expect(sgRes.fieldErrors["sg.uen"]).toBeTruthy();
    expect(sgRes.fieldErrors["sg.gstRegistrationNumber"]).toBeTruthy();

    const okSgNonGst = createDefaultBusinessTaxProfile("b1", {
      countryCode: "SG",
      taxStatus: "other",
      legalEntityName: "Lion City Pte Ltd",
      registeredAddress: "1 Raffles Place",
      statusEffectiveFrom: FUTURE_DATE,
      sg: {
        uen: "201912345A",
        gstRegistrationNumber: "",
        invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
      },
    });
    expect(validateTaxProfileSave(okSgNonGst, null, null, TODAY_FIXED).valid).toBe(true);

    // US: requires at least one permit when Collecting sales tax
    const badUs = createDefaultBusinessTaxProfile("b1", {
      countryCode: "US",
      taxStatus: "sales_tax_registered",
      legalEntityName: "Acme LLC",
      registeredAddress: "100 Market St, San Francisco, CA",
      statusEffectiveFrom: FUTURE_DATE,
      us: {
        ein: "12-3456789",
        homeState: "CA",
        permits: [],
        calculateTaxByShipTo: true,
        track1099Vendors: true,
      },
    });
    const usRes = validateTaxProfileSave(badUs, null, null, TODAY_FIXED);
    expect(usRes.valid).toBe(false);
    expect(usRes.fieldErrors["us.permits"]).toBeTruthy();

    const okUsResaleOnly = createDefaultBusinessTaxProfile("b1", {
      ...badUs,
      taxStatus: "exempt",
    });
    expect(validateTaxProfileSave(okUsResaleOnly, null, null, TODAY_FIXED).valid).toBe(true);

    // Other country: editable rates and jurisdiction
    const badXx = createDefaultBusinessTaxProfile("b1", {
      countryCode: "XX",
      taxStatus: "vat_registered",
      legalEntityName: "Euro Shop Ltd",
      registeredAddress: "London",
      statusEffectiveFrom: FUTURE_DATE,
      other: {
        vatGstNumber: "",
        jurisdictionName: "",
        rateTable: { standard: 20, reduced: 5, zero: 0, exempt: 0 },
        reverseCharge: false,
        optionalEInvoiceId: "",
      },
    });
    const xxRes = validateTaxProfileSave(badXx, null, null, TODAY_FIXED);
    expect(xxRes.valid).toBe(false);
    expect(xxRes.fieldErrors["other.jurisdictionName"]).toBeTruthy();
    expect(xxRes.fieldErrors["other.vatGstNumber"]).toBeTruthy();
  });

  it("Uses editable rates for Other country, respects non-collecting/non-GST zero tax, and freezes snapshots", () => {
    const xxProfile = createDefaultBusinessTaxProfile("b1", {
      countryCode: "XX",
      taxStatus: "vat_registered",
      legalEntityName: "Nordic AB",
      registeredAddress: "Stockholm",
      statusEffectiveFrom: "2024-01-01",
      priceIncludesTax: false,
      invoiceTemplateConfig: {
        title: "Momskvitto",
        showVatBreakdown: true,
        legalWording: "F-skatt",
      },
      other: {
        vatGstNumber: "SE12345678901",
        jurisdictionName: "Sweden",
        rateTable: { standard: 25, reduced: 12, zero: 0, exempt: 0 },
        reverseCharge: false,
        optionalEInvoiceId: "0007:556000",
      },
    });

    const xxCodes = buildPackTaxCodesForProfile(xxProfile, [], SEEDED_RULES, SEEDED_REGIMES);
    expect(xxCodes.every((c) => !c.isLocked)).toBe(true);
    expect(xxCodes.find((c) => c.code === "STD")?.rate).toBe(25);
    expect(xxCodes.find((c) => c.code === "RED")?.rate).toBe(12);

    const ctx = {
      businessId: "b1",
      documentType: "sale" as const,
      documentDate: "2026-12-10",
      scope: "sales" as const,
      profile: xxProfile,
      countryPack: getCountryPack("XX"),
      regimes: SEEDED_REGIMES,
      rules: SEEDED_RULES,
      withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
      businessTaxCodes: xxCodes,
      overrides: [],
    };
    const calc = calculateTax(ctx, [
      { lineId: "l1", description: "Desk", quantity: 1, unitPrice: 100 },
    ]);
    expect(calc.totals.taxAmount).toBe(25);
    const snap = buildTaxPostingArtifacts(ctx, calc).snapshots[0];
    expect(snap.rate).toBe(25);
    expect(snap.inputsJson.countryCode).toBe("XX");
    expect(snap.inputsJson.invoiceTitle).toBe("Momskvitto");

    // SG Not GST-registered must calculate 0% tax (OS)
    const sgNonGst = createDefaultBusinessTaxProfile("b1", {
      countryCode: "SG",
      taxStatus: "other",
      statusEffectiveFrom: "2024-01-01",
    });
    const sgCodes = buildPackTaxCodesForProfile(sgNonGst, [], SEEDED_RULES, SEEDED_REGIMES);
    expect(sgCodes.every((c) => c.isLocked)).toBe(true);
    const sgCalc = calculateTax(
      {
        ...ctx,
        profile: sgNonGst,
        countryPack: getCountryPack("SG"),
        businessTaxCodes: sgCodes,
      },
      [{ lineId: "l1", description: "Tee", quantity: 1, unitPrice: 100 }],
    );
    expect(sgCalc.lines[0].taxCode).toBe("OS");
    expect(sgCalc.totals.taxAmount).toBe(0);
  });

  it("Preserves PH BIR POS compliance fields on save, strips them on pack switch, and validates date order", () => {
    const phWithPermits = createDefaultBusinessTaxProfile("b-ph-permits", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      legalEntityName: "Cebu Retail Corp.",
      registeredAddress: "Colon St, Cebu City",
      tin: "111-222-333",
      tinBranchCode: "000",
      statusEffectiveFrom: FUTURE_DATE,
      invoiceTemplateConfig: {
        title: "SALES INVOICE",
        showVatBreakdown: true,
        legalWording: "THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
        posSupplierName: " Cebu Tech Solutions ",
        posSupplierAddress: " 12 IT Park, Cebu ",
        posSupplierTin: " 999-888-777-000 ",
        posAccreditationNo: " ACC-2026-001 ",
        posAccreditationDateIssued: "2026-01-01",
        posAccreditationValidUntil: "2031-01-01",
        posPtuNo: " PTU-2026-888 ",
        posPtuDateIssued: "2026-02-01",
        posPtuValidUntil: "2031-02-01",
        machineIdNo: " MIN-001 ",
      },
    });

    const { sanitized, dbPayload } = buildSanitizedTaxProfilePayload(phWithPermits);
    expect(sanitized.invoiceTemplateConfig.posPtuNo).toBe("PTU-2026-888");
    expect(sanitized.invoiceTemplateConfig.machineIdNo).toBe("MIN-001");
    expect(sanitized.invoiceTemplateConfig.posSupplierName).toBe("Cebu Tech Solutions");
    expect(sanitized.invoiceTemplateConfig.posAccreditationNo).toBe("ACC-2026-001");
    expect(sanitized.invoiceTemplateConfig.legalWording).toBe(
      "THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
    );
    expect(dbPayload.invoice_template_config.posPtuValidUntil).toBe("2031-02-01");

    const switched = applyCountryPackSwitch(sanitized, "SG", SEEDED_REGIMES);
    expect(switched.invoiceTemplateConfig.posPtuNo).toBeUndefined();
    expect(switched.invoiceTemplateConfig.machineIdNo).toBeUndefined();
    expect(switched.invoiceTemplateConfig.posSupplierName).toBeUndefined();

    const invalidDateProfile = {
      ...phWithPermits,
      invoiceTemplateConfig: {
        ...phWithPermits.invoiceTemplateConfig,
        posPtuDateIssued: "2026-05-10",
        posPtuValidUntil: "2026-05-01",
        posAccreditationDateIssued: "2026-06-10",
        posAccreditationValidUntil: "2026-06-01",
      },
    };
    const dateValidation = validateTaxProfileSave(invalidDateProfile, null, null, TODAY_FIXED);
    expect(dateValidation.valid).toBe(false);
    expect(dateValidation.fieldErrors["invoiceTemplateConfig.posPtuValidUntil"]).toBeTruthy();
    expect(
      dateValidation.fieldErrors["invoiceTemplateConfig.posAccreditationValidUntil"],
    ).toBeTruthy();
  });
});
