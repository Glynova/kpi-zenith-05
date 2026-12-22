import {
  getAllCountryOptions,
  getAllCurrencyOptions,
  getCurrencySymbol,
  resolvePackCountryCode,
} from "@/lib/locale-catalog";
import type { CountryCode } from "@/lib/tax/types";

export type TaxEngineType =
  "PH_BIR" | "VAT_STANDARD" | "GST_ENGINE" | "US_SALES_TAX" | "CONSUMPTION_TAX" | "NO_INDIRECT_TAX";

export interface CountryConfig {
  code: string; // ISO 3166-1 alpha-2 (e.g., "PH", "US", "SG")
  name: string; // Display name (e.g., "Philippines")
  flag: string; // Emoji flag ("🇵🇭")
  currencyCode: string; // ISO 4217 ("PHP")
  currencySymbol: string; // ("₱")
  currencyName: string; // ("Philippine Peso")
  taxIdLabel: string; // Dynamic label ("TIN", "EIN", "GST Reg. No.", "VAT No.")
  taxIdPlaceholder: string; // Localized input placeholder
  hasBranchCode?: boolean; // True for PH ("000"), TH, TW
  engine: TaxEngineType; // Routes to one of the 6 tax engines
  defaultTaxName: string; // ("VAT", "GST", "Sales Tax", "Consumption Tax")
  defaultRate: number; // (12, 9, 8.25, 10, 0)
  packCountryCode: CountryCode; // Backwards-compatible core tax engine enum ("PH"|"SG"|"US"|"XX")
  aliases?: string[]; // Search aliases (e.g. "Dubai", "UK", "Holland")
  reducedRates?: number[]; // Statutory reduced-rate tiers (first entry drives reduced regime default)
  singleStandardRate?: boolean; // True when jurisdiction levies a single standard rate (e.g., Denmark 25%)
  taxRulesSummary?: string; // Concise statutory summary shown in Setup & Compliance
  eInvoicingNote?: string; // Optional e-invoicing / fiscalization mandate note
  invoiceThresholdNote?: string; // Tax invoice threshold note (e.g. AU > A$82.50, ZA > R5,000)
}

export interface GlobalCurrencyConfig {
  code: string; // ISO 4217 ("PHP")
  name: string; // ("Philippine Peso")
  symbol: string; // ("₱")
  label: string; // ("PHP — Philippine Peso (₱)")
  searchText: string; // Lowercased index including linked country names/aliases
}

/**
 * Top commercial markets pinned at the top of the Country picker before the A–Z list.
 */
export const PINNED_COUNTRY_CODES: readonly string[] = ["PH", "US", "SG", "GB", "AU", "AE", "CA"];

type CountryOverride = Partial<
  Pick<
    CountryConfig,
    | "name"
    | "taxIdLabel"
    | "taxIdPlaceholder"
    | "hasBranchCode"
    | "engine"
    | "defaultTaxName"
    | "defaultRate"
    | "aliases"
    | "reducedRates"
    | "singleStandardRate"
    | "taxRulesSummary"
    | "eInvoicingNote"
    | "invoiceThresholdNote"
  >
>;

const EU_VAT_RATES: Record<string, number> = {
  AT: 20,
  BE: 21,
  BG: 20,
  HR: 25,
  CY: 19,
  CZ: 21,
  DK: 25,
  EE: 22,
  FI: 25.5,
  FR: 20,
  DE: 19,
  GR: 24,
  HU: 27,
  IE: 23,
  IT: 22,
  LV: 21,
  LT: 21,
  LU: 17,
  MT: 18,
  NL: 21,
  PL: 23,
  PT: 23,
  RO: 19,
  SK: 23,
  SI: 22,
  ES: 21,
  SE: 25,
};

const EU_COUNTRY_SET = new Set(Object.keys(EU_VAT_RATES));

const NO_INDIRECT_TAX_CODES = new Set([
  "HK",
  "MO",
  "BN",
  "TL",
  "QA",
  "KW",
  "IQ",
  "GL",
  "BM",
  "KY",
  "VG",
  "TC",
  "GI",
  "GG",
  "AW",
  "CW",
  "SX",
  "BQ",
  "AQ",
  "BV",
  "HM",
  "TF",
  "GS",
  "UM",
  "IO",
  "PN",
  "CK",
  "NU",
  "TK",
  "WF",
  "PM",
  "MS",
  "AI",
  "FK",
  "SH",
  "KP",
  "LY",
  "SO",
  "ER",
  "KM",
  "PW",
  "MH",
  "FM",
  "KI",
  "NR",
  "TV",
  "SB",
]);

