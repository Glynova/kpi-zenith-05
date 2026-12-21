/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  readServerMaxPayrollEngineMode,
  readTenantPayrollEngineModeFromExtra,
  type PayrollEngineMode,
} from "./payroll/engine-flag";
import { createDefaultPackRegistry } from "./payroll/index";
import {
  buildShadowMismatchReport,
  computeEmployeePayrollStatutory,
  type OrchestratedPayrollResult,
  type ShadowCycleHeadcount,
  type ShadowEvaluationEvent,
  type ShadowMismatchEntry,
  type ShadowMismatchLogger,
  type ShadowMismatchTenantReport,
} from "./payroll/orchestrator";
import type { PackRegistry } from "./payroll/registry";
import { SupabaseStatutoryRulesetRepository } from "./payroll/ruleset-repository";
import type { PayFrequency, StatutoryRulesetRepository } from "./payroll/types";
import type { StaffStatutoryConfig } from "./payroll-statutory";
import { canViewTimeHistoryAndPayslips, type AppRole } from "./permissions";

export interface PayrollBatchItemInput {
  employeeId: string;
  periodEnd: string;
  periodGrossPay: number;
  periodBasicPay?: number | string | null;
  payFrequency?: PayFrequency | null;
  periodFactor: number;
  config?: Partial<StaffStatutoryConfig> | null;
  legacySource?: string | null;
  workCountry?: string | null;
  taxResidency?: string | null;
  legalEntityId?: string | null;
  legalEntityCountryCode?: string | null;
  legalEntityCurrencyCode?: string | null;
  legalEntityLocale?: string | null;
}

export interface ComputePayrollBatchResult {
  tenantEngineMode: PayrollEngineMode;
  globalMaxEngineMode: PayrollEngineMode | null;
  results: Record<string, OrchestratedPayrollResult>;
}

/**
 * Server-side payroll orchestration entry point.
 *
 * Security & kill-switch guarantees:
 * - Verifies workspace membership (`is_business_member`) against the requested `businessId`.
 * - Verifies payroll role authorization (`business_role` checked with `canViewTimeHistoryAndPayslips`:
 *   `owner`, `admin`, `manager`, `hr`, `accountant` only) before computing or reading rulesets.
 * - Reads `business_settings.extra.payroll_engine_mode` from the database (ignores any client mode claim).
 * - Reads `PAYROLL_ENGINE_MAX_MODE` dynamically on EVERY call via `readServerMaxPayrollEngineMode()`
 *   so flipping the server env var to `LEGACY` immediately prevents any pack or `GenericPack`
 *   evaluation across every tenant without restarting or redeploying.
 */
