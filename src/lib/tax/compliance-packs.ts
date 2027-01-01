import {
  getCountryConfig,
  isEuCountry,
  type CountryConfig,
  type TaxEngineType,
} from "@/data/countries";
import type { BusinessTaxProfile, CountryCode, RoundingMode, TaxStatus } from "./types";

export type CompliancePackCode = "PH" | "US" | "EU_UK" | "SG" | "GLOBAL";

export type ComplianceRegimeOption = {
  id: string;
  label: string;
  description: string;
  taxStatus: TaxStatus;
  defaultRatePercent?: number;
  priceIncludesTax?: boolean;
  eightPercentIncomeTaxOption?: boolean;
};

export type ComplianceOptionalFieldDef = {
  key: string;
  label: string;
  kind: "text" | "date" | "toggle" | "select";
  placeholder?: string;
  helpText?: string;
  mono?: boolean;
  colSpan?: 1 | 2;
  options?: Array<{ value: string; label: string }>;
};

export type CompliancePackDescriptor = {
  code: CompliancePackCode;
  engineCountryCode: CountryCode;
  name: string;
  shortLabel: string;
  defaultCurrency: string;
  currencySymbol: string;
  currencyOptions: Array<{ code: string; label: string; symbol: string }>;
  currencySelectable: boolean;
  taxIdLabel: string;
  taxIdPlaceholder: string;
  taxIdEditableLabel: boolean;
  secondaryIdLabel?: string;
  secondaryIdPlaceholder?: string;
  taxLabelShort: string;
  defaultRoundingMode: RoundingMode;
  defaultPriceIncludesTax: boolean;
  defaultPosPrefix: string;
  defaultInvoicePrefix: string;
  taxRegimes: ComplianceRegimeOption[];
  complianceDrawerTitle: string | null;
  complianceDrawerHint: string | null;
  optionalFields: ComplianceOptionalFieldDef[];
  accountingTools: {
    showBirEis: boolean;
    showRelief: boolean;
    showWithholding: boolean;
    showSeniorPwdLog: boolean;
    showCasControls: boolean;
    showInvoiceNow: boolean;
    showIaf: boolean;
    showUsSalesTax: boolean;
    showUsExemptions: boolean;
    showUs1099: boolean;
    showVatReverseCharge: boolean;
  };
};

export const GLOBAL_CURRENCY_OPTIONS: Array<{ code: string; label: string; symbol: string }> = [
  { code: "USD", label: "USD ($) — US Dollar", symbol: "$" },
  { code: "EUR", label: "EUR (€) — Euro", symbol: "€" },
  { code: "GBP", label: "GBP (£) — British Pound", symbol: "£" },
  { code: "PHP", label: "PHP (₱) — Philippine Peso", symbol: "₱" },
  { code: "SGD", label: "SGD (S$) — Singapore Dollar", symbol: "S$" },
  { code: "AUD", label: "AUD (A$) — Australian Dollar", symbol: "A$" },
  { code: "CAD", label: "CAD (C$) — Canadian Dollar", symbol: "C$" },
  { code: "JPY", label: "JPY (¥) — Japanese Yen", symbol: "¥" },
  { code: "MYR", label: "MYR (RM) — Malaysian Ringgit", symbol: "RM" },
  { code: "IDR", label: "IDR (Rp) — Indonesian Rupiah", symbol: "Rp" },
  { code: "THB", label: "THB (฿) — Thai Baht", symbol: "฿" },
  { code: "AED", label: "AED — UAE Dirham", symbol: "AED" },
  { code: "INR", label: "INR (₹) — Indian Rupee", symbol: "₹" },
  { code: "NZD", label: "NZD (NZ$) — New Zealand Dollar", symbol: "NZ$" },
  { code: "CHF", label: "CHF — Swiss Franc", symbol: "CHF" },
];

