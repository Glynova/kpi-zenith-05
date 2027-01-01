import type { DecimalRoundingMode } from "./decimal";

export type IndirectTaxRegimeType =
  | "gst"
  | "vat"
  | "sales_tax"
  | "hst"
  | "pst"
  | "qst"
  | "sst"
  | "excise"
  | "percentage_tax"
  | "supplementary_duty"
  | "turnover_tax"
  | "other";

export type SupplyClassification =
  | "standard_rated"
  | "reduced_rated"
  | "zero_rated"
  | "gst_free"
  | "exempt"
  | "input_taxed"
  | "out_of_scope"
  | "reverse_charge"
  | "composition"
  | "import_tax"
  | "export_tax"
  | "special_levy";

export type TaxComponentCode =
  | "GST"
  | "HST"
  | "PST"
  | "QST"
  | "CGST"
  | "SGST"
  | "UTGST"
  | "IGST"
  | "CESS"
  | "VAT"
  | "SD"
  | "TURNOVER_TAX"
  | "SALES_TAX"
  | "SERVICE_TAX"
  | "EXCISE"
  | "PERCENTAGE_TAX"
  | "CUSTOM";

export type VerificationStatus = "verified_official" | "requires_review";

export type ApprovalStatus = "draft" | "pending_review" | "approved" | "rejected" | "superseded";

export type TransactionDirection = "sales" | "purchases";
export type SupplyType = "goods" | "services";
export type CounterpartyKind = "b2b" | "b2c" | "government" | "nonprofit";
export type PricingMode = "inclusive" | "exclusive";
export type RoundingGranularity = "line" | "document";

export interface TaxAuthorityInfo {
  name: string;
  acronym: string;
  officialUrl: string;
  lastVerifiedAt: string;
  verificationStatus: VerificationStatus;
  notes?: string;
}

export interface RegistrationIdDefinition {
  key: string;
  label: string;
  placeholder: string;
  helpText: string;
  pattern?: string;
  patternHint?: string;
  requiredForRegistered?: boolean;
  appliesTo?: "all" | "goods" | "services" | "provincial" | "federal";
}

export interface JurisdictionNode {
  code: string;
  name: string;
  level: "country" | "federal" | "state" | "province" | "territory" | "union_territory";
  authorityAcronym?: string;
  hasLegislature?: boolean;
  defaultRegime?: IndirectTaxRegimeType;
  parentCode?: string;
  notes?: string;
}

export interface ClassificationSpec {
  code: SupplyClassification;
  label: string;
  legalTerm: string;
  description: string;
  chargesOutputTax: boolean;
  allowsInputTaxCredit: boolean;
  reportedOnReturn: boolean;
  returnBox?: string;
}

export interface TaxComponentSpec {
  code: TaxComponentCode;
  label: string;
  level: "federal" | "state" | "provincial" | "territory" | "integrated" | "special";
  regimeType: IndirectTaxRegimeType;
  compoundOn?: TaxComponentCode[];
  creditableByDefault: boolean;
  outputAccountCode: string;
  outputAccountName: string;
  inputAccountCode: string;
  inputAccountName: string;
}

export interface ReportingCapabilitySpec {
  code: string;
  name: string;
  frequency: "monthly" | "quarterly" | "annual" | "per_transaction" | "varies";
  dueDayNote: string;
  fields: string[];
}

export interface InvoiceRequirementSpec {
  documentTitle: string;
  correctionDocumentTitle: string;
  thresholdAmount?: string;
  thresholdCurrency?: string;
  buyerIdThresholdAmount?: string;
  eInvoicingNote?: string;
  eWayBillNote?: string;
  requiredFields: string[];
}

export interface TaxRateComponentRule {
  componentCode: TaxComponentCode;
  ratePercent: string; // exact decimal string, e.g. "9.975"
  compoundOn?: TaxComponentCode[];
  creditable: boolean;
  labelOverride?: string;
}

export interface TaxRateVersion {
  id: string;
  countryCode: string;
  jurisdictionCode: string; // e.g. "AU", "CA-NS", "IN-MH", "PK-SRB", "BD"
  supplyType: "all" | SupplyType;
  classification: SupplyClassification;
  transactionScope?: "all" | "intra_state" | "inter_state" | "import" | "export";
  ratePercent: string; // total headline rate as exact decimal string
  components: TaxRateComponentRule[];
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null;
  version: number;
  label: string;
  sourceUrl: string;
  lastVerifiedAt: string;
  verificationStatus: VerificationStatus;
  approvalStatus: ApprovalStatus;
  reviewNotes?: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}

