import { dec } from "../decimal";
import type { GstLocalizationModule, TaxRateVersion } from "../types";

const NZ_SOURCE_URL = "https://www.ird.govt.nz/gst";
const NZ_VERIFIED_AT = "2026-04-01";

const NZ_SEED_RATES: TaxRateVersion[] = [
  {
    id: "nz-gst-std-v1",
    countryCode: "NZ",
    jurisdictionCode: "NZ",
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: "15",
    components: [
      { componentCode: "GST", ratePercent: "15", creditable: true, labelOverride: "GST (15%)" },
    ],
    effectiveFrom: "2010-10-01",
    effectiveTo: null,
    version: 1,
    label: "New Zealand Standard GST (15%)",
    sourceUrl: NZ_SOURCE_URL,
    lastVerifiedAt: NZ_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "nz-gst-zero-v1",
    countryCode: "NZ",
    jurisdictionCode: "NZ",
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
    effectiveFrom: "2010-10-01",
    effectiveTo: null,
    version: 1,
    label: "New Zealand Zero-rated Supply (0%, ITC allowed)",
    sourceUrl: NZ_SOURCE_URL,
    lastVerifiedAt: NZ_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "nz-gst-export-v1",
    countryCode: "NZ",
    jurisdictionCode: "NZ",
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
    effectiveFrom: "2010-10-01",
    effectiveTo: null,
    version: 1,
    label: "New Zealand Export Supply (0%, ITC allowed)",
    sourceUrl: NZ_SOURCE_URL,
    lastVerifiedAt: NZ_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "nz-gst-exempt-v1",
    countryCode: "NZ",
    jurisdictionCode: "NZ",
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
    effectiveFrom: "2010-10-01",
    effectiveTo: null,
    version: 1,
    label: "New Zealand Exempt Supply (0%, no ITC)",
    sourceUrl: NZ_SOURCE_URL,
    lastVerifiedAt: NZ_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
];

export const newZealandGstModule: GstLocalizationModule = {
  definition: {
    countryCode: "NZ",
    countryName: "New Zealand",
    flag: "🇳🇿",
    configurationTitle: "GST Configuration",
    officialTaxTerminology: "Goods and Services Tax (GST)",
    isGstPrimary: true,
    primaryRegime: "gst",
    supportedRegimes: ["gst"],
    currencyCode: "NZD",
    currencySymbol: "NZ$",
    defaultPricingMode: "inclusive",
    defaultRoundingMode: "HALF_UP",
    defaultRoundingGranularity: "line",
    registrationThresholdNote:
      "Mandatory registration when taxable supplies exceed NZ$60,000 (GST-exclusive) in any rolling 12-month period.",
    supportsUsStyleLocalTax: false,
    supportsMultiRegistration: false,
    taxAuthority: {
      name: "Inland Revenue Department",
      acronym: "IRD",
      officialUrl: NZ_SOURCE_URL,
      lastVerifiedAt: NZ_VERIFIED_AT,
      verificationStatus: "verified_official",
      notes: "Uses Taxable Supply Information (TSI) and Supply Correction Information rules.",
    },
    registrationIdentifiers: [
      {
        key: "ird_number",
        label: "IRD / GST Number",
        placeholder: "123-456-789",
        helpText: "8- or 9-digit Inland Revenue GST registration number.",
        pattern: "^\\d{2,3}-?\\d{3}-?\\d{3}$",
        patternHint: "8–9 digits (e.g. 123-456-789)",
        requiredForRegistered: true,
        appliesTo: "all",
      },
    ],
    jurisdictions: [
      {
        code: "NZ",
        name: "New Zealand (National GST)",
        level: "country",
        authorityAcronym: "IRD",
        defaultRegime: "gst",
      },
    ],
    classifications: [
      {
        code: "standard_rated",
        label: "Standard-rated (15%)",
        legalTerm: "Taxable supply (15%)",
        description: "Standard 15% GST; eligible input tax deductions allowed.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Box 5 / Box 11",
      },
      {
        code: "zero_rated",
        label: "Zero-rated (0%, ITC allowed)",
        legalTerm: "Zero-rated supply",
        description:
          "Qualifying exports, going concerns, etc. Input tax deductions remain claimable.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Box 6",
      },
      {
        code: "export_tax",
        label: "Export (Zero-rated 0%)",
        legalTerm: "Exported supply (0%)",
        description: "Goods/services exported from New Zealand.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Box 6",
      },
      {
        code: "exempt",
        label: "Exempt (0%, no ITC)",
        legalTerm: "Exempt supply",
        description:
          "Financial services and residential rent. No GST charged and no input tax deduction.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: false,
      },
    ],
    components: [
      {
        code: "GST",
        label: "New Zealand GST",
        level: "federal",
        regimeType: "gst",
        creditableByDefault: true,
        outputAccountCode: "2140-NZ-GST",
        outputAccountName: "GST Collected (IRD)",
        inputAccountCode: "1340-NZ-GST",
        inputAccountName: "GST Input Deductions (IRD)",
      },
    ],
    reportingCapabilities: [
      {
        code: "NZ_GST101",
        name: "GST Return (GST101A)",
        frequency: "varies",
        dueDayNote: "Monthly, two-monthly, or six-monthly depending on turnover.",
        fields: [
          "Box 5 Total Sales & Income",
          "Box 6 Zero-rated Supplies",
          "Box 11 Total Purchases & Expenses",
          "Box 14 GST to Pay / Refund",
        ],
      },
    ],
    invoiceRequirements: {
      documentTitle: "Taxable Supply Information / Tax Invoice",
      correctionDocumentTitle: "Supply Correction Information",
      thresholdAmount: "200.00",
      thresholdCurrency: "NZD",
      buyerIdThresholdAmount: "1000.00",
      requiredFields: [
        "Supplier name and IRD/GST number",
        "Date of supply / invoice",
        "Description of goods or services",
        "GST amount or rate (or GST-inclusive statement)",
        "Recipient details for taxable supplies ≥ NZ$1,000",
      ],
    },
    effectiveFrom: "2010-10-01",
    moduleVersion: "1.0.0",
    seedRates: NZ_SEED_RATES,
  },
  resolvePlaceOfSupply: (req) => {
    const destCountry = (req.destinationCountryCode ?? req.countryCode).toUpperCase();
    const isExport = Boolean(req.isExport || destCountry !== "NZ");
    const isImport = Boolean(req.isImport);
    return {
      jurisdictionCode: "NZ",
      authorityAcronym: "IRD",
      isIntraState: !isImport && !isExport,
      isInterState: false,
      isCrossBorder: isImport || isExport,
      isImport,
      isExport,
      transactionScope: isImport ? "import" : isExport ? "export" : "intra_state",
      ruleDescription: isExport
        ? "Export outside New Zealand (zero-rated 0%)."
        : isImport
          ? "Import into New Zealand (15% GST)."
          : "Domestic New Zealand supply under IRD GST (15%).",
    };
  },
  evaluateComplianceFlags: (req, grossTotal) => {
    const flags: string[] = [];
    if (dec(grossTotal).gte("1000.00")) {
      flags.push(
        "IRD: Full Taxable Supply Information including recipient details required (≥ NZ$1,000).",
      );
    }
    if (req.annualTurnover && dec(req.annualTurnover).gte("60000")) {
      flags.push(
        "IRD: GST registration mandatory (≥ NZ$60,000 rolling 12-month taxable supplies).",
      );
    }
    return flags;
  },
};