export const COMPLIANCE_PACKS: Record<CompliancePackCode, CompliancePackDescriptor> = {
  PH: {
    code: "PH",
    engineCountryCode: "PH",
    name: "Philippines",
    shortLabel: "PH",
    defaultCurrency: "PHP",
    currencySymbol: "₱",
    currencyOptions: [{ code: "PHP", label: "PHP (₱) — Philippine Peso", symbol: "₱" }],
    currencySelectable: false,
    taxIdLabel: "TIN",
    taxIdPlaceholder: "000-000-000",
    taxIdEditableLabel: false,
    secondaryIdLabel: "Branch Code",
    secondaryIdPlaceholder: "000",
    taxLabelShort: "VAT",
    defaultRoundingMode: "line",
    defaultPriceIncludesTax: true,
    defaultPosPrefix: "POS1-",
    defaultInvoicePrefix: "INV-",
    taxRegimes: [
      {
        id: "ph_non_vat",
        label: "Non-VAT (3% Percentage Tax)",
        description: "Report 3% percentage tax on gross sales without charging separate VAT.",
        taxStatus: "non_vat",
        defaultRatePercent: 3,
        eightPercentIncomeTaxOption: false,
      },
      {
        id: "ph_vat",
        label: "VAT (12%)",
        description: "Charge 12% VAT on taxable sales and claim creditable input VAT.",
        taxStatus: "vat_registered",
        defaultRatePercent: 12,
        eightPercentIncomeTaxOption: false,
      },
      {
        id: "ph_8pct",
        label: "8% Income Tax",
        description: "Flat 8% income tax election in lieu of 3% percentage tax.",
        taxStatus: "non_vat",
        defaultRatePercent: 8,
        eightPercentIncomeTaxOption: true,
      },
      {
        id: "ph_exempt",
        label: "Exempt",
        description: "Supplies are exempt from VAT and percentage tax.",
        taxStatus: "exempt",
        defaultRatePercent: 0,
        eightPercentIncomeTaxOption: false,
      },
    ],
    complianceDrawerTitle: "BIR Accreditation, PTU, MIN & Withholding (Optional)",
    complianceDrawerHint:
      "Only fill this in if your business is registered for BIR POS permits, CAS accreditation, or expanded withholding tax.",
    optionalFields: [
      {
        key: "invoiceTemplateConfig.posPtuNo",
        label: "PTU Number (Permit to Use)",
        kind: "text",
        placeholder: "e.g. FP-2026-000123",
        mono: true,
      },
      {
        key: "invoiceTemplateConfig.machineIdNo",
        label: "MIN (Machine Identification No.)",
        kind: "text",
        placeholder: "e.g. 26012345678901234",
        mono: true,
      },
      {
        key: "invoiceTemplateConfig.posSerialNo",
        label: "POS Serial Number (S/N)",
        kind: "text",
        placeholder: "e.g. SN-POS01-0001",
        mono: true,
      },
      {
        key: "invoiceTemplateConfig.posAccreditationNo",
        label: "BIR Accreditation No.",
        kind: "text",
        placeholder: "Accreditation number",
        mono: true,
      },
      {
        key: "invoiceTemplateConfig.posPtuDateIssued",
        label: "PTU Date Issued",
        kind: "date",
      },
      {
        key: "invoiceTemplateConfig.posPtuValidUntil",
        label: "PTU Valid Until",
        kind: "date",
      },
      {
        key: "rdoCode",
        label: "RDO Code",
        kind: "text",
        placeholder: "044",
        mono: true,
      },
      {
        key: "eisConfig.casPermitNumber",
        label: "CAS / Acknowledgement Cert. No.",
        kind: "text",
        placeholder: "AC / CAS permit number",
        mono: true,
      },
      {
        key: "isWithholdingAgent",
        label: "Track Withholding Tax (TWA / ATC Codes)",
        kind: "toggle",
        helpText:
          "Enable expanded withholding tax tracking, ATC codes, and BIR Form 2307 certificate support.",
        colSpan: 2,
      },
    ],
    accountingTools: {
      showBirEis: true,
      showRelief: true,
      showWithholding: true,
      showSeniorPwdLog: true,
      showCasControls: true,
      showInvoiceNow: false,
      showIaf: false,
      showUsSalesTax: false,
      showUsExemptions: false,
      showUs1099: false,
      showVatReverseCharge: false,
    },
  },

  US: {
    code: "US",
    engineCountryCode: "US",
    name: "United States",
    shortLabel: "US",
    defaultCurrency: "USD",
    currencySymbol: "$",
    currencyOptions: [{ code: "USD", label: "USD ($) — US Dollar", symbol: "$" }],
    currencySelectable: false,
    taxIdLabel: "EIN / State Tax ID",
    taxIdPlaceholder: "12-3456789",
    taxIdEditableLabel: false,
    taxLabelShort: "Sales Tax",
    defaultRoundingMode: "document",
    defaultPriceIncludesTax: false,
    defaultPosPrefix: "POS1-",
    defaultInvoicePrefix: "INV-",
    taxRegimes: [
      {
        id: "us_sales_tax",
        label: "State & Local Sales Tax (Multi-Jurisdiction)",
        description:
          "Configure stacked state, county, city, and special district rates for your jurisdiction.",
        taxStatus: "sales_tax_registered",
        defaultRatePercent: 0,
        priceIncludesTax: false,
      },
      {
        id: "us_exempt",
        label: "Tax-Exempt",
        description: "Wholesale, resale, or exempt sales with no sales tax collected.",
        taxStatus: "exempt",
        defaultRatePercent: 0,
        priceIncludesTax: false,
      },
    ],
    complianceDrawerTitle: "State Tax Nexus & Exemption Certificates (Optional)",
    complianceDrawerHint:
      "Configure your home state, ship-to tax calculation, and contractor 1099 tracking.",
    optionalFields: [
      {
        key: "us.homeState",
        label: "Home State (2-letter code)",
        kind: "text",
        placeholder: "e.g. CA, NY, TX",
      },
      {
        key: "us.calculateTaxByShipTo",
        label: "Calculate sales tax by customer ship-to address",
        kind: "toggle",
        helpText: "Uses state and local district rates based on the shipping address.",
        colSpan: 2,
      },
      {
        key: "us.track1099Vendors",
        label: "Track 1099 contractors (W-9 on file)",
        kind: "toggle",
        helpText: "Flag vendors for year-end Form 1099 reporting.",
        colSpan: 2,
      },
    ],
    accountingTools: {
      showBirEis: false,
      showRelief: false,
      showWithholding: false,
      showSeniorPwdLog: false,
      showCasControls: false,
      showInvoiceNow: false,
      showIaf: false,
      showUsSalesTax: true,
      showUsExemptions: true,
      showUs1099: true,
      showVatReverseCharge: false,
    },
  },

  EU_UK: {
    code: "EU_UK",
    engineCountryCode: "XX",
    name: "EU / UK",
    shortLabel: "EU / UK",
    defaultCurrency: "EUR",
    currencySymbol: "€",
    currencyOptions: [
      { code: "EUR", label: "EUR (€) — Euro", symbol: "€" },
      { code: "GBP", label: "GBP (£) — British Pound", symbol: "£" },
    ],
    currencySelectable: true,
    taxIdLabel: "VAT Registration No.",
    taxIdPlaceholder: "e.g. GB123456789 / DE123456789",
    taxIdEditableLabel: false,
    taxLabelShort: "VAT",
    defaultRoundingMode: "line",
    defaultPriceIncludesTax: true,
    defaultPosPrefix: "POS1-",
    defaultInvoicePrefix: "INV-",
    taxRegimes: [
      {
        id: "eu_std_vat",
        label: "Standard VAT (20% / 19%)",
        description: "Charge standard UK (20%) or EU VAT rate on taxable goods and services.",
        taxStatus: "vat_registered",
        defaultRatePercent: 20,
      },
      {
        id: "eu_reduced_vat",
        label: "Reduced VAT",
        description: "Apply a reduced VAT rate for qualifying items or services.",
        taxStatus: "vat_registered",
        defaultRatePercent: 5,
      },
      {
        id: "eu_zero_rated",
        label: "Zero-Rated",
        description: "Exports and qualifying zero-rated supplies (0% VAT).",
        taxStatus: "vat_registered",
        defaultRatePercent: 0,
      },
      {
        id: "eu_reverse_charge",
        label: "Reverse Charge",
        description: "Buyer self-assesses VAT on eligible cross-border B2B invoices.",
        taxStatus: "vat_registered",
        defaultRatePercent: 0,
      },
    ],
    complianceDrawerTitle: "VAT Reverse Charge & E-Invoicing ID (Optional)",
    complianceDrawerHint:
      "Optional settings for cross-border B2B reverse charge wording and Peppol / e-invoicing identifiers.",
    optionalFields: [
      {
        key: "other.jurisdictionName",
        label: "Country / Jurisdiction",
        kind: "text",
        placeholder: "e.g. United Kingdom, Germany, France",
      },
      {
        key: "other.optionalEInvoiceId",
        label: "E-Invoicing / Peppol ID",
        kind: "text",
        placeholder: "Optional e-invoice identifier",
        mono: true,
      },
      {
        key: "other.reverseCharge",
        label: "Enable VAT Reverse Charge on eligible B2B invoices",
        kind: "toggle",
        helpText: "Adds reverse charge accounting notices to invoices where applicable.",
        colSpan: 2,
      },
      {
        key: "invoiceTemplateConfig.legalWording",
        label: "VAT Legal Notice (Optional)",
        kind: "text",
        placeholder: "e.g. Reverse charge applies under local VAT regulations.",
        colSpan: 2,
      },
    ],
    accountingTools: {
      showBirEis: false,
      showRelief: false,
      showWithholding: false,
      showSeniorPwdLog: false,
      showCasControls: false,
      showInvoiceNow: false,
      showIaf: false,
      showUsSalesTax: false,
      showUsExemptions: false,
      showUs1099: false,
      showVatReverseCharge: true,
    },
  },

  SG: {
    code: "SG",
    engineCountryCode: "SG",
    name: "Singapore",
    shortLabel: "SG",
    defaultCurrency: "SGD",
    currencySymbol: "S$",
    currencyOptions: [{ code: "SGD", label: "SGD (S$) — Singapore Dollar", symbol: "S$" }],
    currencySelectable: false,
    taxIdLabel: "UEN / GST Reg. No.",
    taxIdPlaceholder: "e.g. 201912345A / M90123456X",
    taxIdEditableLabel: false,
    taxLabelShort: "GST",
    defaultRoundingMode: "line",
    defaultPriceIncludesTax: true,
    defaultPosPrefix: "POS1-",
    defaultInvoicePrefix: "INV-",
    taxRegimes: [
      {
        id: "sg_gst_9",
        label: "GST (9%)",
        description: "Charge 9% Singapore GST on standard-rated supplies.",
        taxStatus: "gst_registered",
        defaultRatePercent: 9,
      },
      {
        id: "sg_non_gst",
        label: "Non-GST Registered",
        description: "No GST charged on customer invoices.",
        taxStatus: "other",
        defaultRatePercent: 0,
      },
      {
        id: "sg_zero_rated",
        label: "Zero-Rated",
        description: "Exports and international services at 0% GST.",
        taxStatus: "gst_registered",
        defaultRatePercent: 0,
      },
    ],
    complianceDrawerTitle: "IRAS InvoiceNow / Peppol ID (Optional)",
    complianceDrawerHint:
      "Optional details for GST-registered businesses connecting an InvoiceNow Access Point.",
    optionalFields: [
      {
        key: "sg.gstRegistrationNumber",
        label: "GST Registration Number",
        kind: "text",
        placeholder: "e.g. M90123456X",
        mono: true,
      },
      {
        key: "sg.invoiceNow.peppolId",
        label: "Peppol / InvoiceNow ID",
        kind: "text",
        placeholder: "e.g. 0195:SGUEN201912345A",
        mono: true,
      },
      {
        key: "sg.invoiceNow.providerName",
        label: "Access Point Provider",
        kind: "text",
        placeholder: "Provider name",
      },
      {
        key: "sg.invoiceNow.status",
        label: "InvoiceNow Status",
        kind: "select",
        options: [
          { value: "not_registered", label: "Not registered" },
          { value: "onboarding", label: "Onboarding" },
          { value: "active", label: "Active" },
        ],
      },
    ],
    accountingTools: {
      showBirEis: false,
      showRelief: false,
      showWithholding: false,
      showSeniorPwdLog: false,
      showCasControls: false,
      showInvoiceNow: true,
      showIaf: true,
      showUsSalesTax: false,
      showUsExemptions: false,
      showUs1099: false,
      showVatReverseCharge: false,
    },
  },

  GLOBAL: {
    code: "GLOBAL",
    engineCountryCode: "XX",
    name: "Global Standard",
    shortLabel: "Global",
    defaultCurrency: "USD",
    currencySymbol: "$",
    currencyOptions: GLOBAL_CURRENCY_OPTIONS,
    currencySelectable: true,
    taxIdLabel: "Tax Registration ID",
    taxIdPlaceholder: "Optional business or tax ID",
    taxIdEditableLabel: true,
    taxLabelShort: "Tax",
    defaultRoundingMode: "line",
    defaultPriceIncludesTax: true,
    defaultPosPrefix: "POS1-",
    defaultInvoicePrefix: "INV-",
    taxRegimes: [
      {
        id: "global_std",
        label: "Standard Tax (Custom %)",
        description: "Apply a simple custom sales tax, VAT, or GST percentage.",
        taxStatus: "vat_registered",
        defaultRatePercent: 10,
      },
      {
        id: "global_inclusive",
        label: "Tax-Inclusive",
        description: "Menu and item prices already include tax.",
        taxStatus: "vat_registered",
        priceIncludesTax: true,
      },
      {
        id: "global_exclusive",
        label: "Tax-Exclusive",
        description: "Tax is added on top of prices at checkout.",
        taxStatus: "vat_registered",
        priceIncludesTax: false,
      },
      {
        id: "global_exempt",
        label: "Exempt",
        description: "No tax is charged on sales.",
        taxStatus: "exempt",
        defaultRatePercent: 0,
      },
    ],
    complianceDrawerTitle: null,
    complianceDrawerHint: null,
    optionalFields: [],
    accountingTools: {
      showBirEis: false,
      showRelief: false,
      showWithholding: false,
      showSeniorPwdLog: false,
      showCasControls: false,
      showInvoiceNow: false,
      showIaf: false,
      showUsSalesTax: false,
      showUsExemptions: false,
      showUs1099: false,
      showVatReverseCharge: false,
    },
  },
};

