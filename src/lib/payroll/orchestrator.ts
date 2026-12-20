import {
  computePhStatutoryDeductions,
  normalizeStaffStatutoryConfig,
  type PhStatutoryBreakdown,
  type StaffStatutoryConfig,
} from "@/lib/payroll-statutory";

import { resolvePayrollEngineMode, type PayrollEngineMode } from "./engine-flag";
import { minorToDecimal, parseDecimalToMinor, sumMinor } from "./money";
import { legacyModeToCanonical } from "./profile-repository";
import { PackRegistry, resolvePack } from "./registry";
import {
  createGenericPack,
  GENERIC_RULES_UNVERIFIED_MESSAGE,
  GENERIC_RULESET_CODE,
} from "./packs/generic-pack";
import type {
  BlockedReason,
  PayFrequency,
  PayrollWarning,
  StatutoryCalculationResult,
  StatutoryLine,
  StatutoryRulesetRepository,
} from "./types";

export const LEGACY_STAFF_CONFIG_SOURCE = "staff_statutory_configs";

/**
 * Structured, PII-free mismatch log entry emitted during `SHADOW` mode.
 * Never includes names, emails, or government IDs.
 */
export interface ShadowMismatchEntry {
  businessId: string;
  employeeId: string;
  periodEnd: string;
  rulesetId: string | null;
  rulesetVersion: string | null;
  countryCode: string | null;
  field: string;
  legacyMinor: number;
  packMinor: number;
  legacyTags?: string[];
  packTags?: string[];
}

export type ShadowEvaluationOutcome =
  "compared_match" | "compared_mismatch" | "timeout" | "error" | "blocked";

/**
 * Structured, PII-free per-evaluation telemetry event emitted during `SHADOW` mode.
 * Enables accurate compared-coverage percentage, separate timeout/error counters,
 * and clean-cycle tracking for the `SHADOW -> PACK` exit rule.
 */
export interface ShadowEvaluationEvent {
  businessId: string;
  employeeId: string;
  periodEnd: string;
  countryCode: string | null;
  rulesetId: string | null;
  rulesetVersion: string | null;
  outcome: ShadowEvaluationOutcome;
  blockedReason?: BlockedReason;
  mismatchCount: number;
  durationMs: number;
}

export const MIN_SHADOW_PAY_CYCLES = 2;
/** Proposed default timeout-rate threshold (< 1.0%) for `SHADOW -> PACK` promotion. */
export const DEFAULT_SHADOW_TIMEOUT_THRESHOLD_PCT = 1;

export interface ShadowMismatchLogger {
  logMismatch(entry: ShadowMismatchEntry): void;
  logEvaluation?(event: ShadowEvaluationEvent): void;
}

export const consoleShadowMismatchLogger: ShadowMismatchLogger = {
  logMismatch(entry) {
    // Intentionally excludes PII and government IDs.
    if (typeof console !== "undefined" && typeof console.warn === "function") {
      console.warn("[payroll:shadow-mismatch]", JSON.stringify(entry));
    }
  },
  logEvaluation(event) {
    // Intentionally excludes PII and government IDs.
    if (typeof console !== "undefined" && typeof console.info === "function") {
      console.info("[payroll:shadow-eval]", JSON.stringify(event));
    }
  },
};

export interface OrchestratedPayrollRequest {
  businessId: string;
  employeeId: string;
  periodEnd: string; // YYYY-MM-DD
  periodGrossPay: number;
  periodBasicPay?: number | string | null;
  payFrequency?: PayFrequency | null;
  periodFactor: number;
  config?: Partial<StaffStatutoryConfig> | null;
  /** Value of `payroll_profiles.legacy_source` (or `"staff_statutory_configs"` for legacy JSON reads). */
  legacySource?: string | null;
  workCountry?: string | null;
  taxResidency?: string | null;
  legalEntityId?: string | null;
  legalEntityCountryCode?: string | null;
  legalEntityCurrencyCode?: string | null;
  legalEntityLocale?: string | null;
  tenantEngineMode?: unknown;
  globalMaxEngineMode?: unknown;
}

export interface OrchestratedPayrollResult {
  requestedMode: PayrollEngineMode;
  effectiveMode: PayrollEngineMode;
  /** Engine whose values were actually returned to the caller (`"LEGACY"` in LEGACY & SHADOW). */
  servedBy: "LEGACY" | "PACK";
  blocked: boolean;
  blockedReason?: BlockedReason;
  countryCode: string | null;
  currencyCode: string;
  currencyMinorUnit: number;
  locale: string | null;
  rulesetId: string | null;
  rulesetCode: string | null;
  rulesetVersion: string | null;
  statutory: PhStatutoryBreakdown;
  lines: StatutoryLine[];
  totalEmployeeStatutoryMinor: number;
  totalEmployerStatutoryMinor: number;
  warnings: PayrollWarning[];
  shadowMismatches: ShadowMismatchEntry[];
  shadowOutcome?: ShadowEvaluationOutcome;
  packResult: StatutoryCalculationResult | null;
}

