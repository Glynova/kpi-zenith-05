export type StatutoryDeductionMode = "OFF" | "AUTO" | "MANUAL";

export type StatutoryComponentSide =
  "earning" | "employee_deduction" | "employer_contribution" | "tax";

export interface StatutoryLine {
  componentCode: string;
  label: string;
  side: StatutoryComponentSide;
  amountMinor: number;
  currencyCode: string;
  currencyMinorUnit: number;
  isManualOverride: boolean;
  jurisdiction: "work" | "residency";
  metadata?: Record<string, string | number | boolean | null>;
}

export type PayrollWarningCode =
  | "COUNTRY_INFERRED"
  | "CROSS_BORDER"
  | "LEGACY_COUNTRY_UNCONFIRMED"
  | "KNOWN_QUIRK_APPLIED"
  | "GENERIC_RULES_UNVERIFIED";

export interface PayrollWarning {
  code: PayrollWarningCode;
  message: string;
  details?: Record<string, string | number | boolean | null>;
}

export type BlockedReason =
  "MISSING_COUNTRY" | "UNSUPPORTED_COUNTRY_PACK" | "MISSING_RULESET" | "INVALID_CONFIGURATION";

export type RulesetStatus = "draft" | "active" | "retired";

export type PayFrequency = "monthly" | "semi_monthly" | "bi_weekly" | "weekly";

export interface StatutoryRulesetRecord {
  id: string;
  businessId: string | null;
  legalEntityId: string | null;
  countryCode: string;
  code: string;
  version: string;
  effectiveFrom: string; // YYYY-MM-DD (inclusive)
  effectiveTo: string | null; // YYYY-MM-DD (inclusive when non-null)
  status: RulesetStatus;
  activatedAt?: string | null;
  activatedBy?: string | null;
  retiredAt?: string | null;
  retiredBy?: string | null;
  data: unknown; // Validated by each pack's Zod schema; fail loudly if malformed
}

export interface StatutoryRulesetListQuery {
  businessId: string;
  legalEntityId: string;
  countryCode?: string | null;
  code?: string | null;
  includeDrafts?: boolean;
}

export interface StatutoryRulesetQuery {
  countryCode: string;
  code: string;
  periodEnd: string; // YYYY-MM-DD
  businessId?: string | null;
  legalEntityId?: string | null;
}

export type NoRulesetResult = {
  ok: false;
  reason: "NO_RULESET_MATCH";
  query: StatutoryRulesetQuery;
};

export type RulesetResolutionResult =
  { ok: true; ruleset: StatutoryRulesetRecord } | NoRulesetResult;

export interface StatutoryRulesetRepository {
  resolveRuleset(query: StatutoryRulesetQuery): Promise<RulesetResolutionResult>;
  listRulesets?(query: StatutoryRulesetListQuery): Promise<StatutoryRulesetRecord[]>;
  getDraft?(params: {
    businessId: string;
    legalEntityId: string;
    rulesetId: string;
  }): Promise<StatutoryRulesetRecord | null>;
}

export interface StatutoryCalculationConfig {
  mode: StatutoryDeductionMode;
  taxStatus?: string | null;
  componentFlags?: Record<string, boolean>;
  manualOverrides?: Record<string, number | string | null | undefined>;
}

export interface StatutoryCalculationInput {
  /** Period gross earnings in decimal string or JS number; parsed once at boundary. */
  periodGrossPay: string | number;
  /** Optional period basic pay for packs that distinguish basic vs gross basis. */
  periodBasicPay?: string | number | null;
  /** Optional pay cycle frequency for declarative `applies_if.pay_frequency` rules. */
  payFrequency?: PayFrequency | null;
  /** Ratio of a standard monthly cycle (e.g. 0.5 semi-monthly, 1.0 monthly, 10/30 custom). */
  periodFactor: number;
  /** ISO currency code (e.g. "PHP", "USD", "JPY", "KWD"). Defaults to pack currency. */
  currencyCode?: string;
  config?: StatutoryCalculationConfig | null;
}

