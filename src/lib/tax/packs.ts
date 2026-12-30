import type {
  BusinessTaxCode,
  BusinessTaxProfile,
  CountryCode,
  CountryPackConfig,
  GenericRateTable,
  OtherProfileSettings,
  SalesJournalColumnDef,
  SgProfileSettings,
  TaxPackFieldDef,
  TaxPackVariantConfig,
  TaxRegime,
  TaxRule,
  TaxStatus,
  UsProfileSettings,
  WithholdingCategory,
} from "./types";

export const TAX_ADVICE_DISCLAIMER =
  "Tax rules are provided as a convenience. Confirm your obligations with your tax professional or the BIR.";

export function createDefaultSgSettings(): SgProfileSettings {
  return {
    uen: "",
    gstRegistrationNumber: "",
    invoiceNow: {
      providerName: "",
      peppolId: "",
      startDate: "",
      status: "not_registered",
    },
  };
}

export function createDefaultUsSettings(): UsProfileSettings {
  return {
    ein: "",
    homeState: "",
    permits: [],
    calculateTaxByShipTo: true,
    track1099Vendors: false,
  };
}

export function createDefaultOtherSettings(
  defaults: GenericRateTable = { standard: 10, reduced: 5, zero: 0, exempt: 0 },
): OtherProfileSettings {
  return {
    vatGstNumber: "",
    jurisdictionName: "",
    rateTable: { ...defaults },
    reverseCharge: false,
    optionalEInvoiceId: "",
  };
}

const SHARED_CORE_FIELDS: TaxPackFieldDef[] = [
  {
    key: "countryCode",
    section: "shared",
    kind: "country_pack",
    label: "Country pack",
    helpText:
      "Sets the tax rules, required registration numbers, tax codes, and invoice wording for your country.",
    required: true,
  },
  {
    key: "taxStatus",
    section: "shared",
    kind: "tax_status",
    label: "Tax status",
    helpText:
      "Your registration status with your tax authority. Decides whether sales tax, VAT, or GST applies by default.",
    required: true,
  },
  {
    key: "legalEntityName",
    section: "shared",
    kind: "text",
    label: "Legal entity name",
    placeholder: "Registered corporate or proprietor name",
    helpText: "Official business name printed at the top of your invoices and tax filings.",
    required: true,
  },
  {
    key: "registeredAddress",
    section: "shared",
    kind: "text",
    label: "Registered business address",
    placeholder: "Street, city, region / postal code",
    helpText:
      "Official business address registered with your tax authority and shown on customer invoices.",
    required: true,
    colSpan: 2,
  },
  {
    key: "statusEffectiveFrom",
    section: "shared",
    kind: "date",
    label: "Effective date (forward-only)",
    helpText:
      "First date these rules apply to new invoices. Posted invoices from earlier dates never change.",
    required: true,
  },
  {
    key: "priceIncludesTax",
    section: "shared",
    kind: "pricing_mode",
    label: "Pricing mode",
    helpText:
      "Choose whether item prices already include tax (tax-inclusive) or add tax at checkout (tax-exclusive).",
    required: true,
  },
  {
    key: "roundingMode",
    section: "shared",
    kind: "rounding_mode",
    label: "Rounding",
    helpText: "Round tax separately on each invoice line or once on the whole invoice total.",
    required: true,
  },
  {
    key: "defaultSalesTaxCodeId",
    section: "shared",
    kind: "default_sales_code",
    label: "Default sales tax code",
    helpText:
      "Tax code applied automatically to new sales unless an item or customer override applies.",
  },
  {
    key: "defaultPurchaseTaxCodeId",
    section: "shared",
    kind: "default_purchase_code",
    label: "Default purchase tax code",
    helpText: "Tax code applied automatically to new supplier bills and purchase orders.",
  },
];

const SHARED_INVOICE_FIELDS: TaxPackFieldDef[] = [
  {
    key: "invoiceTemplateConfig.title",
    section: "invoice",
    kind: "invoice_title",
    label: "Printed invoice title",
    helpText: "Heading printed at the top of every customer invoice or receipt.",
    required: true,
  },
  {
    key: "numberSeriesConfig.salesInvoicePrefix",
    section: "invoice",
    kind: "text",
    label: "Sales prefix",
    placeholder: "SI-",
    helpText: "Prefix added before sequential invoice numbers (for example, SI- or INV-).",
    required: true,
    mono: true,
  },
];