export async function computePayrollBatchCore(params: {
  supabase: any;
  businessId: string;
  items: readonly PayrollBatchItemInput[];
  registry?: PackRegistry;
  rulesetRepository?: StatutoryRulesetRepository;
  shadowLogger?: ShadowMismatchLogger;
  maxModeReader?: () => PayrollEngineMode | null;
}): Promise<ComputePayrollBatchResult> {
  const { supabase, businessId, items } = params;

  const { data: isMember, error: memberError } = await supabase.rpc("is_business_member", {
    _business_id: businessId,
  });
  if (memberError || !isMember) {
    throw new Error("You do not have access to this workspace.");
  }

  const { data: rawRole, error: roleError } = await supabase.rpc("business_role", {
    _business_id: businessId,
  });
  const role = rawRole ? (String(rawRole).trim().toLowerCase() as AppRole) : null;
  if (roleError || !canViewTimeHistoryAndPayslips(role)) {
    throw new Error("You do not have permission to compute payroll for this workspace.");
  }

  const { data: settingsRow } = await supabase
    .from("business_settings")
    .select("extra")
    .eq("business_id", businessId)
    .maybeSingle();

  const tenantEngineMode = readTenantPayrollEngineModeFromExtra(
    (settingsRow?.extra as Record<string, unknown> | null | undefined) ?? null,
  );
  const globalMaxEngineMode = (params.maxModeReader ?? readServerMaxPayrollEngineMode)();

  const registry = params.registry ?? createDefaultPackRegistry();
  const rulesetRepository =
    params.rulesetRepository ?? new SupabaseStatutoryRulesetRepository(supabase);

  const results: Record<string, OrchestratedPayrollResult> = {};
  if (items.length === 0) {
    return { tenantEngineMode, globalMaxEngineMode, results };
  }

  const entries = await Promise.all(
    items.map(async (item) => {
      const res = await computeEmployeePayrollStatutory({
        request: {
          businessId,
          employeeId: item.employeeId,
          periodEnd: item.periodEnd,
          periodGrossPay: item.periodGrossPay,
          periodBasicPay: item.periodBasicPay ?? null,
          payFrequency: item.payFrequency ?? null,
          periodFactor: item.periodFactor,
          config: item.config ?? null,
          legacySource: item.legacySource ?? null,
          workCountry: item.workCountry ?? null,
          taxResidency: item.taxResidency ?? null,
          legalEntityId: item.legalEntityId ?? null,
          legalEntityCountryCode: item.legalEntityCountryCode ?? null,
          legalEntityCurrencyCode: item.legalEntityCurrencyCode ?? null,
          legalEntityLocale: item.legalEntityLocale ?? null,
          tenantEngineMode,
          globalMaxEngineMode,
        },
        registry,
        rulesetRepository,
        shadowLogger: params.shadowLogger,
      });
      return [item.employeeId, res] as const;
    }),
  );

  for (const [employeeId, res] of entries) {
    results[employeeId] = res;
  }

  return { tenantEngineMode, globalMaxEngineMode, results };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ShadowCycleWindow {
  periodStart: string;
  periodEnd: string;
}

export type ShadowCycleHeadcountLookupResult =
  | {
      ok: true;
      cycle: ShadowCycleHeadcount;
    }
  | {
      ok: false;
      reason: "HEADCOUNT_UNKNOWN";
    };

export type BuildServerShadowMismatchReportResult =
  | {
      ok: true;
      status: "ok";
      reports: ShadowMismatchTenantReport[];
    }
  | {
      ok: false;
      status: "blocked";
      blocker: "INVALID_HEADCOUNT";
      error: string;
      reports: ShadowMismatchTenantReport[];
    };

export interface ShadowHeadcountErrorLogger {
  logError(event: {
    code: "HEADCOUNT_QUERY_FAILED" | "HEADCOUNT_INVALID_WINDOW" | "INVALID_HEADCOUNT";
    periodStart?: string;
    periodEnd?: string;
  }): void;
}

const defaultHeadcountErrorLogger: ShadowHeadcountErrorLogger = {
  logError(event) {
    if (typeof console !== "undefined" && typeof console.warn === "function") {
      console.warn("[payroll:shadow-headcount]", JSON.stringify(event));
    }
  },
};

/**
 * Internal server-only helper (no client-callable endpoint).
 *
 * Computes expected AUTO employee headcount for one cycle window directly from stored
 * `public.employments` dates and `public.payroll_profiles.statutory_mode = 'AUTO'`:
 *   hire_date <= periodEnd AND (termination_date IS NULL OR termination_date >= periodStart)
 *
 * Rules:
 * - Inputs (`businessId`, `legalEntityId`, `periodStart`, `periodEnd`) must come from
 *   authorized server code; this helper never trusts client headcount claims.
 * - Uses stored dates only, never mutable current status.
 * - Returns counts only (expectedEmployeeCount, missingHireDateCount); never identities or salaries.
 * - On any query error or invalid window, logs without PII and returns `HEADCOUNT_UNKNOWN` (never a default count).
 */
export async function getShadowCycleHeadcountServer(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  periodStart: string;
  periodEnd: string;
  logger?: ShadowHeadcountErrorLogger;
}): Promise<ShadowCycleHeadcountLookupResult> {
  const { supabase, businessId, legalEntityId, periodStart, periodEnd } = params;
  const logger = params.logger ?? defaultHeadcountErrorLogger;

  if (!ISO_DATE_RE.test(periodStart) || !ISO_DATE_RE.test(periodEnd) || periodStart > periodEnd) {
    logger.logError({ code: "HEADCOUNT_INVALID_WINDOW", periodStart, periodEnd });
    return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
  }

  try {
    const { data: employmentRows, error: empError } = await supabase
      .from("employments")
      .select("id, hire_date, termination_date")
      .eq("business_id", businessId)
      .eq("legal_entity_id", legalEntityId);

    if (empError || !Array.isArray(employmentRows)) {
      logger.logError({ code: "HEADCOUNT_QUERY_FAILED", periodStart, periodEnd });
      return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
    }

    const { data: profileRows, error: profileError } = await supabase
      .from("payroll_profiles")
      .select("employment_id, statutory_mode")
      .eq("business_id", businessId)
      .eq("statutory_mode", "AUTO");

    if (profileError || !Array.isArray(profileRows)) {
      logger.logError({ code: "HEADCOUNT_QUERY_FAILED", periodStart, periodEnd });
      return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
    }

    const autoEmploymentIds = new Set<string>();
    for (const profile of profileRows) {
      if (profile?.statutory_mode === "AUTO" && typeof profile.employment_id === "string") {
        autoEmploymentIds.add(profile.employment_id);
      }
    }

    let expectedEmployeeCount = 0;
    let missingHireDateCount = 0;

    for (const emp of employmentRows) {
      if (typeof emp?.id !== "string" || !autoEmploymentIds.has(emp.id)) continue;

      const hireDate = typeof emp.hire_date === "string" ? emp.hire_date.slice(0, 10) : null;
      const terminationDate =
        typeof emp.termination_date === "string" ? emp.termination_date.slice(0, 10) : null;

      if (!hireDate || !ISO_DATE_RE.test(hireDate)) {
        missingHireDateCount += 1;
        continue;
      }

      if (hireDate <= periodEnd && (!terminationDate || terminationDate >= periodStart)) {
        expectedEmployeeCount += 1;
      }
    }

    return {
      ok: true,
      cycle: {
        periodStart,
        periodEnd,
        expectedEmployeeCount,
        missingHireDateCount,
      },
    };
  } catch {
    logger.logError({ code: "HEADCOUNT_QUERY_FAILED", periodStart, periodEnd });
    return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
  }
}