const COUNTRY_OVERRIDES: Record<string, CountryOverride> = {
  // Pinned & primary markets
  PH: {
    engine: "PH_BIR",
    taxIdLabel: "TIN",
    taxIdPlaceholder: "000-000-000",
    hasBranchCode: true,
    defaultTaxName: "VAT",
    defaultRate: 12,
    aliases: ["philippines", "manila", "cebu", "davao", "bir", "pinas", "phl"],
    taxRulesSummary:
      "VAT 12%, Non-VAT 3% percentage tax (2551Q), 8% income tax option (> ₱250k), and 20% Senior/PWD discount + VAT exemption.",
    eInvoicingNote: "Optional BIR PTU, MIN, CAS Permit, and Withholding Tax (EWT/CWT ATC codes).",
  },
  US: {
    engine: "US_SALES_TAX",
    taxIdLabel: "EIN / State Sales Tax Permit",
    taxIdPlaceholder: "12-3456789",
    defaultTaxName: "Sales Tax",
    defaultRate: 8.25,
    aliases: [
      "usa",
      "united states of america",
      "america",
      "new york",
      "california",
      "texas",
      "irs",
    ],
    taxRulesSummary:
      "Tax-exclusive destination sales tax (0%–7.25% state base + county/city rates, typically 6%–10.25%). Exemption certificates for resellers and nonprofits.",
  },
  PR: {
    engine: "US_SALES_TAX",
    taxIdLabel: "EIN / Merchant Reg. No.",
    taxIdPlaceholder: "12-3456789",
    defaultTaxName: "Sales Tax (IVU)",
    defaultRate: 11.5,
    aliases: ["puerto rico", "san juan"],
  },
  GU: {
    engine: "US_SALES_TAX",
    taxIdLabel: "EIN",
    taxIdPlaceholder: "12-3456789",
    defaultTaxName: "GRT / Sales Tax",
    defaultRate: 5,
    aliases: ["guam"],
  },
  VI: {
    engine: "US_SALES_TAX",
    taxIdLabel: "EIN",
    taxIdPlaceholder: "12-3456789",
    defaultTaxName: "Gross Receipts Tax",
    defaultRate: 5,
    aliases: ["usvi", "us virgin islands"],
  },
  SG: {
    engine: "GST_ENGINE",
    taxIdLabel: "UEN / GST Reg. No.",
    taxIdPlaceholder: "201912345A / M90123456X",
    defaultTaxName: "GST",
    defaultRate: 9,
    aliases: ["singapore", "iras", "invoicenow", "peppol", "sgp"],
    taxRulesSummary: "GST F5 quarterly filing; zero-rated exports and international services.",
    eInvoicingNote: "Optional IRAS InvoiceNow (Peppol) Access Point integration.",
  },
  GB: {
    name: "United Kingdom",
    engine: "VAT_STANDARD",
    taxIdLabel: "VAT Reg. No.",
    taxIdPlaceholder: "GB123456789",
    defaultTaxName: "VAT",
    defaultRate: 20,
    reducedRates: [5],
    aliases: ["uk", "britain", "great britain", "england", "scotland", "wales", "london", "hmrc"],
    taxRulesSummary: "20% standard, 5% reduced, 0% zero-rated (food, children's clothes).",
    eInvoicingNote: "Making Tax Digital (MTD) digital record-keeping.",
  },
  AU: {
    engine: "GST_ENGINE",
    taxIdLabel: "ABN",
    taxIdPlaceholder: "12 345 678 901",
    defaultTaxName: "GST",
    defaultRate: 10,
    aliases: ["australia", "sydney", "melbourne", "brisbane", "perth", "ato", "aus"],
    taxRulesSummary: "BAS filing; GST-free basic food, health, and exports.",
    invoiceThresholdNote: 'Full "Tax Invoice" required for sales over A$82.50.',
  },
  AE: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TRN",
    taxIdPlaceholder: "100000000000003",
    defaultTaxName: "VAT",
    defaultRate: 5,
    aliases: ["uae", "dubai", "abu dhabi", "sharjah", "emirates", "fta"],
    taxRulesSummary: "5% standard VAT; 0% exports, healthcare, and education; Free Zone rules.",
    invoiceThresholdNote: '"Tax Invoice" showing TRN is required.',
  },
  CA: {
    engine: "GST_ENGINE",
    taxIdLabel: "BN / GST-HST No.",
    taxIdPlaceholder: "123456789 RT0001",
    defaultTaxName: "GST / HST",
    defaultRate: 5,
    aliases: ["canada", "toronto", "vancouver", "montreal", "cra", "hst", "pst", "can"],
    taxRulesSummary:
      "Federal GST (5%) plus Provincial PST/QST or combined HST (13%–15% depending on province).",
  },

  // GST Engine markets
  NZ: {
    engine: "GST_ENGINE",
    taxIdLabel: "IRD / GST No.",
    taxIdPlaceholder: "123-456-789",
    defaultTaxName: "GST",
    defaultRate: 15,
    aliases: ["new zealand", "auckland", "wellington", "ird"],
    taxRulesSummary: "Taxable Supply Information rules; zero-rated exports and financial services.",
  },
  MY: {
    engine: "GST_ENGINE",
    taxIdLabel: "TIN / SST No.",
    taxIdPlaceholder: "W10-1808-32000000",
    defaultTaxName: "SST / GST",
    defaultRate: 8,
    reducedRates: [6],
    aliases: ["malaysia", "kuala lumpur", "kl", "penang", "lhdn"],
    taxRulesSummary:
      "Sales Tax (5% or 10% on goods) & Service Tax (8% most services, 6% F&B/telecom).",
    eInvoicingNote: "LHDN MyInvois e-invoicing readiness.",
  },
  IN: {
    engine: "GST_ENGINE",
    taxIdLabel: "GSTIN",
    taxIdPlaceholder: "22AAAAA0000A1Z5",
    defaultTaxName: "GST",
    defaultRate: 18,
    reducedRates: [5, 12],
    aliases: ["india", "mumbai", "delhi", "bangalore", "bengaluru", "bharat", "ind"],
    taxRulesSummary:
      "Dual GST (CGST+SGST intra-state, IGST inter-state); 5/12/18/28% slabs; HSN/SAC item codes.",
    eInvoicingNote: "e-Way Bill and IRN e-invoicing support.",
  },
  PG: {
    engine: "GST_ENGINE",
    taxIdLabel: "TIN / GST No.",
    defaultTaxName: "GST",
    defaultRate: 10,
  },
  FJ: {
    engine: "GST_ENGINE",
    taxIdLabel: "TIN / VAT No.",
    defaultTaxName: "VAT / GST",
    defaultRate: 15,
  },
  MV: {
    engine: "GST_ENGINE",
    taxIdLabel: "TIN / GST No.",
    defaultTaxName: "GST",
    defaultRate: 8,
  },
  WS: {
    engine: "GST_ENGINE",
    taxIdLabel: "TIN",
    defaultTaxName: "VAGST",
    defaultRate: 15,
  },
  TO: {
    engine: "GST_ENGINE",
    taxIdLabel: "TIN",
    defaultTaxName: "CT / GST",
    defaultRate: 15,
  },
  VU: {
    engine: "GST_ENGINE",
    taxIdLabel: "VAT / TIN",
    defaultTaxName: "VAT",
    defaultRate: 15,
  },
  JE: {
    engine: "GST_ENGINE",
    taxIdLabel: "GST Reg. No.",
    defaultTaxName: "GST",
    defaultRate: 5,
  },

  // Consumption Tax Engine markets
  JP: {
    engine: "CONSUMPTION_TAX",
    taxIdLabel: "Invoice Reg. No.",
    taxIdPlaceholder: "T1234567890123",
    defaultTaxName: "Consumption Tax",
    defaultRate: 10,
    reducedRates: [8],
    aliases: ["japan", "tokyo", "osaka", "kyoto", "jct", "jpn"],
    taxRulesSummary:
      "10% standard Consumption Tax; 8% reduced rate for food & non-alcoholic beverages.",
    eInvoicingNote: "Qualified Invoice System (T-Number) required for B2B input tax deduction.",
  },
  KR: {
    engine: "CONSUMPTION_TAX",
    taxIdLabel: "BRN",
    taxIdPlaceholder: "123-45-67890",
    defaultTaxName: "VAT / Consumption Tax",
    defaultRate: 10,
    aliases: ["south korea", "korea", "seoul", "busan", "rok", "kor"],
    taxRulesSummary: "10% VAT / Consumption Tax (사업자등록번호 Business Registration No.).",
    eInvoicingNote: "Mandatory Hometax e-Tax Invoice / Cash Receipt reporting.",
  },
  TW: {
    engine: "CONSUMPTION_TAX",
    taxIdLabel: "UBN",
    taxIdPlaceholder: "12345678",
    hasBranchCode: true,
    defaultTaxName: "Business Tax (VAT)",
    defaultRate: 5,
    aliases: ["taiwan", "taipei", "kaohsiung", "roc", "twn"],
    taxRulesSummary: "5% Business Tax (統一編號 Unified Business No.).",
    eInvoicingNote: "e-GUI (Uniform Invoice) lottery receipt numbering.",
  },

  // No Indirect Tax markets
  HK: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "BRN (Business Reg. No.)",
    taxIdPlaceholder: "12345678-000-01-26-1",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["hong kong", "hk sar", "hkg"],
  },
  MO: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "Tax ID",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["macau", "macao"],
  },
  BN: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "ROC / Tax ID",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["brunei"],
  },
  QA: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "Tax ID",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["qatar", "doha"],
  },
  KW: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "Tax ID",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["kuwait"],
  },

  TL: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "TIN",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["timor-leste", "east timor", "dili"],
  },
  IQ: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "Tax ID",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["iraq", "baghdad"],
  },
  GL: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "CVR / Tax ID",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["greenland", "nuuk"],
  },
  KY: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "Business Reg. No.",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["cayman islands", "cayman"],
  },
  BM: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "Tax ID",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["bermuda"],
  },
  VG: {
    engine: "NO_INDIRECT_TAX",
    taxIdLabel: "Company No.",
    defaultTaxName: "No Sales Tax",
    defaultRate: 0,
    aliases: ["bvi", "british virgin islands"],
  },

  // Key VAT Standard markets
  SA: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VAT Reg. No.",
    taxIdPlaceholder: "300000000000003",
    defaultTaxName: "VAT",
    defaultRate: 15,
    aliases: ["saudi", "saudi arabia", "riyadh", "jeddah", "ksa", "zatca"],
    taxRulesSummary: "15% standard VAT across taxable goods and services.",
    eInvoicingNote: "Mandatory ZATCA Fatoora Phase 2 QR code & XML e-invoicing.",
  },
  BH: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VAT Account No.",
    taxIdPlaceholder: "200000000000002",
    defaultTaxName: "VAT",
    defaultRate: 10,
    aliases: ["bahrain", "manama"],
    taxRulesSummary: "10% standard VAT; 0% basic food and healthcare.",
  },
  OM: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VATIN",
    taxIdPlaceholder: "OM1100000000",
    defaultTaxName: "VAT",
    defaultRate: 5,
    aliases: ["oman", "muscat"],
    taxRulesSummary: "5% standard VAT; 0% essential goods and exports.",
  },
  TH: {
    engine: "VAT_STANDARD",
    taxIdLabel: "Tax ID",
    taxIdPlaceholder: "0105550000000",
    hasBranchCode: true,
    defaultTaxName: "VAT",
    defaultRate: 7,
    aliases: ["thailand", "bangkok", "chiang mai", "phuket", "tha"],
    taxRulesSummary:
      "7% effective VAT (statutory 10%); Full vs. Abbreviated Tax Invoice for retail POS.",
  },
  VN: {
    engine: "VAT_STANDARD",
    taxIdLabel: "MST (Tax Code)",
    taxIdPlaceholder: "0101234567",
    defaultTaxName: "VAT",
    defaultRate: 8,
    aliases: ["vietnam", "viet nam", "hanoi", "ho chi minh", "saigon", "vnm"],
    taxRulesSummary: "8% default (transitional 8%–10% VAT rate depending on item class).",
    eInvoicingNote: "Mandatory GDT e-invoice (Hóa đơn điện tử) integration.",
  },
  ID: {
    engine: "VAT_STANDARD",
    taxIdLabel: "NPWP",
    taxIdPlaceholder: "01.234.567.8-901.000",
    defaultTaxName: "PPN (VAT)",
    defaultRate: 11,
    aliases: ["indonesia", "jakarta", "bali", "surabaya", "idn"],
    taxRulesSummary: "11% default PPN (transitional 11%–12% rate range).",
    eInvoicingNote: "e-Faktur tax invoice numbering.",
  },
  MN: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN / VAT No.",
    defaultTaxName: "VAT",
    defaultRate: 10,
    aliases: ["mongolia", "ulaanbaatar"],
  },
  KH: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VAT TIN",
    defaultTaxName: "VAT",
    defaultRate: 10,
    aliases: ["cambodia", "phnom penh"],
  },
  LA: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN",
    defaultTaxName: "VAT",
    defaultRate: 10,
    aliases: ["laos", "vientiane"],
  },
  MM: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN",
    defaultTaxName: "Commercial Tax",
    defaultRate: 5,
    aliases: ["myanmar", "burma", "yangon"],
  },
  CN: {
    engine: "VAT_STANDARD",
    taxIdLabel: "USCC / Tax ID",
    taxIdPlaceholder: "91110000000000000X",
    defaultTaxName: "VAT",
    defaultRate: 13,
    aliases: ["china", "prc", "beijing", "shanghai", "shenzhen", "guangzhou", "chn"],
  },
  LK: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN / VAT No.",
    defaultTaxName: "VAT",
    defaultRate: 18,
    aliases: ["sri lanka", "colombo"],
  },
  BD: {
    engine: "VAT_STANDARD",
    taxIdLabel: "BIN / VAT Reg. No.",
    defaultTaxName: "VAT",
    defaultRate: 15,
    aliases: ["bangladesh", "dhaka"],
  },
  PK: {
    engine: "VAT_STANDARD",
    taxIdLabel: "NTN / STRN",
    defaultTaxName: "Sales Tax (GST)",
    defaultRate: 18,
    aliases: ["pakistan", "karachi", "lahore", "islamabad"],
  },
  NP: {
    engine: "VAT_STANDARD",
    taxIdLabel: "PAN / VAT No.",
    defaultTaxName: "VAT",
    defaultRate: 13,
    aliases: ["nepal", "kathmandu"],
  },
  CH: {
    engine: "VAT_STANDARD",
    taxIdLabel: "UID / MWST",
    taxIdPlaceholder: "CHE-123.456.789 MWST",
    defaultTaxName: "VAT",
    defaultRate: 8.1,
    reducedRates: [3.8, 2.6],
    aliases: ["switzerland", "swiss", "zurich", "geneva"],
    taxRulesSummary: "8.1% standard; 3.8% lodging and 2.6% essentials.",
  },
  LI: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VAT Reg. No.",
    defaultTaxName: "VAT",
    defaultRate: 8.1,
  },
  NO: {
    engine: "VAT_STANDARD",
    taxIdLabel: "Org.nr (MVA)",
    taxIdPlaceholder: "NO123456789MVA",
    defaultTaxName: "VAT (MVA)",
    defaultRate: 25,
    reducedRates: [15, 12],
    aliases: ["norway", "oslo"],
    taxRulesSummary: "25% standard; 15% food and 12% transport/lodging.",
    eInvoicingNote: "SAF-T financial data reporting.",
  },
  IS: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VAT No.",
    defaultTaxName: "VAT (VSK)",
    defaultRate: 24,
  },
  MC: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VAT Reg. No.",
    defaultTaxName: "VAT (TVA)",
    defaultRate: 20,
  },
  FO: {
    engine: "VAT_STANDARD",
    taxIdLabel: "V-tal / VAT No.",
    defaultTaxName: "VAT",
    defaultRate: 25,
  },
  AT: {
    taxIdLabel: "UID-Nummer",
    reducedRates: [13, 10],
    taxRulesSummary: "20% standard; 13% and 10% reduced tiers.",
    eInvoicingNote: "RKSV cash register security compliance.",
  },
  BE: {
    taxIdLabel: "BTW / TVA No.",
    reducedRates: [12, 6],
    taxRulesSummary: "21% standard; 12% and 6% reduced tiers.",
    eInvoicingNote: "Peppol B2B e-invoicing readiness.",
  },
  DK: {
    taxIdLabel: "CVR-nr.",
    singleStandardRate: true,
    taxRulesSummary: "Single 25% standard VAT rate (no reduced tier).",
  },
  FI: {
    taxIdLabel: "ALV-numero",
    reducedRates: [14, 10],
    taxRulesSummary: "25.5% standard; 14% and 10% reduced tiers.",
  },
  PL: {
    taxIdLabel: "NIP",
    reducedRates: [8, 5],
    taxRulesSummary: "23% standard; 8% and 5% reduced tiers.",
    eInvoicingNote: "KSeF structured e-invoicing readiness.",
  },
  PT: {
    taxIdLabel: "NIF",
    reducedRates: [13, 6],
    taxRulesSummary: "23% standard; 13% and 6% reduced tiers.",
    eInvoicingNote: "SAF-T and ATCUD QR codes on receipts.",
  },
  SE: {
    taxIdLabel: "Momsreg.nr",
    reducedRates: [12, 6],
    taxRulesSummary: "25% standard; 12% food/hotels and 6% books/media.",
  },
  NL: {
    taxIdLabel: "BTW-nummer",
    reducedRates: [9],
    aliases: ["netherlands", "holland", "amsterdam", "rotterdam", "btw"],
    taxRulesSummary: "21% standard; 9% reduced rate.",
  },
  DE: {
    taxIdLabel: "USt-IdNr.",
    reducedRates: [7],
    aliases: ["germany", "deutschland", "berlin", "munich", "frankfurt", "mwst", "ust"],
    taxRulesSummary: "19% standard; 7% reduced (food, books, transit).",
  },
  FR: {
    taxIdLabel: "Numéro TVA",
    reducedRates: [10, 5.5, 2.1],
    aliases: ["france", "paris", "lyon", "tva"],
    taxRulesSummary: "20% standard; 10%, 5.5%, and 2.1% reduced tiers.",
  },
  ES: {
    taxIdLabel: "NIF / IVA",
    reducedRates: [10, 4],
    aliases: ["spain", "espana", "madrid", "barcelona", "iva"],
    taxRulesSummary: "21% standard; 10% and 4% reduced tiers.",
    eInvoicingNote: "SII / Verifactu e-reporting readiness.",
  },
  IT: {
    taxIdLabel: "Partita IVA",
    reducedRates: [10, 5, 4],
    aliases: ["italy", "italia", "rome", "milan", "iva"],
    taxRulesSummary: "22% standard; 10%, 5%, and 4% reduced tiers.",
    eInvoicingNote: "Mandatory SDI FatturaPA e-invoicing.",
  },
  IE: {
    taxIdLabel: "VAT Reg. No.",
    reducedRates: [13.5, 9, 4.8],
    aliases: ["ireland", "dublin", "eire"],
    taxRulesSummary: "23% standard; 13.5%, 9%, and 4.8% reduced tiers.",
  },
  TR: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VKN / Tax ID",
    defaultTaxName: "KDV (VAT)",
    defaultRate: 20,
    aliases: ["turkey", "turkiye", "istanbul", "ankara"],
  },
  IL: {
    engine: "VAT_STANDARD",
    taxIdLabel: "Tax / VAT ID",
    defaultTaxName: "VAT",
    defaultRate: 18,
    aliases: ["israel", "tel aviv", "jerusalem"],
  },
  UA: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN / VAT ID",
    defaultTaxName: "VAT",
    defaultRate: 20,
    aliases: ["ukraine", "kyiv"],
  },
  EG: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TRN / Tax ID",
    defaultTaxName: "VAT",
    defaultRate: 14,
    aliases: ["egypt", "cairo"],
  },
  ZA: {
    engine: "VAT_STANDARD",
    taxIdLabel: "VAT Reg. No.",
    taxIdPlaceholder: "4123456789",
    defaultTaxName: "VAT",
    defaultRate: 15,
    aliases: ["south africa", "johannesburg", "cape town", "sars"],
    taxRulesSummary: "15% standard VAT; 0% basic foodstuffs.",
    invoiceThresholdNote: 'Full "Tax Invoice" required for sales over R5,000.',
  },
  NG: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN",
    defaultTaxName: "VAT",
    defaultRate: 7.5,
    aliases: ["nigeria", "lagos", "abuja"],
    taxRulesSummary: "FIRS VAT filing; exempt basic food and medical items.",
  },
  KE: {
    engine: "VAT_STANDARD",
    taxIdLabel: "KRA PIN",
    defaultTaxName: "VAT",
    defaultRate: 16,
    aliases: ["kenya", "nairobi"],
    taxRulesSummary: "16% standard VAT.",
    eInvoicingNote: "Mandatory KRA eTIMS fiscal invoice QR code.",
  },
  GH: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN",
    defaultTaxName: "VAT",
    defaultRate: 15,
    aliases: ["ghana", "accra"],
    taxRulesSummary: "15% standard VAT plus applicable statutory levies.",
  },
  MA: {
    engine: "VAT_STANDARD",
    taxIdLabel: "ICE / Tax ID",
    defaultTaxName: "TVA (VAT)",
    defaultRate: 20,
    aliases: ["morocco", "casablanca"],
  },
  TN: {
    engine: "VAT_STANDARD",
    taxIdLabel: "Matricule Fiscal",
    defaultTaxName: "TVA (VAT)",
    defaultRate: 19,
  },
  DZ: {
    engine: "VAT_STANDARD",
    taxIdLabel: "NIF",
    defaultTaxName: "TVA (VAT)",
    defaultRate: 19,
  },
  MX: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RFC",
    taxIdPlaceholder: "ABC123456T1B",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 16,
    reducedRates: [8],
    aliases: ["mexico", "mexico city", "cdmx", "sat"],
    taxRulesSummary: "16% standard IVA; 8% border zone; 0% food and medicine.",
    eInvoicingNote: "Mandatory SAT CFDI XML e-invoice.",
  },
  BR: {
    engine: "VAT_STANDARD",
    taxIdLabel: "CNPJ / CPF",
    taxIdPlaceholder: "00.000.000/0001-00",
    defaultTaxName: "ICMS / VAT",
    defaultRate: 17,
    aliases: ["brazil", "brasil", "sao paulo", "rio"],
    taxRulesSummary: "17%–20% ICMS/ISS; transitioning to dual CBS + IBS VAT.",
    eInvoicingNote: "Mandatory NF-e / NFC-e fiscal receipts.",
  },
  AR: {
    engine: "VAT_STANDARD",
    taxIdLabel: "CUIT",
    taxIdPlaceholder: "30-12345678-9",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 21,
    aliases: ["argentina", "buenos aires"],
  },
  CL: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RUT",
    taxIdPlaceholder: "76.123.456-7",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 19,
    aliases: ["chile", "santiago"],
    eInvoicingNote: "Mandatory SII DTE / Boleta Electrónica POS receipts.",
  },
  CO: {
    engine: "VAT_STANDARD",
    taxIdLabel: "NIT",
    taxIdPlaceholder: "900123456-1",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 19,
    reducedRates: [5],
    aliases: ["colombia", "bogota", "medellin"],
    taxRulesSummary: "19% standard IVA; 5% reduced tier.",
    eInvoicingNote: "Mandatory DIAN electronic invoicing.",
  },
  PE: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RUC",
    taxIdPlaceholder: "20123456789",
    defaultTaxName: "IGV (VAT)",
    defaultRate: 18,
    aliases: ["peru", "lima"],
  },
  EC: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RUC",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 15,
  },
  UY: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RUT",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 22,
  },
  PY: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RUC",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 10,
  },
  BO: {
    engine: "VAT_STANDARD",
    taxIdLabel: "NIT",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 13,
  },
  VE: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RIF",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 16,
  },
  CR: {
    engine: "VAT_STANDARD",
    taxIdLabel: "Cédula Jurídica",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 13,
  },
  PA: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RUC",
    defaultTaxName: "ITBMS (VAT)",
    defaultRate: 7,
  },
  DO: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RNC",
    defaultTaxName: "ITBIS (VAT)",
    defaultRate: 18,
  },
  GT: {
    engine: "VAT_STANDARD",
    taxIdLabel: "NIT",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 12,
  },
  HN: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RTN",
    defaultTaxName: "ISV (VAT)",
    defaultRate: 15,
  },
  NI: {
    engine: "VAT_STANDARD",
    taxIdLabel: "RUC",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 15,
  },
  SV: {
    engine: "VAT_STANDARD",
    taxIdLabel: "NIT / NRC",
    defaultTaxName: "IVA (VAT)",
    defaultRate: 13,
  },
  JO: {
    engine: "VAT_STANDARD",
    taxIdLabel: "Tax ID",
    defaultTaxName: "Sales Tax (GST)",
    defaultRate: 16,
  },
  LB: {
    engine: "VAT_STANDARD",
    taxIdLabel: "MOF / VAT ID",
    defaultTaxName: "VAT",
    defaultRate: 11,
  },
  RU: {
    engine: "VAT_STANDARD",
    taxIdLabel: "INN",
    defaultTaxName: "VAT",
    defaultRate: 20,
  },
  KZ: {
    engine: "VAT_STANDARD",
    taxIdLabel: "BIN / Tax ID",
    defaultTaxName: "VAT",
    defaultRate: 12,
  },
  UZ: {
    engine: "VAT_STANDARD",
    taxIdLabel: "STIR / Tax ID",
    defaultTaxName: "VAT",
    defaultRate: 12,
  },
  ET: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN",
    defaultTaxName: "VAT",
    defaultRate: 15,
  },
  TZ: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN / VRN",
    defaultTaxName: "VAT",
    defaultRate: 18,
  },
  UG: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN",
    defaultTaxName: "VAT",
    defaultRate: 18,
  },
  RW: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN",
    defaultTaxName: "VAT",
    defaultRate: 18,
  },
  ZM: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TPIN",
    defaultTaxName: "VAT",
    defaultRate: 16,
  },
  ZW: {
    engine: "VAT_STANDARD",
    taxIdLabel: "BP / TIN",
    defaultTaxName: "VAT",
    defaultRate: 15,
  },
  BW: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN / VAT No.",
    defaultTaxName: "VAT",
    defaultRate: 14,
  },
  NA: {
    engine: "VAT_STANDARD",
    taxIdLabel: "TIN / VAT No.",
    defaultTaxName: "VAT",
    defaultRate: 15,
  },
  MU: {
    engine: "VAT_STANDARD",
    taxIdLabel: "BRN / VAT No.",
    defaultTaxName: "VAT",
    defaultRate: 15,
  },
};

