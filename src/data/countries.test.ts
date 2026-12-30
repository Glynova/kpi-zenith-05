import { describe, expect, it } from "vitest";

import {
  getAllCountries,
  getAllCurrencies,
  getCountriesByEngine,
  getCountryConfig,
  getOrderedCountries,
  inferCountryIsoFromProfile,
  isoCodeToFlagEmoji,
  PINNED_COUNTRY_CODES,
  searchCountries,
  searchCurrencies,
  type TaxEngineType,
} from "@/data/countries";
import {
  getActiveRegimeIdForCountry,
  getActiveTaxIdValueForCountry,
  resolveCountryCompliance,
} from "@/lib/tax/compliance-packs";

const VALID_ENGINES: TaxEngineType[] = [
  "PH_BIR",
  "VAT_STANDARD",
  "GST_ENGINE",
  "US_SALES_TAX",
  "CONSUMPTION_TAX",
  "NO_INDIRECT_TAX",
];

describe("global 195+ country & currency registry", () => {
  it("contains 195+ ISO 3166-1 countries mapped to the 6 tax engines", () => {
    const all = getAllCountries();
    expect(all.length).toBeGreaterThanOrEqual(195);

    const seenCodes = new Set<string>();
    for (const country of all) {
      expect(country.code).toMatch(/^[A-Z]{2}$/);
      expect(seenCodes.has(country.code)).toBe(false);
      seenCodes.add(country.code);
      expect(country.name.length).toBeGreaterThan(0);
      expect(country.flag.length).toBeGreaterThan(0);
      expect(country.currencyCode).toMatch(/^[A-Z]{3}$/);
      expect(country.currencySymbol.length).toBeGreaterThan(0);
      expect(country.taxIdLabel.length).toBeGreaterThan(0);
      expect(VALID_ENGINES).toContain(country.engine);
      expect(country.defaultTaxName.length).toBeGreaterThan(0);
      expect(country.defaultRate).toBeGreaterThanOrEqual(0);
    }

    for (const engine of VALID_ENGINES) {
      expect(getCountriesByEngine(engine).length).toBeGreaterThan(0);
    }
  });

  it("pins the top 7 markets first followed by remaining countries A–Z", () => {
    const ordered = getOrderedCountries();
    expect(ordered.slice(0, 7).map((c) => c.code)).toEqual([
      "PH",
      "US",
      "SG",
      "GB",
      "AU",
      "AE",
      "CA",
    ]);
    expect(PINNED_COUNTRY_CODES).toHaveLength(7);

    const rest = ordered.slice(7);
    for (let i = 1; i < rest.length; i++) {
      expect(rest[i - 1].name.localeCompare(rest[i].name)).toBeLessThanOrEqual(0);
    }
  });

  it("generates accurate emoji flags from ISO alpha-2 codes", () => {
    expect(isoCodeToFlagEmoji("PH")).toBe("🇵🇭");
    expect(isoCodeToFlagEmoji("US")).toBe("🇺🇸");
    expect(isoCodeToFlagEmoji("SG")).toBe("🇸🇬");
    expect(isoCodeToFlagEmoji("AE")).toBe("🇦🇪");
    expect(isoCodeToFlagEmoji("JP")).toBe("🇯🇵");
  });

  it("supports searching by country name, ISO code, currency code, and aliases", () => {
    expect(searchCountries("AED").some((c) => c.code === "AE")).toBe(true);
    expect(searchCountries("Dubai").some((c) => c.code === "AE")).toBe(true);
    expect(searchCountries("UK").some((c) => c.code === "GB")).toBe(true);
    expect(searchCountries("Holland").some((c) => c.code === "NL")).toBe(true);
    expect(searchCountries("Korea").some((c) => c.code === "KR")).toBe(true);
    expect(searchCountries("SG")[0]?.code).toBe("SG");
  });

  it("exposes ISO 4217 currencies searchable by code, name, or linked city/country", () => {
    const currencies = getAllCurrencies();
    expect(currencies.length).toBeGreaterThanOrEqual(150);
    expect(searchCurrencies("PHP").some((c) => c.code === "PHP")).toBe(true);
    expect(searchCurrencies("Dirham").some((c) => c.code === "AED")).toBe(true);
    expect(searchCurrencies("Dubai").some((c) => c.code === "AED")).toBe(true);
    expect(searchCurrencies("Yen").some((c) => c.code === "JPY")).toBe(true);
  });

  it("assigns localized Tax ID labels, branch code flags, and default rates", () => {
    const ph = getCountryConfig("PH");
    expect(ph.engine).toBe("PH_BIR");
    expect(ph.taxIdLabel).toBe("TIN");
    expect(ph.hasBranchCode).toBe(true);
    expect(ph.defaultRate).toBe(12);

    const us = getCountryConfig("US");
    expect(us.engine).toBe("US_SALES_TAX");
    expect(us.taxIdLabel).toBe("EIN / State Sales Tax Permit");
    expect(us.hasBranchCode).toBe(false);
    expect(us.defaultRate).toBe(8.25);

    const sg = getCountryConfig("SG");
    expect(sg.engine).toBe("GST_ENGINE");
    expect(sg.taxIdLabel).toBe("UEN / GST Reg. No.");
    expect(sg.hasBranchCode).toBe(false);
    expect(sg.defaultRate).toBe(9);

    const au = getCountryConfig("AU");
    expect(au.engine).toBe("GST_ENGINE");
    expect(au.taxIdLabel).toBe("ABN");
    expect(au.defaultRate).toBe(10);

    const ae = getCountryConfig("AE");
    expect(ae.engine).toBe("VAT_STANDARD");
    expect(ae.taxIdLabel).toBe("TRN");
    expect(ae.defaultRate).toBe(5);

    const gb = getCountryConfig("GB");
    expect(gb.engine).toBe("VAT_STANDARD");
    expect(gb.taxIdLabel).toBe("VAT Reg. No.");
    expect(gb.defaultRate).toBe(20);

    const th = getCountryConfig("TH");
    expect(th.engine).toBe("VAT_STANDARD");
    expect(th.hasBranchCode).toBe(true);
    expect(th.taxIdLabel).toBe("Tax ID");

    const tw = getCountryConfig("TW");
    expect(tw.engine).toBe("CONSUMPTION_TAX");
    expect(tw.hasBranchCode).toBe(true);

    const jp = getCountryConfig("JP");
    expect(jp.engine).toBe("CONSUMPTION_TAX");
    expect(jp.defaultRate).toBe(10);

    const hk = getCountryConfig("HK");
    expect(hk.engine).toBe("NO_INDIRECT_TAX");
    expect(hk.defaultRate).toBe(0);
  });

  it("includes refined statutory Tax ID labels, zero-tax additions, and transitional defaults", () => {
    expect(getCountryConfig("DE").taxIdLabel).toBe("USt-IdNr.");
    expect(getCountryConfig("FR").taxIdLabel).toBe("Numéro TVA");
    expect(getCountryConfig("IT").taxIdLabel).toBe("Partita IVA");
    expect(getCountryConfig("ES").taxIdLabel).toBe("NIF / IVA");
    expect(getCountryConfig("NL").taxIdLabel).toBe("BTW-nummer");
    expect(getCountryConfig("BE").taxIdLabel).toBe("BTW / TVA No.");
    expect(getCountryConfig("SE").taxIdLabel).toBe("Momsreg.nr");
    expect(getCountryConfig("PL").taxIdLabel).toBe("NIP");
    expect(getCountryConfig("PT").taxIdLabel).toBe("NIF");
    expect(getCountryConfig("AT").taxIdLabel).toBe("UID-Nummer");
    expect(getCountryConfig("DK").taxIdLabel).toBe("CVR-nr.");
    expect(getCountryConfig("FI").taxIdLabel).toBe("ALV-numero");
    expect(getCountryConfig("NO").taxIdLabel).toBe("Org.nr (MVA)");
    expect(getCountryConfig("CH").taxIdLabel).toBe("UID / MWST");
    expect(getCountryConfig("SA").taxIdLabel).toBe("VAT Reg. No.");
    expect(getCountryConfig("BH").taxIdLabel).toBe("VAT Account No.");
    expect(getCountryConfig("OM").taxIdLabel).toBe("VATIN");
    expect(getCountryConfig("NZ").taxIdLabel).toBe("IRD / GST No.");
    expect(getCountryConfig("CA").taxIdLabel).toBe("BN / GST-HST No.");

    // Zero-indirect-tax reclassifications requested
    for (const code of ["HK", "MO", "BN", "TL", "QA", "KW", "IQ", "GL", "KY", "BM", "VG"]) {
      const c = getCountryConfig(code);
      expect(c.engine).toBe("NO_INDIRECT_TAX");
      expect(c.defaultRate).toBe(0);
    }

    // Transitional defaults & Mongolia
    expect(getCountryConfig("ID").defaultRate).toBe(11);
    expect(getCountryConfig("VN").defaultRate).toBe(8);
    expect(getCountryConfig("VN").taxIdLabel).toBe("MST (Tax Code)");
    expect(getCountryConfig("MN").defaultRate).toBe(10);
    expect(getCountryConfig("MN").engine).toBe("VAT_STANDARD");
  });
});