export const COMPLIANCE_PACK_LIST: CompliancePackDescriptor[] = [
  COMPLIANCE_PACKS.PH,
  COMPLIANCE_PACKS.US,
  COMPLIANCE_PACKS.EU_UK,
  COMPLIANCE_PACKS.SG,
  COMPLIANCE_PACKS.GLOBAL,
];

export function normalizeComplianceCountryCode(
  code?: string | null,
  profile?: Partial<BusinessTaxProfile> | null,
): CompliancePackCode {
  const raw = (code ?? "").trim().toUpperCase();
  if (raw === "PH") return "PH";
  if (raw === "US") return "US";
  if (raw === "SG") return "SG";
  if (raw === "EU_UK" || raw === "EU" || raw === "UK" || raw === "GB") return "EU_UK";
  if (raw === "GLOBAL") return "GLOBAL";
  if (raw === "XX") {
    const jurisdiction = (profile?.other?.jurisdictionName ?? "").toLowerCase();
    if (
      jurisdiction.includes("united kingdom") ||
      jurisdiction.includes("uk") ||
      jurisdiction.includes("europe") ||
      jurisdiction.includes("eu") ||
      jurisdiction.includes("germany") ||
      jurisdiction.includes("france") ||
      jurisdiction.includes("spain") ||
      jurisdiction.includes("italy") ||
      jurisdiction.includes("netherlands") ||
      jurisdiction.includes("ireland") ||
      profile?.other?.reverseCharge
    ) {
      return "EU_UK";
    }
    return "GLOBAL";
  }
  return "PH";
}