export function isoCodeToFlagEmoji(isoCode: string): string {
  const clean = isoCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return "🌐";
  const first = 0x1f1e6 + (clean.charCodeAt(0) - 65);
  const second = 0x1f1e6 + (clean.charCodeAt(1) - 65);
  return String.fromCodePoint(first, second);
}

let cachedCountries: CountryConfig[] | null = null;
let cachedCountryMap: Map<string, CountryConfig> | null = null;
let cachedCurrencies: GlobalCurrencyConfig[] | null = null;

function buildCountryConfig(
  code: string,
  catalogName: string,
  currencyCode: string,
  currencyNameMap: Map<string, string>,
): CountryConfig {
  const upper = code.toUpperCase();
  const override = COUNTRY_OVERRIDES[upper];
  const isEu = EU_COUNTRY_SET.has(upper);
  const isNoIndirect = NO_INDIRECT_TAX_CODES.has(upper);

  const engine: TaxEngineType =
    override?.engine ?? (isNoIndirect ? "NO_INDIRECT_TAX" : "VAT_STANDARD");

  const defaultTaxName =
    override?.defaultTaxName ??
    (engine === "NO_INDIRECT_TAX"
      ? "No Sales Tax"
      : engine === "GST_ENGINE"
        ? "GST"
        : engine === "US_SALES_TAX"
          ? "Sales Tax"
          : engine === "CONSUMPTION_TAX"
            ? "Consumption Tax"
            : "VAT");

  const defaultRate =
    override?.defaultRate ?? (isEu ? EU_VAT_RATES[upper] : engine === "NO_INDIRECT_TAX" ? 0 : 15);

  const taxIdLabel = override?.taxIdLabel ?? (isEu ? "VAT Reg. No." : "Tax ID");

  const taxIdPlaceholder =
    override?.taxIdPlaceholder ??
    (isEu
      ? `${upper}123456789`
      : engine === "NO_INDIRECT_TAX"
        ? "Optional business registration ID"
        : "Optional tax registration number");

  const currencySymbol = getCurrencySymbol(currencyCode);
  const currencyName = currencyNameMap.get(currencyCode) ?? currencyCode;

  const defaultSummary =
    override?.taxRulesSummary ??
    (isEu
      ? `EU VAT Directive: ${defaultRate}% standard rate, B2B Intra-Community reverse charge (VIES), and OSS rules.`
      : engine === "NO_INDIRECT_TAX"
        ? "No general VAT, GST, or retail sales tax by default (0%). Optional custom levy supported."
        : undefined);

  return {
    code: upper,
    name: override?.name ?? catalogName,
    flag: isoCodeToFlagEmoji(upper),
    currencyCode,
    currencySymbol,
    currencyName,
    taxIdLabel,
    taxIdPlaceholder,
    hasBranchCode: Boolean(override?.hasBranchCode),
    engine,
    defaultTaxName,
    defaultRate,
    packCountryCode: resolvePackCountryCode(upper),
    aliases: override?.aliases,
    reducedRates: override?.reducedRates,
    singleStandardRate: override?.singleStandardRate,
    taxRulesSummary: defaultSummary,
    eInvoicingNote: override?.eInvoicingNote,
    invoiceThresholdNote: override?.invoiceThresholdNote,
  };
}