export const COUNTRY_PACKS: Record<string, CountryPackConfig> = {
  PH: {
    countryCode: "PH",
    countryName: "Philippines",
    authorityName: "the BIR",
    currencyCode: "PHP",
    timezone: "Asia/Manila",
    taxIdLabel: "TIN",
    defaultRoundingMode: "line",
    defaultPriceIncludesTax: true,
    defaultTaxStatus: "non_vat",
    defaultSalesPrefix: "SI-",
    codesEditable: false,
    shortWarningNote:
      "Confirm VAT threshold, percentage tax, and e-invoicing deadlines with your accountant or the BIR.",
    statutoryConfig: {
      standardRate: 12,
      percentageTaxRate: 3,
      scPwdDiscountRate: 20,
      eisDeadlineDate: "2026-12-31",
      eisDeadlineLabel: "31 Dec 2026",
      eisRuleRef: "RMC 98-2026",
    },
    statuses: [
      {
        value: "vat_registered",
        label: "VAT-registered",
        helpText: "Charge standard VAT on taxable sales and claim input VAT on supplier purchases.",
      },
      {
        value: "non_vat",
        label: "Non-VAT (percentage tax)",
        helpText: "Report percentage tax on gross sales without charging separate VAT to buyers.",
      },
      {
        value: "exempt",
        label: "VAT-exempt",
        helpText: "Business supplies are exempt from VAT and percentage tax.",
      },
    ],
    invoiceTitleMode: "select",
    invoiceTitleOptions: [
      { value: "SALES INVOICE", label: "Sales invoice" },
      { value: "SERVICE INVOICE", label: "Service invoice" },
    ],
    preloadedTaxCodes: [
      {
        code: "VAT12",
        name: "VAT 12%",
        rate: 12,
        taxCategory: "output_tax",
        scope: "both",
        presetRuleId: "20000000-0000-4000-8000-000000000101",
        isDefaultSales: true,
        issuanceNote: "Standard BIR VAT rate",
      },
      {
        code: "VAT0",
        name: "Zero-rated",
        rate: 0,
        taxCategory: "zero_rated",
        scope: "both",
        presetRuleId: "20000000-0000-4000-8000-000000000102",
        issuanceNote: "Zero-rated export / qualified supply",
      },
      {
        code: "VATEX",
        name: "VAT-exempt",
        rate: 0,
        taxCategory: "exempt",
        scope: "both",
        presetRuleId: "20000000-0000-4000-8000-000000000103",
        issuanceNote: "VAT-exempt sale or purchase",
      },
      {
        code: "PT3",
        name: "Percentage tax 3%",
        rate: 3,
        taxCategory: "output_tax",
        scope: "sales",
        presetRuleId: "20000000-0000-4000-8000-000000000106",
        issuanceNote: "Non-VAT percentage tax (Sec. 116 NIRC)",
      },
      {
        code: "INPUT12",
        name: "Input VAT 12%",
        rate: 12,
        taxCategory: "input_tax",
        scope: "purchases",
        presetRuleId: "20000000-0000-4000-8000-000000000104",
        isDefaultPurchase: true,
        issuanceNote: "Creditable input VAT on purchases",
      },
    ],
    fields: [
      ...SHARED_CORE_FIELDS,
      {
        key: "tin",
        section: "pack",
        kind: "text",
        label: "TIN",
        placeholder: "000-000-000",
        helpText: "Your 9-digit BIR Tax Identification Number (for example, 123-456-789).",
        required: true,
        mono: true,
        maxLength: 16,
      },
      {
        key: "tinBranchCode",
        section: "pack",
        kind: "text",
        label: "Branch code",
        placeholder: "000",
        helpText:
          "3-digit BIR branch code from your Certificate of Registration (000 for head office).",
        required: true,
        mono: true,
        maxLength: 3,
      },
      {
        key: "rdoCode",
        section: "pack",
        kind: "text",
        label: "RDO code",
        placeholder: "044",
        helpText:
          "Revenue District Office number where your business is registered (shown on BIR Form 2303).",
        mono: true,
        maxLength: 4,
      },
      {
        key: "eisConfig.casPermitNumber",
        section: "pack",
        kind: "text",
        label: "CAS permit / AC No.",
        placeholder: "CAS / AC number",
        helpText:
          "Computerized Accounting System permit or Acknowledgement Certificate number from the BIR.",
        mono: true,
      },
      {
        key: "isWithholdingAgent",
        section: "pack",
        kind: "ewt_block",
        label: "Withholding tax agent (EWT)",
        helpText:
          "Turn on if you withhold tax from supplier payments and issue BIR Form 2307 certificates.",
        colSpan: 2,
      },
      {
        key: "eightPercentIncomeTaxOption",
        section: "pack",
        kind: "toggle",
        label: "8% income tax rate option (in lieu of 3% percentage tax)",
        helpText:
          "Turn on if you elected the 8% flat income tax rate under TRAIN Law instead of paying 3% percentage tax.",
        showWhen: (p) => p.taxStatus === "non_vat",
        colSpan: 2,
      },
      ...SHARED_INVOICE_FIELDS,
      {
        key: "invoiceTemplateConfig.legalWording",
        section: "invoice",
        kind: "textarea",
        label: "Legal wording (optional)",
        placeholder: "e.g. THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
        helpText:
          "Optional legal statement printed above your custom footer on Philippine receipts.",
        colSpan: 2,
      },
      {
        key: "invoiceTemplateConfig.phPosCompliance",
        section: "invoice",
        kind: "ph_pos_compliance_block",
        label: "BIR POS Permit (PTU), MIN & Supplier Accreditation",
        helpText:
          "Enter your official PTU Number, Machine Identification Number (MIN), supplier details, Accreditation Number, and validity dates. Empty fields are omitted cleanly on receipts.",
        colSpan: 2,
      },
      {
        key: "eisConfig",
        section: "invoice",
        kind: "bir_eis_block",
        label: "BIR e-invoicing (EIS)",
        helpText:
          "Track your Permit to Issue (PTI), EIS certification status, and electronic invoice queue.",
        colSpan: 2,
      },
    ],
    variants: {
      vat_registered: {
        variantKey: "ph_vat",
        statusLabel: "VAT-registered",
        taxIdLabel: "TIN",
        hub: {
          subtitleTemplate: "Daily close, tax summary and records for the Philippines.",
          leftColumnTitle: "Daily POS and summaries",
          taxSummaryTileSubtitle: "This month's VAT sales and 12% output VAT",
          showSeniorPwdLog: true,
          rightColumnTitle: "CAS books, RELIEF and BIR EIS",
          rightTiles: [
            {
              id: "books",
              title: "Books of accounts",
              subtitle: "Sales, purchases, cash, GL and subsidiary ledgers",
              targetView: "books",
              iconKey: "books",
            },
            {
              id: "returns",
              title: "BIR returns and period close",
              subtitle: "2550Q, EWT data/2307, period locking",
              targetView: "returns",
              iconKey: "returns",
            },
            {
              id: "withholding",
              title: "Withholding tax (EWT & CWT)",
              subtitle: "Form 2307, 0619-E, 1601-EQ / QAP & SAWT",
              targetView: "withholding",
              iconKey: "returns",
            },
            {
              id: "relief",
              title: "RELIEF SLS and SLP (.DAT)",
              subtitle: "Summary lists of sales and purchases (.DAT)",
              targetView: "relief",
              iconKey: "relief",
            },
            {
              id: "eis",
              title: "BIR EIS e-invoicing queue",
              subtitle: "Permit to Issue (PTI) gated JSON transmission queue",
              targetView: "eis",
              iconKey: "eis",
            },
            {
              id: "cas",
              title: "CAS controls and documentation pack",
              subtitle: "System manual, data dictionary, audit & void logs",
              targetView: "cas",
              iconKey: "cas",
            },
          ],
          subViews: {
            books: {
              title: "Books of accounts",
              subtitle: "PH VAT Sales Journal, Purchase Journal, Cash Books, GL & Subsidiaries",
            },
            returns: {
              title: "BIR returns and period close",
              subtitle: "2550Q VAT return data, EWT / Form 2307 & accounting period locks",
            },
            withholding: {
              title: "Withholding tax compliance (EWT & CWT)",
              subtitle: "BIR Form 0619-E, 1601-EQ / QAP, Form 2307 & AR SAWT tracking",
            },
            relief: {
              title: "RELIEF SLS and SLP (.DAT)",
              subtitle: "BIR RELIEF summary lists of sales & purchases",
            },
            eis: {
              title: "BIR EIS e-invoicing queue",
              subtitle: "Electronic invoice payload mapping & PTI dispatch log",
            },
            cas: {
              title: "CAS controls and documentation pack",
              subtitle: "BIR Computerized Accounting System docs, audit trail & void log",
            },
            iaf: {
              title: "Audit file export",
              subtitle: "Structured transaction export",
            },
            exemptions: {
              title: "Exemption overrides",
              subtitle: "Customer exemption certificates",
            },
            vendors_1099: {
              title: "Withholding suppliers",
              subtitle: "Supplier tax tracking",
            },
            accountant: {
              title: "Send to my accountant",
              subtitle: "Share Z-reading, VAT summary and CAS books",
            },
          },
          accountantSummaryDescription:
            "Includes Z-reading, VAT summary, 2550Q / Form 2307 schedule, and Books of accounts.",
        },
        summary: {
          subtitle: "This month's live VAT numbers",
          rows: [
            { key: "vatableSales", label: "VATable sales" },
            { key: "outputTax", label: "12% VAT collected", emphasis: true },
            { key: "zeroRatedSales", label: "Zero-rated sales" },
            { key: "exemptSales", label: "VAT-exempt sales (including Senior and PWD)" },
          ],
        },
        salesJournal: {
          title: "Sales Journal (VAT)",
          subtitle: "Frozen per-invoice VAT buckets and clean running invoice numbers",
          requiredSellerTaxIdLabel: "TIN",
          requiresBuyerTaxIdForB2BOrThreshold: true,
          requiresShipToState: false,
          columns: [
            { key: "date", label: "Date", kind: "text" },
            { key: "invoiceNo", label: "Invoice no.", kind: "invoiceLink" },
            { key: "channel", label: "Channel", kind: "text" },
            { key: "customer", label: "Customer", kind: "text" },
            { key: "customerTaxId", label: "TIN", kind: "text" },
            { key: "vatableSales", label: "VATable sales", kind: "money", totalable: true },
            { key: "vatExemptSales", label: "VAT-exempt", kind: "money", totalable: true },
            { key: "zeroRatedSales", label: "Zero-rated", kind: "money", totalable: true },
            { key: "outputVat", label: "Output VAT", kind: "money", totalable: true },
            { key: "total", label: "Total", kind: "money", totalable: true },
            { key: "status", label: "Status", kind: "status" },
          ],
        },
      },
      non_vat: {
        variantKey: "ph_non_vat",
        statusLabel: "Non-VAT (percentage tax)",
        taxIdLabel: "TIN",
        hub: {
          subtitleTemplate: "Daily close, tax summary and records for the Philippines.",
          leftColumnTitle: "Daily POS and summaries",
          taxSummaryTileSubtitle: "This month's gross sales and 3% percentage tax",
          taxSummaryTileSubtitleEightPct: "This month's gross sales (8% income tax option active)",
          showSeniorPwdLog: true,
          rightColumnTitle: "CAS books and BIR EIS",
          rightTiles: [
            {
              id: "books",
              title: "Books of accounts",
              subtitle: "Sales, purchases, cash, GL and subsidiary ledgers",
              targetView: "books",
              iconKey: "books",
            },
            {
              id: "returns",
              title: "BIR returns and period close",
              subtitle: "2551Q percentage tax, EWT data, period locking",
              targetView: "returns",
              iconKey: "returns",
            },
            {
              id: "withholding",
              title: "Withholding tax (EWT & CWT)",
              subtitle: "Form 2307, 0619-E, 1601-EQ / QAP & SAWT",
              targetView: "withholding",
              iconKey: "returns",
            },
            {
              id: "eis",
              title: "BIR EIS queue",
              subtitle: "Electronic invoice queue and PTI readiness",
              targetView: "eis",
              iconKey: "eis",
            },
            {
              id: "cas",
              title: "CAS controls pack",
              subtitle: "System manual, data dictionary, audit & void logs",
              targetView: "cas",
              iconKey: "cas",
            },
          ],
          subViews: {
            books: {
              title: "Books of accounts",
              subtitle: "Non-VAT Sales Journal, Purchase Journal, Cash Books & Ledgers",
            },
            returns: {
              title: "BIR returns and period close",
              subtitle: "2551Q percentage tax, EWT data & accounting period locking",
            },
            withholding: {
              title: "Withholding tax compliance (EWT & CWT)",
              subtitle: "BIR Form 0619-E, 1601-EQ / QAP, Form 2307 & AR SAWT tracking",
            },
            relief: {
              title: "RELIEF SLS and SLP (.DAT)",
              subtitle: "Not required for Non-VAT businesses",
            },
            eis: {
              title: "BIR EIS queue",
              subtitle: "Electronic invoice queue and PTI readiness",
            },
            cas: {
              title: "CAS controls pack",
              subtitle: "System manual, data dictionary, audit trail & void log",
            },
            iaf: {
              title: "Audit file export",
              subtitle: "Structured transaction export",
            },
            exemptions: {
              title: "Exemption overrides",
              subtitle: "Customer exemption certificates",
            },
            vendors_1099: {
              title: "Withholding suppliers",
              subtitle: "Supplier tax tracking",
            },
            accountant: {
              title: "Send to my accountant",
              subtitle: "Share Z-reading, Non-VAT sales summary and Books of accounts",
            },
          },
          accountantSummaryDescription:
            "Includes Z-reading, Non-VAT gross sales summary, 2551Q data, and Books of accounts.",
        },
        summary: {
          subtitle: "This month's live percentage tax numbers",
          subtitleEightPct: "This month's live Non-VAT gross sales (8% option)",
          rows: [
            { key: "grossSales", label: "Gross sales", emphasis: true },
            {
              key: "percentageTax3",
              label: "Percentage tax 3% (estimate)",
              when: (p) => !p.eightPercentIncomeTaxOption,
            },
            { key: "seniorPwdIncluded", label: "Senior and PWD sales included" },
          ],
        },
        salesJournal: {
          title: "Sales Journal (Non-VAT)",
          subtitle: "Frozen per-invoice gross sales, Senior/PWD discounts, and percentage tax",
          requiredSellerTaxIdLabel: "TIN",
          requiresBuyerTaxIdForB2BOrThreshold: true,
          requiresShipToState: false,
          columns: [
            { key: "date", label: "Date", kind: "text" },
            { key: "invoiceNo", label: "Invoice no.", kind: "invoiceLink" },
            { key: "channel", label: "Channel", kind: "text" },
            { key: "customer", label: "Customer", kind: "text" },
            { key: "customerTaxId", label: "TIN", kind: "text" },
            { key: "grossSales", label: "Gross sales", kind: "money", totalable: true },
            {
              key: "seniorPwdDiscount",
              label: "Senior/PWD discount",
              kind: "money",
              totalable: true,
            },
            {
              key: "percentageTax3",
              label: "Percentage tax 3%",
              kind: "money",
              totalable: true,
              when: (p) => !p.eightPercentIncomeTaxOption,
            },
            { key: "total", label: "Total", kind: "money", totalable: true },
            { key: "status", label: "Status", kind: "status" },
          ],
        },
      },
    },
    invoiceRequirements: {
      requiresSequentialNumbering: true,
      requiresTin: true,
      requiresBranchCode: true,
      requiresRegisteredAddress: true,
      requiresVatBreakdown: true,
      requiresBuyerDetailsThreshold: 1000,
    },
    reportDefinitions: [
      "sales_journal",
      "purchase_journal",
      "cash_receipts",
      "cash_disbursements",
      "general_journal",
      "general_ledger",
      "ar_subsidiary",
      "ap_subsidiary",
      "relief_sls",
      "relief_slp",
      "bir_2550q",
      "bir_2551q",
      "bir_2307",
      "bir_0619e",
      "bir_1601eq",
      "bir_qap",
      "bir_sawt",
    ],
    eisAdapterKey: "ph_bir_eis",
    eisEnabledByDefault: false,
    verificationDisclaimer:
      "Verify against current BIR issuances (NIRC, CREATE, EOPT, RR 6-2026, RMC 98-2026, RMC 110-2026).",
    version: 2,
  },

  SG: {
    countryCode: "SG",
    countryName: "Singapore",
    authorityName: "IRAS",
    currencyCode: "SGD",
    timezone: "Asia/Singapore",
    taxIdLabel: "UEN",
    defaultRoundingMode: "line",
    defaultPriceIncludesTax: true,
    defaultTaxStatus: "gst_registered",
    defaultSalesPrefix: "INV-",
    codesEditable: false,
    shortWarningNote:
      "Confirm GST registration threshold, InvoiceNow onboarding, and IRAS filing periods with your tax advisor or IRAS.",
    statutoryConfig: {
      standardRate: 9,
    },
    statuses: [
      {
        value: "gst_registered",
        label: "GST-registered",
        helpText:
          "Charge Singapore GST on standard-rated supplies and file GST F5 returns with IRAS.",
      },
      {
        value: "other",
        label: "Not GST-registered",
        helpText: "Do not charge GST on sales; invoices print with the heading Invoice.",
      },
    ],
    invoiceTitleMode: "computed_sg",
    invoiceTitleOptions: [
      { value: "Tax invoice", label: "Tax invoice" },
      { value: "Invoice", label: "Invoice" },
    ],
    preloadedTaxCodes: [
      {
        code: "SR",
        name: "SR — Standard-rated supply (9%)",
        rate: 9,
        taxCategory: "output_tax",
        scope: "sales",
        presetRuleId: null,
        isDefaultSales: true,
        issuanceNote: "Standard IRAS GST rate",
      },
      {
        code: "ZR",
        name: "ZR — Zero-rated supply (0%)",
        rate: 0,
        taxCategory: "zero_rated",
        scope: "both",
        presetRuleId: "20000000-0000-4000-8000-000000000202",
        issuanceNote: "Exports & international services",
      },
      {
        code: "ES",
        name: "ES — Exempt supply",
        rate: 0,
        taxCategory: "exempt",
        scope: "both",
        presetRuleId: "20000000-0000-4000-8000-000000000203",
        issuanceNote: "Financial services & residential property",
      },
      {
        code: "OS",
        name: "OS — Out-of-scope supply",
        rate: 0,
        taxCategory: "exempt",
        scope: "both",
        presetRuleId: null,
        issuanceNote: "Supplies outside the scope of Singapore GST",
      },
      {
        code: "TX",
        name: "TX — Taxable purchases (9%)",
        rate: 9,
        taxCategory: "input_tax",
        scope: "purchases",
        presetRuleId: null,
        isDefaultPurchase: true,
        issuanceNote: "Standard-rated local purchases with GST",
      },
      {
        code: "IM",
        name: "IM — Imports (9%)",
        rate: 9,
        taxCategory: "input_tax",
        scope: "purchases",
        presetRuleId: null,
        issuanceNote: "GST paid on imported goods",
      },
    ],
    fields: [
      ...SHARED_CORE_FIELDS,
      {
        key: "sg.uen",
        section: "pack",
        kind: "text",
        label: "UEN",
        placeholder: "201912345A",
        helpText: "Your 9- or 10-character ACRA Unique Entity Number.",
        required: true,
        mono: true,
      },
      {
        key: "sg.gstRegistrationNumber",
        section: "pack",
        kind: "text",
        label: "GST registration number",
        placeholder: "M90123456X",
        helpText: "Your IRAS GST registration number (required when GST-registered).",
        required: (p) => p.taxStatus === "gst_registered",
        showWhen: (p) => p.taxStatus === "gst_registered",
        mono: true,
      },
      ...SHARED_INVOICE_FIELDS,
      {
        key: "sg.invoiceNow",
        section: "invoice",
        kind: "sg_invoicenow_block",
        label: "InvoiceNow (Peppol)",
        helpText: "Connect your IMDA-accredited InvoiceNow Access Point for GST e-invoicing.",
        showWhen: (p) => p.taxStatus === "gst_registered",
        colSpan: 2,
      },
    ],
    variants: {
      gst_registered: {
        variantKey: "sg_gst",
        statusLabel: "GST-registered",
        taxIdLabel: "UEN",
        hub: {
          subtitleTemplate: "Daily close, tax summary and records for Singapore.",
          leftColumnTitle: "Daily POS and summaries",
          taxSummaryTileSubtitle: "This month's live GST numbers and supplies",
          showSeniorPwdLog: false,
          rightColumnTitle: "GST filing and InvoiceNow",
          rightTiles: [
            {
              id: "books",
              title: "Books of accounts",
              subtitle: "Sales, purchases, cash, GL and subsidiary ledgers",
              targetView: "books",
              iconKey: "books",
            },
            {
              id: "returns",
              title: "GST return data",
              subtitle: "F5: output tax, input tax, supplies by type",
              targetView: "returns",
              iconKey: "returns",
            },
            {
              id: "eis",
              title: "InvoiceNow queue",
              subtitle: "Peppol status and retries",
              targetView: "eis",
              iconKey: "eis",
            },
            {
              id: "iaf",
              title: "IRAS Audit File (IAF) export",
              subtitle: "GST transaction audit file for IRAS",
              targetView: "iaf",
              iconKey: "iaf",
            },
            {
              id: "cas",
              title: "Records pack",
              subtitle: "System records, audit trail and void log",
              targetView: "cas",
              iconKey: "cas",
            },
          ],
          subViews: {
            books: {
              title: "Books of accounts",
              subtitle: "Singapore GST Sales Journal, Purchase Journal & General Ledger",
            },
            returns: {
              title: "GST return data",
              subtitle: "GST F5 summary: output tax, input tax & supplies by type",
            },
            withholding: {
              title: "Withholding tax",
              subtitle: "Not applicable for Singapore GST pack",
            },
            relief: {
              title: "Audit export",
              subtitle: "IRAS Audit File export",
            },
            eis: {
              title: "InvoiceNow queue",
              subtitle: "Peppol status, transmissions and retries",
            },
            cas: {
              title: "Records pack",
              subtitle: "Singapore tax system documentation, audit trail and void log",
            },
            iaf: {
              title: "IRAS Audit File (IAF) export",
              subtitle: "Download standard IRAS Audit File supply & purchase extract",
            },
            exemptions: {
              title: "Exemption overrides",
              subtitle: "Customer GST overrides",
            },
            vendors_1099: {
              title: "Supplier records",
              subtitle: "Supplier GST input tax log",
            },
            accountant: {
              title: "Send to my accountant",
              subtitle: "Share Z-reading, GST summary, F5 figures and Books of accounts",
            },
          },
          accountantSummaryDescription:
            "Includes Z-reading, live GST summary, F5 figures, and Books of accounts.",
        },
        summary: {
          subtitle: "This month's live GST numbers",
          rows: [
            { key: "srExclGst", label: "Standard-rated sales (SR) excl. GST" },
            { key: "zr", label: "Zero-rated (ZR)" },
            { key: "es", label: "Exempt (ES)" },
            { key: "gstCollected", label: "GST collected 9%", emphasis: true },
          ],
        },
        salesJournal: {
          title: "Sales Journal (Singapore GST)",
          subtitle: "Frozen SR / ZR / ES supplies and 9% output GST per invoice",
          requiredSellerTaxIdLabel: "UEN",
          requiresBuyerTaxIdForB2BOrThreshold: true,
          requiresShipToState: false,
          columns: [
            { key: "date", label: "Date", kind: "text" },
            { key: "invoiceNo", label: "Invoice no.", kind: "invoiceLink" },
            { key: "channel", label: "Channel", kind: "text" },
            { key: "customer", label: "Customer", kind: "text" },
            { key: "customerTaxId", label: "UEN / GST no.", kind: "text" },
            { key: "srSales", label: "Std-rated (SR)", kind: "money", totalable: true },
            { key: "zrSales", label: "Zero-rated (ZR)", kind: "money", totalable: true },
            { key: "esSales", label: "Exempt (ES)", kind: "money", totalable: true },
            { key: "gst9", label: "GST 9%", kind: "money", totalable: true },
            { key: "total", label: "Total", kind: "money", totalable: true },
            { key: "status", label: "Status", kind: "status" },
          ],
        },
      },
    },
    invoiceRequirements: {
      requiresSequentialNumbering: true,
      requiresTin: true,
      requiresBranchCode: false,
      requiresRegisteredAddress: true,
      requiresVatBreakdown: true,
    },
    reportDefinitions: ["sales_journal", "purchase_journal", "general_ledger", "sg_gst_f5"],
    eisAdapterKey: "peppol_stub",
    eisEnabledByDefault: false,
    verificationDisclaimer: "Verify against current IRAS GST rules.",
    version: 2,
  },

  US: {
    countryCode: "US",
    countryName: "United States",
    authorityName: "your state tax agency",
    currencyCode: "USD",
    timezone: "America/New_York",
    taxIdLabel: "EIN",
    defaultRoundingMode: "document",
    defaultPriceIncludesTax: false,
    defaultTaxStatus: "sales_tax_registered",
    defaultSalesPrefix: "INV-",
    codesEditable: false,
    shortWarningNote:
      "Confirm economic nexus thresholds, state permits, and local district rates with your CPA or state tax agency.",
    statutoryConfig: {
      standardRate: 8.25,
      stateRate: 6.25,
      localRate: 2.0,
    },
    statuses: [
      {
        value: "sales_tax_registered",
        label: "Collecting sales tax",
        helpText: "Collect state and local sales tax in states where you hold a sales tax permit.",
      },
      {
        value: "exempt",
        label: "Not collecting (resale only)",
        helpText:
          "You only make wholesale/resale sales or have no state sales tax collection obligation.",
      },
    ],
    invoiceTitleMode: "readonly",
    invoiceTitleOptions: [{ value: "Invoice", label: "Invoice" }],
    preloadedTaxCodes: [
      {
        code: "US_SHIP_TO",
        name: "Sales tax by ship-to",
        rate: 8.25,
        taxCategory: "output_tax",
        scope: "sales",
        presetRuleId: null,
        isDefaultSales: true,
        issuanceNote: "State + local rate based on customer ship-to address",
      },
      {
        code: "US_EXEMPT",
        name: "Exempt",
        rate: 0,
        taxCategory: "exempt",
        scope: "both",
        presetRuleId: null,
        isDefaultPurchase: true,
        issuanceNote: "Tax-exempt item, purchase, or organization",
      },
      {
        code: "US_RESALE",
        name: "Resale",
        rate: 0,
        taxCategory: "exempt",
        scope: "sales",
        presetRuleId: null,
        issuanceNote: "Wholesale / resale transaction backed by buyer resale certificate",
      },
      {
        code: "US_NO_TAX",
        name: "No tax",
        rate: 0,
        taxCategory: "zero_rated",
        scope: "both",
        presetRuleId: null,
        issuanceNote: "Out-of-state / non-taxable transaction with no tax charged",
      },
    ],
    fields: [
      ...SHARED_CORE_FIELDS,
      {
        key: "us.ein",
        section: "pack",
        kind: "text",
        label: "EIN",
        placeholder: "12-3456789",
        helpText: "9-digit Federal Employer Identification Number issued by the IRS.",
        required: true,
        mono: true,
      },
      {
        key: "us.homeState",
        section: "pack",
        kind: "text",
        label: "Home state",
        placeholder: "CA",
        helpText:
          "Primary US state where your business is headquartered (2-letter code, e.g. CA, NY, TX).",
        required: true,
        maxLength: 2,
      },
      {
        key: "us.permits",
        section: "pack",
        kind: "us_permits_list",
        label: "Sales tax permits",
        helpText:
          "List every state where you hold a sales tax permit. Required when collecting sales tax.",
        required: (p) => p.taxStatus === "sales_tax_registered",
        colSpan: 2,
      },
      {
        key: "us.calculateTaxByShipTo",
        section: "pack",
        kind: "toggle",
        label: "Calculate tax by customer ship-to address (state + local)",
        helpText: "Apply state and local sales tax rates using the customer's shipping address.",
        colSpan: 2,
      },
      {
        key: "us.resaleCertificatesLink",
        section: "pack",
        kind: "link_to_overrides",
        label: "Customer resale / exemption certificates",
        helpText:
          "Store buyer resale certificates (for example, state resale forms) in the Overrides & exemptions tab.",
        colSpan: 2,
      },
      {
        key: "us.track1099Vendors",
        section: "pack",
        kind: "toggle",
        label: "Track 1099 vendors (W-9 on file)",
        helpText:
          "Flag contractors and vendors who require W-9 collection and year-end Form 1099 tracking.",
        colSpan: 2,
      },
      ...SHARED_INVOICE_FIELDS,
    ],
    variants: {
      sales_tax_registered: {
        variantKey: "us_sales_tax",
        statusLabel: "Collecting sales tax",
        taxIdLabel: "EIN",
        hub: {
          subtitleTemplate: "Daily close, tax summary and records for the United States.",
          leftColumnTitle: "Daily POS and summaries",
          taxSummaryTileSubtitle: "This month's live sales tax and exempt sales",
          showSeniorPwdLog: false,
          rightColumnTitle: "Sales tax and records",
          rightTiles: [
            {
              id: "books",
              title: "Books of accounts",
              subtitle: "Sales, purchases, cash, GL and subsidiary ledgers",
              targetView: "books",
              iconKey: "books",
            },
            {
              id: "returns",
              title: "Sales tax by state",
              subtitle: "Collected per state and local area, by filing period",
              targetView: "returns",
              iconKey: "returns",
            },
            {
              id: "exemptions",
              title: "Exemption and resale certificates",
              subtitle: "Customer resale certificates and expiry tracking",
              targetView: "exemptions",
              iconKey: "exemptions",
            },
            {
              id: "vendors_1099",
              title: "1099 vendors",
              subtitle: "W-9 on file, yearly totals",
              targetView: "vendors_1099",
              iconKey: "vendors",
            },
            {
              id: "cas",
              title: "Accountant pack",
              subtitle: "Records pack, audit trail and void log",
              targetView: "cas",
              iconKey: "cas",
            },
          ],
          subViews: {
            books: {
              title: "Books of accounts",
              subtitle: "US Sales Journal by ship-to state, Purchase Journal & General Ledger",
            },
            returns: {
              title: "Sales tax by state",
              subtitle: "State and local sales tax collected by filing period",
            },
            withholding: {
              title: "Withholding tax",
              subtitle: "See 1099 vendors for US contractor reporting",
            },
            relief: {
              title: "Sales tax export",
              subtitle: "State filing export",
            },
            eis: {
              title: "E-invoicing",
              subtitle: "Not required",
            },
            cas: {
              title: "Accountant pack",
              subtitle: "Records pack, system audit trail and void log",
            },
            iaf: {
              title: "Audit export",
              subtitle: "Structured audit export",
            },
            exemptions: {
              title: "Exemption and resale certificates",
              subtitle: "Active buyer resale and exemption certificates",
            },
            vendors_1099: {
              title: "1099 vendors",
              subtitle: "W-9 status and yearly vendor payment totals",
            },
            accountant: {
              title: "Send to my accountant",
              subtitle: "Share Z-reading, state sales tax summary and Books of accounts",
            },
          },
          accountantSummaryDescription:
            "Includes Z-reading, state & local sales tax summary, 1099 schedule, and Books of accounts.",
        },
        summary: {
          subtitle: "This month's live sales tax numbers",
          rows: [
            { key: "taxableSales", label: "Taxable sales" },
            { key: "exemptResaleSales", label: "Exempt and resale sales" },
            { key: "stateTaxCollected", label: "State sales tax collected", emphasis: true },
            { key: "localTaxCollected", label: "Local sales tax collected" },
          ],
        },
        salesJournal: {
          title: "Sales Journal (US Sales Tax)",
          subtitle: "Frozen ship-to state, taxable vs resale sales, state and local tax",
          requiredSellerTaxIdLabel: "EIN",
          requiresBuyerTaxIdForB2BOrThreshold: false,
          requiresShipToState: true,
          columns: [
            { key: "date", label: "Date", kind: "text" },
            { key: "invoiceNo", label: "Invoice no.", kind: "invoiceLink" },
            { key: "channel", label: "Channel", kind: "text" },
            { key: "customer", label: "Customer", kind: "text" },
            { key: "shipToState", label: "Ship-to state", kind: "text" },
            { key: "taxableSales", label: "Taxable sales", kind: "money", totalable: true },
            { key: "exemptResaleSales", label: "Exempt / resale", kind: "money", totalable: true },
            { key: "stateTax", label: "State tax", kind: "money", totalable: true },
            { key: "localTax", label: "Local tax", kind: "money", totalable: true },
            { key: "total", label: "Total", kind: "money", totalable: true },
            { key: "status", label: "Status", kind: "status" },
          ],
        },
      },
    },
    invoiceRequirements: {
      requiresSequentialNumbering: true,
      requiresTin: false,
      requiresBranchCode: false,
      requiresRegisteredAddress: true,
      requiresVatBreakdown: false,
    },
    reportDefinitions: [
      "sales_journal",
      "purchase_journal",
      "general_ledger",
      "us_sales_tax_summary",
    ],
    eisAdapterKey: "none",
    eisEnabledByDefault: false,
    verificationDisclaimer: "Verify state, county, and municipal sales tax nexus and rates.",
    version: 2,
  },

  XX: {
    countryCode: "XX",
    countryName: "Other country (generic VAT/GST)",
    authorityName: "your local tax authority",
    currencyCode: "USD",
    timezone: "UTC",
    taxIdLabel: "VAT/GST number",
    defaultRoundingMode: "line",
    defaultPriceIncludesTax: true,
    defaultTaxStatus: "vat_registered",
    defaultSalesPrefix: "INV-",
    codesEditable: true,
    shortWarningNote:
      "Generic VAT/GST template. Double-check tax rates, invoice wording, and filing rules with your local tax authority.",
    statutoryConfig: {
      standardRate: 10,
      defaultReducedRate: 5,
    },
    statuses: [
      {
        value: "vat_registered",
        label: "Registered",
        helpText:
          "Registered for VAT or GST in your country; charge tax using your configured rate table.",
      },
      {
        value: "non_vat",
        label: "Not registered",
        helpText: "Not registered for VAT or GST; no tax is charged on new sales.",
      },
      {
        value: "exempt",
        label: "Exempt",
        helpText: "Your business supplies are exempt from VAT or GST.",
      },
    ],
    invoiceTitleMode: "text",
    invoiceTitleOptions: [{ value: "Invoice", label: "Invoice" }],
    preloadedTaxCodes: [
      {
        code: "STD",
        name: "Standard rate",
        rate: 10,
        taxCategory: "output_tax",
        scope: "both",
        presetRuleId: null,
        isDefaultSales: true,
        isDefaultPurchase: true,
        rateTableKey: "standard",
        issuanceNote: "Editable standard VAT/GST rate",
      },
      {
        code: "RED",
        name: "Reduced rate",
        rate: 5,
        taxCategory: "output_tax",
        scope: "both",
        presetRuleId: null,
        rateTableKey: "reduced",
        issuanceNote: "Editable reduced VAT/GST rate",
      },
      {
        code: "ZERO",
        name: "Zero rate",
        rate: 0,
        taxCategory: "zero_rated",
        scope: "both",
        presetRuleId: null,
        rateTableKey: "zero",
        issuanceNote: "Zero-rated exports or supplies",
      },
      {
        code: "EXEMPT",
        name: "Exempt",
        rate: 0,
        taxCategory: "exempt",
        scope: "both",
        presetRuleId: null,
        rateTableKey: "exempt",
        issuanceNote: "Tax-exempt supplies",
      },
    ],
    fields: [
      ...SHARED_CORE_FIELDS,
      {
        key: "other.vatGstNumber",
        section: "pack",
        kind: "text",
        label: "VAT/GST number",
        placeholder: "e.g. GB123456789",
        helpText: "Your local VAT or GST registration number (required when Registered).",
        required: (p) => p.taxStatus === "vat_registered",
        mono: true,
      },
      {
        key: "other.jurisdictionName",
        section: "pack",
        kind: "text",
        label: "Jurisdiction name",
        placeholder: "e.g. United Kingdom, Australia, Germany",
        helpText: "Name of the country or tax jurisdiction printed on reports and tax summaries.",
        required: true,
      },
      {
        key: "other.rateTable",
        section: "pack",
        kind: "generic_rate_table",
        label: "Editable tax rate table (%)",
        helpText:
          "Enter the VAT/GST rates used in your country. You can also manage custom codes in the Tax codes tab.",
        colSpan: 2,
      },
      {
        key: "other.reverseCharge",
        section: "pack",
        kind: "toggle",
        label: "Reverse charge",
        helpText:
          "Enable reverse-charge VAT/GST accounting where the buyer self-assesses tax on eligible B2B/import invoices.",
        colSpan: 2,
      },
      ...SHARED_INVOICE_FIELDS,
      {
        key: "invoiceTemplateConfig.legalWording",
        section: "invoice",
        kind: "textarea",
        label: "Legal wording",
        placeholder: "e.g. Reverse charge applies under local VAT regulations.",
        helpText:
          "Optional legal notice or registration statement printed at the bottom of invoices.",
        colSpan: 2,
      },
      {
        key: "other.optionalEInvoiceId",
        section: "invoice",
        kind: "text",
        label: "Optional e-invoice ID",
        placeholder: "Optional Peppol / local e-invoice identifier",
        helpText: "Optional electronic invoicing identifier if required by your country.",
        mono: true,
      },
    ],
    variants: {
      vat_registered: {
        variantKey: "xx_vat",
        statusLabel: "Registered",
        taxIdLabel: "VAT/GST number",
        hub: {
          subtitleTemplate: "Daily close, tax summary and records for {country}.",
          leftColumnTitle: "Daily POS and summaries",
          taxSummaryTileSubtitle: "This month's live VAT/GST numbers",
          showSeniorPwdLog: false,
          rightColumnTitle: "Tax return data and records",
          rightTiles: [
            {
              id: "books",
              title: "Books of accounts",
              subtitle: "Sales, purchases, cash, GL and subsidiary ledgers",
              targetView: "books",
              iconKey: "books",
            },
            {
              id: "returns",
              title: "VAT/GST return data",
              subtitle: "Output tax, input tax and period locking",
              targetView: "returns",
              iconKey: "returns",
            },
            {
              id: "eis",
              title: "E-invoice queue",
              subtitle: "Electronic invoice status and retries",
              targetView: "eis",
              iconKey: "eis",
              when: (p) => Boolean(p.other?.optionalEInvoiceId?.trim()) || p.eisConfig.enabled,
            },
            {
              id: "cas",
              title: "Records pack",
              subtitle: "System documentation, audit trail and void log",
              targetView: "cas",
              iconKey: "cas",
            },
          ],
          subViews: {
            books: {
              title: "Books of accounts",
              subtitle: "VAT/GST Sales Journal, Purchase Journal & General Ledger",
            },
            returns: {
              title: "VAT/GST return data",
              subtitle: "Output VAT/GST, input tax credits & accounting period locking",
            },
            withholding: {
              title: "Withholding tax",
              subtitle: "Not enabled for generic VAT/GST pack",
            },
            relief: {
              title: "Tax export",
              subtitle: "Return dataset export",
            },
            eis: {
              title: "E-invoice queue",
              subtitle: "Electronic invoice transmissions and retries",
            },
            cas: {
              title: "Records pack",
              subtitle: "Tax system records, audit trail and void log",
            },
            iaf: {
              title: "Audit export",
              subtitle: "Structured transaction export",
            },
            exemptions: {
              title: "Exemption overrides",
              subtitle: "Customer tax exemptions",
            },
            vendors_1099: {
              title: "Supplier records",
              subtitle: "Supplier tax summary",
            },
            accountant: {
              title: "Send to my accountant",
              subtitle: "Share Z-reading, VAT/GST summary and Books of accounts",
            },
          },
          accountantSummaryDescription:
            "Includes Z-reading, live VAT/GST summary, return totals, and Books of accounts.",
        },
        summary: {
          subtitle: "This month's live tax numbers",
          rows: [
            { key: "netSales", label: "Net sales" },
            { key: "perRateCollected", label: "Tax collected", emphasis: true },
            { key: "reducedAndZeroRated", label: "Reduced and zero-rated" },
          ],
        },
        salesJournal: {
          title: "Sales Journal",
          subtitle: "Frozen net sales, applied tax rate, and tax collected per invoice",
          requiredSellerTaxIdLabel: "VAT/GST number",
          requiresBuyerTaxIdForB2BOrThreshold: true,
          requiresShipToState: false,
          columns: [
            { key: "date", label: "Date", kind: "text" },
            { key: "invoiceNo", label: "Invoice no.", kind: "invoiceLink" },
            { key: "channel", label: "Channel", kind: "text" },
            { key: "customer", label: "Customer", kind: "text" },
            { key: "customerTaxId", label: "VAT/GST no.", kind: "text" },
            { key: "netSales", label: "Net", kind: "money", totalable: true },
            { key: "rateLabel", label: "Rate", kind: "percent" },
            { key: "taxAmount", label: "Tax", kind: "money", totalable: true },
            { key: "total", label: "Total", kind: "money", totalable: true },
            { key: "status", label: "Status", kind: "status" },
          ],
        },
      },
    },
    invoiceRequirements: {
      requiresSequentialNumbering: true,
      requiresTin: true,
      requiresBranchCode: false,
      requiresRegisteredAddress: true,
      requiresVatBreakdown: true,
    },
    reportDefinitions: [
      "sales_journal",
      "purchase_journal",
      "general_ledger",
      "generic_vat_return",
    ],
    eisAdapterKey: "peppol_stub",
    eisEnabledByDefault: false,
    verificationDisclaimer:
      "Template country pack. Verify against local tax authority regulations.",
    version: 2,
  },
};

