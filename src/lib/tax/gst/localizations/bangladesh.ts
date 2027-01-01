import { dec } from "../decimal";
import type { GstLocalizationModule, TaxRateComponentRule, TaxRateVersion } from "../types";

const BD_SOURCE_URL = "https://nbr.gov.bd";
const BD_VERIFIED_AT = "2026-04-01";

const BD_SEED_RATES: TaxRateVersion[] = [
  {
    id: "bd-vat-std-v1",
    countryCode: "BD",
    jurisdictionCode: "BD",
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: "15",
    components: [
      {
        componentCode: "VAT",
        ratePercent: "15",
        creditable: true,
        labelOverride: "Bangladesh VAT (15%)",
      },
    ],
    effectiveFrom: "2019-07-01",
    effectiveTo: null,
    version: 1,
    label: "Bangladesh Standard VAT (15% — VAT & SD Act 2012)",
    sourceUrl: BD_SOURCE_URL,
    lastVerifiedAt: BD_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "bd-vat-reduced-v1",
    countryCode: "BD",
    jurisdictionCode: "BD",
    supplyType: "all",
    classification: "reduced_rated",
    ratePercent: "7.5",
    components: [
      {
        componentCode: "VAT",
        ratePercent: "7.5",
        creditable: false,
        labelOverride: "Truncated / Reduced VAT (7.5% — Verify)",
      },
    ],
    effectiveFrom: "2019-07-01",
    effectiveTo: null,
    version: 1,
    label: "Bangladesh Truncated VAT Rate (7.5% — Requires Review)",
    sourceUrl: BD_SOURCE_URL,
    lastVerifiedAt: BD_VERIFIED_AT,
    verificationStatus: "requires_review",
    approvalStatus: "approved",
    reviewNotes:
      "Truncated/reduced slabs (e.g. 5%, 7.5%, 10%) generally disallow input tax rebate; confirm NBR Third Schedule.",
  },
  {
    id: "bd-turnover-tax-v1",
    countryCode: "BD",
    jurisdictionCode: "BD",
    supplyType: "all",
    classification: "composition",
    ratePercent: "4",
    components: [
      {
        componentCode: "TURNOVER_TAX",
        ratePercent: "4",
        creditable: false,
        labelOverride: "Turnover Tax (4% — no ITC)",
      },
    ],
    effectiveFrom: "2019-07-01",
    effectiveTo: null,
    version: 1,
    label: "Bangladesh Turnover Tax (4% — Enlisted SMEs, no ITC)",
    sourceUrl: BD_SOURCE_URL,
    lastVerifiedAt: BD_VERIFIED_AT,
    verificationStatus: "requires_review",
    approvalStatus: "approved",
    reviewNotes:
      "Verify annual NBR Finance Act threshold and turnover tax rate (historically 3%–4% for BDT 3M–5M).",
  },
  {
    id: "bd-vat-zero-v1",
    countryCode: "BD",
    jurisdictionCode: "BD",
    supplyType: "all",
    classification: "zero_rated",
    ratePercent: "0",
    components: [
      {
        componentCode: "VAT",
        ratePercent: "0",
        creditable: true,
        labelOverride: "Zero-rated VAT (0%)",
      },
    ],
    effectiveFrom: "2019-07-01",
    effectiveTo: null,
    version: 1,
    label: "Bangladesh Zero-rated Supply (0%, rebate allowed)",
    sourceUrl: BD_SOURCE_URL,
    lastVerifiedAt: BD_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "bd-vat-export-v1",
    countryCode: "BD",
    jurisdictionCode: "BD",
    supplyType: "all",
    classification: "export_tax",
    transactionScope: "export",
    ratePercent: "0",
    components: [
      {
        componentCode: "VAT",
        ratePercent: "0",
        creditable: true,
        labelOverride: "Zero-rated Export VAT (0%)",
      },
    ],
    effectiveFrom: "2019-07-01",
    effectiveTo: null,
    version: 1,
    label: "Bangladesh Export Supply (Zero-rated 0%)",
    sourceUrl: BD_SOURCE_URL,
    lastVerifiedAt: BD_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "bd-vat-exempt-v1",
    countryCode: "BD",
    jurisdictionCode: "BD",
    supplyType: "all",
    classification: "exempt",
    ratePercent: "0",
    components: [
      {
        componentCode: "VAT",
        ratePercent: "0",
        creditable: false,
        labelOverride: "Exempt (no ITC)",
      },
    ],
    effectiveFrom: "2019-07-01",
    effectiveTo: null,
    version: 1,
    label: "Bangladesh First Schedule Exempt Supply (no ITC)",
    sourceUrl: BD_SOURCE_URL,
    lastVerifiedAt: BD_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
];

export const bangladeshGstModule: GstLocalizationModule = {
  definition: {
    countryCode: "BD",
    countryName: "Bangladesh",
    flag: "🇧🇩",
    configurationTitle: "VAT & Supplementary Duty Configuration",
    officialTaxTerminology: "Value Added Tax (VAT) & Supplementary Duty (SD)",
    isGstPrimary: true,
    primaryRegime: "vat",
    supportedRegimes: ["vat", "supplementary_duty", "turnover_tax"],
    currencyCode: "BDT",
    currencySymbol: "৳",
    defaultPricingMode: "exclusive",
    defaultRoundingMode: "HALF_UP",
    defaultRoundingGranularity: "line",
    registrationThresholdNote:
      "Mandatory VAT registration (13-digit BIN) under the VAT and Supplementary Duty Act 2012 when annual turnover exceeds BDT 5,000,000 (verify annual Finance Act updates for Turnover Tax band BDT 3M–5M).",
    supportsUsStyleLocalTax: false,
    supportsMultiRegistration: false,
    supportsCompositionScheme: true,
    taxAuthority: {
      name: "National Board of Revenue",
      acronym: "NBR",
      officialUrl: BD_SOURCE_URL,
      lastVerifiedAt: BD_VERIFIED_AT,
      verificationStatus: "verified_official",
      notes:
        "Uses legal terminology VAT & Supplementary Duty (NOT GST). Where SD applies, 15% VAT is calculated compound on (base value + SD). Uses Mushak 6.3 invoices and Mushak 9.1 monthly returns.",
    },
    registrationIdentifiers: [
      {
        key: "bin",
        label: "Business Identification Number (BIN)",
        placeholder: "001234567-0101",
        helpText: "13-digit NBR VAT registration BIN (formatted 9 digits + 4-digit branch code).",
        pattern: "^\\d{9}-?\\d{4}$",
        patternHint: "13 digits (e.g. 001234567-0101)",
        requiredForRegistered: true,
        appliesTo: "all",
      },
    ],
    jurisdictions: [
      {
        code: "BD",
        name: "Bangladesh (National VAT & SD)",
        level: "country",
        authorityAcronym: "NBR",
        defaultRegime: "vat",
      },
    ],
    classifications: [
      {
        code: "standard_rated",
        label: "Standard VAT (15%)",
        legalTerm: "Standard-rated VAT supply (15%)",
        description:
          "Standard 15% VAT under the VAT & SD Act 2012; input tax rebate claimable on eligible purchases.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Mushak 9.1 Note 4",
      },
      {
        code: "reduced_rated",
        label: "Reduced / Truncated VAT (e.g. 5–10%)",
        legalTerm: "Truncated-rate VAT supply",
        description:
          "Special Third Schedule reduced/truncated rates; input tax rebate generally NOT allowed.",
        chargesOutputTax: true,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "Mushak 9.1 Note 7",
      },
      {
        code: "composition",
        label: "Turnover Tax (Enlisted SME, no ITC)",
        legalTerm: "Turnover Tax (3%–4%)",
        description: "Simplified turnover tax for eligible small businesses; no input tax credit.",
        chargesOutputTax: true,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "Mushak 9.2",
      },
      {
        code: "zero_rated",
        label: "Zero-rated VAT (0%, rebate allowed)",
        legalTerm: "Zero-rated supply",
        description: "Exports and deemed exports. 0% VAT with input tax rebate retained.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Mushak 9.1 Note 1",
      },
      {
        code: "export_tax",
        label: "Export (Zero-rated 0%)",
        legalTerm: "Export supply (0%)",
        description: "Goods or services exported outside Bangladesh.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Mushak 9.1 Note 1",
      },
      {
        code: "exempt",
        label: "Exempt (0%, no ITC)",
        legalTerm: "Exempted supply (First Schedule)",
        description: "VAT-exempt items. No VAT charged and no input tax rebate allowed.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "Mushak 9.1 Note 3",
      },
    ],
    components: [
      {
        code: "SD",
        label: "Supplementary Duty (SD)",
        level: "special",
        regimeType: "supplementary_duty",
        creditableByDefault: false,
        outputAccountCode: "2175-BD-SD",
        outputAccountName: "Supplementary Duty Payable (NBR)",
        inputAccountCode: "5175-BD-SD",
        inputAccountName: "Supplementary Duty Cost (Non-Creditable)",
      },
      {
        code: "VAT",
        label: "Bangladesh VAT",
        level: "federal",
        regimeType: "vat",
        compoundOn: ["SD"],
        creditableByDefault: true,
        outputAccountCode: "2170-BD-VAT",
        outputAccountName: "VAT Output Payable (Mushak 9.1)",
        inputAccountCode: "1370-BD-VAT",
        inputAccountName: "VAT Input Tax Rebate (Mushak 9.1)",
      },
      {
        code: "TURNOVER_TAX",
        label: "Turnover Tax",
        level: "federal",
        regimeType: "turnover_tax",
        creditableByDefault: false,
        outputAccountCode: "2178-BD-TT",
        outputAccountName: "Turnover Tax Payable (Mushak 9.2)",
        inputAccountCode: "5178-BD-TT",
        inputAccountName: "Turnover Tax Expense (No ITC)",
      },
    ],
    reportingCapabilities: [
      {
        code: "BD_MUSHAK_9_1",
        name: "Mushak 9.1 Monthly VAT Return",
        frequency: "monthly",
        dueDayNote: "Due by the 15th of the following month with NBR.",
        fields: [
          "Note 1 Zero-rated Supplies",
          "Note 3 Exempted Supplies",
          "Note 4 Standard-rated Supplies (15%)",
          "Note 7 Reduced / Truncated Rate Supplies",
          "Supplementary Duty Payable (SD)",
          "Input Tax Rebate (Eligible Purchases)",
          "Net VAT Payable",
        ],
      },
      {
        code: "BD_MUSHAK_6_3",
        name: "Mushak 6.3 Tax Invoice",
        frequency: "per_transaction",
        dueDayNote: "Issued at the time of each taxable supply.",
        fields: [
          "Supplier Name, Address, 13-digit BIN",
          "Buyer Name, Address, BIN (if registered)",
          "Item Description, Quantity, Unit Price",
          "Supplementary Duty (SD) Amount",
          "VAT Rate & Amount (charged on Base + SD)",
        ],
      },
    ],
    invoiceRequirements: {
      documentTitle: "Mushak 6.3 (Tax Invoice)",
      correctionDocumentTitle: "Mushak 6.7 / 6.8 (Credit / Debit Note)",
      eInvoicingNote: "EFDMS (Electronic Fiscal Device) applies to designated retail sectors.",
      requiredFields: [
        "Form heading 'Mushak 6.3'",
        "Supplier 13-digit BIN and address",
        "Invoice serial number and issue timestamp",
        "Supplementary Duty (SD) rate and amount where applicable",
        "VAT rate and amount calculated on (Value + SD)",
      ],
    },
    effectiveFrom: "2019-07-01",
    moduleVersion: "1.0.0",
    seedRates: BD_SEED_RATES,
  },
  resolvePlaceOfSupply: (req) => {
    const destCountry = (req.destinationCountryCode ?? req.countryCode).toUpperCase();
    const isExport = Boolean(req.isExport || destCountry !== "BD");
    const isImport = Boolean(req.isImport);
    return {
      jurisdictionCode: "BD",
      authorityAcronym: "NBR",
      isIntraState: !isImport && !isExport,
      isInterState: false,
      isCrossBorder: isImport || isExport,
      isImport,
      isExport,
      transactionScope: isImport ? "import" : isExport ? "export" : "intra_state",
      ruleDescription: isExport
        ? "Export outside Bangladesh (zero-rated VAT under NBR)."
        : isImport
          ? "Import into Bangladesh (SD + compound VAT on value + SD)."
          : "Domestic supply under Bangladesh VAT & Supplementary Duty Act 2012.",
    };
  },
  selectComponentsForLine: ({ req, line, classification, rateVersion }) => {
    const warnings: string[] = [];

    // Turnover Tax (enlisted SME, no ITC)
    if (req.isCompositionScheme || classification === "composition") {
      return {
        components: [
          {
            componentCode: "TURNOVER_TAX",
            ratePercent: "4",
            creditable: false,
            labelOverride: "Turnover Tax (4% — no ITC)",
          },
        ],
        warnings: ["NBR: Turnover Tax applies with no input tax rebate (Mushak 9.2)."],
      };
    }

    if (
      classification === "exempt" ||
      classification === "zero_rated" ||
      classification === "export_tax"
    ) {
      return {
        components: [
          {
            componentCode: "VAT",
            ratePercent: "0",
            creditable: classification !== "exempt",
            labelOverride: classification === "exempt" ? "Exempt (no ITC)" : "Zero-rated VAT (0%)",
          },
        ],
        warnings,
      };
    }

    const components: TaxRateComponentRule[] = [];
    const hasSd = Boolean(line.supplementaryDutyRate && dec(line.supplementaryDutyRate).gt("0"));
    if (hasSd) {
      components.push({
        componentCode: "SD",
        ratePercent: line.supplementaryDutyRate!,
        creditable: false,
        labelOverride: `Supplementary Duty (${line.supplementaryDutyRate}%)`,
      });
    }

    const vatRule = rateVersion?.components.find((c) => c.componentCode === "VAT");
    const vatRate = vatRule?.ratePercent ?? (classification === "reduced_rated" ? "7.5" : "15");
    const vatCreditable = vatRule?.creditable ?? classification === "standard_rated";

    components.push({
      componentCode: "VAT",
      ratePercent: vatRate,
      compoundOn: hasSd ? ["SD"] : undefined,
      creditable: vatCreditable,
      labelOverride: hasSd ? `VAT (${vatRate}% on Value + SD)` : `Bangladesh VAT (${vatRate}%)`,
    });

    if (classification === "reduced_rated") {
      warnings.push("NBR: Verify Third Schedule reduced/truncated VAT slab and ITC restriction.");
    }

    return { components, warnings };
  },
  evaluateComplianceFlags: (req) => {
    const flags: string[] = [
      "NBR: Issue Mushak 6.3 tax invoice; report monthly on Mushak 9.1 (due 15th).",
    ];
    if (req.isCompositionScheme) {
      flags.push("NBR: Turnover Tax regime active (no input tax rebate allowed).");
    }
    if (req.lines.some((l) => l.supplementaryDutyRate && dec(l.supplementaryDutyRate).gt("0"))) {
      flags.push("NBR: Compound VAT calculated on (Base Value + Supplementary Duty).");
    }
    if (req.annualTurnover && dec(req.annualTurnover).gt("5000000")) {
      flags.push("NBR: Mandatory 13-digit BIN VAT registration (turnover > BDT 5,000,000).");
    }
    return flags;
  },
};