/**
 * Internal server-only wrapper that derives cycle headcounts from the database and catches
 * `RangeError` for invalid headcounts, returning a blocked/report error state instead of throwing.
 */
export async function buildServerShadowMismatchReport(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  cycles: readonly ShadowCycleWindow[];
  entries: readonly ShadowMismatchEntry[];
  evaluations: readonly ShadowEvaluationEvent[];
  timeoutThresholdPct?: number;
  minPayCycles?: number;
  minComparedCoveragePct?: number;
  minEvaluations?: number;
  headcountByCycleOverride?: readonly ShadowCycleHeadcount[] | null;
  logger?: ShadowHeadcountErrorLogger;
}): Promise<BuildServerShadowMismatchReportResult> {
  const logger = params.logger ?? defaultHeadcountErrorLogger;
  let cycleHeadcounts: readonly ShadowCycleHeadcount[] | null;

  if (params.headcountByCycleOverride !== undefined) {
    cycleHeadcounts = params.headcountByCycleOverride;
  } else if (params.cycles.length === 0) {
    cycleHeadcounts = null;
  } else {
    const resolved: ShadowCycleHeadcount[] = [];
    let allOk = true;
    for (const cycle of params.cycles) {
      const lookup = await getShadowCycleHeadcountServer({
        supabase: params.supabase,
        businessId: params.businessId,
        legalEntityId: params.legalEntityId,
        periodStart: cycle.periodStart,
        periodEnd: cycle.periodEnd,
        logger,
      });
      if (!lookup.ok) {
        allOk = false;
        break;
      }
      resolved.push(lookup.cycle);
    }
    cycleHeadcounts = allOk ? resolved : null;
  }

  try {
    const reports = buildShadowMismatchReport(params.entries, {
      evaluations: params.evaluations,
      cycleHeadcountByBusiness: {
        [params.businessId]: cycleHeadcounts,
      },
      timeoutThresholdPct: params.timeoutThresholdPct,
      minPayCycles: params.minPayCycles,
      minComparedCoveragePct: params.minComparedCoveragePct,
      minEvaluations: params.minEvaluations,
    });
    return {
      ok: true,
      status: "ok",
      reports,
    };
  } catch (err) {
    if (err instanceof RangeError) {
      logger.logError({ code: "INVALID_HEADCOUNT" });
      return {
        ok: false,
        status: "blocked",
        blocker: "INVALID_HEADCOUNT",
        error: "Invalid headcount value; shadow exit report is blocked.",
        reports: [],
      };
    }
    throw err;
  }
}