export interface StatutoryCalculationResult {
  countryCode: string;
  rulesetId: string;
  rulesetCode: string;
  rulesetVersion: string;
  currencyCode: string;
  currencyMinorUnit: number;
  mode: StatutoryDeductionMode;
  taxStatus: string;
  lines: StatutoryLine[];
  totalEmployeeStatutoryMinor: number;
  totalEmployerStatutoryMinor: number;
  activeTags: string[];
  warnings: PayrollWarning[];
}

export interface PayrollEmployeeFieldDescriptor {
  /** Stable identifier persisted as `employee_government_ids.id_type` (e.g. `SSS`, `TIN`, `NRIC`). */
  idType: string;
  label: string;
  placeholder?: string;
  helpText?: string;
  /** Optional regex source string for client/server validation (without flags). */
  pattern?: string;
  validationMessage?: string;
  required?: boolean;
  /** When true, stored encrypted at rest and displayed masked (`••••1234`) until audited reveal. */
  sensitive: boolean;
}

export interface PayrollComponentDescriptor {
  /** Component key in `componentFlags` (e.g. `includeSss`). */
  flagKey: string;
  /** Override key in `manualOverrides` (e.g. `manualSss`). */
  manualKey: string;
  /** Statutory line code emitted by `compute()` (e.g. `SSS_EE`). */
  employeeLineCode: string;
  /** Optional employer line code (e.g. `SSS_ER`). */
  employerLineCode?: string;
  label: string;
  shortLabel?: string;
  isTax?: boolean;
  /** Tax statuses for which auto-calculation is exempt (e.g. `["MWE"]`). */
  exemptTaxStatuses?: readonly string[];
  exemptPlaceholder?: string;
}

export interface PayrollTaxStatusOption {
  value: string;
  label: string;
}

export interface PayrollPackUiMetadata {
  /** Concise label shown inside `Auto (<label>)` toggle buttons (e.g. `PH`, `SG`). */
  shortLabel: string;
  /** Heading for the statutory section inside pay/deduction dialogs. */
  sectionTitle: string;
  /** Concise description of active statutory rules shown in help text. */
  offModeHelpText: string;
  /** Description shown when Auto mode is active. */
  autoModeHelpText: string;
  /** Description shown when Manual mode is active. */
  manualModeHelpText: string;
  /** Allowed tax status choices for this jurisdiction. */
  taxStatusOptions: readonly PayrollTaxStatusOption[];
  /** Editable statutory components rendered dynamically from the pack. */
  components: readonly PayrollComponentDescriptor[];
  /** Payslip template key (`"PH"` | `"GENERIC"` | future country codes). */
  payslipTemplateKey: string;
}

export interface CountryPayrollPack<TRuleset = unknown> {
  readonly countryCode: string;
  readonly countryName: string;
  /** Optional compact display label for `Auto (<label>)` controls (defaults to `countryCode`). */
  readonly label?: string;
  readonly rulesetCode: string;
  readonly currencyCode: string;
  readonly version: string;
  /** Optional data-driven UI metadata for statutory dialogs and help text. */
  readonly ui?: PayrollPackUiMetadata;
  /** Optional country-specific employee government ID and payroll field definitions. */
  readonly employeeFields?: readonly PayrollEmployeeFieldDescriptor[];
  /** Validates and parses untrusted ruleset data_json via Zod; throws loudly if malformed. */
  parseRuleset(data: unknown): TRuleset;
  /** Optional hook indicating whether a component follows work country or tax residency. */
  jurisdictionFor?(componentCode: string): "work" | "residency";
  compute(
    input: StatutoryCalculationInput,
    ruleset: StatutoryRulesetRecord,
  ): StatutoryCalculationResult;
}

export interface PackResolutionContext {
  workCountry?: string | null;
  taxResidency?: string | null;
  legalEntityCountryCode?: string | null;
}

export interface PackResolutionResult {
  pack: CountryPayrollPack | null;
  resolvedCountryCode: string | null;
  warnings: PayrollWarning[];
  blockedReason?: BlockedReason;
}