export const SEEDED_REGIMES: TaxRegime[] = [
  {
    id: "10000000-0000-4000-8000-000000000101",
    countryCode: "PH",
    code: "PH_VAT",
    name: "Philippines VAT Registered",
    regimeType: "vat",
    isActive: true,
    version: 1,
  },
  {
    id: "10000000-0000-4000-8000-000000000102",
    countryCode: "PH",
    code: "PH_NON_VAT",
    name: "Philippines Non-VAT (Percentage Tax)",
    regimeType: "percentage_tax",
    isActive: true,
    version: 1,
  },
  {
    id: "10000000-0000-4000-8000-000000000201",
    countryCode: "SG",
    code: "SG_GST",
    name: "Singapore GST Registered",
    regimeType: "gst",
    isActive: true,
    version: 1,
  },
  {
    id: "10000000-0000-4000-8000-000000000301",
    countryCode: "US",
    code: "US_SALES_TAX",
    name: "United States State/Local Sales Tax",
    regimeType: "sales_tax",
    isActive: true,
    version: 1,
  },
  {
    id: "10000000-0000-4000-8000-000000000401",
    countryCode: "XX",
    code: "XX_VAT",
    name: "Generic Standard VAT/GST",
    regimeType: "vat",
    isActive: true,
    version: 1,
  },
];

