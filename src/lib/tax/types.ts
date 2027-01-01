export type CountryCode = "PH" | "SG" | "US" | "XX" | (string & {});

export type TaxRegimeType = "vat" | "percentage_tax" | "gst" | "sales_tax" | "exempt" | "other";

export type TaxCategory =
  "output_tax" | "input_tax" | "withholding" | "statutory_discount" | "exempt" | "zero_rated";

export type TaxScope = "sales" | "purchases" | "both";
export type TaxAppliesTo = "goods" | "services" | "all";
export type RoundingMode = "line" | "document";

export type TaxStatus =
  | "vat_registered"
  | "non_vat"
  | "exempt"
  | "gst_registered"
  | "sales_tax_registered"
  | "other"
  | "non_gst"
  | "not_collecting"
  | "not_registered";

export type TaxResolutionLayer =
  | "transaction_override"
  | "customer_override"
  | "item_category_override"
  | "business_default"
  | "country_preset";

export type StatutoryDiscountType = "senior_citizen" | "pwd" | "athlete" | "solo_parent" | "other";

export type SgProfileSettings = {
  uen: string;
  gstRegistrationNumber: string;
  invoiceNow: {
    providerName: string;
    peppolId: string;
    startDate: string;
    status: "not_registered" | "onboarding" | "active";
  };
};

export type UsPermit = {
  id: string;
  state: string;
  permitNumber: string;
  effectiveDate: string;
};

export type UsProfileSettings = {
  ein: string;
  homeState: string;
  city?: string;
  county?: string;
  postalCode?: string;
  sourcingRule?: "ORIGIN" | "DESTINATION";
  permits: UsPermit[];
  calculateTaxByShipTo: boolean;
  track1099Vendors: boolean;
  usTaxConfig?: import("./us-sales-tax").UsTenantTaxSettings | null;
};

export type GenericRateTable = {
  standard: number;
  reduced: number;
  zero: number;
  exempt: number;
};

export type OtherProfileSettings = {
  vatGstNumber: string;
  jurisdictionName: string;
  rateTable: GenericRateTable;
  reverseCharge: boolean;
  optionalEInvoiceId: string;
};

export type TaxFieldKind =
  | "country_pack"
  | "tax_status"
  | "text"
  | "textarea"
  | "date"
  | "toggle"
  | "pricing_mode"
  | "rounding_mode"
  | "default_sales_code"
  | "default_purchase_code"
  | "invoice_title"
  | "ewt_block"
  | "bir_eis_block"
  | "ph_pos_compliance_block"
  | "sg_invoicenow_block"
  | "us_permits_list"
  | "link_to_overrides"
  | "generic_rate_table";

export type TaxPackFieldDef = {
  key: string;
  section: "shared" | "pack" | "invoice";
  kind: TaxFieldKind;
  label: string;
  helpText: string;
  placeholder?: string;
  required?: boolean | ((profile: BusinessTaxProfile) => boolean);
  showWhen?: (profile: BusinessTaxProfile) => boolean;
  colSpan?: 1 | 2;
  mono?: boolean;
  maxLength?: number;
};

export type TaxPackStatusOption = {
  value: TaxStatus;
  label: string;
  helpText: string;
};

export type TaxPackPresetCodeDef = {
  code: string;
  name: string;
  rate: number;
  taxCategory: TaxCategory;
  scope: TaxScope;
  presetRuleId: string | null;
  isDefaultSales?: boolean;
  isDefaultPurchase?: boolean;
  issuanceNote?: string;
  rateTableKey?: keyof GenericRateTable;
};

export type TaxHubTileTargetView =
  | "books"
  | "returns"
  | "withholding"
  | "relief"
  | "eis"
  | "cas"
  | "iaf"
  | "exemptions"
  | "vendors_1099"
  | "accountant";

export type TaxHubTileDef = {
  id: string;
  title: string;
  subtitle: string;
  targetView: TaxHubTileTargetView;
  iconKey: "books" | "returns" | "relief" | "eis" | "cas" | "iaf" | "exemptions" | "vendors";
  when?: (profile: BusinessTaxProfile) => boolean;
};

