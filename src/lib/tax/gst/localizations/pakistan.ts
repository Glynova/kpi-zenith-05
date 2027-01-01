import type { GstLocalizationModule, JurisdictionNode, TaxRateVersion } from "../types";

const PK_FBR_URL = "https://www.fbr.gov.pk/categ/sales-tax/51147";
const PK_SRB_URL = "https://www.srb.gos.pk";
const PK_PRA_URL = "https://pra.punjab.gov.pk";
const PK_KPRA_URL = "https://kpra.gov.pk";
const PK_BRA_URL = "https://bra.gob.pk";
const PK_VERIFIED_AT = "2026-04-01";

const PK_JURISDICTIONS: JurisdictionNode[] = [
  {
    code: "PK-FBR",
    name: "Pakistan Federal (Goods — FBR)",
    level: "federal",
    authorityAcronym: "FBR",
    defaultRegime: "sales_tax",
    notes: "Federal Sales Tax Act 1990 governs taxable goods across Pakistan.",
  },
  {
    code: "PK-SRB",
    name: "Sindh (Services — SRB)",
    level: "province",
    authorityAcronym: "SRB",
    defaultRegime: "sales_tax",
    notes: "Sindh Sales Tax on Services Act 2011 (13% standard rate; sector rates vary).",
  },
  {
    code: "PK-PRA",
    name: "Punjab (Services — PRA)",
    level: "province",
    authorityAcronym: "PRA",
    defaultRegime: "sales_tax",
    notes: "Punjab Sales Tax on Services Act 2012 (15% standard rate; reduced rates vary).",
  },
  {
    code: "PK-KPRA",
    name: "Khyber Pakhtunkhwa (Services — KPRA)",
    level: "province",
    authorityAcronym: "KPRA",
    defaultRegime: "sales_tax",
    notes: "KP Sales Tax on Services Act 2022 (15% standard rate).",
  },
  {
    code: "PK-BRA",
    name: "Balochistan (Services — BRA)",
    level: "province",
    authorityAcronym: "BRA",
    defaultRegime: "sales_tax",
    notes: "Balochistan Sales Tax on Services Act 2015 (15% standard rate).",
  },
  {
    code: "PK-ICT",
    name: "Islamabad Capital Territory (Services — FBR)",
    level: "territory",
    authorityAcronym: "FBR",
    defaultRegime: "sales_tax",
    notes: "ICT Tax on Services Ordinance (administered by FBR).",
  },
];

