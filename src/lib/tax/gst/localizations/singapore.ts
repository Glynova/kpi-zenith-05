import { dec } from "../decimal";
import type { GstLocalizationModule, TaxRateVersion } from "../types";

const SG_SOURCE_URL = "https://www.iras.gov.sg/taxes/goods-services-tax-(gst)";
const SG_VERIFIED_AT = "2026-04-01";

const SG_SEED_RATES: TaxRateVersion[] = [
  {
    id: "sg-gst-std-v2",
    countryCode: "SG",
    jurisdictionCode: "SG",
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: "9",
    components: [
      {
        componentCode: "GST",
        ratePercent: "9",
        creditable: true,
        labelOverride: "Singapore GST (9%)",
      },
    ],
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    version: 2,
    label: "Singapore Standard GST (9%)",
    sourceUrl: SG_SOURCE_URL,
    lastVerifiedAt: SG_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "sg-gst-std-v1",
    countryCode: "SG",
    jurisdictionCode: "SG",
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: "8",
    components: [
      {
        componentCode: "GST",
        ratePercent: "8",
        creditable: true,
        labelOverride: "Singapore GST (8%)",
      },
    ],
    effectiveFrom: "2023-01-01",
    effectiveTo: "2023-12-31",
    version: 1,
    label: "Singapore Standard GST (8% — Historical)",
    sourceUrl: SG_SOURCE_URL,
    lastVerifiedAt: SG_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "superseded",
  },
  {
    id: "sg-gst-zero-v1",
    countryCode: "SG",
    jurisdictionCode: "SG",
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
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    version: 1,
    label: "Singapore Zero-rated Supply (0%, ITC allowed)",
    sourceUrl: SG_SOURCE_URL,
    lastVerifiedAt: SG_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "sg-gst-export-v1",
    countryCode: "SG",
    jurisdictionCode: "SG",
    supplyType: "all",
    classification: "export_tax",
    transactionScope: "export",
    ratePercent: "0",
    components: [
      {
        componentCode: "GST",
        ratePercent: "0",
        creditable: true,
        labelOverride: "Zero-rated Export (0%)",
      },
    ],
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    version: 1,
    label: "Singapore Export / International Service (0%)",
    sourceUrl: SG_SOURCE_URL,
    lastVerifiedAt: SG_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "sg-gst-exempt-v1",
    countryCode: "SG",
    jurisdictionCode: "SG",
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
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    version: 1,
    label: "Singapore Exempt Supply (0%, no ITC)",
    sourceUrl: SG_SOURCE_URL,
    lastVerifiedAt: SG_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "sg-gst-out-of-scope-v1",
    countryCode: "SG",
    jurisdictionCode: "SG",
    supplyType: "all",
    classification: "out_of_scope",
    ratePercent: "0",
    components: [],
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    version: 1,
    label: "Singapore Out-of-scope Supply",
    sourceUrl: SG_SOURCE_URL,
    lastVerifiedAt: SG_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "sg-gst-rc-v1",
    countryCode: "SG",
    jurisdictionCode: "SG",
    supplyType: "services",
    classification: "reverse_charge",
    ratePercent: "9",
    components: [
      {
        componentCode: "GST",
        ratePercent: "9",
        creditable: true,
        labelOverride: "Reverse Charge GST (9%)",
      },
    ],
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    version: 1,
    label: "Singapore B2B Reverse Charge GST (9%)",
    sourceUrl: SG_SOURCE_URL,
    lastVerifiedAt: SG_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "sg-gst-import-v1",
    countryCode: "SG",
    jurisdictionCode: "SG",
    supplyType: "all",
    classification: "import_tax",
    transactionScope: "import",
    ratePercent: "9",
    components: [
      {
        componentCode: "GST",
        ratePercent: "9",
        creditable: true,
        labelOverride: "Import / OVR GST (9%)",
      },
    ],
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    version: 1,
    label: "Singapore Import & OVR GST (9%)",
    sourceUrl: SG_SOURCE_URL,
    lastVerifiedAt: SG_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
];

export const singaporeGstModule: GstLocalizationModule = {
  definition: {
    countryCode: "SG",
    countryName: "Singapore",
    flag: "🇸🇬",
    configurationTitle: "GST Configuration",
    officialTaxTerminology: "Goods and Services Tax (GST)",
    isGstPrimary: true,
    primaryRegime: "gst",
    supportedRegimes: ["gst"],
    currencyCode: "SGD",
    currencySymbol: "S$",
    defaultPricingMode: "inclusive",
    defaultRoundingMode: "HALF_UP",
    defaultRoundingGranularity: "line",
    registrationThresholdNote:
      "Mandatory registration at S$1,000,000 annual taxable turnover. Overseas Vendor Registration (OVR) applies to B2C remote services and low-value goods (≤ S$400) if global turnover > S$1M AND Singapore B2C turnover > S$100,000 (pay-only, no ITC).",
    supportsUsStyleLocalTax: false,
    supportsMultiRegistration: false,
    supportsReverseCharge: true,
    supportsOvr: true,
    taxAuthority: {
      name: "Inland Revenue Authority of Singapore",
      acronym: "IRAS",
      officialUrl: SG_SOURCE_URL,
      lastVerifiedAt: SG_VERIFIED_AT,
      verificationStatus: "verified_official",
      notes:
        "9% standard rate effective 1 Jan 2024 (8% during 2023). InvoiceNow (Peppol) integration preserved alongside GST F5 reporting.",
    },
    registrationIdentifiers: [
      {
        key: "uen",
        label: "Unique Entity Number (UEN)",
        placeholder: "201234567A",
        helpText: "9- or 10-character ACRA/government-issued business identifier.",
        pattern: "^[A-Z0-9]{9,10}$",
        patternHint: "9–10 alphanumeric characters (e.g. 201234567A)",
        requiredForRegistered: true,
        appliesTo: "all",
      },
      {
        key: "gst_reg_no",
        label: "GST Registration Number",
        placeholder: "M90345678X",
        helpText: "IRAS GST registration number (e.g. M2/M9 prefix or UEN for newer entities).",
        pattern: "^(?:M[0-9A-Z]{8,9}|[A-Z0-9]{9,10})$",
        patternHint: "IRAS GST number or UEN (e.g. M90345678X)",
        requiredForRegistered: true,
        appliesTo: "all",
      },
    ],
    jurisdictions: [
      {
        code: "SG",
        name: "Singapore (National GST)",
        level: "country",
        authorityAcronym: "IRAS",
        defaultRegime: "gst",
      },
    ],
    classifications: [
      {
        code: "standard_rated",
        label: "Standard-rated (9%)",
        legalTerm: "Standard-rated supply",
        description:
          "Domestic supply of goods or services at 9% GST; eligible input tax claimable.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Box 1 / Box 6",
      },
      {
        code: "zero_rated",
        label: "Zero-rated (0%, ITC allowed)",
        legalTerm: "Zero-rated supply",
        description:
          "Exports of goods and international services. 0% GST charged; input tax claims remain allowed.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Box 2",
      },
      {
        code: "export_tax",
        label: "Export / International Service (0%)",
        legalTerm: "Zero-rated export supply",
        description: "Goods exported outside Singapore or qualifying international services.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Box 2",
      },
      {
        code: "exempt",
        label: "Exempt (0%, no ITC)",
        legalTerm: "Exempt supply",
        description:
          "Financial services, digital payment tokens, and residential property. No GST charged; input tax generally not claimable.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "Box 3",
      },
      {
        code: "out_of_scope",
        label: "Out-of-scope",
        legalTerm: "Out-of-scope supply",
        description:
          "Third-country sales, goods delivered outside Singapore, or non-business transactions.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: false,
      },
      {
        code: "reverse_charge",
        label: "Reverse Charge (9% B2B)",
        legalTerm: "Reverse charge supply (imported services / LVG)",
        description:
          "Applies to GST-registered partially exempt businesses acquiring imported services or LVG.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Box 1 / Box 6 / Box 7",
      },
      {
        code: "import_tax",
        label: "Import / OVR GST (9%)",
        legalTerm: "Import GST / Overseas Vendor Registration (OVR)",
        description:
          "9% GST on imports or B2C remote services / low-value goods (≤ S$400) under OVR (pay-only, no ITC).",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Box 1 / Box 6",
      },
    ],
    components: [
      {
        code: "GST",
        label: "Singapore GST",
        level: "federal",
        regimeType: "gst",
        creditableByDefault: true,
        outputAccountCode: "2150-SG-GST",
        outputAccountName: "GST Output Tax (IRAS Box 6)",
        inputAccountCode: "1350-SG-GST",
        inputAccountName: "GST Input Tax Claimable (IRAS Box 7)",
      },
    ],
    reportingCapabilities: [
      {
        code: "SG_GST_F5",
        name: "GST F5 Return",
        frequency: "quarterly",
        dueDayNote: "Due 1 month after the end of the accounting period (monthly or quarterly).",
        fields: [
          "Box 1 Standard-rated Supplies",
          "Box 2 Zero-rated Supplies",
          "Box 3 Exempt Supplies",
          "Box 4 Total Supplies",
          "Box 5 Total Taxable Purchases",
          "Box 6 Output Tax Due",
          "Box 7 Input Tax & Refunds Claimed",
          "Box 8 Net GST Payable / Refundable",
          "Box 14 Value of Imported Services under Reverse Charge",
        ],
      },
    ],
    invoiceRequirements: {
      documentTitle: "Tax Invoice",
      correctionDocumentTitle: "Credit Note / Debit Note",
      thresholdAmount: "1000.00",
      thresholdCurrency: "SGD",
      eInvoicingNote:
        "InvoiceNow (Peppol) voluntary/phased mandate supported by existing Singapore compliance pack.",
      requiredFields: [
        "'Tax Invoice' heading",
        "Invoice number and date of issue",
        "Supplier name, address, and GST registration number",
        "Customer name and address (simplified invoice permitted ≤ S$1,000)",
        "Description, quantity, unit price, and supply type",
        "Total GST payable in SGD (or foreign currency conversion)",
      ],
    },
    effectiveFrom: "2024-01-01",
    moduleVersion: "1.0.0",
    seedRates: SG_SEED_RATES,
  },
  resolvePlaceOfSupply: (req) => {
    const destCountry = (req.destinationCountryCode ?? req.countryCode).toUpperCase();
    const isExport = Boolean(req.isExport || destCountry !== "SG");
    const isImport = Boolean(req.isImport);
    return {
      jurisdictionCode: "SG",
      authorityAcronym: "IRAS",
      isIntraState: !isImport && !isExport,
      isInterState: false,
      isCrossBorder: isImport || isExport,
      isImport,
      isExport,
      transactionScope: isImport ? "import" : isExport ? "export" : "intra_state",
      ruleDescription: isExport
        ? "Export / international service outside Singapore (zero-rated 0%)."
        : isImport
          ? req.isLowValueGoods
            ? "Import of low-value goods (≤ S$400) under IRAS OVR/import GST."
            : "Import into Singapore subject to IRAS GST."
          : "Domestic Singapore supply under IRAS GST.",
    };
  },
  selectComponentsForLine: ({ req, classification, rateVersion }) => {
    const warnings: string[] = [];
    const baseComponents = rateVersion?.components ?? [];

    // OVR B2C supplies are pay-only (no ITC claimable on the overseas vendor return)
    if (
      req.counterpartyKind === "b2c" &&
      (req.isImport || req.isLowValueGoods) &&
      classification === "import_tax"
    ) {
      warnings.push("IRAS OVR: B2C remote services / LVG (≤ S$400) are pay-only with no ITC.");
      return {
        components: baseComponents.map((c) => ({ ...c, creditable: false })),
        warnings,
      };
    }

    // Reverse charge for partially exempt B2B recipients restricts ITC claimability
    if (
      (req.isReverseCharge || classification === "reverse_charge") &&
      req.isPartiallyExemptBusiness
    ) {
      warnings.push(
        "IRAS Reverse Charge: Partially exempt recipient may need to apportion or disallow ITC.",
      );
      return {
        components: baseComponents.map((c) => ({
          ...c,
          creditable: false,
          labelOverride: "Reverse Charge GST (Partially Exempt)",
        })),
        warnings,
      };
    }

    return { components: baseComponents, warnings };
  },
  evaluateComplianceFlags: (req, grossTotal) => {
    const flags: string[] = [];
    if (dec(grossTotal).gt("1000.00")) {
      flags.push("IRAS: Full Tax Invoice required (simplified invoice limit is S$1,000).");
    }
    if (req.annualTurnover && dec(req.annualTurnover).gt("1000000")) {
      flags.push("IRAS: Domestic GST registration mandatory (turnover > S$1,000,000).");
    }
    if (
      req.globalTurnover &&
      req.localB2cTurnover &&
      dec(req.globalTurnover).gt("1000000") &&
      dec(req.localB2cTurnover).gt("100000")
    ) {
      flags.push(
        "IRAS OVR: Overseas Vendor Registration triggered (global > S$1M AND SG B2C > S$100,000; pay-only, no ITC).",
      );
    }
    if (req.isLowValueGoods) {
      flags.push("IRAS OVR: Low-Value Goods (≤ S$400) rules apply.");
    }
    if (req.isReverseCharge) {
      flags.push("IRAS: B2B Reverse Charge applies (report in GST F5 Box 14).");
    }
    flags.push("IRAS: InvoiceNow (Peppol) e-invoicing readiness enabled.");
    return flags;
  },
};