export function getAllCountries(): CountryConfig[] {
  if (cachedCountries) return cachedCountries;

  const currencyOptions = getAllCurrencyOptions();
  const currencyNameMap = new Map(currencyOptions.map((c) => [c.code, c.name]));

  const list = getAllCountryOptions().map((entry) =>
    buildCountryConfig(entry.code, entry.name, entry.defaultCurrency, currencyNameMap),
  );
  list.sort((a, b) => a.name.localeCompare(b.name));

  cachedCountries = list;
  cachedCountryMap = new Map(list.map((c) => [c.code, c]));
  return cachedCountries;
}

function getCountryMap(): Map<string, CountryConfig> {
  if (!cachedCountryMap) {
    getAllCountries();
  }
  return cachedCountryMap!;
}

export function findCountryConfig(isoCode?: string | null): CountryConfig | null {
  const clean = (isoCode ?? "").trim().toUpperCase();
  if (!clean) return null;
  if (clean === "UK") return getCountryMap().get("GB") ?? null;
  if (clean === "EU" || clean === "EU_UK") return getCountryMap().get("GB") ?? null;
  return getCountryMap().get(clean) ?? null;
}

export function getCountryConfig(isoCode?: string | null): CountryConfig {
  return findCountryConfig(isoCode) ?? getCountryMap().get("PH") ?? getAllCountries()[0];
}