function lineMinor(lines: readonly StatutoryLine[], componentCode: string): number {
  return lines.find((l) => l.componentCode === componentCode)?.amountMinor ?? 0;
}

function buildPhLegacyLines(legacy: PhStatutoryBreakdown, currencyCode: string): StatutoryLine[] {
  const mode = legacyModeToCanonical(legacy.mode);
  const toMinor = (n: number) => parseDecimalToMinor(n, currencyCode, "HALF_UP_ORACLE");
  const lines: StatutoryLine[] = [];

  if (mode === "OFF") return lines;

  const push = (
    componentCode: string,
    label: string,
    side: StatutoryLine["side"],
    amount: number,
  ) => {
    lines.push({
      componentCode,
      label,
      side,
      amountMinor: toMinor(amount),
      currencyCode,
      currencyMinorUnit: 2,
      isManualOverride: mode === "MANUAL",
      jurisdiction: "work",
    });
  };

  push("SSS_EE", "SSS Contribution", "employee_deduction", legacy.sssEmployee);
  push("SSS_ER", "SSS Employer Share", "employer_contribution", legacy.sssEmployer);
  push("PHILHEALTH_EE", "PhilHealth", "employee_deduction", legacy.philHealthEmployee);
  push(
    "PHILHEALTH_ER",
    "PhilHealth Employer Share",
    "employer_contribution",
    legacy.philHealthEmployer,
  );
  push("PAGIBIG_EE", "Pag-IBIG Fund", "employee_deduction", legacy.pagIbigEmployee);
  push("PAGIBIG_ER", "Pag-IBIG Employer Share", "employer_contribution", legacy.pagIbigEmployer);
  push("BIR_WHT", "Withholding Tax (BIR)", "tax", legacy.withholdingTax);

  return lines;
}

function packResultToLegacyBreakdown(
  packRes: StatutoryCalculationResult,
  legacyMode: StaffStatutoryConfig["mode"],
): PhStatutoryBreakdown {
  const cc = packRes.currencyCode;
  const sssEe = minorToDecimal(lineMinor(packRes.lines, "SSS_EE"), cc);
  const sssEr = minorToDecimal(lineMinor(packRes.lines, "SSS_ER"), cc);
  const phEe = minorToDecimal(lineMinor(packRes.lines, "PHILHEALTH_EE"), cc);
  const phEr = minorToDecimal(lineMinor(packRes.lines, "PHILHEALTH_ER"), cc);
  const pagIbigEe = minorToDecimal(lineMinor(packRes.lines, "PAGIBIG_EE"), cc);
  const pagIbigEr = minorToDecimal(lineMinor(packRes.lines, "PAGIBIG_ER"), cc);
  const wht = minorToDecimal(lineMinor(packRes.lines, "BIR_WHT"), cc);

  return {
    mode: legacyMode,
    taxStatus: packRes.taxStatus,
    sssEmployee: sssEe,
    sssEmployer: sssEr,
    philHealthEmployee: phEe,
    philHealthEmployer: phEr,
    pagIbigEmployee: pagIbigEe,
    pagIbigEmployer: pagIbigEr,
    withholdingTax: wht,
    totalEmployeeStatutory: minorToDecimal(packRes.totalEmployeeStatutoryMinor, cc),
    totalEmployerStatutory: minorToDecimal(packRes.totalEmployerStatutoryMinor, cc),
    activeTags: [...packRes.activeTags],
  };
}