export function getCompliancePack(
  code?: string | null,
  profile?: Partial<BusinessTaxProfile> | null,
): CompliancePackDescriptor {
  return COMPLIANCE_PACKS[normalizeComplianceCountryCode(code, profile)];
}

export function getEffectiveTaxIdLabel(
  pack: CompliancePackDescriptor,
  profile?: Partial<BusinessTaxProfile> | null,
): string {
  if (pack.code === "GLOBAL") {
    const customLabel = (profile?.invoiceTemplateConfig as Record<string, unknown> | undefined)
      ?.customTaxIdLabel;
    if (typeof customLabel === "string" && customLabel.trim()) {
      return customLabel.trim();
    }
  }
  return pack.taxIdLabel;
}

export function getActiveCurrencyCode(
  profile?: Partial<BusinessTaxProfile> | null,
  fallbackCurrency?: string | null,
): string {
  const savedCurrency = (profile?.invoiceTemplateConfig as Record<string, unknown> | undefined)
    ?.currencyCode;
  if (typeof savedCurrency === "string" && /^[A-Z]{3}$/i.test(savedCurrency.trim())) {
    return savedCurrency.trim().toUpperCase();
  }
  if (fallbackCurrency && /^[A-Z]{3}$/i.test(fallbackCurrency.trim())) {
    return fallbackCurrency.trim().toUpperCase();
  }
  return getCompliancePack(profile?.countryCode, profile).defaultCurrency;
}