/**
 * Returns all countries with the 7 pinned top markets first, followed by all remaining countries A–Z.
 */
export function getOrderedCountries(): CountryConfig[] {
  const map = getCountryMap();
  const pinnedSet = new Set(PINNED_COUNTRY_CODES);
  const pinned = PINNED_COUNTRY_CODES.map((code) => map.get(code)).filter((c): c is CountryConfig =>
    Boolean(c),
  );
  const rest = getAllCountries().filter((c) => !pinnedSet.has(c.code));
  return [...pinned, ...rest];
}

export function matchesCountryQuery(country: CountryConfig, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if (country.name.toLowerCase().includes(q)) return true;
  if (country.code.toLowerCase().includes(q)) return true;
  if (country.currencyCode.toLowerCase().includes(q)) return true;
  if (country.currencyName.toLowerCase().includes(q)) return true;
  if (country.currencySymbol.toLowerCase().includes(q)) return true;
  if (country.taxIdLabel.toLowerCase().includes(q)) return true;
  if (country.defaultTaxName.toLowerCase().includes(q)) return true;
  if (country.aliases?.some((alias) => alias.toLowerCase().includes(q))) return true;
  return false;
}

export function searchCountries(rawQuery: string): CountryConfig[] {
  const ordered = getOrderedCountries();
  const q = rawQuery.trim();
  if (!q) return ordered;
  return ordered.filter((c) => matchesCountryQuery(c, q));
}