export const SEEDED_RULES: TaxRule[] = [
  {
    id: "20000000-0000-4000-8000-000000000101",
    regimeId: "10000000-0000-4000-8000-000000000101",
    ruleGroupKey: "ph_vat_12",
    code: "VAT12",
    name: "VAT 12%",
    rate: 12,
    taxCategory: "output_tax",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current BIR issuances",
  },
  {
    id: "20000000-0000-4000-8000-000000000102",
    regimeId: "10000000-0000-4000-8000-000000000101",
    ruleGroupKey: "ph_vat_0",
    code: "VAT0",
    name: "Zero-rated",
    rate: 0,
    taxCategory: "zero_rated",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current BIR issuances",
  },
  {
    id: "20000000-0000-4000-8000-000000000103",
    regimeId: "10000000-0000-4000-8000-000000000101",
    ruleGroupKey: "ph_vat_ex",
    code: "VATEX",
    name: "VAT-exempt",
    rate: 0,
    taxCategory: "exempt",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current BIR issuances",
  },
  {
    id: "20000000-0000-4000-8000-000000000104",
    regimeId: "10000000-0000-4000-8000-000000000101",
    ruleGroupKey: "ph_input_vat_12",
    code: "INPUT12",
    name: "Input VAT 12%",
    rate: 12,
    taxCategory: "input_tax",
    scope: "purchases",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current BIR issuances",
  },
  {
    id: "20000000-0000-4000-8000-000000000105",
    regimeId: "10000000-0000-4000-8000-000000000101",
    ruleGroupKey: "ph_sc_pwd_20",
    code: "SCPWD20",
    name: "Senior Citizen / PWD Statutory Discount (20% + VAT Exempt)",
    rate: 20,
    taxCategory: "statutory_discount",
    scope: "sales",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "RA 9994 / RA 10754 — Verify against current BIR issuances",
  },
  {
    id: "20000000-0000-4000-8000-000000000106",
    regimeId: "10000000-0000-4000-8000-000000000102",
    ruleGroupKey: "ph_pt_3",
    code: "PT3",
    name: "Percentage tax 3%",
    rate: 3,
    taxCategory: "output_tax",
    scope: "sales",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current BIR issuances (Sec. 116 NIRC)",
  },
  {
    id: "20000000-0000-4000-8000-000000000107",
    regimeId: "10000000-0000-4000-8000-000000000102",
    ruleGroupKey: "ph_nonvat_ex",
    code: "NVEX",
    name: "Non-VAT Exempt",
    rate: 0,
    taxCategory: "exempt",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current BIR issuances",
  },
  {
    id: "20000000-0000-4000-8000-000000000201",
    regimeId: "10000000-0000-4000-8000-000000000201",
    ruleGroupKey: "sg_gst_9",
    code: "SR",
    name: "SR — Standard-rated supply (9%)",
    rate: 9,
    taxCategory: "output_tax",
    scope: "sales",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current IRAS GST rate",
  },
  {
    id: "20000000-0000-4000-8000-000000000202",
    regimeId: "10000000-0000-4000-8000-000000000201",
    ruleGroupKey: "sg_gst_zr",
    code: "ZR",
    name: "ZR — Zero-rated supply (0%)",
    rate: 0,
    taxCategory: "zero_rated",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current IRAS guidelines",
  },
  {
    id: "20000000-0000-4000-8000-000000000203",
    regimeId: "10000000-0000-4000-8000-000000000201",
    ruleGroupKey: "sg_gst_ex",
    code: "ES",
    name: "ES — Exempt supply",
    rate: 0,
    taxCategory: "exempt",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current IRAS guidelines",
  },
  {
    id: "20000000-0000-4000-8000-000000000204",
    regimeId: "10000000-0000-4000-8000-000000000201",
    ruleGroupKey: "sg_gst_os",
    code: "OS",
    name: "OS — Out-of-scope supply",
    rate: 0,
    taxCategory: "exempt",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Outside Singapore GST scope",
  },
  {
    id: "20000000-0000-4000-8000-000000000205",
    regimeId: "10000000-0000-4000-8000-000000000201",
    ruleGroupKey: "sg_gst_tx",
    code: "TX",
    name: "TX — Taxable purchases (9%)",
    rate: 9,
    taxCategory: "input_tax",
    scope: "purchases",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current IRAS guidelines",
  },
  {
    id: "20000000-0000-4000-8000-000000000206",
    regimeId: "10000000-0000-4000-8000-000000000201",
    ruleGroupKey: "sg_gst_im",
    code: "IM",
    name: "IM — Imports (9%)",
    rate: 9,
    taxCategory: "input_tax",
    scope: "purchases",
    appliesTo: "goods",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Verify against current IRAS import GST rules",
  },
  {
    id: "20000000-0000-4000-8000-000000000301",
    regimeId: "10000000-0000-4000-8000-000000000301",
    ruleGroupKey: "us_std_825",
    code: "US_SHIP_TO",
    name: "Sales tax by ship-to",
    rate: 8.25,
    taxCategory: "output_tax",
    scope: "sales",
    appliesTo: "goods",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Configure jurisdiction override per nexus/state",
  },
  {
    id: "20000000-0000-4000-8000-000000000302",
    regimeId: "10000000-0000-4000-8000-000000000301",
    ruleGroupKey: "us_resale_ex",
    code: "US_RESALE",
    name: "Resale",
    rate: 0,
    taxCategory: "exempt",
    scope: "sales",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Valid resale certificate required on customer override",
  },
  {
    id: "20000000-0000-4000-8000-000000000303",
    regimeId: "10000000-0000-4000-8000-000000000301",
    ruleGroupKey: "us_exempt",
    code: "US_EXEMPT",
    name: "Exempt",
    rate: 0,
    taxCategory: "exempt",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Exempt under state sales tax rules",
  },
  {
    id: "20000000-0000-4000-8000-000000000304",
    regimeId: "10000000-0000-4000-8000-000000000301",
    ruleGroupKey: "us_no_tax",
    code: "US_NO_TAX",
    name: "No tax",
    rate: 0,
    taxCategory: "zero_rated",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "Non-taxable / out-of-nexus supply",
  },
  {
    id: "20000000-0000-4000-8000-000000000401",
    regimeId: "10000000-0000-4000-8000-000000000401",
    ruleGroupKey: "xx_vat_10",
    code: "STD",
    name: "Standard rate",
    rate: 10,
    taxCategory: "output_tax",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: false,
    isArchived: false,
    issuanceNote: "Editable standard VAT/GST rate",
  },
  {
    id: "20000000-0000-4000-8000-000000000404",
    regimeId: "10000000-0000-4000-8000-000000000401",
    ruleGroupKey: "xx_reduced",
    code: "RED",
    name: "Reduced rate",
    rate: 5,
    taxCategory: "output_tax",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: false,
    isArchived: false,
    issuanceNote: "Editable reduced VAT/GST rate",
  },
  {
    id: "20000000-0000-4000-8000-000000000402",
    regimeId: "10000000-0000-4000-8000-000000000401",
    ruleGroupKey: "xx_zero",
    code: "ZERO",
    name: "Zero rate",
    rate: 0,
    taxCategory: "zero_rated",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: false,
    isArchived: false,
    issuanceNote: "Generic zero-rated rule",
  },
  {
    id: "20000000-0000-4000-8000-000000000403",
    regimeId: "10000000-0000-4000-8000-000000000401",
    ruleGroupKey: "xx_exempt",
    code: "EXEMPT",
    name: "Exempt",
    rate: 0,
    taxCategory: "exempt",
    scope: "both",
    appliesTo: "all",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: false,
    isArchived: false,
    issuanceNote: "Generic exempt rule",
  },
];