export function getActiveTaxIdValue(
  pack: CompliancePackDescriptor,
  profile?: Partial<BusinessTaxProfile> | null,
): string {
  if (!profile) return "";
  if (pack.code === "PH") return profile.tin ?? "";
  if (pack.code === "US") return profile.us?.ein || profile.tin || "";
  if (pack.code === "SG")
    return profile.sg?.uen || profile.sg?.gstRegistrationNumber || profile.tin || "";
  return profile.other?.vatGstNumber || profile.tin || "";
}

export function getActiveRegimeId(
  pack: CompliancePackDescriptor,
  profile?: Partial<BusinessTaxProfile> | null,
): string {
  if (!profile) return pack.taxRegimes[0]?.id ?? "";
  if (pack.code === "PH") {
    if (profile.taxStatus === "exempt") return "ph_exempt";
    if (profile.taxStatus === "vat_registered") return "ph_vat";
    if (profile.eightPercentIncomeTaxOption) return "ph_8pct";
    return "ph_non_vat";
  }
  if (pack.code === "US") {
    return profile.taxStatus === "exempt" ? "us_exempt" : "us_sales_tax";
  }
  if (pack.code === "SG") {
    if (profile.taxStatus === "other" || profile.taxStatus === "non_vat") return "sg_non_gst";
    return "sg_gst_9";
  }
  if (pack.code === "EU_UK") {
    if (profile.other?.reverseCharge) return "eu_reverse_charge";
    const rate = profile.other?.rateTable?.standard ?? 20;
    if (rate === 0) return "eu_zero_rated";
    if (rate > 0 && rate <= 10) return "eu_reduced_vat";
    return "eu_std_vat";
  }
  if (profile.taxStatus === "exempt") return "global_exempt";
  return profile.priceIncludesTax ? "global_inclusive" : "global_exclusive";
}

export function formatMoneyInCurrency(
  value: number | null | undefined,
  currencyCode = "USD",
): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const code = (currencyCode || "USD").trim().toUpperCase();
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `${code} ${safe.toFixed(2)}`;
  }
}

export function readNestedField(obj: unknown, path: string): unknown {
  const parts = path.split(".");
  let curr: unknown = obj;
  for (const part of parts) {
    if (curr == null || typeof curr !== "object") return undefined;
    curr = (curr as Record<string, unknown>)[part];
  }
  return curr;
}

export function writeNestedField<T extends Record<string, unknown>>(
  obj: T,
  path: string,
  value: unknown,
): T {
  const parts = path.split(".");
  const clone: Record<string, unknown> = { ...obj };
  let curr = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const next = curr[key];
    const nextClone =
      next && typeof next === "object" && !Array.isArray(next)
        ? { ...(next as Record<string, unknown>) }
        : {};
    curr[key] = nextClone;
    curr = nextClone;
  }
  curr[parts[parts.length - 1]] = value;
  return clone as T;
}

/* -------------------------------------------------------------------------- */
/*  Global 195+ Country → 6 Reusable Tax Jurisdiction Engines Layer           */
/* -------------------------------------------------------------------------- */

export type ResolvedCountryCompliance = {
  country: CountryConfig;
  engine: TaxEngineType;
  engineLabel: string;
  legacyPackCode: CompliancePackCode;
  engineCountryCode: CountryCode;
  taxIdLabel: string;
  taxIdPlaceholder: string;
  hasBranchCode: boolean;
  branchCodeLabel: string;
  branchCodePlaceholder: string;
  taxLabelShort: string;
  defaultRoundingMode: RoundingMode;
  defaultPriceIncludesTax: boolean;
  defaultPosPrefix: string;
  defaultInvoicePrefix: string;
  taxRegimes: ComplianceRegimeOption[];
  complianceDrawerTitle: string | null;
  complianceDrawerHint: string | null;
  statutorySummary: string | null;
  optionalFields: ComplianceOptionalFieldDef[];
  accountingTools: CompliancePackDescriptor["accountingTools"];
};

export function formatCountryRuleSummary(country: CountryConfig): string | null {
  const parts = [
    country.taxRulesSummary,
    country.invoiceThresholdNote,
    country.eInvoicingNote,
  ].filter((part): part is string => Boolean(part && part.trim()));
  return parts.length > 0 ? parts.join(" · ") : null;
}

const TAX_ENGINE_LABELS: Record<TaxEngineType, string> = {
  PH_BIR: "Philippine BIR",
  VAT_STANDARD: "Standard VAT",
  GST_ENGINE: "GST Engine",
  US_SALES_TAX: "US Sales Tax",
  CONSUMPTION_TAX: "Consumption Tax",
  NO_INDIRECT_TAX: "No Indirect Tax",
};

export function getTaxEngineLabel(engine: TaxEngineType): string {
  return TAX_ENGINE_LABELS[engine] ?? engine;
}

function getEmptyAccountingTools(): CompliancePackDescriptor["accountingTools"] {
  return {
    showBirEis: false,
    showRelief: false,
    showWithholding: false,
    showSeniorPwdLog: false,
    showCasControls: false,
    showInvoiceNow: false,
    showIaf: false,
    showUsSalesTax: false,
    showUsExemptions: false,
    showUs1099: false,
    showVatReverseCharge: false,
  };
}

function mapCountryToLegacyPackCode(country: CountryConfig): CompliancePackCode {
  if (country.code === "PH") return "PH";
  if (country.code === "US") return "US";
  if (country.code === "SG") return "SG";
  if (country.code === "GB" || isEuCountry(country.code)) return "EU_UK";
  return "GLOBAL";
}