describe("6-engine compliance resolver & country extras", () => {
  it("resolves accurate reduced-rate tiers and statutory rule summaries", () => {
    const de = resolveCountryCompliance("DE");
    expect(de.taxRegimes.find((r) => r.id === "vat_reduced")?.defaultRatePercent).toBe(7);
    expect(de.statutorySummary).toContain("7%");

    const nl = resolveCountryCompliance("NL");
    expect(nl.taxRegimes.find((r) => r.id === "vat_reduced")?.defaultRatePercent).toBe(9);

    const ch = resolveCountryCompliance("CH");
    expect(ch.taxRegimes.find((r) => r.id === "vat_reduced")?.defaultRatePercent).toBe(3.8);
    expect(ch.statutorySummary).toContain("2.6%");

    const dk = resolveCountryCompliance("DK");
    expect(dk.taxRegimes.some((r) => r.id === "vat_reduced")).toBe(false);
    expect(dk.statutorySummary).toContain("Single 25%");

    const au = resolveCountryCompliance("AU");
    expect(au.complianceDrawerHint).toContain("A$82.50");

    const sa = resolveCountryCompliance("SA");
    expect(sa.optionalFields.some((f) => f.label.includes("ZATCA"))).toBe(true);
    expect(sa.statutorySummary).toContain("Fatoora");

    const za = resolveCountryCompliance("ZA");
    expect(za.statutorySummary).toContain("R5,000");

    const jp = resolveCountryCompliance("JP");
    expect(jp.taxRegimes.find((r) => r.id === "ct_reduced")?.defaultRatePercent).toBe(8);
    expect(jp.statutorySummary).toContain("T-Number");
  });

  it("resolves engine defaults plus country-specific compliance accordions", () => {
    const ph = resolveCountryCompliance("PH");
    expect(ph.complianceDrawerTitle).toContain("BIR");
    expect(ph.accountingTools.showBirEis).toBe(true);
    expect(ph.accountingTools.showSeniorPwdLog).toBe(true);

    const sg = resolveCountryCompliance("SG");
    expect(sg.complianceDrawerTitle).toContain("InvoiceNow");
    expect(sg.accountingTools.showInvoiceNow).toBe(true);
    expect(sg.accountingTools.showIaf).toBe(true);
    expect(sg.accountingTools.showBirEis).toBe(false);

    const au = resolveCountryCompliance("AU");
    expect(au.engine).toBe("GST_ENGINE");
    expect(au.complianceDrawerTitle).toContain("GST");
    expect(au.accountingTools.showInvoiceNow).toBe(false);

    const us = resolveCountryCompliance("US");
    expect(us.complianceDrawerTitle).toContain("Nexus");
    expect(us.accountingTools.showUsSalesTax).toBe(true);

    const ae = resolveCountryCompliance("AE");
    expect(ae.complianceDrawerTitle).toContain("Reverse Charge");
    expect(ae.optionalFields.some((f) => f.label.includes("FTA"))).toBe(true);
    expect(ae.accountingTools.showVatReverseCharge).toBe(true);

    const jp = resolveCountryCompliance("JP");
    expect(jp.complianceDrawerTitle).toContain("Qualified Invoice");
    expect(jp.taxRegimes.map((r) => r.id)).toEqual(["ct_standard", "ct_reduced", "ct_tax_free"]);

    const hk = resolveCountryCompliance("HK");
    expect(hk.complianceDrawerTitle).toBeNull();
    expect(hk.optionalFields).toEqual([]);
    expect(hk.taxRegimes.map((r) => r.id)).toEqual(["no_tax_default", "no_tax_custom_levy"]);
  });

  it("infers ISO country codes cleanly from new and legacy profiles", () => {
    expect(
      inferCountryIsoFromProfile({
        countryCode: "XX",
        invoiceTemplateConfig: { countryIsoCode: "AE", compliancePackCode: "GLOBAL" },
      }),
    ).toBe("AE");

    expect(
      inferCountryIsoFromProfile({
        countryCode: "XX",
        invoiceTemplateConfig: { compliancePackCode: "EU_UK" },
        other: { jurisdictionName: "Germany" },
      }),
    ).toBe("DE");

    expect(inferCountryIsoFromProfile({ countryCode: "SG" })).toBe("SG");
    expect(inferCountryIsoFromProfile({ countryCode: "US" })).toBe("US");
    expect(inferCountryIsoFromProfile({ countryCode: "PH" })).toBe("PH");
  });

  it("resolves active tax ID and regime ID across engines", () => {
    const ae = resolveCountryCompliance("AE");
    const aeProfile = {
      countryCode: "XX" as const,
      taxStatus: "vat_registered" as const,
      other: {
        vatGstNumber: "100123456700003",
        jurisdictionName: "United Arab Emirates",
        rateTable: { standard: 5, reduced: 5, zero: 0, exempt: 0 },
        reverseCharge: true,
        optionalEInvoiceId: "",
      },
    };
    expect(getActiveTaxIdValueForCountry(ae.country, aeProfile)).toBe("100123456700003");
    expect(getActiveRegimeIdForCountry(ae, aeProfile)).toBe("vat_reverse_charge");

    const hk = resolveCountryCompliance("HK");
    expect(getActiveRegimeIdForCountry(hk, { taxStatus: "exempt" })).toBe("no_tax_default");
    expect(getActiveRegimeIdForCountry(hk, { taxStatus: "other" })).toBe("no_tax_custom_levy");
  });
});