export type TaxSummaryRowKey =
  | "vatableSales"
  | "outputTax"
  | "zeroRatedSales"
  | "exemptSales"
  | "grossSales"
  | "percentageTax3"
  | "seniorPwdIncluded"
  | "srExclGst"
  | "zr"
  | "es"
  | "gstCollected"
  | "taxableSales"
  | "exemptResaleSales"
  | "stateTaxCollected"
  | "localTaxCollected"
  | "netSales"
  | "perRateCollected"
  | "reducedAndZeroRated";

export type TaxSummaryRowDef = {
  key: TaxSummaryRowKey;
  label: string;
  emphasis?: boolean;
  when?: (profile: BusinessTaxProfile) => boolean;
};

export type SalesJournalColumnKey =
  | "date"
  | "invoiceNo"
  | "channel"
  | "customer"
  | "customerTaxId"
  | "shipToState"
  | "vatableSales"
  | "vatExemptSales"
  | "zeroRatedSales"
  | "outputVat"
  | "grossSales"
  | "seniorPwdDiscount"
  | "percentageTax3"
  | "srSales"
  | "zrSales"
  | "esSales"
  | "gst9"
  | "taxableSales"
  | "exemptResaleSales"
  | "stateTax"
  | "localTax"
  | "netSales"
  | "rateLabel"
  | "taxAmount"
  | "total"
  | "status";

export type SalesJournalColumnDef = {
  key: SalesJournalColumnKey;
  label: string;
  kind: "text" | "money" | "percent" | "status" | "invoiceLink";
  totalable?: boolean;
  when?: (profile: BusinessTaxProfile) => boolean;
};

export type TaxPackVariantConfig = {
  variantKey: string;
  statusLabel: string;
  taxIdLabel: string;
  hub: {
    subtitleTemplate: string;
    leftColumnTitle: string;
    taxSummaryTileSubtitle: string;
    taxSummaryTileSubtitleEightPct?: string;
    showSeniorPwdLog: boolean;
    rightColumnTitle: string;
    rightTiles: TaxHubTileDef[];
    subViews: Record<TaxHubTileTargetView, { title: string; subtitle: string }>;
    accountantSummaryDescription: string;
  };
  summary: {
    subtitle: string;
    subtitleEightPct?: string;
    rows: TaxSummaryRowDef[];
  };
  salesJournal: {
    title: string;
    subtitle: string;
    columns: SalesJournalColumnDef[];
    requiredSellerTaxIdLabel: string;
    requiresBuyerTaxIdForB2BOrThreshold: boolean;
    requiresShipToState: boolean;
  };
};

export type CountryPackConfig = {
  countryCode: CountryCode;
  countryName: string;
  authorityName: string;
  currencyCode: string;
  timezone: string;
  taxIdLabel: string;
  defaultRoundingMode: RoundingMode;
  defaultPriceIncludesTax: boolean;
  defaultTaxStatus: TaxStatus;
  defaultSalesPrefix: string;
  codesEditable: boolean;
  shortWarningNote: string;
  statutoryConfig: {
    standardRate?: number;
    stateRate?: number;
    localRate?: number;
    percentageTaxRate?: number;
    scPwdDiscountRate?: number;
    eisDeadlineDate?: string;
    eisDeadlineLabel?: string;
    eisRuleRef?: string;
    defaultReducedRate?: number;
  };
  statuses: TaxPackStatusOption[];
  invoiceTitleMode: "select" | "computed_sg" | "readonly" | "text";
  invoiceTitleOptions: Array<{ value: string; label: string }>;
  preloadedTaxCodes: TaxPackPresetCodeDef[];
  fields: TaxPackFieldDef[];
  variants: Record<string, TaxPackVariantConfig>;
  invoiceRequirements: {
    requiresSequentialNumbering: boolean;
    requiresTin: boolean;
    requiresBranchCode: boolean;
    requiresRegisteredAddress: boolean;
    requiresVatBreakdown: boolean;
    requiresBuyerDetailsThreshold?: number;
  };
  reportDefinitions: string[];
  eisAdapterKey: "ph_bir_eis" | "peppol_stub" | "none";
  eisEnabledByDefault: boolean;
  verificationDisclaimer: string;
  version: number;
};