function dedupeWarnings(warnings: readonly PayrollWarning[]): PayrollWarning[] {
  const seen = new Set<string>();
  const out: PayrollWarning[] = [];
  for (const w of warnings) {
    const key = `${w.code}:${w.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(w);
  }
  return out;
}

/**
 * Diffs legacy PH breakdown against a `StatutoryCalculationResult` strictly in integer
 * minor units. Returns an empty array when both agree on every field and tag.
 */
export function diffLegacyVsPack(params: {
  businessId: string;
  employeeId: string;
  periodEnd: string;
  legacy: PhStatutoryBreakdown;
  pack: StatutoryCalculationResult;
}): ShadowMismatchEntry[] {
  const cc = params.pack.currencyCode;
  const legacyMinor = (n: number) => parseDecimalToMinor(n, cc, "HALF_UP_ORACLE");
  const base = {
    businessId: params.businessId,
    employeeId: params.employeeId,
    periodEnd: params.periodEnd,
    rulesetId: params.pack.rulesetId,
    rulesetVersion: params.pack.rulesetVersion,
    countryCode: params.pack.countryCode,
  };

  const comparisons: ReadonlyArray<[string, number, number]> = [
    ["SSS_EE", legacyMinor(params.legacy.sssEmployee), lineMinor(params.pack.lines, "SSS_EE")],
    ["SSS_ER", legacyMinor(params.legacy.sssEmployer), lineMinor(params.pack.lines, "SSS_ER")],
    [
      "PHILHEALTH_EE",
      legacyMinor(params.legacy.philHealthEmployee),
      lineMinor(params.pack.lines, "PHILHEALTH_EE"),
    ],
    [
      "PHILHEALTH_ER",
      legacyMinor(params.legacy.philHealthEmployer),
      lineMinor(params.pack.lines, "PHILHEALTH_ER"),
    ],
    [
      "PAGIBIG_EE",
      legacyMinor(params.legacy.pagIbigEmployee),
      lineMinor(params.pack.lines, "PAGIBIG_EE"),
    ],
    [
      "PAGIBIG_ER",
      legacyMinor(params.legacy.pagIbigEmployer),
      lineMinor(params.pack.lines, "PAGIBIG_ER"),
    ],
    ["BIR_WHT", legacyMinor(params.legacy.withholdingTax), lineMinor(params.pack.lines, "BIR_WHT")],
    [
      "TOTAL_EE",
      legacyMinor(params.legacy.totalEmployeeStatutory),
      params.pack.totalEmployeeStatutoryMinor,
    ],
    [
      "TOTAL_ER",
      legacyMinor(params.legacy.totalEmployerStatutory),
      params.pack.totalEmployerStatutoryMinor,
    ],
  ];

  const diffs: ShadowMismatchEntry[] = [];
  for (const [field, oldVal, newVal] of comparisons) {
    if (oldVal !== newVal) {
      diffs.push({ ...base, field, legacyMinor: oldVal, packMinor: newVal });
    }
  }

  if (params.legacy.activeTags.join(",") !== params.pack.activeTags.join(",")) {
    diffs.push({
      ...base,
      field: "ACTIVE_TAGS",
      legacyMinor: params.legacy.activeTags.length,
      packMinor: params.pack.activeTags.length,
      legacyTags: [...params.legacy.activeTags],
      packTags: [...params.pack.activeTags],
    });
  }

  return diffs;
}

/**
 * Resolves the country pack with the strict Phase 3 legacy-compat rule:
 * - Only migrated profiles with `legacySource === "staff_statutory_configs"` on an
 *   entity whose `country_code` is unconfirmed (`MISSING_COUNTRY`) continue using `PHPack`
 *   with a visible `"payroll country unconfirmed"` warning (`LEGACY_COUNTRY_UNCONFIRMED`).
 * - Once an admin confirms the entity country, or for any new profile, missing or
 *   unsupported countries remain strictly blocked.
 */
function resolvePackWithLegacyCompat(params: {
  registry: PackRegistry;
  workCountry?: string | null;
  taxResidency?: string | null;
  legalEntityCountryCode?: string | null;
  legacySource?: string | null;
  mode: StaffStatutoryConfig["mode"];
}) {
  const resolution = resolvePack(params.registry, {
    workCountry: params.workCountry,
    taxResidency: params.taxResidency,
    legalEntityCountryCode: params.legalEntityCountryCode,
  });

  if (
    !resolution.pack &&
    resolution.blockedReason === "MISSING_COUNTRY" &&
    params.mode !== "off" &&
    params.legacySource === LEGACY_STAFF_CONFIG_SOURCE
  ) {
    const phPack = params.registry.get("PH");
    if (phPack) {
      return {
        pack: phPack,
        resolvedCountryCode: "PH",
        blockedReason: undefined,
        warnings: [
          ...resolution.warnings,
          {
            code: "LEGACY_COUNTRY_UNCONFIRMED" as const,
            message:
              "payroll country unconfirmed — using Philippine statutory rules for this legacy-migrated profile until an admin confirms the legal entity's country.",
            details: {
              legacySource: LEGACY_STAFF_CONFIG_SOURCE,
              fallbackCountry: "PH",
            },
          },
        ],
      };
    }
  }

  return resolution;
}

/**
 * Main Phase 3 payroll calculation orchestrator supporting `LEGACY`, `SHADOW`, and `PACK`
 * per-tenant feature flags, legacy-compat country warning, and non-PII shadow diff logging.
 */
export const DEFAULT_SHADOW_TIMEOUT_MS = 250;

export async function computeEmployeePayrollStatutory(params: {
  request: OrchestratedPayrollRequest;
  registry: PackRegistry;
  rulesetRepository: StatutoryRulesetRepository;
  shadowLogger?: ShadowMismatchLogger;
  /** Maximum time to wait for shadow evaluation before returning the legacy result unchanged. */
  shadowTimeoutMs?: number;
}): Promise<OrchestratedPayrollResult> {
  const { request, registry, rulesetRepository } = params;
  const shadowLogger = params.shadowLogger ?? consoleShadowMismatchLogger;
  const shadowTimeoutMs = params.shadowTimeoutMs ?? DEFAULT_SHADOW_TIMEOUT_MS;
  const cfg = normalizeStaffStatutoryConfig(request.config);
  const requestedMode = resolvePayrollEngineMode({
    tenantMode: request.tenantEngineMode,
  });
  const effectiveMode = resolvePayrollEngineMode({
    tenantMode: request.tenantEngineMode,
    globalMaxMode: request.globalMaxEngineMode,
  });

  const entityCurrency = request.legalEntityCurrencyCode?.trim().toUpperCase() || "PHP";
  const entityLocale = request.legalEntityLocale?.trim() || null;

  // Always compute legacy output in LEGACY or SHADOW mode
  const runLegacy = () =>
    computePhStatutoryDeductions({
      periodGrossPay: request.periodGrossPay,
      periodFactor: request.periodFactor,
      config: cfg,
    });

  if (effectiveMode === "LEGACY") {
    const legacy = runLegacy();
    const lines = buildPhLegacyLines(legacy, entityCurrency);
    return {
      requestedMode,
      effectiveMode,
      servedBy: "LEGACY",
      blocked: false,
      countryCode: request.workCountry ?? request.legalEntityCountryCode ?? null,
      currencyCode: entityCurrency,
      currencyMinorUnit: 2,
      locale: entityLocale,
      rulesetId: null,
      rulesetCode: null,
      rulesetVersion: null,
      statutory: legacy,
      lines,
      totalEmployeeStatutoryMinor: parseDecimalToMinor(
        legacy.totalEmployeeStatutory,
        entityCurrency,
        "HALF_UP_ORACLE",
      ),
      totalEmployerStatutoryMinor: parseDecimalToMinor(
        legacy.totalEmployerStatutory,
        entityCurrency,
        "HALF_UP_ORACLE",
      ),
      warnings: [],
      shadowMismatches: [],
      packResult: null,
    };
  }

  // Resolve pack + ruleset for both SHADOW and PACK modes
  const resolution = resolvePackWithLegacyCompat({
    registry,
    workCountry: request.workCountry,
    taxResidency: request.taxResidency,
    legalEntityCountryCode: request.legalEntityCountryCode,
    legacySource: request.legacySource,
    mode: cfg.mode,
  });

  const runPackComputation = async (): Promise<{
    packResult: StatutoryCalculationResult | null;
    blockedReason?: BlockedReason;
    warnings: PayrollWarning[];
  }> => {
    // OFF mode skips blocking checks because no statutory engine is applied.
    if (cfg.mode === "off") {
      return {
        packResult: {
          countryCode: resolution.resolvedCountryCode ?? "XX",
          rulesetId: "",
          rulesetCode: "OFF",
          rulesetVersion: "0",
          currencyCode: entityCurrency,
          currencyMinorUnit: 2,
          mode: "OFF",
          taxStatus: cfg.taxStatus,
          lines: [],
          totalEmployeeStatutoryMinor: 0,
          totalEmployerStatutoryMinor: 0,
          activeTags: [],
          warnings: resolution.warnings,
        },
        warnings: resolution.warnings,
      };
    }

    if (!resolution.pack || !resolution.resolvedCountryCode) {
      // Phase 5 fallback: only when NO real country pack exists (UNSUPPORTED_COUNTRY_PACK)
      // and the employing legal entity has an active entity-scoped GENERIC ruleset.
      if (
        resolution.blockedReason === "UNSUPPORTED_COUNTRY_PACK" &&
        resolution.resolvedCountryCode &&
        request.legalEntityId
      ) {
        const genericMatch = await rulesetRepository.resolveRuleset({
          countryCode: resolution.resolvedCountryCode,
          code: GENERIC_RULESET_CODE,
          periodEnd: request.periodEnd,
          businessId: request.businessId,
          legalEntityId: request.legalEntityId,
        });

        if (genericMatch.ok) {
          const rulesetCurrency =
            genericMatch.ruleset.data &&
            typeof genericMatch.ruleset.data === "object" &&
            "currencyCode" in genericMatch.ruleset.data &&
            typeof (genericMatch.ruleset.data as { currencyCode?: unknown }).currencyCode ===
              "string"
              ? (genericMatch.ruleset.data as { currencyCode: string }).currencyCode
              : entityCurrency;

          const genericPack = createGenericPack({
            countryCode: resolution.resolvedCountryCode,
            currencyCode: rulesetCurrency,
            version: genericMatch.ruleset.version,
          });

          const computed = genericPack.compute(
            {
              periodGrossPay: request.periodGrossPay,
              periodBasicPay: request.periodBasicPay ?? null,
              payFrequency: request.payFrequency ?? null,
              periodFactor: request.periodFactor,
              currencyCode: request.legalEntityCurrencyCode ?? rulesetCurrency,
              config: {
                mode: legacyModeToCanonical(cfg.mode),
                taxStatus: cfg.taxStatus,
              },
            },
            genericMatch.ruleset,
          );

          const hasUnverified = computed.warnings.some(
            (w) => w.code === "GENERIC_RULES_UNVERIFIED",
          );
          const combinedWarnings = dedupeWarnings([
            ...resolution.warnings,
            ...computed.warnings,
            ...(hasUnverified
              ? []
              : [
                  {
                    code: "GENERIC_RULES_UNVERIFIED" as const,
                    message: GENERIC_RULES_UNVERIFIED_MESSAGE,
                    details: {
                      rulesetCode: GENERIC_RULESET_CODE,
                    },
                  },
                ]),
          ]);

          return {
            packResult: {
              ...computed,
              warnings: combinedWarnings,
            },
            warnings: combinedWarnings,
          };
        }
      }

      return {
        packResult: null,
        blockedReason: resolution.blockedReason ?? "MISSING_COUNTRY",
        warnings: resolution.warnings,
      };
    }

    const rulesetMatch = await rulesetRepository.resolveRuleset({
      countryCode: resolution.resolvedCountryCode,
      code: resolution.pack.rulesetCode,
      periodEnd: request.periodEnd,
      businessId: request.businessId,
      legalEntityId: request.legalEntityId ?? null,
    });

    if (!rulesetMatch.ok) {
      return {
        packResult: null,
        blockedReason: "MISSING_RULESET",
        warnings: resolution.warnings,
      };
    }

    const computed = resolution.pack.compute(
      {
        periodGrossPay: request.periodGrossPay,
        periodBasicPay: request.periodBasicPay ?? null,
        payFrequency: request.payFrequency ?? null,
        periodFactor: request.periodFactor,
        currencyCode: request.legalEntityCurrencyCode ?? resolution.pack.currencyCode,
        config: {
          mode: legacyModeToCanonical(cfg.mode),
          taxStatus: cfg.taxStatus,
          componentFlags: {
            includeSss: cfg.includeSss,
            includePhilHealth: cfg.includePhilHealth,
            includePagIbig: cfg.includePagIbig,
            includeWithholdingTax: cfg.includeWithholdingTax,
          },
          manualOverrides: {
            manualSss: cfg.manualSss,
            manualPhilHealth: cfg.manualPhilHealth,
            manualPagIbig: cfg.manualPagIbig,
            manualWithholdingTax: cfg.manualWithholdingTax,
          },
        },
      },
      rulesetMatch.ruleset,
    );

    const combinedWarnings = dedupeWarnings([...resolution.warnings, ...computed.warnings]);
    return {
      packResult: {
        ...computed,
        warnings: combinedWarnings,
      },
      warnings: combinedWarnings,
    };
  };

  if (effectiveMode === "SHADOW") {
    const legacy = runLegacy();
    const lines = buildPhLegacyLines(legacy, entityCurrency);
    const mismatches: ShadowMismatchEntry[] = [];
    let packOutcome: {
      packResult: StatutoryCalculationResult | null;
      blockedReason?: BlockedReason;
      warnings: PayrollWarning[];
    } = {
      packResult: null,
      warnings: resolution.warnings,
    };

    const safeLog = (entry: ShadowMismatchEntry) => {
      try {
        shadowLogger.logMismatch(entry);
      } catch {
        // Never allow shadow telemetry failures to alter or delay legacy output.
      }
    };

    const safeLogEval = (event: ShadowEvaluationEvent) => {
      if (typeof shadowLogger.logEvaluation !== "function") return;
      try {
        shadowLogger.logEvaluation(event);
      } catch {
        // Never allow shadow telemetry failures to alter or delay legacy output.
      }
    };

    // Wrap the entire shadow computation and logging with timeout + error isolation.
    // Performs zero database writes other than optional logger callback.
    const shadowStartedAt = Date.now();
    let shadowOutcome: ShadowEvaluationOutcome = "compared_match";
    let shadowBlockedReason: BlockedReason | undefined;
    let shadowMismatchCount = 0;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const outcomeOrTimeout = await Promise.race([
        runPackComputation().then((value) => ({ kind: "ok" as const, value })),
        new Promise<{ kind: "timeout" }>((resolve) => {
          timeoutHandle = setTimeout(
            () => resolve({ kind: "timeout" }),
            Math.max(1, shadowTimeoutMs),
          );
        }),
      ]);

      if (outcomeOrTimeout.kind === "timeout") {
        shadowOutcome = "timeout";
        const timeoutEntry: ShadowMismatchEntry = {
          businessId: request.businessId,
          employeeId: request.employeeId,
          periodEnd: request.periodEnd,
          rulesetId: null,
          rulesetVersion: null,
          countryCode: resolution.resolvedCountryCode,
          field: "SHADOW_TIMEOUT",
          legacyMinor: parseDecimalToMinor(
            legacy.totalEmployeeStatutory,
            entityCurrency,
            "HALF_UP_ORACLE",
          ),
          packMinor: 0,
        };
        mismatches.push(timeoutEntry);
        safeLog(timeoutEntry);
      } else {
        packOutcome = outcomeOrTimeout.value;
        if (packOutcome.packResult && packOutcome.packResult.rulesetCode !== "OFF") {
          const diffs = diffLegacyVsPack({
            businessId: request.businessId,
            employeeId: request.employeeId,
            periodEnd: request.periodEnd,
            legacy,
            pack: packOutcome.packResult,
          });
          shadowMismatchCount = diffs.length;
          shadowOutcome = diffs.length > 0 ? "compared_mismatch" : "compared_match";
          for (const entry of diffs) {
            mismatches.push(entry);
            safeLog(entry);
          }
        } else if (packOutcome.blockedReason) {
          shadowOutcome = "blocked";
          shadowBlockedReason = packOutcome.blockedReason;
          const blockedEntry: ShadowMismatchEntry = {
            businessId: request.businessId,
            employeeId: request.employeeId,
            periodEnd: request.periodEnd,
            rulesetId: null,
            rulesetVersion: null,
            countryCode: resolution.resolvedCountryCode,
            field: `BLOCKED:${packOutcome.blockedReason}`,
            legacyMinor: parseDecimalToMinor(
              legacy.totalEmployeeStatutory,
              entityCurrency,
              "HALF_UP_ORACLE",
            ),
            packMinor: 0,
          };
          mismatches.push(blockedEntry);
          safeLog(blockedEntry);
        } else {
          shadowOutcome = "compared_match";
        }
      }
    } catch {
      shadowOutcome = "error";
      const errorEntry: ShadowMismatchEntry = {
        businessId: request.businessId,
        employeeId: request.employeeId,
        periodEnd: request.periodEnd,
        rulesetId: null,
        rulesetVersion: null,
        countryCode: resolution.resolvedCountryCode,
        field: "SHADOW_ERROR",
        legacyMinor: parseDecimalToMinor(
          legacy.totalEmployeeStatutory,
          entityCurrency,
          "HALF_UP_ORACLE",
        ),
        packMinor: 0,
      };
      mismatches.push(errorEntry);
      safeLog(errorEntry);
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
      safeLogEval({
        businessId: request.businessId,
        employeeId: request.employeeId,
        periodEnd: request.periodEnd,
        countryCode: resolution.resolvedCountryCode,
        rulesetId: packOutcome.packResult?.rulesetId || null,
        rulesetVersion: packOutcome.packResult?.rulesetVersion || null,
        outcome: shadowOutcome,
        ...(shadowBlockedReason ? { blockedReason: shadowBlockedReason } : {}),
        mismatchCount: shadowMismatchCount,
        durationMs: Math.max(0, Date.now() - shadowStartedAt),
      });
    }

    // SHADOW mode ALWAYS serves the legacy result unchanged.
    return {
      requestedMode,
      effectiveMode,
      servedBy: "LEGACY",
      blocked: false,
      countryCode: resolution.resolvedCountryCode,
      currencyCode: entityCurrency,
      currencyMinorUnit: packOutcome.packResult?.currencyMinorUnit ?? 2,
      locale: entityLocale,
      rulesetId: packOutcome.packResult?.rulesetId || null,
      rulesetCode: packOutcome.packResult?.rulesetCode || null,
      rulesetVersion: packOutcome.packResult?.rulesetVersion || null,
      statutory: legacy,
      lines,
      totalEmployeeStatutoryMinor: parseDecimalToMinor(
        legacy.totalEmployeeStatutory,
        entityCurrency,
        "HALF_UP_ORACLE",
      ),
      totalEmployerStatutoryMinor: parseDecimalToMinor(
        legacy.totalEmployerStatutory,
        entityCurrency,
        "HALF_UP_ORACLE",
      ),
      warnings: dedupeWarnings(packOutcome.warnings),
      shadowMismatches: mismatches,
      shadowOutcome,
      packResult: packOutcome.packResult,
    };
  }

  // PACK mode
  const packOutcome = await runPackComputation();
  if (!packOutcome.packResult) {
    return {
      requestedMode,
      effectiveMode,
      servedBy: "PACK",
      blocked: true,
      blockedReason: packOutcome.blockedReason ?? "MISSING_COUNTRY",
      countryCode: resolution.resolvedCountryCode,
      currencyCode: entityCurrency,
      currencyMinorUnit: 2,
      locale: entityLocale,
      rulesetId: null,
      rulesetCode: null,
      rulesetVersion: null,
      statutory: {
        mode: cfg.mode,
        taxStatus: cfg.taxStatus,
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 0,
        totalEmployeeStatutory: 0,
        totalEmployerStatutory: 0,
        activeTags: [],
      },
      lines: [],
      totalEmployeeStatutoryMinor: 0,
      totalEmployerStatutoryMinor: 0,
      warnings: dedupeWarnings(packOutcome.warnings),
      shadowMismatches: [],
      packResult: null,
    };
  }

  const res = packOutcome.packResult;
  return {
    requestedMode,
    effectiveMode,
    servedBy: "PACK",
    blocked: false,
    countryCode: res.countryCode,
    currencyCode: res.currencyCode,
    currencyMinorUnit: res.currencyMinorUnit,
    locale: entityLocale,
    rulesetId: res.rulesetId || null,
    rulesetCode: res.rulesetCode || null,
    rulesetVersion: res.rulesetVersion || null,
    statutory: packResultToLegacyBreakdown(res, cfg.mode),
    lines: res.lines,
    totalEmployeeStatutoryMinor: res.totalEmployeeStatutoryMinor,
    totalEmployerStatutoryMinor: res.totalEmployerStatutoryMinor,
    warnings: dedupeWarnings(packOutcome.warnings),
    shadowMismatches: [],
    packResult: res,
  };
}

/**
 * Aggregates unique warnings across all employees in a payroll run so the run header
 * displays a concise summary alongside per-payslip warnings.
 */
export function aggregateRunWarnings(
  results: readonly Pick<OrchestratedPayrollResult, "warnings">[],
): PayrollWarning[] {
  const flat: PayrollWarning[] = [];
  for (const r of results) {
    flat.push(...r.warnings);
  }
  return dedupeWarnings(flat);
}

/**
 * Computes total employee statutory minor units strictly via integer summation.
 */
export function sumEmployeeDeductionsMinor(lines: readonly StatutoryLine[]): number {
  return sumMinor(
    lines
      .filter((l) => l.side === "employee_deduction" || l.side === "tax")
      .map((l) => l.amountMinor),
  );
}

export interface ShadowMismatchFieldSummary {
  field: string;
  count: number;
  minDeltaMinor: number;
  maxDeltaMinor: number;
  maxAbsDeltaMinor: number;
}

/**
 * PII-free per-tenant summary of SHADOW evaluations and mismatches used to evaluate the
 * `SHADOW -> PACK` exit rule:
 * - at least `minPayCycles` (default 2) full pay cycles,
 * - zero unexplained mismatches (`totalMismatches === 0`),
 * - zero shadow errors (`errorCount === 0`),
 * - timeout rate strictly below `timeoutThresholdPct` (proposed default `< 1.0%`),
 * - compared-coverage percentage reported from per-evaluation telemetry.
 */
export interface ShadowMismatchTenantReport {
  businessId: string;
  /** Value/tag mismatches only (excludes SHADOW_TIMEOUT, SHADOW_ERROR, and BLOCKED:*). */
  totalMismatches: number;
  /** Separate per-tenant count of SHADOW_TIMEOUT outcomes. */
  timeoutCount: number;
  /** Separate per-tenant count of SHADOW_ERROR outcomes. */
  errorCount: number;
  /** Separate per-tenant count of BLOCKED:* outcomes. */
  blockedCount: number;
  /** Total SHADOW evaluations observed for this tenant. */
  totalEvaluations: number;
  /** Evaluations that completed legacy-vs-pack comparison (`compared_match` + `compared_mismatch`). */
  comparedCount: number;
  /** Percentage of total evaluations that completed comparison (0..100, 2 decimal places). */
  comparedCoveragePct: number;
  /** Percentage of total evaluations that timed out (0..100, 2 decimal places). */
  timeoutRatePct: number;
  /** Timeout-rate threshold percentage (strictly `<`) required for exit. */
  timeoutThresholdPct: number;
  affectedEmployeeCount: number;
  periodEnds: string[];
  byField: ShadowMismatchFieldSummary[];
  meetsExitCriteria: boolean;
  exitBlockers: string[];
}

export interface ShadowMismatchReportOptions {
  /** Per-evaluation telemetry events emitted by `ShadowMismatchLogger.logEvaluation`. */
  evaluations?: readonly ShadowEvaluationEvent[];
  /** Proposed default `< 1.0%`. */
  timeoutThresholdPct?: number;
  /** Minimum distinct pay periods required before cutover (default `2`). */
  minPayCycles?: number;
}

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

export function buildShadowMismatchReport(
  entries: readonly ShadowMismatchEntry[],
  options?: ShadowMismatchReportOptions,
): ShadowMismatchTenantReport[] {
  const timeoutThresholdPct = options?.timeoutThresholdPct ?? DEFAULT_SHADOW_TIMEOUT_THRESHOLD_PCT;
  const minPayCycles = options?.minPayCycles ?? MIN_SHADOW_PAY_CYCLES;
  const evaluations = options?.evaluations ?? [];

  type TenantBucket = {
    totalMismatches: number;
    entryTimeouts: number;
    entryErrors: number;
    entryBlocked: number;
    evalTotal: number;
    evalCompared: number;
    evalTimeouts: number;
    evalErrors: number;
    evalBlocked: number;
    employeeIds: Set<string>;
    periodEnds: Set<string>;
    fields: Map<string, ShadowMismatchFieldSummary>;
  };

  const byBusiness = new Map<string, TenantBucket>();
  const ensureBucket = (businessId: string): TenantBucket => {
    let bucket = byBusiness.get(businessId);
    if (!bucket) {
      bucket = {
        totalMismatches: 0,
        entryTimeouts: 0,
        entryErrors: 0,
        entryBlocked: 0,
        evalTotal: 0,
        evalCompared: 0,
        evalTimeouts: 0,
        evalErrors: 0,
        evalBlocked: 0,
        employeeIds: new Set<string>(),
        periodEnds: new Set<string>(),
        fields: new Map<string, ShadowMismatchFieldSummary>(),
      };
      byBusiness.set(businessId, bucket);
    }
    return bucket;
  };

  for (const entry of entries) {
    const bucket = ensureBucket(entry.businessId);
    bucket.employeeIds.add(entry.employeeId);
    bucket.periodEnds.add(entry.periodEnd);

    if (entry.field === "SHADOW_TIMEOUT") {
      bucket.entryTimeouts += 1;
      continue;
    }
    if (entry.field === "SHADOW_ERROR") {
      bucket.entryErrors += 1;
      continue;
    }
    if (entry.field.startsWith("BLOCKED:")) {
      bucket.entryBlocked += 1;
      continue;
    }

    bucket.totalMismatches += 1;
    const deltaMinor = entry.packMinor - entry.legacyMinor;
    const absDeltaMinor = Math.abs(deltaMinor);
    const existing = bucket.fields.get(entry.field);
    if (!existing) {
      bucket.fields.set(entry.field, {
        field: entry.field,
        count: 1,
        minDeltaMinor: deltaMinor,
        maxDeltaMinor: deltaMinor,
        maxAbsDeltaMinor: absDeltaMinor,
      });
    } else {
      existing.count += 1;
      if (deltaMinor < existing.minDeltaMinor) existing.minDeltaMinor = deltaMinor;
      if (deltaMinor > existing.maxDeltaMinor) existing.maxDeltaMinor = deltaMinor;
      if (absDeltaMinor > existing.maxAbsDeltaMinor) existing.maxAbsDeltaMinor = absDeltaMinor;
    }
  }

  for (const ev of evaluations) {
    const bucket = ensureBucket(ev.businessId);
    bucket.periodEnds.add(ev.periodEnd);
    bucket.evalTotal += 1;
    if (ev.outcome === "timeout") {
      bucket.evalTimeouts += 1;
    } else if (ev.outcome === "error") {
      bucket.evalErrors += 1;
    } else if (ev.outcome === "blocked") {
      bucket.evalBlocked += 1;
    } else {
      bucket.evalCompared += 1;
    }
  }

  return Array.from(byBusiness.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([businessId, bucket]) => {
      const hasEvalTelemetry = bucket.evalTotal > 0;
      const timeoutCount = Math.max(bucket.entryTimeouts, bucket.evalTimeouts);
      const errorCount = Math.max(bucket.entryErrors, bucket.evalErrors);
      const blockedCount = Math.max(bucket.entryBlocked, bucket.evalBlocked);
      const comparedCount = bucket.evalCompared;
      const totalEvaluations = hasEvalTelemetry
        ? Math.max(bucket.evalTotal, comparedCount + timeoutCount + errorCount + blockedCount)
        : bucket.totalMismatches + timeoutCount + errorCount + blockedCount;

      const comparedCoveragePct = hasEvalTelemetry ? roundPct(comparedCount, totalEvaluations) : 0;
      const timeoutRatePct = roundPct(timeoutCount, totalEvaluations);
      const periodEnds = Array.from(bucket.periodEnds).sort();

      const exitBlockers: string[] = [];
      if (!hasEvalTelemetry) {
        exitBlockers.push("MISSING_EVALUATION_TELEMETRY");
      }
      if (periodEnds.length < minPayCycles) {
        exitBlockers.push("INSUFFICIENT_PAY_CYCLES");
      }
      if (bucket.totalMismatches > 0) {
        exitBlockers.push("UNEXPLAINED_MISMATCHES");
      }
      if (errorCount > 0) {
        exitBlockers.push("SHADOW_ERRORS");
      }
      if (totalEvaluations > 0 && timeoutRatePct >= timeoutThresholdPct) {
        exitBlockers.push("TIMEOUT_RATE_EXCEEDED");
      }

      return {
        businessId,
        totalMismatches: bucket.totalMismatches,
        timeoutCount,
        errorCount,
        blockedCount,
        totalEvaluations,
        comparedCount,
        comparedCoveragePct,
        timeoutRatePct,
        timeoutThresholdPct,
        affectedEmployeeCount: bucket.employeeIds.size,
        periodEnds,
        byField: Array.from(bucket.fields.values()).sort((a, b) => a.field.localeCompare(b.field)),
        meetsExitCriteria: exitBlockers.length === 0,
        exitBlockers,
      };
    });
}
