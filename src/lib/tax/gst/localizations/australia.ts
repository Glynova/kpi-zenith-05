import { dec } from "../decimal";
import type { GstLocalizationModule, TaxRateVersion } from "../types";

const AU_SOURCE_URL =
  "https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst";
const AU_VERIFIED_AT = "2026-04-01";

const AU_SEED_RATES: TaxRateVersion[] = [
  {
    id: "au-gst-std-v1",
    countryCode: "AU",
    jurisdictionCode: "AU",
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: "10",
    components: [
      {
        componentCode: "GST",
        ratePercent: "10",
        creditable: true,
        labelOverride: "GST (10%)",
      },
    ],
    effectiveFrom: "2000-07-01",
    effectiveTo: null,
    version: 1,
    label: "Australia Taxable Supply GST (10%)",
    sourceUrl: AU_SOURCE_URL,
    lastVerifiedAt: AU_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "au-gst-free-v1",
    countryCode: "AU",
    jurisdictionCode: "AU",
    supplyType: "all",
    classification: "gst_free",
    ratePercent: "0",
    components: [
      { componentCode: "GST", ratePercent: "0", creditable: true, labelOverride: "GST-free (0%)" },
    ],
    effectiveFrom: "2000-07-01",
    effectiveTo: null,
    version: 1,
    label: "Australia GST-free Supply (0%, ITC allowed)",
    sourceUrl: AU_SOURCE_URL,
    lastVerifiedAt: AU_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "au-gst-export-v1",
    countryCode: "AU",
    jurisdictionCode: "AU",
    supplyType: "all",
    classification: "export_tax",
    transactionScope: "export",
    ratePercent: "0",
    components: [
      {
        componentCode: "GST",
        ratePercent: "0",
        creditable: true,
        labelOverride: "GST-free Export",
      },
    ],
    effectiveFrom: "2000-07-01",
    effectiveTo: null,
    version: 1,
    label: "Australia Export Supply (GST-free 0%)",
    sourceUrl: AU_SOURCE_URL,
    lastVerifiedAt: AU_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "au-input-taxed-v1",
    countryCode: "AU",
    jurisdictionCode: "AU",
    supplyType: "all",
    classification: "input_taxed",
    ratePercent: "0",
    components: [
      {
        componentCode: "GST",
        ratePercent: "0",
        creditable: false,
        labelOverride: "Input-taxed (no ITC)",
      },
    ],
    effectiveFrom: "2000-07-01",
    effectiveTo: null,
    version: 1,
    label: "Australia Input-taxed Supply (0%, no ITC)",
    sourceUrl: AU_SOURCE_URL,
    lastVerifiedAt: AU_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "au-out-of-scope-v1",
    countryCode: "AU",
    jurisdictionCode: "AU",
    supplyType: "all",
    classification: "out_of_scope",
    ratePercent: "0",
    components: [],
    effectiveFrom: "2000-07-01",
    effectiveTo: null,
    version: 1,
    label: "Australia Out-of-scope Supply",
    sourceUrl: AU_SOURCE_URL,
    lastVerifiedAt: AU_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
];

export const australiaGstModule: GstLocalizationModule = {
  definition: {
    countryCode: "AU",
    countryName: "Australia",
    flag: "🇦🇺",
    configurationTitle: "GST Configuration",
    officialTaxTerminology: "Goods and Services Tax (GST)",
    isGstPrimary: true,
    primaryRegime: "gst",
    supportedRegimes: ["gst"],
    currencyCode: "AUD",
    currencySymbol: "A$",
    defaultPricingMode: "inclusive",
    defaultRoundingMode: "HALF_UP",
    defaultRoundingGranularity: "line",
    registrationThresholdNote:
      "Mandatory registration at A$75,000 annual GST turnover (A$150,000 for non-profits; A$0 for taxi/ride-sourcing). Register within 21 days of reaching threshold.",
    supportsUsStyleLocalTax: false,
    supportsMultiRegistration: false,
    supportsReverseCharge: true,
    taxAuthority: {
      name: "Australian Taxation Office",
      acronym: "ATO",
      officialUrl: AU_SOURCE_URL,
      lastVerifiedAt: AU_VERIFIED_AT,
      verificationStatus: "verified_official",
      notes: "Standard 10% GST equals 1/11th of a GST-inclusive price.",
    },
    registrationIdentifiers: [
      {
        key: "abn",
        label: "Australian Business Number (ABN)",
        placeholder: "51 824 753 556",
        helpText: "11-digit ABN required on valid Australian tax invoices.",
        pattern: "^\\d{2}\\s?\\d{3}\\s?\\d{3}\\s?\\d{3}$",
        patternHint: "11 digits (e.g. 51 824 753 556)",
        requiredForRegistered: true,
        appliesTo: "all",
      },
    ],
    jurisdictions: [
      {
        code: "AU",
        name: "Australia (Federal GST)",
        level: "country",
        authorityAcronym: "ATO",
        defaultRegime: "gst",
      },
    ],
    classifications: [
      {
        code: "standard_rated",
        label: "Taxable Supply (10%)",
        legalTerm: "Taxable supply",
        description: "Standard 10% GST applied; eligible input tax credits allowed.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "G1 / 1A",
      },
      {
        code: "gst_free",
        label: "GST-free (0%)",
        legalTerm: "GST-free supply",
        description:
          "Basic food, certain medical/education services, exports. No GST charged; input tax credits ARE claimable.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "G3",
      },
      {
        code: "export_tax",
        label: "Export (GST-free 0%)",
        legalTerm: "GST-free export",
        description:
          "Qualifying goods or services exported from Australia. Input tax credits remain claimable.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "G2",
      },
      {
        code: "input_taxed",
        label: "Input-taxed (0%, no ITC)",
        legalTerm: "Input-taxed supply",
        description:
          "Financial supplies and residential rent. No GST charged and NO input tax credits claimable.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "G4",
      },
      {
        code: "out_of_scope",
        label: "Out-of-scope",
        legalTerm: "Outside the scope of GST",
        description: "Transactions outside the Australian GST system (no GST, no ITC).",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: false,
      },
      {
        code: "import_tax",
        label: "Taxable Importation",
        legalTerm: "Taxable importation (10%)",
        description:
          "Goods imported into Australia subject to 10% GST on customs value + freight + duty.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "1B",
      },
      {
        code: "reverse_charge",
        label: "Reverse Charge",
        legalTerm: "Reverse charge GST",
        description:
          "Recipient accounts for 10% GST liability on specified imported services/intangibles.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "1A / 1B",
      },
    ],
    components: [
      {
        code: "GST",
        label: "Australian GST",
        level: "federal",
        regimeType: "gst",
        creditableByDefault: true,
        outputAccountCode: "2110-AU-GST",
        outputAccountName: "GST Collected (BAS 1A)",
        inputAccountCode: "1310-AU-GST",
        inputAccountName: "GST Paid / Input Tax Credits (BAS 1B)",
      },
    ],
    reportingCapabilities: [
      {
        code: "AU_BAS",
        name: "Business Activity Statement (BAS)",
        frequency: "quarterly",
        dueDayNote: "Monthly, quarterly, or annual cycle assigned by ATO.",
        fields: [
          "G1 Total Sales",
          "G2 Export Sales",
          "G3 Other GST-free Sales",
          "G4 Input-taxed Sales",
          "1A GST on Sales",
          "1B GST on Purchases",
        ],
      },
    ],
    invoiceRequirements: {
      documentTitle: "Tax Invoice",
      correctionDocumentTitle: "Adjustment Note",
      thresholdAmount: "82.50",
      thresholdCurrency: "AUD",
      buyerIdThresholdAmount: "1000.00",
      requiredFields: [
        "Prominent 'Tax Invoice' label",
        "Seller legal/trading name",
        "Seller ABN",
        "Issue date",
        "Item description, quantity, and price",
        "GST amount payable (or 'Total price includes GST')",
        "Buyer identity or ABN for sales of A$1,000 or more",
      ],
    },
    effectiveFrom: "2000-07-01",
    moduleVersion: "1.0.0",
    seedRates: AU_SEED_RATES,
  },
  resolvePlaceOfSupply: (req) => {
    const destCountry = (req.destinationCountryCode ?? req.countryCode).toUpperCase();
    const isExport = Boolean(req.isExport || destCountry !== "AU");
    const isImport = Boolean(req.isImport);
    return {
      jurisdictionCode: "AU",
      authorityAcronym: "ATO",
      isIntraState: !isImport && !isExport,
      isInterState: false,
      isCrossBorder: isImport || isExport,
      isImport,
      isExport,
      transactionScope: isImport ? "import" : isExport ? "export" : "intra_state",
      ruleDescription: isImport
        ? "Taxable importation into Australia (ATO GST)."
        : isExport
          ? "Export outside Australia (GST-free supply with ITC retained)."
          : "Domestic Australian supply under federal GST.",
    };
  },
  evaluateComplianceFlags: (req, grossTotal) => {
    const flags: string[] = [];
    const gross = dec(grossTotal);
    if (gross.gte("82.50")) {
      flags.push("ATO: Tax invoice required (total >= A$82.50 incl. GST).");
    }
    if (gross.gte("1000.00")) {
      flags.push("ATO: Buyer identity or ABN required on Tax Invoice (total >= A$1,000.00).");
    }
    if (req.annualTurnover) {
      const threshold = req.counterpartyKind === "nonprofit" ? "150000" : "75000";
      if (dec(req.annualTurnover).gte(threshold)) {
        flags.push(`ATO: GST registration mandatory (turnover >= A$${threshold}).`);
      }
    }
    return flags;
  },
};