export type TaxRegime = {
  id: string;
  countryCode: CountryCode;
  code: string;
  name: string;
  regimeType: TaxRegimeType;
  isActive: boolean;
  version: number;
  isArchived?: boolean;
};

export type TaxRule = {
  id: string;
  regimeId: string;
  ruleGroupKey: string;
  code: string;
  name: string;
  rate: number;
  taxCategory: TaxCategory;
  scope: TaxScope;
  appliesTo: TaxAppliesTo;
  validFrom: string;
  validTo?: string | null;
  version: number;
  isLocked: boolean;
  isArchived: boolean;
  issuanceNote: string;
};

export type WithholdingCategory = {
  id: string;
  countryCode: CountryCode;
  atcCode: string;
  name: string;
  rate: number;
  appliesTo: "goods" | "services" | "rent" | "professional" | "all";
  payeeType?: "individual" | "corporate" | "all";
  formCode: string;
  validFrom: string;
  validTo?: string | null;
  version: number;
  isLocked: boolean;
  isArchived: boolean;
  isTwaOnly?: boolean;
  isActive?: boolean;
  isCustom?: boolean;
  presetCategoryId?: string | null;
  issuanceNote: string;
};

export type BusinessWithholdingAtc = {
  id: string;
  businessId: string;
  presetCategoryId?: string | null;
  atcCode: string;
  name: string;
  rate: number;
  appliesTo: WithholdingCategory["appliesTo"];
  payeeType: "individual" | "corporate" | "all";
  formCode: string;
  isTwaOnly: boolean;
  isActive: boolean;
  isArchived: boolean;
  issuanceNote: string;
  updatedAt?: string;
};

export type PhWithholdingBreakdown = {
  grossAmount: number;
  isVatRegistered: boolean;
  subjectToWithholding: boolean;
  atcCode: string | null;
  atcName: string | null;
  withholdingRate: number;
  taxBase: number;
  vatAmount: number;
  withholdingAmount: number;
  netCashAmount: number;
};

export type Form2307IncomeRow = {
  atcCode: string;
  natureOfIncomePayment: string;
  month1Amount: number;
  month2Amount: number;
  month3Amount: number;
  totalIncomeAmount: number;
  withholdingRate: number;
  taxWithheld: number;
};

export type Form2307Payload = {
  certificateNumber: string;
  quarter: 1 | 2 | 3 | 4;
  year: number;
  periodFrom: string;
  periodTo: string;
  payorName: string;
  payorTin: string;
  payorAddress: string;
  payorZip?: string;
  payeeName: string;
  payeeTin: string;
  payeeAddress: string;
  payeeZip?: string;
  rows: Form2307IncomeRow[];
  totalIncomeAmount: number;
  totalTaxWithheld: number;
  issuedAt: string;
  sourceReferences: string[];
};

export type CwtCollectionRecord = {
  id: string;
  businessId: string;
  sourceType: "invoice" | "ar_balance";
  invoiceId?: string | null;
  arId?: string | null;
  customerId?: string | null;
  customerName: string;
  customerTin?: string | null;
  documentNumber?: string | null;
  collectionDate: string;
  paymentMethod: string;
  grossSettled: number;
  cashCollected: number;
  taxBaseAmount: number;
  cwtAtcCode?: string | null;
  cwtRate: number;
  cwtAmount: number;
  form2307Ref?: string | null;
  attachmentPath?: string | null;
  certificateStatus: "pending_2307" | "collected";
  journalEntryId?: string | null;
  notes?: string | null;
  createdAt?: string;
  manilaCreatedAt?: string;
};

