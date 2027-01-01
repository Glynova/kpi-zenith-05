import { dec } from "../decimal";
import type {
  GstLocalizationModule,
  JurisdictionNode,
  TaxRateComponentRule,
  TaxRateVersion,
} from "../types";

const IN_SOURCE_URL = "https://cbic-gst.gov.in/";
const IN_VERIFIED_AT = "2026-04-01";

const IN_STATES_AND_UTS: JurisdictionNode[] = [
  {
    code: "IN-AN",
    name: "Andaman & Nicobar Islands",
    level: "union_territory",
    hasLegislature: false,
    authorityAcronym: "CBIC",
  },
  {
    code: "IN-AP",
    name: "Andhra Pradesh",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-AR",
    name: "Arunachal Pradesh",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-AS",
    name: "Assam",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-BR",
    name: "Bihar",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-CH",
    name: "Chandigarh",
    level: "union_territory",
    hasLegislature: false,
    authorityAcronym: "CBIC",
  },
  {
    code: "IN-CT",
    name: "Chhattisgarh",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-DN",
    name: "Dadra & Nagar Haveli and Daman & Diu",
    level: "union_territory",
    hasLegislature: false,
    authorityAcronym: "CBIC",
  },
  {
    code: "IN-DL",
    name: "Delhi (NCT)",
    level: "union_territory",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-GA",
    name: "Goa",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-GJ",
    name: "Gujarat",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-HR",
    name: "Haryana",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-HP",
    name: "Himachal Pradesh",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-JK",
    name: "Jammu & Kashmir",
    level: "union_territory",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-JH",
    name: "Jharkhand",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-KA",
    name: "Karnataka",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-KL",
    name: "Kerala",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-LA",
    name: "Ladakh",
    level: "union_territory",
    hasLegislature: false,
    authorityAcronym: "CBIC",
  },
  {
    code: "IN-LD",
    name: "Lakshadweep",
    level: "union_territory",
    hasLegislature: false,
    authorityAcronym: "CBIC",
  },
  {
    code: "IN-MP",
    name: "Madhya Pradesh",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-MH",
    name: "Maharashtra",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-MN",
    name: "Manipur",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-ML",
    name: "Meghalaya",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-MZ",
    name: "Mizoram",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-NL",
    name: "Nagaland",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-OR",
    name: "Odisha",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-PY",
    name: "Puducherry",
    level: "union_territory",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-PB",
    name: "Punjab",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-RJ",
    name: "Rajasthan",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-SK",
    name: "Sikkim",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-TN",
    name: "Tamil Nadu",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-TG",
    name: "Telangana",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-TR",
    name: "Tripura",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-UP",
    name: "Uttar Pradesh",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-UT",
    name: "Uttarakhand",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
  {
    code: "IN-WB",
    name: "West Bengal",
    level: "state",
    hasLegislature: true,
    authorityAcronym: "CBIC/State",
  },
];

const IN_NODE_MAP = new Map(IN_STATES_AND_UTS.map((n) => [n.code, n]));

const IN_SEED_RATES: TaxRateVersion[] = [
  {
    id: "in-std-18-v1",
    countryCode: "IN",
    jurisdictionCode: "IN",
    supplyType: "all",
    classification: "standard_rated",
    ratePercent: "18",
    components: [
      { componentCode: "IGST", ratePercent: "18", creditable: true, labelOverride: "GST (18%)" },
    ],
    effectiveFrom: "2017-07-01",
    effectiveTo: null,
    version: 1,
    label: "India Standard GST Slab (18% — splits to 9%+9% intra-state)",
    sourceUrl: IN_SOURCE_URL,
    lastVerifiedAt: IN_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "in-reduced-5-v1",
    countryCode: "IN",
    jurisdictionCode: "IN",
    supplyType: "all",
    classification: "reduced_rated",
    ratePercent: "5",
    components: [
      { componentCode: "IGST", ratePercent: "5", creditable: true, labelOverride: "GST (5%)" },
    ],
    effectiveFrom: "2017-07-01",
    effectiveTo: null,
    version: 1,
    label: "India Reduced GST Slab (5% — splits to 2.5%+2.5% intra-state)",
    sourceUrl: IN_SOURCE_URL,
    lastVerifiedAt: IN_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "in-demerit-40-v1",
    countryCode: "IN",
    jurisdictionCode: "IN",
    supplyType: "all",
    classification: "special_levy",
    ratePercent: "40",
    components: [
      {
        componentCode: "IGST",
        ratePercent: "40",
        creditable: false,
        labelOverride: "Special/Demerit GST (40%)",
      },
    ],
    effectiveFrom: "2025-09-22",
    effectiveTo: null,
    version: 1,
    label: "India Special Demerit / Luxury Slab (40% — confirm per HSN)",
    sourceUrl: IN_SOURCE_URL,
    lastVerifiedAt: IN_VERIFIED_AT,
    verificationStatus: "requires_review",
    approvalStatus: "approved",
    reviewNotes:
      "Verify exact HSN/SAC eligibility and Cess replacement rules against latest CBIC notification.",
  },
  {
    id: "in-zero-export-v1",
    countryCode: "IN",
    jurisdictionCode: "IN",
    supplyType: "all",
    classification: "export_tax",
    transactionScope: "export",
    ratePercent: "0",
    components: [
      {
        componentCode: "IGST",
        ratePercent: "0",
        creditable: true,
        labelOverride: "Zero-rated Export",
      },
    ],
    effectiveFrom: "2017-07-01",
    effectiveTo: null,
    version: 1,
    label: "India Zero-rated Export (0%, ITC allowed)",
    sourceUrl: IN_SOURCE_URL,
    lastVerifiedAt: IN_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "in-exempt-v1",
    countryCode: "IN",
    jurisdictionCode: "IN",
    supplyType: "all",
    classification: "exempt",
    ratePercent: "0",
    components: [
      {
        componentCode: "IGST",
        ratePercent: "0",
        creditable: false,
        labelOverride: "Exempt / Nil-rated",
      },
    ],
    effectiveFrom: "2017-07-01",
    effectiveTo: null,
    version: 1,
    label: "India Exempt / Nil-rated Supply (0%, no ITC)",
    sourceUrl: IN_SOURCE_URL,
    lastVerifiedAt: IN_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
  {
    id: "in-composition-v1",
    countryCode: "IN",
    jurisdictionCode: "IN",
    supplyType: "all",
    classification: "composition",
    ratePercent: "0",
    components: [],
    effectiveFrom: "2017-07-01",
    effectiveTo: null,
    version: 1,
    label: "India Composition Scheme (no tax charged on invoice, no ITC)",
    sourceUrl: IN_SOURCE_URL,
    lastVerifiedAt: IN_VERIFIED_AT,
    verificationStatus: "verified_official",
    approvalStatus: "approved",
  },
];

export const indiaGstModule: GstLocalizationModule = {
  definition: {
    countryCode: "IN",
    countryName: "India",
    flag: "🇮🇳",
    configurationTitle: "GST Configuration (CGST / SGST / UTGST / IGST)",
    officialTaxTerminology: "Goods and Services Tax (CGST / SGST / UTGST / IGST)",
    isGstPrimary: true,
    primaryRegime: "gst",
    supportedRegimes: ["gst", "excise"],
    currencyCode: "INR",
    currencySymbol: "₹",
    defaultPricingMode: "exclusive",
    defaultRoundingMode: "HALF_UP",
    defaultRoundingGranularity: "line",
    registrationThresholdNote:
      "Mandatory registration varies by state/supply (commonly ₹40L goods / ₹20L services; ₹20L/₹10L special category states). E-invoicing mandatory when AATO > ₹5 crore.",
    supportsUsStyleLocalTax: false,
    supportsMultiRegistration: true,
    supportsCompositionScheme: true,
    supportsReverseCharge: true,
    supportsHsnSac: true,
    taxAuthority: {
      name: "Central Board of Indirect Taxes and Customs (GST Council)",
      acronym: "CBIC",
      officialUrl: IN_SOURCE_URL,
      lastVerifiedAt: IN_VERIFIED_AT,
      verificationStatus: "verified_official",
      notes:
        "Enforces strict mutual exclusion: intra-state uses CGST+SGST (or CGST+UTGST in UTs without legislature); inter-state/imports use IGST. Never combine CGST/SGST with IGST.",
    },
    registrationIdentifiers: [
      {
        key: "gstin",
        label: "GSTIN (15-character)",
        placeholder: "27AABCU9603R1ZM",
        helpText: "State-specific 15-character Goods and Services Tax Identification Number.",
        pattern: "^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$",
        patternHint: "15-char GSTIN (e.g. 27AABCU9603R1ZM)",
        requiredForRegistered: true,
        appliesTo: "all",
      },
    ],
    jurisdictions: IN_STATES_AND_UTS,
    classifications: [
      {
        code: "standard_rated",
        label: "Standard GST (18%)",
        legalTerm: "Taxable supply",
        description: "Auto-splits to CGST+SGST/UTGST intra-state, or IGST inter-state.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "GSTR-1 / 3B 3.1(a)",
      },
      {
        code: "reduced_rated",
        label: "Reduced GST (5%)",
        legalTerm: "Essential / merit slab",
        description: "Lower slab goods/services (e.g. 5%). Auto-splits intra-state vs inter-state.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "GSTR-1 / 3B 3.1(a)",
      },
      {
        code: "special_levy",
        label: "Special / Demerit Slab (40%)",
        legalTerm: "Special demerit slab",
        description:
          "Luxury/demerit goods (or item-override rates such as 3% gold, legacy 12%/28%).",
        chargesOutputTax: true,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "GSTR-1 / 3B 3.1(a)",
      },
      {
        code: "zero_rated",
        label: "Zero-rated (0%, ITC allowed)",
        legalTerm: "Zero-rated supply (SEZ / Export)",
        description: "Qualifying exports or SEZ supplies under LUT/Bond. ITC remains eligible.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "GSTR-3B 3.1(b)",
      },
      {
        code: "export_tax",
        label: "Export (Zero-rated)",
        legalTerm: "Export of goods/services",
        description: "International export treated as inter-state zero-rated supply.",
        chargesOutputTax: false,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "GSTR-3B 3.1(b)",
      },
      {
        code: "exempt",
        label: "Exempt / Nil-rated (no ITC)",
        legalTerm: "Exempt supply",
        description: "No GST charged and no Input Tax Credit allowed.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "GSTR-3B 3.1(c)",
      },
      {
        code: "reverse_charge",
        label: "Reverse Charge (RCM)",
        legalTerm: "Reverse Charge Mechanism",
        description: "Recipient pays GST liability directly under RCM.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "GSTR-3B 3.1(d)",
      },
      {
        code: "composition",
        label: "Composition Scheme",
        legalTerm: "Bill of Supply (Composition)",
        description: "Registered under Section 10; cannot collect GST separately or claim ITC.",
        chargesOutputTax: false,
        allowsInputTaxCredit: false,
        reportedOnReturn: true,
        returnBox: "CMP-08",
      },
      {
        code: "import_tax",
        label: "Import (IGST)",
        legalTerm: "Import of goods/services",
        description: "Subject to Integrated GST (IGST) — never CGST/SGST.",
        chargesOutputTax: true,
        allowsInputTaxCredit: true,
        reportedOnReturn: true,
        returnBox: "GSTR-3B 4(A)(1)",
      },
    ],
    components: [
      {
        code: "CGST",
        label: "Central GST (CGST)",
        level: "federal",
        regimeType: "gst",
        creditableByDefault: true,
        outputAccountCode: "2130-IN-CGST",
        outputAccountName: "Output CGST Payable",
        inputAccountCode: "1330-IN-CGST",
        inputAccountName: "Input CGST Credit",
      },
      {
        code: "SGST",
        label: "State GST (SGST)",
        level: "state",
        regimeType: "gst",
        creditableByDefault: true,
        outputAccountCode: "2131-IN-SGST",
        outputAccountName: "Output SGST Payable",
        inputAccountCode: "1331-IN-SGST",
        inputAccountName: "Input SGST Credit",
      },
      {
        code: "UTGST",
        label: "Union Territory GST (UTGST)",
        level: "territory",
        regimeType: "gst",
        creditableByDefault: true,
        outputAccountCode: "2132-IN-UTGST",
        outputAccountName: "Output UTGST Payable",
        inputAccountCode: "1332-IN-UTGST",
        inputAccountName: "Input UTGST Credit",
      },
      {
        code: "IGST",
        label: "Integrated GST (IGST)",
        level: "integrated",
        regimeType: "gst",
        creditableByDefault: true,
        outputAccountCode: "2133-IN-IGST",
        outputAccountName: "Output IGST Payable",
        inputAccountCode: "1333-IN-IGST",
        inputAccountName: "Input IGST Credit",
      },
      {
        code: "CESS",
        label: "GST Compensation Cess",
        level: "special",
        regimeType: "excise",
        creditableByDefault: false,
        outputAccountCode: "2134-IN-CESS",
        outputAccountName: "GST Compensation Cess Payable",
        inputAccountCode: "1334-IN-CESS",
        inputAccountName: "GST Cess Input Credit / Cost",
      },
    ],
    reportingCapabilities: [
      {
        code: "IN_GSTR1",
        name: "GSTR-1 (Outward Supplies)",
        frequency: "monthly",
        dueDayNote: "Monthly (11th) or quarterly under QRMP.",
        fields: [
          "B2B / B2C invoices",
          "HSN/SAC summary",
          "CGST/SGST/UTGST/IGST/Cess breakdown",
          "IRN/E-invoice status",
        ],
      },
      {
        code: "IN_GSTR3B",
        name: "GSTR-3B (Monthly Summary)",
        frequency: "monthly",
        dueDayNote: "Due 20th of following month (or staggered under QRMP).",
        fields: [
          "3.1(a) Outward taxable",
          "3.1(b) Zero-rated",
          "3.1(c) Exempt",
          "3.1(d) RCM liability",
          "4(A) Eligible ITC",
        ],
      },
    ],
    invoiceRequirements: {
      documentTitle: "Tax Invoice",
      correctionDocumentTitle: "Credit / Debit Note",
      eInvoicingNote:
        "Mandatory IRN via IRP for AATO > ₹5 crore in any FY since 2017-18. Taxpayers ≥ ₹10 crore must report invoices within 30 days.",
      eWayBillNote:
        "E-way bill readiness required for movement of goods exceeding statutory value thresholds (commonly ₹50,000).",
      requiredFields: [
        "Supplier & Recipient GSTIN (B2B)",
        "HSN code (goods) or SAC code (services)",
        "Place of supply (State/UT code)",
        "Separate CGST+SGST/UTGST or IGST (never combined)",
        "Reverse charge indicator (Y/N)",
        "IRN / QR code when e-invoicing applies",
      ],
    },
    effectiveFrom: "2017-07-01",
    moduleVersion: "1.0.0",
    seedRates: IN_SEED_RATES,
  },
  resolvePlaceOfSupply: (req) => {
    const destCountry = (req.destinationCountryCode ?? req.countryCode).toUpperCase();
    const isImport = Boolean(req.isImport);
    const isExport = Boolean(req.isExport || destCountry !== "IN");
    const origin = req.originJurisdictionCode.toUpperCase();
    const dest = req.destinationJurisdictionCode.toUpperCase();

    if (isImport) {
      return {
        jurisdictionCode: dest || "IN",
        authorityAcronym: "CBIC",
        isIntraState: false,
        isInterState: true,
        isCrossBorder: true,
        isImport: true,
        isExport: false,
        transactionScope: "import",
        ruleDescription: "Import into India: treated as inter-state supply subject to IGST only.",
      };
    }
    if (isExport) {
      return {
        jurisdictionCode: "IN",
        authorityAcronym: "CBIC",
        isIntraState: false,
        isInterState: true,
        isCrossBorder: true,
        isImport: false,
        isExport: true,
        transactionScope: "export",
        ruleDescription: "Export from India: zero-rated inter-state supply (no CGST/SGST).",
      };
    }
    const isIntraState = origin === dest;
    const node = IN_NODE_MAP.get(dest);
    const isUtWithoutLeg = Boolean(
      node?.level === "union_territory" && node.hasLegislature === false,
    );
    return {
      jurisdictionCode: dest,
      authorityAcronym: isUtWithoutLeg ? "CBIC" : "CBIC/State",
      isIntraState,
      isInterState: !isIntraState,
      isCrossBorder: false,
      isImport: false,
      isExport: false,
      transactionScope: isIntraState ? "intra_state" : "inter_state",
      ruleDescription: isIntraState
        ? isUtWithoutLeg
          ? `Intra-UT supply in ${node?.name ?? dest}: CGST + UTGST (no IGST).`
          : `Intra-state supply in ${node?.name ?? dest}: CGST + SGST (no IGST).`
        : `Inter-state supply (${origin} → ${dest}): IGST only (no CGST/SGST/UTGST).`,
    };
  },
  selectComponentsForLine: ({ req, line, pos, classification, rateVersion }) => {
    const warnings: string[] = [];
    if (req.isCompositionScheme || classification === "composition") {
      return {
        components: [],
        warnings: [
          "Composition Scheme: Issue a Bill of Supply without charging GST; no ITC allowed.",
        ],
      };
    }
    if (
      classification === "exempt" ||
      classification === "out_of_scope" ||
      classification === "zero_rated" ||
      classification === "export_tax"
    ) {
      return { components: [] };
    }

    const totalRateStr = line.itemRateOverride ?? rateVersion?.ratePercent ?? "18";
    const totalRate = dec(totalRateStr);
    const creditable =
      line.itcEligibleOverride !== undefined
        ? line.itcEligibleOverride
        : classification !== "special_levy";

    const components: TaxRateComponentRule[] = [];
    if (pos.isIntraState) {
      const destNode = IN_NODE_MAP.get(pos.jurisdictionCode);
      const isUtWithoutLeg = Boolean(
        destNode?.level === "union_territory" && destNode.hasLegislature === false,
      );
      const halfRate = totalRate.div("2", 6, "HALF_UP").toString();
      components.push({
        componentCode: "CGST",
        ratePercent: halfRate,
        creditable,
        labelOverride: `CGST (${halfRate}%)`,
      });
      components.push({
        componentCode: isUtWithoutLeg ? "UTGST" : "SGST",
        ratePercent: halfRate,
        creditable,
        labelOverride: `${isUtWithoutLeg ? "UTGST" : "SGST"} (${halfRate}%)`,
      });
    } else {
      components.push({
        componentCode: "IGST",
        ratePercent: totalRate.toString(),
        creditable,
        labelOverride: `IGST (${totalRate.toString()}%)`,
      });
    }

    if (line.cessRate && dec(line.cessRate).isPositive()) {
      components.push({
        componentCode: "CESS",
        ratePercent: dec(line.cessRate).toString(),
        creditable: false,
        labelOverride: `Compensation Cess (${dec(line.cessRate).toString()}%)`,
      });
    }

    if (!line.hsnOrSacCode) {
      warnings.push(
        `Missing ${line.supplyType === "goods" ? "HSN" : "SAC"} code on line "${line.description}".`,
      );
    }
    return { components, warnings };
  },
  evaluateComplianceFlags: (req, grossTotal) => {
    const flags: string[] = [];
    if (req.annualTurnover && dec(req.annualTurnover).gt("50000000")) {
      flags.push("CBIC: E-invoicing (IRN via IRP) is mandatory (AATO > ₹5 crore).");
    }
    if (req.annualTurnover && dec(req.annualTurnover).gte("100000000")) {
      flags.push("CBIC: 30-day e-invoice reporting window applies (AATO ≥ ₹10 crore).");
    }
    if (dec(grossTotal).gt("50000")) {
      flags.push("CBIC: Verify E-way bill applicability for goods movement (> ₹50,000 threshold).");
    }
    if (req.isCompositionScheme) {
      flags.push(
        "CBIC Composition Scheme: Issue 'Bill of Supply' — cannot collect GST separately.",
      );
    }
    return flags;
  },
};