export const SEEDED_WITHHOLDING_CATEGORIES: WithholdingCategory[] = [
  {
    id: "30000000-0000-4000-8000-000000000101",
    countryCode: "PH",
    atcCode: "WC158",
    name: "Purchase of Goods (Top Withholding Agents — Corporate)",
    rate: 1,
    appliesTo: "goods",
    payeeType: "corporate",
    isTwaOnly: true,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "1% EWT on purchase of goods by Top Withholding Agents (RR 11-2018)",
  },
  {
    id: "30000000-0000-4000-8000-000000000102",
    countryCode: "PH",
    atcCode: "WI158",
    name: "Purchase of Goods (Top Withholding Agents — Individual)",
    rate: 1,
    appliesTo: "goods",
    payeeType: "individual",
    isTwaOnly: true,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "1% EWT on purchase of goods by Top Withholding Agents (RR 11-2018)",
  },
  {
    id: "30000000-0000-4000-8000-000000000103",
    countryCode: "PH",
    atcCode: "WC160",
    name: "Purchase of Services / Contractors (Corporate)",
    rate: 2,
    appliesTo: "services",
    payeeType: "corporate",
    isTwaOnly: true,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote:
      "2% EWT on purchase of services / contractors by Top Withholding Agents (RR 11-2018)",
  },
  {
    id: "30000000-0000-4000-8000-000000000104",
    countryCode: "PH",
    atcCode: "WI160",
    name: "Purchase of Services / Contractors (Individual)",
    rate: 2,
    appliesTo: "services",
    payeeType: "individual",
    isTwaOnly: true,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote:
      "2% EWT on purchase of services / contractors by Top Withholding Agents (RR 11-2018)",
  },
  {
    id: "30000000-0000-4000-8000-000000000105",
    countryCode: "PH",
    atcCode: "WC100",
    name: "Rentals — Real / Personal Property (Corporate)",
    rate: 5,
    appliesTo: "rent",
    payeeType: "corporate",
    isTwaOnly: false,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "5% EWT on gross rental payments to corporate lessors",
  },
  {
    id: "30000000-0000-4000-8000-000000000107",
    countryCode: "PH",
    atcCode: "WI100",
    name: "Rentals — Real / Personal Property (Individual)",
    rate: 5,
    appliesTo: "rent",
    payeeType: "individual",
    isTwaOnly: false,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "5% EWT on gross rental payments to individual lessors",
  },
  {
    id: "30000000-0000-4000-8000-000000000106",
    countryCode: "PH",
    atcCode: "WI010",
    name: "Professional / Talent Fees (Individual <= ₱3M annual gross)",
    rate: 5,
    appliesTo: "professional",
    payeeType: "individual",
    isTwaOnly: false,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "5% EWT for individual professionals with sworn declaration <= ₱3M annual gross",
  },
  {
    id: "30000000-0000-4000-8000-000000000108",
    countryCode: "PH",
    atcCode: "WI011",
    name: "Professional / Talent Fees (Individual > ₱3M annual gross)",
    rate: 10,
    appliesTo: "professional",
    payeeType: "individual",
    isTwaOnly: false,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "10% EWT for individual professionals exceeding ₱3M annual gross",
  },
  {
    id: "30000000-0000-4000-8000-000000000109",
    countryCode: "PH",
    atcCode: "WC010",
    name: "Professional / Talent Fees (Corporate <= ₱720k gross)",
    rate: 10,
    appliesTo: "professional",
    payeeType: "corporate",
    isTwaOnly: false,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "10% EWT for corporate professionals with annual gross <= ₱720k",
  },
  {
    id: "30000000-0000-4000-8000-000000000110",
    countryCode: "PH",
    atcCode: "WC011",
    name: "Professional / Talent Fees (Corporate > ₱720k gross)",
    rate: 15,
    appliesTo: "professional",
    payeeType: "corporate",
    isTwaOnly: false,
    isActive: true,
    formCode: "2307",
    validFrom: "2024-01-01",
    validTo: null,
    version: 1,
    isLocked: true,
    isArchived: false,
    issuanceNote: "15% EWT for corporate professionals exceeding ₱720k annual gross",
  },
];