export type BusinessTaxProfile = {
  id?: string;
  businessId: string;
  countryCode: CountryCode;
  legalEntityName: string;
  tin: string;
  tinBranchCode: string;
  rdoCode: string;
  registeredAddress: string;
  regimeId: string | null;
  taxStatus: TaxStatus;
  statusEffectiveFrom: string;
  priceIncludesTax: boolean;
  roundingMode: RoundingMode;
  defaultSalesTaxCodeId: string | null;
  defaultPurchaseTaxCodeId: string | null;
  isWithholdingAgent: boolean;
  eightPercentIncomeTaxOption?: boolean;
  enabledWithholdingCategoryIds: string[];
  statutoryDiscountConfig: Record<
    string,
    {
      enabled?: boolean;
      rate: number;
      vatTreatment: "eligible_items_exempt" | "no_change" | "manual_review";
      requireTin?: boolean;
    }
  >;
  numberSeriesConfig: {
    salesInvoicePrefix?: string;
    officialReceiptPrefix?: string;
    purchaseOrderPrefix?: string;
    returnPrefix?: string;
    nextSalesSequence?: number;
  };
  invoiceTemplateConfig: {
    title: string;
    showVatBreakdown: boolean;
    legalWording?: string;
    posAccreditationNo?: string;
    posAccreditationDateIssued?: string;
    posAccreditationValidUntil?: string;
    posPtuNo?: string;
    posPtuDateIssued?: string;
    posPtuValidUntil?: string;
    machineIdNo?: string;
    posSerialNo?: string;
    posSupplierName?: string;
    posSupplierAddress?: string;
    posSupplierTin?: string;
    acknowledgementCertificateNo?: string;
    acknowledgementCertificateDate?: string;
  };
  eisConfig: {
    enabled: boolean;
    hasPtiPermit: boolean;
    ptiNumber: string;
    casPermitNumber: string;
    eisCertificationStatus: "not_applied" | "pti_granted" | "certified";
    eisCertificationDueDate?: string;
    rmc982026Deadline: string;
  };
  sg?: SgProfileSettings;
  us?: UsProfileSettings;
  other?: OtherProfileSettings;
  updatedBy?: string | null;
  updatedAt?: string;
};

export type BusinessTaxCode = {
  id: string;
  businessId: string;
  presetRuleId?: string | null;
  code: string;
  name: string;
  rate: number;
  customRate?: number | null;
  taxCategory: TaxCategory;
  scope: TaxScope;
  validFrom: string;
  validTo?: string | null;
  isActive: boolean;
  isDefaultSales: boolean;
  isDefaultPurchase: boolean;
  isLocked: boolean;
  isArchived: boolean;
  issuanceNote?: string;
};

export type TaxOverride = {
  id: string;
  businessId: string;
  targetType: "item" | "category" | "customer" | "transaction";
  targetId: string;
  targetLabel?: string;
  taxCodeId: string;
  exemptionCertificateNumber?: string | null;
  exemptionCertificateExpiry?: string | null;
  reason: string;
  validFrom: string;
  validTo?: string | null;
  isArchived: boolean;
  createdBy?: string | null;
  createdAt?: string;
};

export type TaxCalculationLineInput = {
  lineId: string;
  productId?: string | null;
  categoryId?: string | null;
  description: string;
  itemType?: "goods" | "services";
  quantity: number;
  unitPrice: number;
  lineDiscount?: number;
  transactionOverrideCodeId?: string | null;
  withholdingAtcCode?: string | null;
};

export type TaxCalculationContext = {
  businessId: string;
  documentType:
    | "sale"
    | "pos_sale"
    | "return"
    | "purchase_order"
    | "goods_receipt"
    | "disbursement"
    | "ap_bill"
    | "expense"
    | "invoice"
    | "ar_collection";
  documentId?: string;
  documentNumber?: string;
  documentDate: string; // YYYY-MM-DD
  scope: "sales" | "purchases";
  customerId?: string | null;
  customerName?: string | null;
  customerTin?: string | null;
  customerTaxId?: string | null;
  shipToState?: string | null;
  stateRate?: number;
  localRate?: number;
  statutoryDiscountType?: StatutoryDiscountType | null;
  statutoryBuyerId?: string | null;
  profile: BusinessTaxProfile;
  countryPack: CountryPackConfig;
  regimes: TaxRegime[];
  rules: TaxRule[];
  withholdingCategories: WithholdingCategory[];
  businessTaxCodes: BusinessTaxCode[];
  overrides: TaxOverride[];
  receiptPresentation?: Record<string, unknown>;
};

