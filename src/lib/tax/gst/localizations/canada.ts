import { dec } from "../decimal";
import type { GstLocalizationModule, JurisdictionNode, TaxRateVersion } from "../types";

const CA_SOURCE_URL =
  "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-which-rate.html";
const CA_VERIFIED_AT = "2026-04-01";

const CA_JURISDICTIONS: JurisdictionNode[] = [
  {
    code: "CA-AB",
    name: "Alberta",
    level: "province",
    authorityAcronym: "CRA",
    defaultRegime: "gst",
  },
  {
    code: "CA-BC",
    name: "British Columbia",
    level: "province",
    authorityAcronym: "CRA/BC",
    defaultRegime: "pst",
  },
  {
    code: "CA-MB",
    name: "Manitoba",
    level: "province",
    authorityAcronym: "CRA/MB",
    defaultRegime: "pst",
  },
  {
    code: "CA-NB",
    name: "New Brunswick",
    level: "province",
    authorityAcronym: "CRA",
    defaultRegime: "hst",
  },
  {
    code: "CA-NL",
    name: "Newfoundland and Labrador",
    level: "province",
    authorityAcronym: "CRA",
    defaultRegime: "hst",
  },
  {
    code: "CA-NS",
    name: "Nova Scotia",
    level: "province",
    authorityAcronym: "CRA",
    defaultRegime: "hst",
    notes: "HST reduced from 15% to 14% effective 2025-04-01.",
  },
  {
    code: "CA-NT",
    name: "Northwest Territories",
    level: "territory",
    authorityAcronym: "CRA",
    defaultRegime: "gst",
  },
  {
    code: "CA-NU",
    name: "Nunavut",
    level: "territory",
    authorityAcronym: "CRA",
    defaultRegime: "gst",
  },
  {
    code: "CA-ON",
    name: "Ontario",
    level: "province",
    authorityAcronym: "CRA",
    defaultRegime: "hst",
  },
  {
    code: "CA-PE",
    name: "Prince Edward Island",
    level: "province",
    authorityAcronym: "CRA",
    defaultRegime: "hst",
  },
  {
    code: "CA-QC",
    name: "Quebec",
    level: "province",
    authorityAcronym: "CRA/RQ",
    defaultRegime: "qst",
    notes: "QST (9.975%) calculated on base EXCLUDING federal GST (5%).",
  },
  {
    code: "CA-SK",
    name: "Saskatchewan",
    level: "province",
    authorityAcronym: "CRA/SK",
    defaultRegime: "pst",
  },
  {
    code: "CA-YT",
    name: "Yukon",
    level: "territory",
    authorityAcronym: "CRA",
    defaultRegime: "gst",
  },
];

function makeGstOnly(id: string, code: string, label: string): TaxRateVersion {
  return {
    id,
    countryCode: "CA",
    jurisdictionCode: code,
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: "5",
    components: [
      { componentCode: "GST", ratePercent: "5", creditable: true, labelOverride: "GST (5%)" },
    ],
    effectiveFrom: "2008-01-01",
    effectiveTo: null,
    version: 1,
    label,
    sourceUrl: CA_SOURCE_URL,
    lastVerifiedAt: CA_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  };
}

function makeHst(
  id: string,
  code: string,
  rate: string,
  label: string,
  effectiveFrom: string,
  effectiveTo: string | null = null,
  version = 1,
): TaxRateVersion {
  return {
    id,
    countryCode: "CA",
    jurisdictionCode: code,
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: rate,
    components: [
      {
        componentCode: "HST",
        ratePercent: rate,
        creditable: true,
        labelOverride: `HST (${rate}%)`,
      },
    ],
    effectiveFrom,
    effectiveTo,
    version,
    label,
    sourceUrl: CA_SOURCE_URL,
    lastVerifiedAt: CA_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  };
}

function makeGstPlusPst(
  id: string,
  code: string,
  pstRate: string,
  total: string,
  label: string,
): TaxRateVersion {
  return {
    id,
    countryCode: "CA",
    jurisdictionCode: code,
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: total,
    components: [
      { componentCode: "GST", ratePercent: "5", creditable: true, labelOverride: "GST (5%)" },
      {
        componentCode: "PST",
        ratePercent: pstRate,
        creditable: false,
        labelOverride: `PST (${pstRate}%)`,
      },
    ],
    effectiveFrom: "2013-04-01",
    effectiveTo: null,
    version: 1,
    label,
    sourceUrl: CA_SOURCE_URL,
    lastVerifiedAt: CA_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  };
}