export function getCountryPack(code: CountryCode): CountryPackConfig {
  return COUNTRY_PACKS[code] ?? COUNTRY_PACKS.XX;
}

export function getTaxIdDisplayForProfile(profile: BusinessTaxProfile): {
  label: string;
  value: string;
} {
  const pack = getCountryPack(profile.countryCode);
  if (pack.countryCode === "PH") {
    const tin = profile.tin?.trim() ?? "";
    const branch = profile.tinBranchCode?.trim() ?? "";
    return {
      label: "TIN",
      value: tin ? (branch ? `${tin}-${branch}` : tin) : "",
    };
  }
  if (pack.countryCode === "SG") {
    const uen = profile.sg?.uen?.trim() ?? "";
    const gstNo = profile.sg?.gstRegistrationNumber?.trim() ?? "";
    return {
      label: "UEN",
      value: gstNo && profile.taxStatus === "gst_registered" ? `${uen} (GST ${gstNo})` : uen,
    };
  }
  if (pack.countryCode === "US") {
    return {
      label: "EIN",
      value: profile.us?.ein?.trim() ?? "",
    };
  }
  return {
    label: "VAT/GST number",
    value: profile.other?.vatGstNumber?.trim() ?? "",
  };
}

export function resolveCountryPackVariant(
  countryCode: CountryCode,
  taxStatus: TaxStatus,
  profile?: Partial<BusinessTaxProfile> | null,
): TaxPackVariantConfig {
  const pack = getCountryPack(countryCode);
  let variantKey: string = taxStatus;
  if (pack.countryCode === "PH") {
    variantKey = taxStatus === "vat_registered" ? "vat_registered" : "non_vat";
  } else if (pack.countryCode === "SG") {
    variantKey = "gst_registered";
  } else if (pack.countryCode === "US") {
    variantKey = "sales_tax_registered";
  } else {
    variantKey = "vat_registered";
  }
  const baseVariant = pack.variants[variantKey] ?? Object.values(pack.variants)[0];

  const statusMeta = pack.statuses.find((s) => s.value === taxStatus);
  const countryDisplay =
    pack.countryCode === "XX"
      ? profile?.other?.jurisdictionName?.trim() || "your country"
      : pack.countryCode === "PH"
        ? "the Philippines"
        : pack.countryCode === "US"
          ? "the United States"
          : pack.countryName;

  const evalProfile = profile as BusinessTaxProfile | undefined;
  const isEightPct =
    pack.countryCode === "PH" &&
    taxStatus === "non_vat" &&
    !!evalProfile?.eightPercentIncomeTaxOption;

  const rightTiles = baseVariant.hub.rightTiles.filter(
    (tile) => !tile.when || (evalProfile ? tile.when(evalProfile) : false),
  );
  const summaryRows = baseVariant.summary.rows.filter(
    (row) => !row.when || (evalProfile ? row.when(evalProfile) : true),
  );

  const salesJournalColumns = (baseVariant.salesJournal.columns as SalesJournalColumnDef[]).filter(
    (col) => !col.when || (evalProfile ? col.when(evalProfile) : true),
  );

  return {
    ...baseVariant,
    statusLabel: statusMeta?.label ?? baseVariant.statusLabel,
    hub: {
      ...baseVariant.hub,
      subtitleTemplate: baseVariant.hub.subtitleTemplate.replace("{country}", countryDisplay),
      taxSummaryTileSubtitle:
        isEightPct && baseVariant.hub.taxSummaryTileSubtitleEightPct
          ? baseVariant.hub.taxSummaryTileSubtitleEightPct
          : baseVariant.hub.taxSummaryTileSubtitle,
      rightTiles,
    },
    summary: {
      ...baseVariant.summary,
      subtitle:
        isEightPct && baseVariant.summary.subtitleEightPct
          ? baseVariant.summary.subtitleEightPct
          : baseVariant.summary.subtitle,
      rows: summaryRows,
    },
    salesJournal: {
      ...baseVariant.salesJournal,
      columns: salesJournalColumns,
    },
  };
}

export function getTaxAdviceDisclaimer(countryCode: CountryCode): string {
  const pack = getCountryPack(countryCode);
  return `Tax rules are provided as a convenience. Confirm your obligations with your tax professional or ${pack.authorityName}.`;
}

export function resolveInvoiceTitleForPack(profile: BusinessTaxProfile): string {
  const pack = getCountryPack(profile.countryCode);
  if (pack.invoiceTitleMode === "computed_sg") {
    return profile.taxStatus === "gst_registered" ? "Tax invoice" : "Invoice";
  }
  if (pack.invoiceTitleMode === "readonly") {
    return pack.invoiceTitleOptions[0]?.value ?? "Invoice";
  }
  if (pack.invoiceTitleMode === "select") {
    const valid = pack.invoiceTitleOptions.some(
      (o) => o.value === profile.invoiceTemplateConfig?.title,
    );
    return valid
      ? profile.invoiceTemplateConfig.title
      : (pack.invoiceTitleOptions[0]?.value ?? "SALES INVOICE");
  }
  return profile.invoiceTemplateConfig?.title?.trim() || "Invoice";
}

export function defaultRegimeForCountryAndStatus(
  countryCode: CountryCode,
  taxStatus: BusinessTaxProfile["taxStatus"],
  regimes: TaxRegime[] = SEEDED_REGIMES,
): TaxRegime | undefined {
  const countryRegimes = regimes.filter(
    (r) => r.countryCode === countryCode && r.isActive && !r.isArchived,
  );
  if (countryCode === "PH") {
    return (
      countryRegimes.find((r) =>
        taxStatus === "vat_registered" ? r.code === "PH_VAT" : r.code === "PH_NON_VAT",
      ) ?? countryRegimes[0]
    );
  }
  return countryRegimes[0];
}

export function buildPresetBusinessTaxCodes(
  businessId: string,
  countryCode: CountryCode,
  rules: TaxRule[] = SEEDED_RULES,
  _regimes: TaxRegime[] = SEEDED_REGIMES,
  rateTable?: GenericRateTable,
): BusinessTaxCode[] {
  const pack = getCountryPack(countryCode);
  const ruleById = new Map(rules.map((r) => [r.id, r]));

  return pack.preloadedTaxCodes.map((preset) => {
    const matchedRule = preset.presetRuleId ? ruleById.get(preset.presetRuleId) : undefined;
    const rate =
      pack.codesEditable && rateTable && preset.rateTableKey
        ? Number(rateTable[preset.rateTableKey] ?? preset.rate)
        : matchedRule
          ? matchedRule.rate
          : preset.rate;

    return {
      id: `preset-${countryCode.toLowerCase()}-${preset.code}`,
      businessId,
      presetRuleId: matchedRule?.id ?? null,
      code: preset.code,
      name: preset.name,
      rate,
      customRate: pack.codesEditable ? rate : null,
      taxCategory: preset.taxCategory,
      scope: preset.scope,
      validFrom: matchedRule?.validFrom ?? "2024-01-01",
      validTo: matchedRule?.validTo ?? null,
      isActive: true,
      isDefaultSales: !!preset.isDefaultSales,
      isDefaultPurchase: !!preset.isDefaultPurchase,
      isLocked: !pack.codesEditable,
      isArchived: false,
      issuanceNote: matchedRule?.issuanceNote ?? preset.issuanceNote,
    };
  });
}