export type TaxDeterminationLine = {
  lineId: string;
  ruleId: string | null;
  ruleVersion: number;
  businessTaxCodeId: string | null;
  taxCode: string;
  taxCategory: TaxCategory;
  rate: number;
  resolutionLayer: TaxResolutionLayer;
  resolutionReason: string;
  exemptionCertificateNumber?: string | null;
  statutoryDiscountRate: number;
  withholdingAtcCode?: string | null;
  withholdingRate: number;
};

export type CalculatedTaxLine = TaxDeterminationLine & {
  description: string;
  quantity: number;
  unitPrice: number;
  grossAmount: number;
  regularDiscount: number;
  statutoryDiscountAmount: number;
  taxableBase: number;
  exemptAmount: number;
  zeroRatedAmount: number;
  taxAmount: number;
  stateTaxAmount?: number;
  localTaxAmount?: number;
  withholdingAmount: number;
  lineTotal: number;
  netPayable: number;
};

export type TaxCalculationResult = {
  countryCode: CountryCode;
  roundingMode: RoundingMode;
  priceIncludesTax: boolean;
  lines: CalculatedTaxLine[];
  totals: {
    gross: number;
    regularDiscount: number;
    statutoryDiscount: number;
    vatableSales: number;
    exemptSales: number;
    zeroRatedSales: number;
    taxAmount: number;
    stateTaxAmount?: number;
    localTaxAmount?: number;
    withholdingAmount: number;
    total: number;
    netPayable: number;
  };
};

export type DocumentTaxSnapshot = {
  id: string;
  businessId: string;
  documentType: TaxCalculationContext["documentType"];
  documentId: string;
  documentNumber: string;
  documentDate: string;
  lineId: string | null;
  ruleId: string | null;
  ruleVersion: number;
  businessTaxCodeId: string | null;
  resolutionLayer: TaxResolutionLayer;
  taxCode: string;
  rate: number;
  baseAmount: number;
  taxAmount: number;
  withholdingAmount: number;
  statutoryDiscountAmount: number;
  inputsJson: Record<string, unknown>;
  computedAt: string;
  manilaComputedAt: string;
  isVoided: boolean;
};

export type JournalLineDraft = {
  accountCode: string;
  accountName: string;
  counterpartyType?: "customer" | "supplier" | "tax_authority" | "other";
  counterpartyId?: string | null;
  counterpartyName?: string | null;
  debit: number;
  credit: number;
};

export type JournalEntryDraft = {
  journalType: "sales" | "purchases" | "cash_receipts" | "cash_disbursements" | "general";
  entryDate: string;
  sourceDocumentType: string;
  sourceDocumentId: string;
  reference: string;
  memo: string;
  lines: JournalLineDraft[];
};

export type TaxPostingArtifacts = {
  snapshots: Omit<DocumentTaxSnapshot, "id">[];
  journalEntry: JournalEntryDraft;
  taxTransactions: Array<{
    source_type: string;
    source_id: string;
    reference: string;
    tax_type: string;
    direction: "output" | "input" | "withheld_by_customer" | "withheld_from_supplier";
    taxable_amount: number;
    rate: number;
    tax_amount: number;
    counterparty_name: string | null;
    counterparty_tin: string | null;
    txn_date: string;
  }>;
};

export type SettingsAuditEntry = {
  id: string;
  businessId: string | null;
  actorUserId: string | null;
  actorEmail: string | null;
  entityName: string;
  entityId: string;
  fieldName: string;
  oldValue: unknown;
  newValue: unknown;
  effectiveDate?: string | null;
  reason?: string | null;
  createdAt: string;
  manilaCreatedAt: string;
};

export interface TaxProvider {
  readonly id: string;
  readonly name: string;
  supportsCountry(countryCode: CountryCode): boolean;
  determineTax(
    ctx: TaxCalculationContext,
    lines: TaxCalculationLineInput[],
  ): TaxDeterminationLine[];
  calculateTax(ctx: TaxCalculationContext, lines: TaxCalculationLineInput[]): TaxCalculationResult;
  postTax(ctx: TaxCalculationContext, calculation: TaxCalculationResult): TaxPostingArtifacts;
}