const PK_SEED_RATES: TaxRateVersion[] = [
  // Federal Goods (FBR) — 18% standard
  {
    id: "pk-fbr-goods-std-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-FBR",
    supplyType: "goods",
    classification: "standard_rated",
    ratePercent: "18",
    components: [
      {
        componentCode: "SALES_TAX",
        ratePercent: "18",
        creditable: true,
        labelOverride: "FBR Federal Sales Tax on Goods (18%)",
      },
    ],
    effectiveFrom: "2023-02-14",
    effectiveTo: null,
    version: 1,
    label: "Pakistan FBR Federal Sales Tax on Goods (18%)",
    sourceUrl: PK_FBR_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  // Provincial Services
  {
    id: "pk-srb-svc-std-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-SRB",
    supplyType: "services",
    classification: "standard_rated",
    ratePercent: "13",
    components: [
      {
        componentCode: "SERVICE_TAX",
        ratePercent: "13",
        creditable: true,
        labelOverride: "SRB Sindh Sales Tax on Services (13%)",
      },
    ],
    effectiveFrom: "2024-07-01",
    effectiveTo: null,
    version: 1,
    label: "Sindh SRB Standard Tax on Services (13%)",
    sourceUrl: PK_SRB_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
    reviewNotes: "Confirm SRB annual Finance Act updates for sector-specific rates.",
  },
  {
    id: "pk-pra-svc-std-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-PRA",
    supplyType: "services",
    classification: "standard_rated",
    ratePercent: "15",
    components: [
      {
        componentCode: "SERVICE_TAX",
        ratePercent: "15",
        creditable: true,
        labelOverride: "PRA Punjab Sales Tax on Services (15%)",
      },
    ],
    effectiveFrom: "2024-07-01",
    effectiveTo: null,
    version: 1,
    label: "Punjab PRA Standard Tax on Services (15%)",
    sourceUrl: PK_PRA_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
    reviewNotes: "Sector-specific reduced schedules (e.g. IT/restaurants) require review.",
  },
  {
    id: "pk-kpra-svc-std-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-KPRA",
    supplyType: "services",
    classification: "standard_rated",
    ratePercent: "15",
    components: [
      {
        componentCode: "SERVICE_TAX",
        ratePercent: "15",
        creditable: true,
        labelOverride: "KPRA KP Sales Tax on Services (15%)",
      },
    ],
    effectiveFrom: "2024-07-01",
    effectiveTo: null,
    version: 1,
    label: "KP KPRA Standard Tax on Services (15%)",
    sourceUrl: PK_KPRA_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "pk-bra-svc-std-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-BRA",
    supplyType: "services",
    classification: "standard_rated",
    ratePercent: "15",
    components: [
      {
        componentCode: "SERVICE_TAX",
        ratePercent: "15",
        creditable: true,
        labelOverride: "BRA Balochistan Sales Tax on Services (15%)",
      },
    ],
    effectiveFrom: "2024-07-01",
    effectiveTo: null,
    version: 1,
    label: "Balochistan BRA Standard Tax on Services (15%)",
    sourceUrl: PK_BRA_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "pk-ict-svc-std-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-ICT",
    supplyType: "services",
    classification: "standard_rated",
    ratePercent: "15",
    components: [
      {
        componentCode: "SERVICE_TAX",
        ratePercent: "15",
        creditable: true,
        labelOverride: "ICT Sales Tax on Services (15% — Verify)",
      },
    ],
    effectiveFrom: "2024-07-01",
    effectiveTo: null,
    version: 1,
    label: "ICT Services Sales Tax (15% — Requires Review)",
    sourceUrl: PK_FBR_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "requires_review",
    approvalStatus: "approved",
    reviewNotes:
      "ICT Finance Act service rate varies by category (IT, telecom, general). Verify schedule.",
  },
  // Zero-rated, Exempt, Export
  {
    id: "pk-zero-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-FBR",
    supplyType: "all",
    classification: "zero_rated",
    ratePercent: "0",
    components: [
      {
        componentCode: "SALES_TAX",
        ratePercent: "0",
        creditable: true,
        labelOverride: "Zero-rated (0%)",
      },
    ],
    effectiveFrom: "2023-02-14",
    effectiveTo: null,
    version: 1,
    label: "Pakistan Zero-rated Supply (0%, ITC allowed)",
    sourceUrl: PK_FBR_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "pk-export-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-FBR",
    supplyType: "all",
    classification: "export_tax",
    transactionScope: "export",
    ratePercent: "0",
    components: [
      {
        componentCode: "SALES_TAX",
        ratePercent: "0",
        creditable: true,
        labelOverride: "Export (0%)",
      },
    ],
    effectiveFrom: "2023-02-14",
    effectiveTo: null,
    version: 1,
    label: "Pakistan Export Supply (0%)",
    sourceUrl: PK_FBR_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "pk-exempt-v1",
    countryCode: "PK",
    jurisdictionCode: "PK-FBR",
    supplyType: "all",
    classification: "exempt",
    ratePercent: "0",
    components: [
      {
        componentCode: "SALES_TAX",
        ratePercent: "0",
        creditable: false,
        labelOverride: "Exempt (no ITC)",
      },
    ],
    effectiveFrom: "2023-02-14",
    effectiveTo: null,
    version: 1,
    label: "Pakistan Sixth Schedule Exempt Supply (no ITC)",
    sourceUrl: PK_FBR_URL,
    lastVerifiedAt: PK_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
];

function normalizeServiceAuthority(code: string): string {
  const upper = code.toUpperCase();
  if (["PK-SRB", "PK-PRA", "PK-KPRA", "PK-BRA", "PK-ICT"].includes(upper)) {
    return upper;
  }
  return "PK-SRB";
}

function getAuthorityAcronymForCode(code: string): string {
  switch (code) {
    case "PK-SRB":
      return "SRB";
    case "PK-PRA":
      return "PRA";
    case "PK-KPRA":
      return "KPRA";
    case "PK-BRA":
      return "BRA";
    case "PK-ICT":
      return "FBR";
    default:
      return "FBR";
  }
}

export const pakistanGstModule: GstLocalizationModule = {
  definition: {
    countryCode: "PK",
    countryName: "Pakistan",
    flag: "🇵🇰",
    configurationTitle: "Federal & Provincial Sales Tax Configuration",
    officialTaxTerminology: "Federal Sales Tax on Goods (FBR) & Provincial Sales Tax on Services",
    isGstPrimary: true,
    primaryRegime: "sales_tax",
    supportedRegimes: ["sales_tax", "gst"],
    currencyCode: "PKR",
    currencySymbol: "Rs",
    defaultPricingMode: "exclusive",
    defaultRoundingMode: "HALF_UP",
    defaultRoundingGranularity: "line",
    registrationThresholdNote:
      "Goods and services are governed separately: Federal Board of Revenue (FBR) administers Sales Tax on Goods (18% standard), while SRB (Sindh), PRA (Punjab), KPRA (KP), BRA (Balochistan), and FBR (ICT) separately govern Services with distinct registrations and returns.",
    supportsUsStyleLocalTax: false,
    supportsMultiRegistration: true,
    taxAuthority: {
      name: "Federal Board of Revenue & Provincial Revenue Authorities",
      acronym: "FBR / SRB / PRA / KPRA / BRA",
      officialUrl: PK_FBR_URL,
      lastVerifiedAt: PK_VERIFIED_AT,
      verificationStatus: "verified_official",
      notes:
        "Goods always route to FBR (federal). Services always route to the applicable provincial authority.",
    },
    registrationIdentifiers: [
      {
        key: "ntn",
        label: "National Tax Number (NTN)",
        placeholder: "1234567-8",
        helpText: "FBR 7-digit NTN with check digit (or CNIC for individuals).",
        pattern: "^\\d{7}-?\\d$",
        patternHint: "7 digits + check digit (e.g. 1234567-8)",
        requiredForRegistered: true,
        appliesTo: "all",
      },
      {
        key: "strn",
        label: "Federal Sales Tax Registration Number (STRN)",
        placeholder: "12-34-5678-901-23",
        helpText: "Required for FBR federal sales tax on goods.",
        pattern: "^\\d{2}-?\\d{2}-?\\d{4}-?\\d{3}-?\\d{2}$",
        patternHint: "13 digits (e.g. 12-34-5678-901-23)",
        requiredForRegistered: false,
        appliesTo: "goods",
      },
      {
        key: "provincial_strn",
        label: "Provincial Service Tax ID (SNTN / PNTN / KPRA / BRA)",
        placeholder: "S1234567-8",
        helpText: "Separate registration for provincial sales tax on services.",
        pattern: "^[A-Z]?\\d{7}-?\\d$",
        patternHint: "Optional prefix + 7 digits + check digit",
        requiredForRegistered: false,
        appliesTo: "services",
      },
    ],
    jurisdictions: PK_JURISDICTIONS,
    classifications: [
      {
        code: "standard_rated",
        label: "Taxable (Goods 18% FBR / Services 13–15% Prov.)",
        legalTerm: "Taxable supply",
        description:
          "Federal 18% Sales Tax on Goods or provincial standard rate on Services (separate jurisdiction).",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "Annex-C / Output Tax",
      },
      {
        code: "reduced_rated",
        label: "Reduced Rate (Verify Sector Schedule)",
        legalTerm: "Reduced-rate supply",
        description:
          "Sector-specific reduced rates under FBR Eighth Schedule or provincial schedules.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
      },
      {
        code: "zero_rated",
        label: "Zero-rated (0%, ITC allowed)",
        legalTerm: "Fifth Schedule Zero-rated supply",
        description: "Qualifying zero-rated goods or exports with input tax adjustment retained.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
      },
      {
        code: "export_tax",
        label: "Export (0%)",
        legalTerm: "Zero-rated export",
        description: "Exports of goods or qualifying services.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
      },
      {
        code: "exempt",
        label: "Exempt (0%, no ITC)",
        legalTerm: "Sixth Schedule Exempt supply",
        description: "Exempt goods/services. No sales tax charged and no input tax adjustment.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
      },
    ],
    components: [
      {
        code: "SALES_TAX",
        label: "FBR Federal Sales Tax (Goods)",
        level: "federal",
        regimeType: "sales_tax",
        creditableByDefault: true,
        outputAccountCode: "2160-PK-FBR",
        outputAccountName: "FBR Federal Sales Tax Output (Goods)",
        inputAccountCode: "1360-PK-FBR",
        inputAccountName: "FBR Input Tax Adjustment (Goods)",
      },
      {
        code: "SERVICE_TAX",
        label: "Provincial Sales Tax (Services)",
        level: "provincial",
        regimeType: "sales_tax",
        creditableByDefault: true,
        outputAccountCode: "2165-PK-SVC",
        outputAccountName: "Provincial Sales Tax Output (Services)",
        inputAccountCode: "1365-PK-SVC",
        inputAccountName: "Provincial Input Tax Adjustment (Services)",
      },
    ],
    reportingCapabilities: [
      {
        code: "PK_FBR_STR",
        name: "FBR Monthly Sales Tax Return (Goods)",
        frequency: "monthly",
        dueDayNote: "Due by the 18th of the following month (payment by 15th) via IRIS.",
        fields: ["Annex-A Purchases", "Annex-C Sales", "Input Tax Adjustment", "Net Tax Payable"],
      },
      {
        code: "PK_PROV_STR",
        name: "Provincial Sales Tax Return (SRB / PRA / KPRA / BRA)",
        frequency: "monthly",
        dueDayNote: "Filed separately with each provincial revenue authority.",
        fields: ["Taxable Services", "Withholding Tax", "Input Adjustment", "Net Payable"],
      },
    ],
    invoiceRequirements: {
      documentTitle: "Sales Tax Invoice",
      correctionDocumentTitle: "Debit / Credit Note",
      eInvoicingNote: "FBR digital invoicing integration applies to specified Tier-1 retailers.",
      requiredFields: [
        "Supplier & buyer name, address, NTN, and applicable STRN / Provincial ID",
        "Serial number and date of issue",
        "Separate indication of Goods (FBR) vs Services (Provincial)",
        "HS / PCT code or Provincial Service Tariff code",
        "Rate and amount of sales tax charged",
      ],
    },
    effectiveFrom: "2023-02-14",
    moduleVersion: "1.0.0",
    seedRates: PK_SEED_RATES,
  },
  resolvePlaceOfSupply: (req, supplyType) => {
    const destCountry = (req.destinationCountryCode ?? req.countryCode).toUpperCase();
    const isExport = Boolean(req.isExport || destCountry !== "PK");
    const isImport = Boolean(req.isImport);

    if (supplyType === "goods") {
      return {
        jurisdictionCode: "PK-FBR",
        authorityAcronym: "FBR",
        isIntraState: !isImport && !isExport,
        isInterState: false,
        isCrossBorder: isImport || isExport,
        isImport,
        isExport,
        transactionScope: isImport ? "import" : isExport ? "export" : "intra_state",
        ruleDescription: isExport
          ? "Export of goods from Pakistan (zero-rated under FBR)."
          : "Supply of goods governed federally by FBR (Sales Tax Act 1990).",
      };
    }

    const provCode = normalizeServiceAuthority(req.destinationJurisdictionCode);
    const acronym = getAuthorityAcronymForCode(provCode);
    return {
      jurisdictionCode: provCode,
      authorityAcronym: acronym,
      isIntraState: !isImport && !isExport,
      isInterState: req.originJurisdictionCode !== provCode && !isImport && !isExport,
      isCrossBorder: isImport || isExport,
      isImport,
      isExport,
      transactionScope: isImport ? "import" : isExport ? "export" : "intra_state",
      ruleDescription: `Supply of services governed separately by ${acronym} (${provCode}) — distinct from federal FBR goods registration.`,
    };
  },
  selectComponentsForLine: ({ line, pos, classification, rateVersion }) => {
    const warnings: string[] = [];
    if (
      classification === "exempt" ||
      classification === "zero_rated" ||
      classification === "export_tax"
    ) {
      return {
        components: [
          {
            componentCode: line.supplyType === "goods" ? "SALES_TAX" : "SERVICE_TAX",
            ratePercent: "0",
            creditable: classification !== "exempt",
            labelOverride:
              classification === "exempt"
                ? "Exempt (no ITC)"
                : `${line.supplyType === "goods" ? "FBR" : pos.authorityAcronym} Zero-rated (0%)`,
          },
        ],
        warnings,
      };
    }

    if (line.supplyType === "goods") {
      const rate = rateVersion?.components[0]?.ratePercent ?? "18";
      return {
        components: [
          {
            componentCode: "SALES_TAX",
            ratePercent: rate,
            creditable: true,
            labelOverride: `FBR Federal Sales Tax on Goods (${rate}%)`,
          },
        ],
        warnings,
      };
    }

    // Services route strictly to provincial authority (never FBR goods SALES_TAX)
    const fallbackRate = pos.jurisdictionCode === "PK-SRB" ? "13" : "15";
    const rate = rateVersion?.components[0]?.ratePercent ?? fallbackRate;
    if (pos.jurisdictionCode === "PK-ICT") {
      warnings.push("PK-ICT: Verify category-specific service tax rate under the ICT Finance Act.");
    }
    return {
      components: [
        {
          componentCode: "SERVICE_TAX",
          ratePercent: rate,
          creditable: true,
          labelOverride: `${pos.authorityAcronym} Sales Tax on Services (${rate}%)`,
        },
      ],
      warnings,
    };
  },
  evaluateComplianceFlags: (req) => {
    const flags: string[] = [];
    const hasGoods = req.lines.some((l) => l.supplyType === "goods");
    const hasServices = req.lines.some((l) => l.supplyType === "services");
    if (hasGoods && hasServices) {
      flags.push(
        "Pakistan Split Regime: Mixed goods (FBR) and services (provincial authority) require separate registrations and returns.",
      );
    } else if (hasGoods) {
      flags.push("FBR: Goods reported on monthly Federal Sales Tax Return (IRIS).");
    } else if (hasServices) {
      flags.push(
        "Provincial Authority: Services reported separately from FBR federal goods return.",
      );
    }
    return flags;
  },
};