export interface TaxRateChangeRequest {
  id: string;
  businessId: string;
  rateVersionId: string;
  countryCode: string;
  jurisdictionCode: string;
  proposedRatePercent: string;
  proposedComponents: TaxRateComponentRule[];
  effectiveFrom: string;
  reason: string;
  sourceUrl: string;
  status: "pending_review" | "approved" | "rejected";
  requestedBy: string;
  requestedAt: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string;
}

export interface TenantTaxRegistration {
  id: string;
  businessId: string;
  countryCode: string;
  locationCode?: string;
  jurisdictionCode: string;
  authorityAcronym: string;
  registrationType: "primary" | "goods" | "services" | "provincial" | "ovr" | "composition";
  identifierKey: string;
  identifierValue: string;
  effectiveFrom: string;
  isActive: boolean;
  notes?: string;
}

export interface CountryRegimeDefinition {
  countryCode: string;
  countryName: string;
  flag: string;
  configurationTitle: string;
  officialTaxTerminology: string;
  isGstPrimary: boolean;
  primaryRegime: IndirectTaxRegimeType;
  supportedRegimes: IndirectTaxRegimeType[];
  currencyCode: string;
  currencySymbol: string;
  defaultPricingMode: PricingMode;
  defaultRoundingMode: DecimalRoundingMode;
  defaultRoundingGranularity: RoundingGranularity;
  registrationThresholdNote: string;
  supportsUsStyleLocalTax: false;
  supportsMultiRegistration: boolean;
  supportsCompositionScheme?: boolean;
  supportsReverseCharge?: boolean;
  supportsOvr?: boolean;
  supportsHsnSac?: boolean;
  taxAuthority: TaxAuthorityInfo;
  registrationIdentifiers: RegistrationIdDefinition[];
  jurisdictions: JurisdictionNode[];
  classifications: ClassificationSpec[];
  components: TaxComponentSpec[];
  reportingCapabilities: ReportingCapabilitySpec[];
  invoiceRequirements: InvoiceRequirementSpec;
  effectiveFrom: string;
  moduleVersion: string;
  seedRates: TaxRateVersion[];
}

export interface GstCalculationLineInput {
  lineId: string;
  description: string;
  supplyType: SupplyType;
  quantity: string; // exact decimal string
  unitAmount: string; // exact decimal string
  discountAmount?: string; // exact decimal string
  classification?: SupplyClassification;
  taxCodeOverride?: string;
  hsnOrSacCode?: string;
  supplementaryDutyRate?: string; // optional BD SD rate %
  cessRate?: string; // optional IN Compensation Cess rate %
  itcEligibleOverride?: boolean;
  isPartiallyExemptRecipient?: boolean;
  itemRateOverride?: string;
  customComponentsOverride?: TaxRateComponentRule[];
}

export interface GstCalculationRequest {
  businessId: string;
  countryCode: string;
  documentDate: string; // YYYY-MM-DD
  direction: TransactionDirection;
  pricingMode: PricingMode;
  roundingMode?: DecimalRoundingMode;
  roundingGranularity?: RoundingGranularity;
  currencyCode?: string;
  originJurisdictionCode: string;
  destinationJurisdictionCode: string;
  destinationCountryCode?: string;
  counterpartyKind: CounterpartyKind;
  customerExempt?: boolean;
  isReverseCharge?: boolean;
  isCompositionScheme?: boolean;
  isImport?: boolean;
  isExport?: boolean;
  isLowValueGoods?: boolean; // e.g. SG OVR LVG <= S$400
  annualTurnover?: string; // optional exact decimal string for threshold checks
  globalTurnover?: string;
  localB2cTurnover?: string;
  isPartiallyExemptBusiness?: boolean;
  lines: GstCalculationLineInput[];
  approvedRateVersions?: TaxRateVersion[];
}