function buildEngineRegimes(country: CountryConfig): ComplianceRegimeOption[] {
  const rate = country.defaultRate;
  const taxName = country.defaultTaxName;

  if (country.engine === "PH_BIR") {
    return COMPLIANCE_PACKS.PH.taxRegimes;
  }

  if (country.engine === "US_SALES_TAX") {
    return [
      {
        id: "us_sales_tax",
        label: `State & Local Sales Tax (${rate}%)`,
        description:
          "Collect state and local sales tax in states where your business has nexus or permits.",
        taxStatus: "sales_tax_registered",
        defaultRatePercent: rate,
        priceIncludesTax: false,
      },
      {
        id: "us_exempt",
        label: "Tax-Exempt",
        description: "Wholesale, resale, or exempt sales with no sales tax collected.",
        taxStatus: "exempt",
        defaultRatePercent: 0,
        priceIncludesTax: false,
      },
    ];
  }

  if (country.engine === "GST_ENGINE") {
    return [
      {
        id: "gst_standard",
        label: `Standard ${taxName} (${rate}%)`,
        description: `Charge ${rate}% ${taxName} on standard-rated goods and services.`,
        taxStatus: "gst_registered",
        defaultRatePercent: rate,
        priceIncludesTax: true,
      },
      {
        id: "gst_zero_rated",
        label: `Zero-Rated ${taxName} (0%)`,
        description: "Exports and qualifying international supplies taxed at 0%.",
        taxStatus: "gst_registered",
        defaultRatePercent: 0,
        priceIncludesTax: true,
      },
      {
        id: "gst_exempt",
        label: "Non-GST Registered / Exempt",
        description: `No ${taxName} charged on customer invoices.`,
        taxStatus: country.code === "SG" ? "other" : "exempt",
        defaultRatePercent: 0,
        priceIncludesTax: false,
      },
    ];
  }

  if (country.engine === "CONSUMPTION_TAX") {
    const primaryReduced = country.reducedRates?.[0];
    const reducedOptions: ComplianceRegimeOption[] =
      typeof primaryReduced === "number"
        ? [
            {
              id: "ct_reduced",
              label: `Reduced Rate (${primaryReduced}%)`,
              description:
                "Apply the reduced rate for qualifying food, essentials, or special items.",
              taxStatus: "vat_registered",
              defaultRatePercent: primaryReduced,
              priceIncludesTax: true,
            },
          ]
        : [
            {
              id: "ct_reduced",
              label: "Reduced / Special Rate",
              description:
                "Apply a reduced rate for qualifying food, essentials, or special items.",
              taxStatus: "vat_registered",
              defaultRatePercent: Math.max(0, Math.round(rate / 2)),
              priceIncludesTax: true,
            },
          ];

    return [
      {
        id: "ct_standard",
        label: `Standard ${taxName} (${rate}%)`,
        description: `Apply the standard ${rate}% ${taxName} rate on taxable sales.`,
        taxStatus: "vat_registered",
        defaultRatePercent: rate,
        priceIncludesTax: true,
      },
      ...reducedOptions,
      {
        id: "ct_tax_free",
        label: "Tax-Free / Exempt",
        description: "Export, duty-free, or exempt sales with 0% consumption tax.",
        taxStatus: "exempt",
        defaultRatePercent: 0,
        priceIncludesTax: false,
      },
    ];
  }

  if (country.engine === "NO_INDIRECT_TAX") {
    return [
      {
        id: "no_tax_default",
        label: "No Sales Tax / VAT (Default)",
        description: `${country.name} does not levy a general indirect sales tax or VAT by default.`,
        taxStatus: "exempt",
        defaultRatePercent: 0,
        priceIncludesTax: false,
      },
      {
        id: "no_tax_custom_levy",
        label: "Optional Custom Levy",
        description: "Charge a custom local levy, municipal charge, or service tax percentage.",
        taxStatus: "other",
        defaultRatePercent: 5,
        priceIncludesTax: false,
      },
    ];
  }

  // VAT_STANDARD
  const reducedTiers = country.reducedRates;
  const primaryReduced =
    reducedTiers && reducedTiers.length > 0
      ? reducedTiers[0]
      : rate >= 15
        ? 5
        : rate >= 10
          ? 5
          : Math.max(0, Math.round(rate / 2));

  const reducedDescription =
    reducedTiers && reducedTiers.length > 1
      ? `Apply a reduced ${taxName} tier (${reducedTiers.map((r) => `${r}%`).join(" / ")}) for qualifying items.`
      : `Apply a reduced ${taxName} rate for qualifying items or services.`;

  const regimes: ComplianceRegimeOption[] = [
    {
      id: "vat_standard",
      label: `Standard ${taxName} (${rate}%)`,
      description: `Charge the standard ${rate}% ${taxName} rate on taxable goods and services.`,
      taxStatus: "vat_registered",
      defaultRatePercent: rate,
      priceIncludesTax: true,
    },
  ];

  if (!country.singleStandardRate) {
    regimes.push({
      id: "vat_reduced",
      label: `Reduced ${taxName} (${primaryReduced}%)`,
      description: reducedDescription,
      taxStatus: "vat_registered",
      defaultRatePercent: primaryReduced,
      priceIncludesTax: true,
    });
  }

  regimes.push(
    {
      id: "vat_zero_rated",
      label: "Zero-Rated (0%)",
      description: "Exports and qualifying zero-rated supplies.",
      taxStatus: "vat_registered",
      defaultRatePercent: 0,
      priceIncludesTax: true,
    },
    {
      id: "vat_reverse_charge",
      label: "Reverse Charge (B2B)",
      description: "Buyer self-assesses VAT on eligible cross-border B2B invoices.",
      taxStatus: "vat_registered",
      defaultRatePercent: 0,
      priceIncludesTax: false,
    },
    {
      id: "vat_exempt",
      label: "Exempt",
      description: "Supplies are exempt from VAT.",
      taxStatus: "exempt",
      defaultRatePercent: 0,
      priceIncludesTax: false,
    },
  );

  return regimes;
}

