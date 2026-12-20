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
  "COUNTRY_INFERRED" | "CROSS_BORDER" | "LEGACY_COUNTRY_UNCONFIRMED" | "KNOWN_QUIRK_APPLIED";

export interface PayrollWarning {
  code: PayrollWarningCode;
  message: string;
  details?: Record<string, string | number | boolean | null>;
}

export type BlockedReason =
  "MISSING_COUNTRY" | "UNSUPPORTED_COUNTRY_PACK" | "MISSING_RULESET" | "INVALID_CONFIGURATION";

export interface StatutoryRulesetRecord {
  id: string;
  businessId: string | null;
  legalEntityId: string | null;
  countryCode: string;
  code: string;
  version: string;
  effectiveFrom: string; // YYYY-MM-DD (inclusive)
  effectiveTo: string | null; // YYYY-MM-DD (inclusive when non-null)
  isActive: boolean;
  data: unknown; // Validated by each pack's Zod schema; fail loudly if malformed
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

export interface CountryPayrollPack<TRuleset = unknown> {
  readonly countryCode: string;
  readonly countryName: string;
  readonly rulesetCode: string;
  readonly currencyCode: string;
  readonly version: string;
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