export interface GstCalculatedComponent {
  code: TaxComponentCode;
  label: string;
  ratePercent: string;
  taxableBase: string;
  taxAmount: string;
  creditableAmount: string;
  nonCreditableAmount: string;
  isReverseCharge: boolean;
  isCompound: boolean;
  outputAccountCode: string;
  outputAccountName: string;
  inputAccountCode: string;
  inputAccountName: string;
}

export interface GstCalculatedLine {
  lineId: string;
  description: string;
  supplyType: SupplyType;
  classification: SupplyClassification;
  legalTerm: string;
  resolutionLayer:
    | "transaction_override"
    | "customer_exemption"
    | "composition_scheme"
    | "item_classification"
    | "place_of_supply"
    | "country_baseline";
  jurisdictionCode: string;
  authorityAcronym: string;
  placeOfSupplyRule: string;
  netAmount: string;
  taxAmount: string;
  grossAmount: string;
  itcClaimableAmount: string;
  nonCreditableTaxAmount: string;
  effectiveRatePercent: string;
  isReverseCharge: boolean;
  hsnOrSacCode?: string;
  returnBox?: string;
  rateVersionIds: string[];
  components: GstCalculatedComponent[];
  warnings: string[];
}

export interface GstJournalLine {
  accountCode: string;
  accountName: string;
  debit: string;
  credit: string;
  memo: string;
  componentCode?: TaxComponentCode;
}

export interface GstCalculationResult {
  businessId: string;
  countryCode: string;
  currencyCode: string;
  documentDate: string;
  direction: TransactionDirection;
  pricingMode: PricingMode;
  roundingMode: DecimalRoundingMode;
  roundingGranularity: RoundingGranularity;
  regimeType: IndirectTaxRegimeType;
  originJurisdictionCode: string;
  destinationJurisdictionCode: string;
  isCrossBorder: boolean;
  isIntraState: boolean;
  isInterState: boolean;
  isImport: boolean;
  isExport: boolean;
  isReverseCharge: boolean;
  isCompositionScheme: boolean;
  netTotal: string;
  taxTotal: string;
  grossTotal: string;
  itcTotal: string;
  nonCreditableTaxTotal: string;
  componentTotals: Array<{
    code: TaxComponentCode;
    label: string;
    taxAmount: string;
    creditableAmount: string;
    nonCreditableAmount: string;
  }>;
  lines: GstCalculatedLine[];
  journalLines: GstJournalLine[];
  isJournalBalanced: boolean;
  complianceFlags: string[];
  warnings: string[];
  localizationModuleVersion: string;
}

export interface GstDocumentSnapshot {
  id: string;
  businessId: string;
  documentNumber: string;
  documentType: "sale" | "invoice" | "receipt" | "purchase" | "credit_note" | "checkout";
  documentDate: string;
  countryCode: string;
  currencyCode: string;
  direction: TransactionDirection;
  regimeType: IndirectTaxRegimeType;
  localizationModuleVersion: string;
  netTotal: string;
  taxTotal: string;
  grossTotal: string;
  itcTotal: string;
  nonCreditableTaxTotal: string;
  isReverseCharge: boolean;
  isCompositionScheme: boolean;
  originJurisdictionCode: string;
  destinationJurisdictionCode: string;
  components: GstCalculationResult["componentTotals"];
  rateVersionIds: string[];
  frozenAt: string;
  result: GstCalculationResult;
}

export interface PlaceOfSupplyResolution {
  jurisdictionCode: string;
  authorityAcronym: string;
  isIntraState: boolean;
  isInterState: boolean;
  isCrossBorder: boolean;
  isImport: boolean;
  isExport: boolean;
  transactionScope: "intra_state" | "inter_state" | "import" | "export";
  ruleDescription: string;
  warnings?: string[];
}

export interface GstLocalizationModule {
  definition: CountryRegimeDefinition;
  resolvePlaceOfSupply: (
    req: GstCalculationRequest,
    supplyType: SupplyType,
  ) => PlaceOfSupplyResolution;
  selectComponentsForLine?: (input: {
    req: GstCalculationRequest;
    line: GstCalculationLineInput;
    pos: PlaceOfSupplyResolution;
    classification: SupplyClassification;
    rateVersion: TaxRateVersion | null;
  }) => {
    components: TaxRateComponentRule[];
    warnings?: string[];
  };
  evaluateComplianceFlags?: (req: GstCalculationRequest, grossTotal: string) => string[];
}