export function buildPackTaxCodesForProfile(
  profile: BusinessTaxProfile,
  storedCodes: BusinessTaxCode[],
  rules: TaxRule[] = SEEDED_RULES,
  regimes: TaxRegime[] = SEEDED_REGIMES,
): BusinessTaxCode[] {
  const pack = getCountryPack(profile.countryCode);
  const presets = buildPresetBusinessTaxCodes(
    profile.businessId,
    profile.countryCode,
    rules,
    regimes,
    profile.other?.rateTable,
  );
  const presetCodeSet = new Set(pack.preloadedTaxCodes.map((p) => p.code));

  if (!pack.codesEditable) {
    // PH, SG, US: locked presets only from the active pack (preserve DB UUIDs if matching stored row exists)
    const storedByCode = new Map(
      storedCodes.filter((c) => !c.isArchived && presetCodeSet.has(c.code)).map((c) => [c.code, c]),
    );
    return presets.map((preset) => {
      const existing = storedByCode.get(preset.code);
      if (!existing) return preset;
      return {
        ...preset,
        id: existing.id,
        validFrom: existing.validFrom || preset.validFrom,
        isLocked: true,
      };
    });
  }

  // XX (Other country): merge editable rateTable into preset codes + include any custom codes
  const storedByCode = new Map(
    storedCodes.filter((c) => !c.isArchived).map((c) => [c.code.toUpperCase(), c]),
  );
  const mergedPresets = presets.map((preset) => {
    const existing = storedByCode.get(preset.code.toUpperCase());
    const effectiveRate =
      profile.other?.rateTable && preset.code === "STD"
        ? profile.other.rateTable.standard
        : profile.other?.rateTable && preset.code === "RED"
          ? profile.other.rateTable.reduced
          : profile.other?.rateTable && preset.code === "ZERO"
            ? profile.other.rateTable.zero
            : profile.other?.rateTable && preset.code === "EXEMPT"
              ? profile.other.rateTable.exempt
              : (existing?.customRate ?? existing?.rate ?? preset.rate);
    return {
      ...preset,
      id: existing?.id ?? preset.id,
      rate: Number(effectiveRate),
      customRate: Number(effectiveRate),
      isLocked: false,
    };
  });

  const customOnly = storedCodes.filter(
    (c) => !c.isArchived && !presetCodeSet.has(c.code.toUpperCase()) && !c.presetRuleId,
  );
  return [...mergedPresets, ...customOnly];
}

export function createDefaultBusinessTaxProfile(
  businessId: string,
  overrides: Partial<BusinessTaxProfile> = {},
): BusinessTaxProfile {
  const countryCode = overrides.countryCode ?? "PH";
  const pack = getCountryPack(countryCode);
  const taxStatus = overrides.taxStatus ?? pack.defaultTaxStatus;
  const regime = defaultRegimeForCountryAndStatus(countryCode, taxStatus);
  const defaultTitle =
    pack.invoiceTitleMode === "computed_sg"
      ? taxStatus === "gst_registered"
        ? "Tax invoice"
        : "Invoice"
      : (pack.invoiceTitleOptions[0]?.value ?? "Invoice");

  const profile: BusinessTaxProfile = {
    businessId,
    countryCode,
    legalEntityName: "",
    tin: "",
    tinBranchCode: countryCode === "PH" ? "000" : "",
    rdoCode: "",
    registeredAddress: "",
    regimeId: regime?.id ?? null,
    taxStatus,
    statusEffectiveFrom: new Date().toISOString().slice(0, 10),
    priceIncludesTax: overrides.priceIncludesTax ?? pack.defaultPriceIncludesTax,
    roundingMode: overrides.roundingMode ?? pack.defaultRoundingMode,
    defaultSalesTaxCodeId: null,
    defaultPurchaseTaxCodeId: null,
    isWithholdingAgent: false,
    enabledWithholdingCategoryIds: [],
    statutoryDiscountConfig:
      countryCode === "PH"
        ? {
            senior_citizen: {
              enabled: true,
              rate: pack.statutoryConfig.scPwdDiscountRate ?? 20,
              vatTreatment: "eligible_items_exempt",
              requireTin: false,
            },
            pwd: {
              enabled: true,
              rate: pack.statutoryConfig.scPwdDiscountRate ?? 20,
              vatTreatment: "eligible_items_exempt",
              requireTin: false,
            },
          }
        : {},
    numberSeriesConfig: {
      salesInvoicePrefix: pack.defaultSalesPrefix,
      officialReceiptPrefix: countryCode === "PH" ? "OR-" : undefined,
      purchaseOrderPrefix: "PO-",
      returnPrefix: "RET-",
      nextSalesSequence: 1,
    },
    invoiceTemplateConfig: {
      title: defaultTitle,
      showVatBreakdown: pack.invoiceRequirements.requiresVatBreakdown,
    },
    eisConfig: {
      enabled: false,
      hasPtiPermit: false,
      ptiNumber: "",
      casPermitNumber: "",
      eisCertificationStatus: "not_applied",
      eisCertificationDueDate: "",
      rmc982026Deadline: pack.statutoryConfig.eisDeadlineDate ?? "2026-12-31",
    },
    sg: countryCode === "SG" ? createDefaultSgSettings() : undefined,
    us: countryCode === "US" ? createDefaultUsSettings() : undefined,
    other:
      countryCode === "XX"
        ? createDefaultOtherSettings({
            standard: pack.statutoryConfig.standardRate ?? 10,
            reduced: pack.statutoryConfig.defaultReducedRate ?? 5,
            zero: 0,
            exempt: 0,
          })
        : undefined,
    ...overrides,
  };

  if (!overrides.invoiceTemplateConfig?.title) {
    profile.invoiceTemplateConfig.title = resolveInvoiceTitleForPack(profile);
  }
  return profile;
}

/**
 * Clears all pack-specific fields from the previous country and loads defaults for targetCountry,
 * preserving only shared legal identity fields.
 */
export function applyCountryPackSwitch(
  current: BusinessTaxProfile,
  targetCountry: CountryCode,
  regimes: TaxRegime[] = SEEDED_REGIMES,
): BusinessTaxProfile {
  const fresh = createDefaultBusinessTaxProfile(current.businessId, {
    countryCode: targetCountry,
    legalEntityName: current.legalEntityName,
    registeredAddress: current.registeredAddress,
    statusEffectiveFrom: current.statusEffectiveFrom,
  });
  const regime = defaultRegimeForCountryAndStatus(targetCountry, fresh.taxStatus, regimes);
  return {
    ...fresh,
    id: current.id,
    regimeId: regime?.id ?? fresh.regimeId,
  };
}

/**
 * Strips any fields that do not belong to the active country pack so old-pack values
 * are never saved or transmitted after switching.
 */