export function getCountriesByEngine(engine: TaxEngineType): CountryConfig[] {
  return getAllCountries().filter((c) => c.engine === engine);
}

export function getAllCurrencies(): GlobalCurrencyConfig[] {
  if (cachedCurrencies) return cachedCurrencies;

  const countries = getAllCountries();
  const countriesByCurrency = new Map<string, string[]>();
  for (const country of countries) {
    const arr = countriesByCurrency.get(country.currencyCode) ?? [];
    arr.push(country.name, country.code, ...(country.aliases ?? []));
    countriesByCurrency.set(country.currencyCode, arr);
  }

  cachedCurrencies = getAllCurrencyOptions().map((cur) => {
    const linked = countriesByCurrency.get(cur.code) ?? [];
    const displayLabel =
      cur.symbol === cur.code
        ? `${cur.code} — ${cur.name}`
        : `${cur.code} (${cur.symbol}) — ${cur.name}`;
    return {
      code: cur.code,
      name: cur.name,
      symbol: cur.symbol,
      label: displayLabel,
      searchText: [cur.code, cur.name, cur.symbol, ...linked].join(" ").toLowerCase(),
    };
  });
  return cachedCurrencies;
}

export function searchCurrencies(rawQuery: string): GlobalCurrencyConfig[] {
  const all = getAllCurrencies();
  const q = rawQuery.trim().toLowerCase();
  if (!q) return all;
  return all.filter((c) => c.searchText.includes(q));
}