function buildComplianceDrawerForCountry(country: CountryConfig): {
  title: string | null;
  hint: string | null;
  fields: ComplianceOptionalFieldDef[];
} {
  // Country-specific flagship overrides first
  if (country.code === "PH") {
    return {
      title: COMPLIANCE_PACKS.PH.complianceDrawerTitle,
      hint: COMPLIANCE_PACKS.PH.complianceDrawerHint,
      fields: COMPLIANCE_PACKS.PH.optionalFields,
    };
  }

  if (country.code === "SG") {
    return {
      title: COMPLIANCE_PACKS.SG.complianceDrawerTitle,
      hint: COMPLIANCE_PACKS.SG.complianceDrawerHint,
      fields: COMPLIANCE_PACKS.SG.optionalFields,
    };
  }

  if (country.engine === "US_SALES_TAX") {
    return {
      title: COMPLIANCE_PACKS.US.complianceDrawerTitle,
      hint: COMPLIANCE_PACKS.US.complianceDrawerHint,
      fields: COMPLIANCE_PACKS.US.optionalFields,
    };
  }

  const appendHint = (base: string | null) => {
    const extras = [country.eInvoicingNote, country.invoiceThresholdNote].filter(Boolean);
    if (extras.length === 0) return base;
    return base ? `${base} ${extras.join(" ")}` : extras.join(" ");
  };

  if (country.engine === "VAT_STANDARD") {
    const eInvoiceLabelMap: Record<string, string> = {
      SA: "ZATCA Fatoora E-Invoicing / Integration ID",
      AE: "FTA E-Invoicing / Peppol ID",
      IT: "SDI FatturaPA / Codice Destinatario",
      ES: "SII / Verifactu E-Reporting ID",
      PL: "KSeF E-Invoicing ID",
      PT: "ATCUD / SAF-T Series Reference",
      MX: "SAT CFDI / PAC Integration ID",
      BR: "NF-e / NFC-e Fiscal Series ID",
      CO: "DIAN E-Invoicing Reference",
      CL: "SII DTE / Boleta Electrónica ID",
      KE: "KRA eTIMS Control Unit / Device ID",
      ID: "e-Faktur Tax Invoice Series",
      VN: "GDT E-Invoice (Hóa đơn điện tử) ID",
    };
    const eInvoiceLabel = eInvoiceLabelMap[country.code] ?? "E-Invoicing / Peppol ID";
    return {
      title: "VAT Reverse Charge & E-Invoicing ID (Optional)",
      hint: appendHint(
        `Optional B2B reverse charge wording and electronic invoicing identifiers for ${country.name}.`,
      ),
      fields: [
        {
          key: "other.optionalEInvoiceId",
          label: eInvoiceLabel,
          kind: "text",
          placeholder: "Optional e-invoice identifier",
          mono: true,
        },
        {
          key: "other.reverseCharge",
          label: "Enable VAT Reverse Charge on eligible B2B invoices",
          kind: "toggle",
          helpText: "Adds reverse charge accounting notices to eligible invoices.",
          colSpan: 2,
        },
        {
          key: "invoiceTemplateConfig.legalWording",
          label: "VAT Legal Notice (Optional)",
          kind: "text",
          placeholder: "e.g. Reverse charge applies under local VAT regulations.",
          colSpan: 2,
        },
      ],
    };
  }

  if (country.engine === "GST_ENGINE") {
    return {
      title: `${country.defaultTaxName} Reporting & E-Invoicing (Optional)`,
      hint: appendHint(
        `Optional registration details and electronic invoicing identifier for ${country.name}.`,
      ),
      fields: [
        {
          key: "other.optionalEInvoiceId",
          label:
            country.code === "MY"
              ? "MyInvois / E-Invoicing ID"
              : country.code === "IN"
                ? "IRP / E-Invoicing Reference"
                : country.code === "AU"
                  ? "Peppol / E-Invoicing ID"
                  : "E-Invoicing / Tax Portal ID",
          kind: "text",
          placeholder: "Optional e-invoice reference",
          mono: true,
        },
        {
          key: "invoiceTemplateConfig.legalWording",
          label: `${country.defaultTaxName} Invoice Notice (Optional)`,
          kind: "text",
          placeholder: `e.g. Tax invoice issued under ${country.name} ${country.defaultTaxName} rules.`,
          colSpan: 2,
        },
      ],
    };
  }

  if (country.engine === "CONSUMPTION_TAX") {
    return {
      title:
        country.code === "JP"
          ? "Qualified Invoice System & Tax-Free Sales (Optional)"
          : country.code === "TW"
            ? "Uniform Invoice (eGUI) Settings (Optional)"
            : "Cash Receipt & E-Tax Invoice (Optional)",
      hint: appendHint(
        `Optional invoice registry and tax-free export wording for ${country.name}.`,
      ),
      fields: [
        {
          key: "other.optionalEInvoiceId",
          label:
            country.code === "JP"
              ? "Qualified Invoice Issuer ID (T-number)"
              : country.code === "TW"
                ? "eGUI Carrier / Platform ID"
                : "Hometax E-Tax Invoice Provider ID",
          kind: "text",
          placeholder: country.code === "JP" ? "T1234567890123" : "Optional electronic invoice ID",
          mono: true,
        },
        {
          key: "invoiceTemplateConfig.legalWording",
          label: "Tax-Free / Consumption Tax Note (Optional)",
          kind: "text",
          placeholder: "Optional statutory note displayed on receipts and invoices.",
          colSpan: 2,
        },
      ],
    };
  }

  // NO_INDIRECT_TAX: hide optional compliance accordion completely
  return {
    title: null,
    hint: null,
    fields: [],
  };
}