const CA_SEED_RATES: TaxRateVersion[] = [
  makeGstOnly("ca-ab-gst-v1", "CA-AB", "Alberta GST (5%)"),
  makeGstOnly("ca-nt-gst-v1", "CA-NT", "Northwest Territories GST (5%)"),
  makeGstOnly("ca-nu-gst-v1", "CA-NU", "Nunavut GST (5%)"),
  makeGstOnly("ca-yt-gst-v1", "CA-YT", "Yukon GST (5%)"),

  makeHst("ca-on-hst-v1", "CA-ON", "13", "Ontario HST (13%)", "2010-07-01"),
  makeHst("ca-nb-hst-v1", "CA-NB", "15", "New Brunswick HST (15%)", "2016-07-01"),
  makeHst("ca-nl-hst-v1", "CA-NL", "15", "Newfoundland & Labrador HST (15%)", "2016-07-01"),
  makeHst("ca-pe-hst-v1", "CA-PE", "15", "Prince Edward Island HST (15%)", "2016-10-01"),

  // Nova Scotia historical 15% preserved, reduced to 14% effective 2025-04-01
  makeHst(
    "ca-ns-hst-v1",
    "CA-NS",
    "15",
    "Nova Scotia HST (15% pre-Apr 2025)",
    "2010-07-01",
    "2025-03-31",
    1,
  ),
  makeHst(
    "ca-ns-hst-v2",
    "CA-NS",
    "14",
    "Nova Scotia HST (14% eff. Apr 1, 2025)",
    "2025-04-01",
    null,
    2,
  ),

  makeGstPlusPst("ca-bc-gst-pst-v1", "CA-BC", "7", "12", "British Columbia GST (5%) + PST (7%)"),
  makeGstPlusPst("ca-mb-gst-pst-v1", "CA-MB", "7", "12", "Manitoba GST (5%) + RST/PST (7%)"),
  makeGstPlusPst("ca-sk-gst-pst-v1", "CA-SK", "6", "11", "Saskatchewan GST (5%) + PST (6%)"),

  {
    id: "ca-qc-gst-qst-v1",
    countryCode: "CA",
    jurisdictionCode: "CA-QC",
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: "14.975",
    components: [
      { componentCode: "GST", ratePercent: "5", creditable: true, labelOverride: "GST (5%)" },
      // Since 2013, QST is calculated on the pre-GST selling price (non-compound)
      {
        componentCode: "QST",
        ratePercent: "9.975",
        creditable: true,
        labelOverride: "QST (9.975%)",
      },
    ],
    effectiveFrom: "2013-01-01",
    effectiveTo: null,
    version: 1,
    label: "Quebec GST (5%) + QST (9.975%)",
    sourceUrl: CA_SOURCE_URL,
    lastVerifiedAt: CA_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },

  {
    id: "ca-zero-rated-v1",
    countryCode: "CA",
    jurisdictionCode: "CA",
    supplyType: "all",
    classification: "zero_rated",
    ratePercent: "0",
    components: [
      {
        componentCode: "GST",
        ratePercent: "0",
        creditable: true,
        labelOverride: "Zero-rated (0%)",
      },
    ],
    effectiveFrom: "2008-01-01",
    effectiveTo: null,
    version: 1,
    label: "Canada Zero-rated Supply (0%, ITC allowed)",
    sourceUrl: CA_SOURCE_URL,
    lastVerifiedAt: CA_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "ca-exempt-v1",
    countryCode: "CA",
    jurisdictionCode: "CA",
    supplyType: "all",
    classification: "exempt",
    ratePercent: "0",
    components: [
      {
        componentCode: "GST",
        ratePercent: "0",
        creditable: false,
        labelOverride: "Exempt (no ITC)",
      },
    ],
    effectiveFrom: "2008-01-01",
    effectiveTo: null,
    version: 1,
    label: "Canada Exempt Supply (no ITC)",
    sourceUrl: CA_SOURCE_URL,
    lastVerifiedAt: CA_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "ca-export-v1",
    countryCode: "CA",
    jurisdictionCode: "CA",
    supplyType: "all",
    classification: "export_tax",
    transactionScope: "export",
    ratePercent: "0",
    components: [
      {
        componentCode: "GST",
        ratePercent: "0",
        creditable: true,
        labelOverride: "Zero-rated Export",
      },
    ],
    effectiveFrom: "2008-01-01",
    effectiveTo: null,
    version: 1,
    label: "Canada Export Supply (zero-rated 0%)",
    sourceUrl: CA_SOURCE_URL,
    lastVerifiedAt: CA_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
];

export const canadaGstModule: GstLocalizationModule = {
  definition: {
    countryCode: "CA",
    countryName: "Canada",
    flag: "🇨🇦",
    configurationTitle: "GST / HST / PST / QST Configuration",
    officialTaxTerminology: "GST / HST / PST / QST",
    isGstPrimary: true,
    primaryRegime: "gst",
    supportedRegimes: ["gst", "hst", "pst", "qst"],
    currencyCode: "CAD",
    currencySymbol: "C$",
    defaultPricingMode: "exclusive",
    defaultRoundingMode: "HALF_UP",
    defaultRoundingGranularity: "line",
    registrationThresholdNote:
      "Small supplier threshold: C$30,000 in taxable revenue over 4 consecutive calendar quarters (C$50,000 for public service bodies). Separate PST/QST provincial thresholds may apply.",
    supportsUsStyleLocalTax: false,
    supportsMultiRegistration: true,
    taxAuthority: {
      name: "Canada Revenue Agency & Revenu Québec",
      acronym: "CRA",
      officialUrl: CA_SOURCE_URL,
      lastVerifiedAt: CA_VERIFIED_AT,
      verificationStatus: "verified_official",
      notes:
        "Includes Nova Scotia HST change from 15% to 14% effective 2025-04-01. QST is non-compound since 2013.",
    },
    registrationIdentifiers: [
      {
        key: "bn_rt",
        label: "CRA Business Number (GST/HST RT Account)",
        placeholder: "123456789RT0001",
        helpText: "9-digit BN + RT program identifier + 4-digit reference number.",
        pattern: "^\\d{9}RT\\d{4}$",
        patternHint: "Format: 123456789RT0001",
        requiredForRegistered: true,
        appliesTo: "federal",
      },
      {
        key: "qst_id",
        label: "Quebec QST Number (Revenu Québec)",
        placeholder: "1234567890TQ0001",
        helpText: "Required when registered to collect QST in Quebec.",
        pattern: "^\\d{10}TQ\\d{4}$",
        patternHint: "Format: 1234567890TQ0001",
        appliesTo: "provincial",
      },
      {
        key: "pst_id",
        label: "Provincial PST / RST Account Number",
        placeholder: "PST-1234-5678",
        helpText: "Separate account for BC, MB, or SK provincial sales tax.",
        appliesTo: "provincial",
      },
    ],
    jurisdictions: CA_JURISDICTIONS,
    classifications: [
      {
        code: "standard_rated",
        label: "Taxable (GST / HST / PST / QST)",
        legalTerm: "Taxable supply",
        description:
          "Province-specific federal and provincial indirect taxes based on place of supply.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Line 101 / 105",
      },
      {
        code: "zero_rated",
        label: "Zero-rated (0%, ITC allowed)",
        legalTerm: "Zero-rated supply",
        description:
          "Basic groceries, prescription drugs, qualifying exports. No tax charged; ITCs allowed.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Line 101 (0%)",
      },
      {
        code: "exempt",
        label: "Exempt (no ITC)",
        legalTerm: "Exempt supply",
        description:
          "Most health, educational, and residential rental supplies. No tax charged; no ITCs allowed.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "Exempt",
      },
      {
        code: "export_tax",
        label: "Export (Zero-rated 0%)",
        legalTerm: "Zero-rated export",
        description: "Exports outside Canada taxed at 0% with full ITC eligibility.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Line 101 (Export)",
      },
      {
        code: "import_tax",
        label: "Import (5% GST / Provincial rules)",
        legalTerm: "Imported supply",
        description: "Goods/services imported into Canada.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Line 108",
      },
    ],
    components: [
      {
        code: "GST",
        label: "Federal GST",
        level: "federal",
        regimeType: "gst",
        creditableByDefault: true,
        outputAccountCode: "2120-CA-GST",
        outputAccountName: "GST Collected (CRA)",
        inputAccountCode: "1320-CA-GST",
        inputAccountName: "GST Input Tax Credits (CRA)",
      },
      {
        code: "HST",
        label: "Harmonized Sales Tax (HST)",
        level: "integrated",
        regimeType: "hst",
        creditableByDefault: true,
        outputAccountCode: "2121-CA-HST",
        outputAccountName: "HST Collected (CRA)",
        inputAccountCode: "1321-CA-HST",
        inputAccountName: "HST Input Tax Credits (CRA)",
      },
      {
        code: "PST",
        label: "Provincial Sales Tax (PST / RST)",
        level: "provincial",
        regimeType: "pst",
        creditableByDefault: false,
        outputAccountCode: "2122-CA-PST",
        outputAccountName: "PST Collected (Provincial)",
        inputAccountCode: "5122-CA-PST",
        inputAccountName: "PST Paid (Non-Creditable Cost)",
      },
      {
        code: "QST",
        label: "Quebec Sales Tax (QST)",
        level: "provincial",
        regimeType: "qst",
        creditableByDefault: true,
        outputAccountCode: "2123-CA-QST",
        outputAccountName: "QST Collected (Revenu Québec)",
        inputAccountCode: "1323-CA-QST",
        inputAccountName: "QST Input Tax Refunds (RQ)",
      },
    ],
    reportingCapabilities: [
      {
        code: "CA_GST34",
        name: "GST/HST Return (GST34)",
        frequency: "quarterly",
        dueDayNote: "Monthly, quarterly, or annual depending on taxable revenue.",
        fields: [
          "Line 101 Sales & Other Revenue",
          "Line 105 Total GST/HST Collected",
          "Line 108 ITCs",
          "Line 109 Net Tax",
        ],
      },
      {
        code: "CA_PROV",
        name: "Provincial PST / QST Return",
        frequency: "monthly",
        dueDayNote: "Filed separately with BC/MB/SK provincial ministries or Revenu Québec (QST).",
        fields: ["Provincial Taxable Sales", "PST/QST Collected", "ITRs (Quebec only)"],
      },
    ],
    invoiceRequirements: {
      documentTitle: "Tax Invoice",
      correctionDocumentTitle: "Credit / Debit Note",
      thresholdAmount: "30.00",
      thresholdCurrency: "CAD",
      buyerIdThresholdAmount: "150.00",
      requiredFields: [
        "Supplier legal/operating name",
        "Date of invoice",
        "Total amount payable",
        "Separate GST, HST, PST, and QST tax amounts or rates",
        "GST/HST BN (RT account) for sales of C$30 or more",
        "QST/PST account number where applicable",
      ],
    },
    effectiveFrom: "2008-01-01",
    moduleVersion: "1.0.0",
    seedRates: CA_SEED_RATES,
  },
  resolvePlaceOfSupply: (req) => {
    const destCountry = (req.destinationCountryCode ?? req.countryCode).toUpperCase();
    const isImport = Boolean(req.isImport);
    const isExport = Boolean(req.isExport || destCountry !== "CA");
    const dest = req.destinationJurisdictionCode.toUpperCase();
    const origin = req.originJurisdictionCode.toUpperCase();
    const normalizedDest = CA_JURISDICTIONS.some((j) => j.code === dest) ? dest : "CA-ON";
    const isInterProvince = normalizedDest !== origin && !isImport && !isExport;
    return {
      jurisdictionCode: isExport ? "CA" : normalizedDest,
      authorityAcronym: normalizedDest === "CA-QC" ? "CRA/RQ" : "CRA",
      isIntraState: !isInterProvince && !isImport && !isExport,
      isInterState: isInterProvince,
      isCrossBorder: isImport || isExport,
      isImport,
      isExport,
      transactionScope: isImport
        ? "import"
        : isExport
          ? "export"
          : isInterProvince
            ? "inter_state"
            : "intra_state",
      ruleDescription: isExport
        ? "Export outside Canada (zero-rated 0%)."
        : isImport
          ? `Import into ${normalizedDest} (destination-based GST/HST rules).`
          : `Canada place-of-supply resolves to destination province ${normalizedDest}.`,
    };
  },
  evaluateComplianceFlags: (req) => {
    const flags: string[] = [];
    if (req.destinationJurisdictionCode === "CA-NS" && req.documentDate >= "2025-04-01") {
      flags.push("CRA: Nova Scotia HST is 14% effective 2025-04-01 (previously 15%).");
    }
    if (req.destinationJurisdictionCode === "CA-QC") {
      flags.push(
        "Revenu Québec: QST (9.975%) is applied on the price excluding federal GST (non-compound).",
      );
    }
    if (req.annualTurnover && dec(req.annualTurnover).gt("30000")) {
      flags.push("CRA: GST/HST registration required (exceeds C$30,000 small supplier threshold).");
    }
    return flags;
  },
};