export function isEuCountry(isoCode?: string | null): boolean {
  const clean = (isoCode ?? "").trim().toUpperCase();
  return EU_COUNTRY_SET.has(clean);
}

/**
 * Resolves the exact ISO 3166-1 alpha-2 country code from saved tax profile metadata.
 * Preserves full backwards compatibility with legacy PH/US/SG/EU_UK/GLOBAL/XX records.
 */
export function inferCountryIsoFromProfile(
  profile?: {
    countryCode?: string | null;
    other?: { jurisdictionName?: string | null; reverseCharge?: boolean } | null;
    invoiceTemplateConfig?: Record<string, unknown> | null;
  } | null,
): string {
  const savedIso = profile?.invoiceTemplateConfig?.countryIsoCode;
  if (typeof savedIso === "string") {
    const found = findCountryConfig(savedIso);
    if (found) return found.code;
  }

  const savedPack = profile?.invoiceTemplateConfig?.compliancePackCode;
  if (typeof savedPack === "string") {
    const clean = savedPack.trim().toUpperCase();
    if (clean === "PH" || clean === "US" || clean === "SG") return clean;
    if (clean === "EU_UK" || clean === "UK" || clean === "EU") {
      // Check if jurisdictionName identifies a specific EU country
      const jn = (profile?.other?.jurisdictionName ?? "").trim().toLowerCase();
      if (jn) {
        const match = getAllCountries().find(
          (c) => c.name.toLowerCase() === jn || c.code.toLowerCase() === jn,
        );
        if (match) return match.code;
      }
      return "GB";
    }
    const direct = findCountryConfig(clean);
    if (direct) return direct.code;
  }

  const jurisdictionName = (profile?.other?.jurisdictionName ?? "").trim().toLowerCase();
  if (jurisdictionName) {
    const exact = getAllCountries().find(
      (c) =>
        c.name.toLowerCase() === jurisdictionName ||
        c.code.toLowerCase() === jurisdictionName ||
        c.aliases?.some((a) => a.toLowerCase() === jurisdictionName),
    );
    if (exact) return exact.code;
    const partial = getAllCountries().find(
      (c) =>
        jurisdictionName.includes(c.name.toLowerCase()) ||
        (c.aliases?.some((a) => a.length >= 4 && jurisdictionName.includes(a.toLowerCase())) ??
          false),
    );
    if (partial) return partial.code;
  }

  const rawCode = (profile?.countryCode ?? "").trim().toUpperCase();
  if (rawCode === "PH" || rawCode === "US" || rawCode === "SG") return rawCode;
  if (rawCode === "XX") {
    if (profile?.other?.reverseCharge) return "GB";
    return "PH";
  }

  const directMatch = findCountryConfig(rawCode);
  if (directMatch) return directMatch.code;

  return "PH";
}