function buildAccountingToolsForCountry(
  country: CountryConfig,
): CompliancePackDescriptor["accountingTools"] {
  if (country.code === "PH") return { ...COMPLIANCE_PACKS.PH.accountingTools };
  if (country.code === "SG") return { ...COMPLIANCE_PACKS.SG.accountingTools };
  if (country.engine === "US_SALES_TAX") return { ...COMPLIANCE_PACKS.US.accountingTools };
  if (country.engine === "VAT_STANDARD") {
    return {
      ...getEmptyAccountingTools(),
      showVatReverseCharge: true,
    };
  }
  return getEmptyAccountingTools();
}

export function resolveCountryCompliance(
  countryOrIso?: string | CountryConfig | null,
): ResolvedCountryCompliance {
  const country =
    typeof countryOrIso === "object" && countryOrIso !== null
      ? countryOrIso
      : getCountryConfig(countryOrIso);

  const drawer = buildComplianceDrawerForCountry(country);

  return {
    country,
    engine: country.engine,
    engineLabel: getTaxEngineLabel(country.engine),
    legacyPackCode: mapCountryToLegacyPackCode(country),
    engineCountryCode: country.packCountryCode,
    taxIdLabel: country.taxIdLabel,
    taxIdPlaceholder: country.taxIdPlaceholder,
    hasBranchCode: Boolean(country.hasBranchCode),
    branchCodeLabel: "Branch Code",
    branchCodePlaceholder: "000",
    taxLabelShort: country.defaultTaxName,
    defaultRoundingMode: country.engine === "US_SALES_TAX" ? "document" : "line",
    defaultPriceIncludesTax:
      country.engine !== "US_SALES_TAX" && country.engine !== "NO_INDIRECT_TAX",
    defaultPosPrefix: "POS1-",
    defaultInvoicePrefix: "INV-",
    taxRegimes: buildEngineRegimes(country),
    complianceDrawerTitle: drawer.title,
    complianceDrawerHint: drawer.hint,
    statutorySummary: formatCountryRuleSummary(country),
    optionalFields: drawer.fields,
    accountingTools: buildAccountingToolsForCountry(country),
  };
}

export function getActiveTaxIdValueForCountry(
  country: CountryConfig,
  profile?: Partial<BusinessTaxProfile> | null,
): string {
  if (!profile) return "";
  if (country.code === "PH") return profile.tin ?? "";
  if (country.engine === "US_SALES_TAX") return profile.us?.ein || profile.tin || "";
  if (country.code === "SG") {
    return profile.sg?.uen || profile.sg?.gstRegistrationNumber || profile.tin || "";
  }
  return profile.other?.vatGstNumber || profile.tin || "";
}

export function getActiveRegimeIdForCountry(
  resolved: ResolvedCountryCompliance,
  profile?: Partial<BusinessTaxProfile> | null,
): string {
  if (!profile) return resolved.taxRegimes[0]?.id ?? "";

  if (resolved.engine === "PH_BIR") {
    return getActiveRegimeId(COMPLIANCE_PACKS.PH, profile);
  }
  if (resolved.engine === "US_SALES_TAX") {
    return profile.taxStatus === "exempt" ? "us_exempt" : "us_sales_tax";
  }
  if (resolved.engine === "GST_ENGINE") {
    if (
      profile.taxStatus === "other" ||
      profile.taxStatus === "non_vat" ||
      profile.taxStatus === "exempt"
    ) {
      return "gst_exempt";
    }
    const rate = profile.other?.rateTable?.standard ?? resolved.country.defaultRate;
    if (resolved.country.code !== "SG" && rate === 0) return "gst_zero_rated";
    return "gst_standard";
  }
  if (resolved.engine === "CONSUMPTION_TAX") {
    if (profile.taxStatus === "exempt") return "ct_tax_free";
    const rate = profile.other?.rateTable?.standard ?? resolved.country.defaultRate;
    if (rate > 0 && rate < resolved.country.defaultRate) return "ct_reduced";
    return "ct_standard";
  }
  if (resolved.engine === "NO_INDIRECT_TAX") {
    return profile.taxStatus === "other" ? "no_tax_custom_levy" : "no_tax_default";
  }
  // VAT_STANDARD
  if (profile.other?.reverseCharge) return "vat_reverse_charge";
  if (profile.taxStatus === "exempt") return "vat_exempt";
  const rate = profile.other?.rateTable?.standard ?? resolved.country.defaultRate;
  if (rate === 0) return "vat_zero_rated";
  if (rate > 0 && rate < resolved.country.defaultRate) return "vat_reduced";
  return "vat_standard";
}