export function sanitizeProfileForSave(profile: BusinessTaxProfile): BusinessTaxProfile {
  const pack = getCountryPack(profile.countryCode);
  const validStatus = pack.statuses.some((s) => s.value === profile.taxStatus)
    ? profile.taxStatus
    : pack.defaultTaxStatus;
  const resolvedTitle = resolveInvoiceTitleForPack({ ...profile, taxStatus: validStatus });

  const base: BusinessTaxProfile = {
    id: profile.id,
    businessId: profile.businessId,
    countryCode: pack.countryCode,
    legalEntityName: profile.legalEntityName.trim(),
    tin: "",
    tinBranchCode: "",
    rdoCode: "",
    registeredAddress: profile.registeredAddress.trim(),
    regimeId:
      profile.regimeId ??
      defaultRegimeForCountryAndStatus(pack.countryCode, validStatus)?.id ??
      null,
    taxStatus: validStatus,
    statusEffectiveFrom: profile.statusEffectiveFrom,
    priceIncludesTax: !!profile.priceIncludesTax,
    roundingMode: profile.roundingMode === "document" ? "document" : "line",
    defaultSalesTaxCodeId: profile.defaultSalesTaxCodeId || null,
    defaultPurchaseTaxCodeId: profile.defaultPurchaseTaxCodeId || null,
    isWithholdingAgent: false,
    eightPercentIncomeTaxOption: false,
    enabledWithholdingCategoryIds: [],
    statutoryDiscountConfig: {},
    numberSeriesConfig: {
      salesInvoicePrefix:
        profile.numberSeriesConfig?.salesInvoicePrefix?.trim() || pack.defaultSalesPrefix,
      purchaseOrderPrefix: profile.numberSeriesConfig?.purchaseOrderPrefix || "PO-",
      returnPrefix: profile.numberSeriesConfig?.returnPrefix || "RET-",
      nextSalesSequence: profile.numberSeriesConfig?.nextSalesSequence ?? 1,
      ...(pack.countryCode === "PH"
        ? { officialReceiptPrefix: profile.numberSeriesConfig?.officialReceiptPrefix || "OR-" }
        : {}),
    },
    invoiceTemplateConfig: {
      title: resolvedTitle,
      showVatBreakdown: pack.invoiceRequirements.requiresVatBreakdown,
      ...(pack.countryCode === "XX" && profile.invoiceTemplateConfig?.legalWording?.trim()
        ? { legalWording: profile.invoiceTemplateConfig.legalWording.trim() }
        : {}),
    },
    eisConfig: {
      enabled: false,
      hasPtiPermit: false,
      ptiNumber: "",
      casPermitNumber: "",
      eisCertificationStatus: "not_applied",
      eisCertificationDueDate: "",
      rmc982026Deadline: pack.statutoryConfig.eisDeadlineDate ?? "2026-12-31",
    },
  };

  if (pack.countryCode === "PH") {
    const inv =
      profile.invoiceTemplateConfig ?? ({} as BusinessTaxProfile["invoiceTemplateConfig"]);
    const trimOpt = (v?: string) => {
      const t = (v ?? "").trim();
      return t ? t : undefined;
    };
    const legalWording = trimOpt(inv.legalWording);
    const posPtuNo = trimOpt(inv.posPtuNo);
    const posPtuDateIssued = trimOpt(inv.posPtuDateIssued);
    const posPtuValidUntil = trimOpt(inv.posPtuValidUntil);
    const machineIdNo = trimOpt(inv.machineIdNo);
    const posSerialNo = trimOpt(inv.posSerialNo);
    const posSupplierName = trimOpt(inv.posSupplierName);
    const posSupplierAddress = trimOpt(inv.posSupplierAddress);
    const posSupplierTin = trimOpt(inv.posSupplierTin);
    const posAccreditationNo = trimOpt(inv.posAccreditationNo);
    const posAccreditationDateIssued = trimOpt(inv.posAccreditationDateIssued);
    const posAccreditationValidUntil = trimOpt(inv.posAccreditationValidUntil);
    const acknowledgementCertificateNo = trimOpt(inv.acknowledgementCertificateNo);
    const acknowledgementCertificateDate = trimOpt(inv.acknowledgementCertificateDate);

    base.invoiceTemplateConfig = {
      ...base.invoiceTemplateConfig,
      ...(legalWording ? { legalWording } : {}),
      ...(posPtuNo ? { posPtuNo } : {}),
      ...(posPtuDateIssued ? { posPtuDateIssued } : {}),
      ...(posPtuValidUntil ? { posPtuValidUntil } : {}),
      ...(machineIdNo ? { machineIdNo } : {}),
      ...(posSerialNo ? { posSerialNo } : {}),
      ...(posSupplierName ? { posSupplierName } : {}),
      ...(posSupplierAddress ? { posSupplierAddress } : {}),
      ...(posSupplierTin ? { posSupplierTin } : {}),
      ...(posAccreditationNo ? { posAccreditationNo } : {}),
      ...(posAccreditationDateIssued ? { posAccreditationDateIssued } : {}),
      ...(posAccreditationValidUntil ? { posAccreditationValidUntil } : {}),
      ...(acknowledgementCertificateNo ? { acknowledgementCertificateNo } : {}),
      ...(acknowledgementCertificateDate ? { acknowledgementCertificateDate } : {}),
    };
    base.tin = (profile.tin ?? "").trim();
    base.tinBranchCode = (profile.tinBranchCode ?? "").trim();
    base.rdoCode = (profile.rdoCode ?? "").trim();
    base.isWithholdingAgent = !!profile.isWithholdingAgent;
    base.eightPercentIncomeTaxOption =
      validStatus === "non_vat" ? !!profile.eightPercentIncomeTaxOption : false;
    base.enabledWithholdingCategoryIds = base.isWithholdingAgent
      ? [...(profile.enabledWithholdingCategoryIds ?? [])]
      : [];
    base.statutoryDiscountConfig =
      Object.keys(profile.statutoryDiscountConfig ?? {}).length > 0
        ? profile.statutoryDiscountConfig
        : createDefaultBusinessTaxProfile(profile.businessId, { countryCode: "PH" })
            .statutoryDiscountConfig;
    base.eisConfig = {
      enabled: !!profile.eisConfig?.enabled,
      hasPtiPermit: !!profile.eisConfig?.hasPtiPermit,
      ptiNumber: (profile.eisConfig?.ptiNumber ?? "").trim(),
      casPermitNumber: (profile.eisConfig?.casPermitNumber ?? "").trim(),
      eisCertificationStatus: profile.eisConfig?.eisCertificationStatus ?? "not_applied",
      eisCertificationDueDate: profile.eisConfig?.eisCertificationDueDate ?? "",
      rmc982026Deadline: pack.statutoryConfig.eisDeadlineDate ?? "2026-12-31",
    };
    return base;
  }

  if (pack.countryCode === "SG") {
    const sg = profile.sg ?? createDefaultSgSettings();
    const isGstReg = validStatus === "gst_registered";
    base.sg = {
      uen: sg.uen.trim(),
      gstRegistrationNumber: isGstReg ? sg.gstRegistrationNumber.trim() : "",
      invoiceNow: isGstReg
        ? {
            providerName: sg.invoiceNow?.providerName?.trim() ?? "",
            peppolId: sg.invoiceNow?.peppolId?.trim() ?? "",
            startDate: sg.invoiceNow?.startDate ?? "",
            status: sg.invoiceNow?.status ?? "not_registered",
          }
        : {
            providerName: "",
            peppolId: "",
            startDate: "",
            status: "not_registered",
          },
    };
    return base;
  }

  if (pack.countryCode === "US") {
    const us = profile.us ?? createDefaultUsSettings();
    base.us = {
      ein: us.ein.trim(),
      homeState: us.homeState.trim().toUpperCase(),
      permits: (us.permits ?? []).map((p) => ({
        id: p.id,
        state: p.state.trim().toUpperCase(),
        permitNumber: p.permitNumber.trim(),
        effectiveDate: p.effectiveDate,
      })),
      calculateTaxByShipTo: !!us.calculateTaxByShipTo,
      track1099Vendors: !!us.track1099Vendors,
    };
    return base;
  }

  // XX (Other country)
  const other = profile.other ?? createDefaultOtherSettings();
  base.other = {
    vatGstNumber: other.vatGstNumber.trim(),
    jurisdictionName: other.jurisdictionName.trim(),
    rateTable: {
      standard: Number(other.rateTable?.standard ?? 10),
      reduced: Number(other.rateTable?.reduced ?? 5),
      zero: Number(other.rateTable?.zero ?? 0),
      exempt: Number(other.rateTable?.exempt ?? 0),
    },
    reverseCharge: !!other.reverseCharge,
    optionalEInvoiceId: other.optionalEInvoiceId.trim(),
  };
  return base;
}

export function buildSanitizedTaxProfilePayload(profileInput: BusinessTaxProfile) {
  const profile = sanitizeProfileForSave(profileInput);
  const pack = getCountryPack(profile.countryCode);

  const dbEisConfig =
    profile.countryCode === "PH"
      ? profile.eisConfig
      : profile.countryCode === "SG"
        ? { sg: profile.sg }
        : profile.countryCode === "US"
          ? { us: profile.us }
          : { other: profile.other };

  // Keep Postgres trigger `guard_business_tax_profile` happy when XX is Registered (`vat_registered`)
  const dbTin =
    profile.countryCode === "PH"
      ? profile.tin || null
      : profile.countryCode === "XX" && profile.taxStatus === "vat_registered"
        ? profile.other?.vatGstNumber || null
        : null;

  return {
    sanitized: profile,
    pack,
    dbPayload: {
      business_id: profile.businessId,
      country_code: profile.countryCode,
      legal_entity_name: profile.legalEntityName,
      tin: dbTin,
      tin_branch_code: profile.countryCode === "PH" ? profile.tinBranchCode || null : null,
      rdo_code: profile.countryCode === "PH" ? profile.rdoCode || null : null,
      registered_address: profile.registeredAddress || null,
      regime_id: profile.regimeId || null,
      tax_status: profile.taxStatus,
      status_effective_from: profile.statusEffectiveFrom,
      price_includes_tax: profile.priceIncludesTax,
      rounding_mode: profile.roundingMode,
      default_sales_tax_code_id:
        profile.defaultSalesTaxCodeId && !profile.defaultSalesTaxCodeId.startsWith("preset-")
          ? profile.defaultSalesTaxCodeId
          : null,
      default_purchase_tax_code_id:
        profile.defaultPurchaseTaxCodeId && !profile.defaultPurchaseTaxCodeId.startsWith("preset-")
          ? profile.defaultPurchaseTaxCodeId
          : null,
      is_withholding_agent: profile.countryCode === "PH" ? profile.isWithholdingAgent : false,
      enabled_withholding_category_ids:
        profile.countryCode === "PH" ? profile.enabledWithholdingCategoryIds : [],
      statutory_discount_config:
        profile.countryCode === "PH"
          ? {
              ...profile.statutoryDiscountConfig,
              eightPercentIncomeTaxOption:
                profile.taxStatus === "non_vat" ? !!profile.eightPercentIncomeTaxOption : false,
            }
          : {},
      number_series_config: profile.numberSeriesConfig,
      invoice_template_config: profile.invoiceTemplateConfig,
      eis_config: dbEisConfig,
    },
  };
}

/**
 * Reconciles `business_tax_profiles` and `business_compliance` status flags so a Non-VAT or
 * VAT-exempt business recorded in `business_compliance` is never accidentally promoted to VAT-registered
 * by a stale/default profile row (while still honoring whichever record was explicitly updated more recently).
 */
export function reconcileTaxStatusWithCompliance(input: {
  countryCode: CountryCode;
  profileRow?: {
    tax_status?: unknown;
    eis_config?: unknown;
    updated_at?: unknown;
  } | null;
  complianceRow?: {
    vat_registration_type?: unknown;
    is_vat_registered?: unknown;
    updated_at?: unknown;
  } | null;
}): TaxStatus {
  const pack = getCountryPack(input.countryCode);
  const pRow = input.profileRow ?? null;
  const compRow = input.complianceRow ?? null;

  const rawEis = (pRow?.eis_config ?? {}) as Record<string, unknown>;
  const pendingStatus =
    typeof rawEis.pendingOnboardingTaxStatus === "string"
      ? (rawEis.pendingOnboardingTaxStatus.trim() as TaxStatus)
      : undefined;
  const validPendingStatus =
    pendingStatus && pack.statuses.some((s) => s.value === pendingStatus)
      ? pendingStatus
      : undefined;

  const rawProfStatus =
    typeof pRow?.tax_status === "string" ? (pRow.tax_status.trim() as TaxStatus) : undefined;
  const validProfStatus =
    rawProfStatus && pack.statuses.some((s) => s.value === rawProfStatus)
      ? rawProfStatus
      : undefined;
  const profileStatus = validPendingStatus ?? validProfStatus;

  let complianceStatus: TaxStatus | undefined;
  if (compRow) {
    const vatType = String(compRow.vat_registration_type ?? "")
      .trim()
      .toLowerCase();
    if (vatType === "vat_exempt" || vatType === "exempt") {
      complianceStatus = pack.statuses.some((s) => s.value === "exempt")
        ? "exempt"
        : pack.defaultTaxStatus;
    } else if (
      vatType === "non_vat" ||
      (compRow.is_vat_registered === false && vatType !== "vat")
    ) {
      complianceStatus =
        input.countryCode === "PH"
          ? "non_vat"
          : input.countryCode === "SG"
            ? "non_gst"
            : input.countryCode === "US"
              ? "not_collecting"
              : "not_registered";
    } else if (vatType === "vat" || compRow.is_vat_registered === true) {
      complianceStatus =
        input.countryCode === "PH"
          ? "vat_registered"
          : input.countryCode === "SG"
            ? "gst_registered"
            : input.countryCode === "US"
              ? "sales_tax_registered"
              : "vat_registered";
    }
  }

  if (profileStatus && complianceStatus && profileStatus !== complianceStatus) {
    const isComplianceNonVatOrExempt =
      complianceStatus === "non_vat" ||
      complianceStatus === "exempt" ||
      complianceStatus === "non_gst" ||
      complianceStatus === "not_collecting" ||
      complianceStatus === "not_registered";
    if (isComplianceNonVatOrExempt) {
      return complianceStatus;
    }
    const pUpdated = typeof pRow?.updated_at === "string" ? pRow.updated_at : "";
    const cUpdated = typeof compRow?.updated_at === "string" ? compRow.updated_at : "";
    if (cUpdated && pUpdated && cUpdated !== pUpdated) {
      return cUpdated > pUpdated ? complianceStatus : profileStatus;
    }
  }

  return profileStatus ?? complianceStatus ?? pack.defaultTaxStatus;
}
