/* eslint-disable @typescript-eslint/no-explicit-any */
import { csvCell } from "./csv";
import {
  PAYROLL_TABLES,
  readServerMaxPayrollEngineMode,
  readTenantPayrollEngineModeFromExtra,
  resolvePayrollEngineMode,
  type PayrollEngineMode,
} from "./payroll/engine-flag";
import { createDefaultPackRegistry } from "./payroll/index";
import {
  buildShadowMismatchReport,
  computeEmployeePayrollStatutory,
  consoleShadowMismatchLogger,
  formatShadowCycleKey,
  type OrchestratedPayrollResult,
  type ShadowCycleHeadcount,
  type ShadowEvaluationEvent,
  type ShadowEvaluationOutcome,
  type ShadowMismatchEntry,
  type ShadowMismatchLogger,
  type ShadowMismatchTenantReport,
} from "./payroll/orchestrator";
import type { PackRegistry } from "./payroll/registry";
import { SupabaseStatutoryRulesetRepository } from "./payroll/ruleset-repository";
import type { BlockedReason, PayFrequency, StatutoryRulesetRepository } from "./payroll/types";
import type { StaffStatutoryConfig } from "./payroll-statutory";
import { canViewTimeHistoryAndPayslips, type AppRole } from "./permissions";

export const DEFAULT_SHADOW_WRITE_TIMEOUT_MS = 500;
export const DEFAULT_SHADOW_RETENTION_DAYS = 180;
export const MAX_SHADOW_REPORT_ROWS = 10_000;
const MAX_BUFFERED_MISMATCH_KEYS = 1_000;
const OWNER_ADMIN_ROLES = new Set<string>(["owner", "admin"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const VALID_SHADOW_OUTCOMES = new Set<ShadowEvaluationOutcome>([
  "compared_match",
  "compared_mismatch",
  "no_legacy_baseline",
  "timeout",
  "error",
  "blocked",
]);

const SHADOW_CSV_HEADERS = [
  "business_id",
  "legal_entity_id",
  "cycle_key",
  "period_start",
  "period_end",
  "country_code",
  "ruleset_version",
  "outcome",
  "blocked_reason",
  "mismatch_count",
  "mismatched_fields",
  "deltas_minor_json",
  "duration_ms",
  "created_at",
] as const;

export interface PayrollBatchItemInput {
  employeeId: string;
  periodStart?: string | null;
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

export interface ShadowDeltaMinorEntry {
  legacyMinor: number;
  packMinor: number;
  deltaMinor: number;
  legacyTags?: string[];
  packTags?: string[];
}

export interface ShadowEvaluationRow {
  business_id: string;
  legal_entity_id: string | null;
  employment_id: string | null;
  cycle_key: string;
  period_start: string | null;
  period_end: string;
  country_code: string | null;
  ruleset_id: string | null;
  ruleset_version: string | null;
  outcome: ShadowEvaluationOutcome;
  blocked_reason: string | null;
  mismatch_count: number;
  mismatched_fields: string[];
  deltas_minor: Record<string, ShadowDeltaMinorEntry>;
  duration_ms: number;
}

export interface ShadowWriteMetrics {
  attemptedCount: number;
  succeededCount: number;
  failedCount: number;
  timedOutCount: number;
  lastErrorCode: "SHADOW_WRITE_TIMEOUT" | "SHADOW_WRITE_FAILED" | null;
}

const globalShadowWriteMetrics: ShadowWriteMetrics = {
  attemptedCount: 0,
  succeededCount: 0,
  failedCount: 0,
  timedOutCount: 0,
  lastErrorCode: null,
};

export function getGlobalShadowWriteMetrics(): ShadowWriteMetrics {
  return { ...globalShadowWriteMetrics };
}

export function resetGlobalShadowWriteMetricsForTests(): void {
  globalShadowWriteMetrics.attemptedCount = 0;
  globalShadowWriteMetrics.succeededCount = 0;
  globalShadowWriteMetrics.failedCount = 0;
  globalShadowWriteMetrics.timedOutCount = 0;
  globalShadowWriteMetrics.lastErrorCode = null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toSafeNonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.trunc(value);
}

function toOptionalUuid(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function logShadowWriteFailure(event: {
  code: "SHADOW_WRITE_TIMEOUT" | "SHADOW_WRITE_FAILED";
  outcome: ShadowEvaluationOutcome;
  periodEnd: string;
}): void {
  if (typeof console !== "undefined" && typeof console.warn === "function") {
    console.warn("[payroll:shadow-write-failed]", JSON.stringify(event));
  }
}

async function resolveDefaultAdminClient(): Promise<any> {
  const mod = await import("@/integrations/supabase/client.server");
  return mod.supabaseAdmin;
}

export interface PersistentShadowLogger extends ShadowMismatchLogger {
  getMetrics(): ShadowWriteMetrics;
  /** Non-production helper used by deterministic tests to wait for in-flight detached writes. */
  flush(): Promise<void>;
}

/**
 * Creates a fire-and-forget shadow evaluation logger that writes ONLY to
 * `public.shadow_evaluations` via a service-role client with strict timeout and
 * PII-free failure accounting. Never throws or delays the caller's payroll response.
 */
export function createPersistentShadowLogger(params: {
  getAdminClient?: () => Promise<any>;
  adminClient?: any;
  timeoutMs?: number;
  baseLogger?: ShadowMismatchLogger;
  itemMetadata?: {
    legalEntityId?: string | null;
    periodStart?: string | null;
  };
  onFailure?: (event: {
    code: "SHADOW_WRITE_TIMEOUT" | "SHADOW_WRITE_FAILED";
    outcome: ShadowEvaluationOutcome;
    periodEnd: string;
  }) => void;
  metricsTarget?: ShadowWriteMetrics;
}): PersistentShadowLogger {
  const timeoutMs = Math.max(1, params.timeoutMs ?? DEFAULT_SHADOW_WRITE_TIMEOUT_MS);
  const baseLogger = params.baseLogger ?? consoleShadowMismatchLogger;
  const onFailure = params.onFailure ?? logShadowWriteFailure;
  const metrics = params.metricsTarget ?? globalShadowWriteMetrics;
  const bufferedMismatches = new Map<string, ShadowMismatchEntry[]>();
  const inFlight = new Set<Promise<void>>();

  const makeKey = (businessId: string, employeeId: string, periodEnd: string) =>
    `${businessId}\0${employeeId}\0${periodEnd}`;

  const getAdmin = async () => {
    if (params.adminClient !== undefined) return params.adminClient;
    if (params.getAdminClient) return params.getAdminClient();
    return resolveDefaultAdminClient();
  };

  const resolveEmploymentIdBestEffort = async (
    client: any,
    businessId: string,
    employeeId: string,
    legalEntityId: string | null,
  ): Promise<string | null> => {
    if (!UUID_RE.test(businessId) || !UUID_RE.test(employeeId)) return null;
    try {
      let query = client
        .from(PAYROLL_TABLES.employments)
        .select("id")
        .eq("business_id", businessId)
        .eq("employee_id", employeeId);
      if (legalEntityId) {
        query = query.eq("legal_entity_id", legalEntityId);
      }
      const res = typeof query.maybeSingle === "function" ? await query.maybeSingle() : await query;
      if (res?.error) return null;
      const row = Array.isArray(res?.data) ? res.data[0] : res?.data;
      return toOptionalUuid(row?.id);
    } catch {
      return null;
    }
  };

  const dispatchInsert = (event: ShadowEvaluationEvent, diffs: ShadowMismatchEntry[]) => {
    metrics.attemptedCount += 1;

    const legalEntityId = toOptionalUuid(params.itemMetadata?.legalEntityId ?? null);
    const periodStartRaw = event.periodStart ?? params.itemMetadata?.periodStart ?? null;
    const periodStart =
      typeof periodStartRaw === "string" && ISO_DATE_RE.test(periodStartRaw)
        ? periodStartRaw
        : null;
    const cycleKey = formatShadowCycleKey(event.periodEnd, periodStart).slice(0, 64);

    const mismatchedFieldsSet = new Set<string>();
    const deltasMinor: Record<string, ShadowDeltaMinorEntry> = {};
    for (const d of diffs) {
      const fieldName = typeof d.field === "string" ? d.field.trim().slice(0, 128) : "";
      if (!fieldName) continue;
      mismatchedFieldsSet.add(fieldName);
      const legacyMinor = Number.isFinite(d.legacyMinor) ? Math.trunc(d.legacyMinor) : 0;
      const packMinor = Number.isFinite(d.packMinor) ? Math.trunc(d.packMinor) : 0;
      const deltaEntry: ShadowDeltaMinorEntry = {
        legacyMinor,
        packMinor,
        deltaMinor: packMinor - legacyMinor,
      };
      if (Array.isArray(d.legacyTags)) deltaEntry.legacyTags = d.legacyTags.map(String);
      if (Array.isArray(d.packTags)) deltaEntry.packTags = d.packTags.map(String);
      deltasMinor[fieldName] = deltaEntry;
    }

    const work = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const writePromise = (async () => {
          const client = await getAdmin();
          if (!client || typeof client.from !== "function") {
            return { kind: "error" as const };
          }
          const employmentId = await resolveEmploymentIdBestEffort(
            client,
            event.businessId,
            event.employeeId,
            legalEntityId,
          );
          const payload: ShadowEvaluationRow = {
            business_id: event.businessId,
            legal_entity_id: legalEntityId,
            employment_id: employmentId,
            cycle_key: cycleKey,
            period_start: periodStart,
            period_end: event.periodEnd,
            country_code:
              typeof event.countryCode === "string" && event.countryCode.trim().length >= 2
                ? event.countryCode.trim().slice(0, 16)
                : null,
            ruleset_id: toOptionalUuid(event.rulesetId),
            ruleset_version:
              typeof event.rulesetVersion === "string" && event.rulesetVersion.trim().length > 0
                ? event.rulesetVersion.trim().slice(0, 64)
                : null,
            outcome: event.outcome,
            blocked_reason:
              typeof event.blockedReason === "string" && event.blockedReason.trim().length > 0
                ? event.blockedReason.trim().slice(0, 64)
                : null,
            mismatch_count: toSafeNonNegativeInt(event.mismatchCount),
            mismatched_fields: Array.from(mismatchedFieldsSet).sort(),
            deltas_minor: deltasMinor,
            duration_ms: toSafeNonNegativeInt(event.durationMs),
          };
          const { error } = await client.from(PAYROLL_TABLES.shadowEvaluations).insert(payload);
          if (error) {
            return { kind: "error" as const };
          }
          return { kind: "ok" as const };
        })();

        const timeoutPromise = new Promise<{ kind: "timeout" }>((resolve) => {
          timer = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
          if (typeof (timer as { unref?: () => void }).unref === "function") {
            (timer as { unref: () => void }).unref();
          }
        });

        // Prevent unhandled rejections if the underlying write rejects after timeout.
        writePromise.catch(() => undefined);

        const result = await Promise.race([writePromise, timeoutPromise]);
        if (result.kind === "ok") {
          metrics.succeededCount += 1;
        } else if (result.kind === "timeout") {
          metrics.failedCount += 1;
          metrics.timedOutCount += 1;
          metrics.lastErrorCode = "SHADOW_WRITE_TIMEOUT";
          onFailure({
            code: "SHADOW_WRITE_TIMEOUT",
            outcome: event.outcome,
            periodEnd: event.periodEnd,
          });
        } else {
          metrics.failedCount += 1;
          metrics.lastErrorCode = "SHADOW_WRITE_FAILED";
          onFailure({
            code: "SHADOW_WRITE_FAILED",
            outcome: event.outcome,
            periodEnd: event.periodEnd,
          });
        }
      } catch {
        metrics.failedCount += 1;
        metrics.lastErrorCode = "SHADOW_WRITE_FAILED";
        onFailure({
          code: "SHADOW_WRITE_FAILED",
          outcome: event.outcome,
          periodEnd: event.periodEnd,
        });
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    })();

    inFlight.add(work);
    work.finally(() => {
      inFlight.delete(work);
    });
  };

  return {
    logMismatch(entry) {
      try {
        baseLogger.logMismatch(entry);
      } catch {
        // Never allow console/base logger failures to affect payroll.
      }
      const key = makeKey(entry.businessId, entry.employeeId, entry.periodEnd);
      if (!bufferedMismatches.has(key) && bufferedMismatches.size >= MAX_BUFFERED_MISMATCH_KEYS) {
        const oldestKey = bufferedMismatches.keys().next().value;
        if (oldestKey !== undefined) bufferedMismatches.delete(oldestKey);
      }
      const list = bufferedMismatches.get(key) ?? [];
      list.push(entry);
      bufferedMismatches.set(key, list);
    },
    logEvaluation(event) {
      try {
        baseLogger.logEvaluation?.(event);
      } catch {
        // Never allow console/base logger failures to affect payroll.
      }
      const key = makeKey(event.businessId, event.employeeId, event.periodEnd);
      const diffs = bufferedMismatches.get(key) ?? [];
      bufferedMismatches.delete(key);
      // Fire-and-forget: intentionally not awaited.
      dispatchInsert(event, diffs);
    },
    getMetrics() {
      return { ...metrics };
    },
    async flush() {
      await Promise.allSettled(Array.from(inFlight));
    },
  };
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
 * - In `SHADOW` mode only, persists PII-free `shadow_evaluations` rows via fire-and-forget
 *   service-role writes with timeout; never delays or alters the served legacy output.
 */
export async function computePayrollBatchCore(params: {
  supabase: any;
  businessId: string;
  items: readonly PayrollBatchItemInput[];
  registry?: PackRegistry;
  rulesetRepository?: StatutoryRulesetRepository;
  shadowLogger?: ShadowMismatchLogger;
  shadowAdminClient?: any;
  shadowWriteTimeoutMs?: number;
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
  const effectiveMode = resolvePayrollEngineMode({
    tenantMode: tenantEngineMode,
    globalMaxMode: globalMaxEngineMode,
  });

  const registry = params.registry ?? createDefaultPackRegistry();
  const rulesetRepository =
    params.rulesetRepository ?? new SupabaseStatutoryRulesetRepository(supabase);

  const results: Record<string, OrchestratedPayrollResult> = {};
  if (items.length === 0) {
    return { tenantEngineMode, globalMaxEngineMode, results };
  }

  const usePersistentShadowLogger =
    effectiveMode === "SHADOW" &&
    (params.shadowAdminClient !== undefined || params.shadowLogger === undefined);

  const entries = await Promise.all(
    items.map(async (item) => {
      const itemShadowLogger: ShadowMismatchLogger | undefined = usePersistentShadowLogger
        ? createPersistentShadowLogger({
            adminClient: params.shadowAdminClient,
            timeoutMs: params.shadowWriteTimeoutMs,
            baseLogger: params.shadowLogger ?? consoleShadowMismatchLogger,
            itemMetadata: {
              legalEntityId: item.legalEntityId ?? null,
              periodStart: item.periodStart ?? null,
            },
          })
        : params.shadowLogger;

      const res = await computeEmployeePayrollStatutory({
        request: {
          businessId,
          employeeId: item.employeeId,
          periodStart: item.periodStart ?? null,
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
        shadowLogger: itemShadowLogger,
      });
      return [item.employeeId, res] as const;
    }),
  );

  for (const [employeeId, res] of entries) {
    results[employeeId] = res;
  }

  return { tenantEngineMode, globalMaxEngineMode, results };
}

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
    code:
      | "HEADCOUNT_QUERY_FAILED"
      | "HEADCOUNT_INVALID_WINDOW"
      | "INVALID_HEADCOUNT"
      | "LEGACY_CONFIG_READ_FAILED";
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
 * Also checks `business_settings.extra.staff_statutory_configs` for employees that have
 * NO `payroll_profiles` row anywhere in the business (any statutory_mode), returning
 * `legacyOnlyEmployeeCount` (count only; never added to `expectedEmployeeCount`, never
 * exposes employee IDs). JSON read or parse errors fail closed to `HEADCOUNT_UNKNOWN`.
 *
 * Rules:
 * - Inputs (`businessId`, `legalEntityId`, `periodStart`, `periodEnd`) must come from
 *   authorized server code; this helper never trusts client headcount claims.
 * - Uses stored dates only, never mutable current status.
 * - Returns counts only; never identities or salaries.
 * - On any query error or invalid window, logs without PII and returns `HEADCOUNT_UNKNOWN`.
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
    // Load all business employments (so cross-entity payroll_profiles rows count as migrated).
    const { data: allEmploymentRows, error: empError } = await supabase
      .from(PAYROLL_TABLES.employments)
      .select("id, employee_id, legal_entity_id, hire_date, termination_date")
      .eq("business_id", businessId);

    if (empError || !Array.isArray(allEmploymentRows)) {
      logger.logError({ code: "HEADCOUNT_QUERY_FAILED", periodStart, periodEnd });
      return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
    }

    // Load ALL payroll_profiles rows for the business (AUTO, OFF, MANUAL) so non-AUTO
    // profiled employees are not misclassified as legacy-only.
    const { data: profileRows, error: profileError } = await supabase
      .from(PAYROLL_TABLES.payrollProfiles)
      .select("employment_id, statutory_mode")
      .eq("business_id", businessId);

    if (profileError || !Array.isArray(profileRows)) {
      logger.logError({ code: "HEADCOUNT_QUERY_FAILED", periodStart, periodEnd });
      return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
    }

    const employmentToEmployeeId = new Map<string, string>();
    for (const emp of allEmploymentRows) {
      if (typeof emp?.id === "string" && typeof emp?.employee_id === "string") {
        employmentToEmployeeId.set(emp.id, emp.employee_id);
      }
    }

    const autoEmploymentIds = new Set<string>();
    const profiledEmployeeIds = new Set<string>();
    for (const profile of profileRows) {
      if (typeof profile?.employment_id !== "string") continue;
      if (profile?.statutory_mode === "AUTO") {
        autoEmploymentIds.add(profile.employment_id);
      }
      const mappedEmployeeId = employmentToEmployeeId.get(profile.employment_id);
      if (mappedEmployeeId) {
        profiledEmployeeIds.add(mappedEmployeeId);
      }
    }

    let expectedEmployeeCount = 0;
    let missingHireDateCount = 0;

    for (const emp of allEmploymentRows) {
      if (emp?.legal_entity_id !== legalEntityId) continue;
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

    // Read legacy business_settings.extra.staff_statutory_configs JSON.
    const settingsQuery = supabase
      .from(PAYROLL_TABLES.businessSettings)
      .select("extra")
      .eq("business_id", businessId);
    const { data: settingsData, error: settingsError } =
      typeof settingsQuery.maybeSingle === "function"
        ? await settingsQuery.maybeSingle()
        : await settingsQuery;

    if (settingsError) {
      logger.logError({ code: "LEGACY_CONFIG_READ_FAILED", periodStart, periodEnd });
      return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
    }

    const settingsRow = Array.isArray(settingsData) ? settingsData[0] : settingsData;
    const rawExtra = settingsRow?.extra;
    if (rawExtra !== null && rawExtra !== undefined && !isPlainObject(rawExtra)) {
      logger.logError({ code: "LEGACY_CONFIG_READ_FAILED", periodStart, periodEnd });
      return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
    }

    let legacyOnlyEmployeeCount = 0;
    const rawLegacyConfigs = isPlainObject(rawExtra) ? rawExtra.staff_statutory_configs : undefined;

    if (rawLegacyConfigs !== null && rawLegacyConfigs !== undefined) {
      if (!isPlainObject(rawLegacyConfigs)) {
        logger.logError({ code: "LEGACY_CONFIG_READ_FAILED", periodStart, periodEnd });
        return { ok: false, reason: "HEADCOUNT_UNKNOWN" };
      }

      for (const [employeeKey, rawConfig] of Object.entries(rawLegacyConfigs)) {
        if (!employeeKey.trim()) continue;
        if (!isPlainObject(rawConfig)) continue;
        if (!profiledEmployeeIds.has(employeeKey)) {
          legacyOnlyEmployeeCount += 1;
        }
      }
    }

    return {
      ok: true,
      cycle: {
        periodStart,
        periodEnd,
        expectedEmployeeCount,
        missingHireDateCount,
        legacyOnlyEmployeeCount,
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

export interface ShadowEvaluationReportInput {
  businessId: string;
  legalEntityId: string;
  cycles?: readonly ShadowCycleWindow[];
  dateFrom?: string;
  dateTo?: string;
  timeoutThresholdPct?: number;
  minPayCycles?: number;
  minComparedCoveragePct?: number;
  minEvaluations?: number;
}

export interface ShadowEvaluationReportResult {
  ok: boolean;
  status: "ok" | "blocked";
  blocker?: "INVALID_HEADCOUNT";
  error?: string;
  report: ShadowMismatchTenantReport | null;
  csv: string;
  summary: {
    rowCount: number;
    truncated: boolean;
    retentionDays: number;
    writeMetrics: ShadowWriteMetrics;
  };
}

function buildShadowEvaluationsCsv(rows: readonly Record<string, unknown>[]): string {
  const lines: string[] = [SHADOW_CSV_HEADERS.map((h) => csvCell(h)).join(",")];
  for (const row of rows) {
    const mismatchedFields = Array.isArray(row.mismatched_fields)
      ? row.mismatched_fields.map(String).join("|")
      : "";
    const deltasJson = isPlainObject(row.deltas_minor) ? JSON.stringify(row.deltas_minor) : "{}";
    const cells = [
      row.business_id ?? "",
      row.legal_entity_id ?? "",
      row.cycle_key ?? "",
      row.period_start ?? "",
      row.period_end ?? "",
      row.country_code ?? "",
      row.ruleset_version ?? "",
      row.outcome ?? "",
      row.blocked_reason ?? "",
      typeof row.mismatch_count === "number" ? row.mismatch_count : 0,
      mismatchedFields,
      deltasJson,
      typeof row.duration_ms === "number" ? row.duration_ms : 0,
      row.created_at ?? "",
    ];
    lines.push(cells.map((c) => csvCell(c)).join(","));
  }
  return lines.join("\n");
}

/**
 * Owner/admin-only server function core returning a tenant's persisted shadow evaluation
 * report plus a formula-neutralized CSV export for accountant review.
 *
 * Promotion `SHADOW -> PACK` remains a manual, audited action with accountant sign-off.
 */
export async function getShadowEvaluationReportCore(params: {
  supabase: any;
  input: ShadowEvaluationReportInput;
  logger?: ShadowHeadcountErrorLogger;
  writeMetrics?: ShadowWriteMetrics;
}): Promise<ShadowEvaluationReportResult> {
  const { supabase, input } = params;

  const { data: isMember, error: memberError } = await supabase.rpc("is_business_member", {
    _business_id: input.businessId,
  });
  if (memberError || !isMember) {
    throw new Error("You do not have access to this workspace.");
  }

  const { data: rawRole, error: roleError } = await supabase.rpc("business_role", {
    _business_id: input.businessId,
  });
  const role = rawRole ? String(rawRole).trim().toLowerCase() : "";
  if (roleError || !OWNER_ADMIN_ROLES.has(role)) {
    throw new Error("Only business owners and admins can retrieve shadow evaluation reports.");
  }

  let query = supabase
    .from(PAYROLL_TABLES.shadowEvaluations)
    .select(
      "id, business_id, legal_entity_id, employment_id, cycle_key, period_start, period_end, country_code, ruleset_id, ruleset_version, outcome, blocked_reason, mismatch_count, mismatched_fields, deltas_minor, duration_ms, created_at",
    )
    .eq("business_id", input.businessId)
    .eq("legal_entity_id", input.legalEntityId);

  if (input.dateFrom && ISO_DATE_RE.test(input.dateFrom) && typeof query.gte === "function") {
    query = query.gte("period_end", input.dateFrom);
  }
  if (input.dateTo && ISO_DATE_RE.test(input.dateTo) && typeof query.lte === "function") {
    query = query.lte("period_end", input.dateTo);
  }
  if (typeof query.order === "function") {
    query = query.order("period_end", { ascending: true });
  }
  if (typeof query.limit === "function") {
    query = query.limit(MAX_SHADOW_REPORT_ROWS + 1);
  }

  const { data: rawRows, error: rowsError } = await query;
  if (rowsError || !Array.isArray(rawRows)) {
    throw new Error("Failed to read shadow evaluation records.");
  }

  const filteredRows = rawRows.filter((row: Record<string, unknown>) => {
    const periodEnd = typeof row?.period_end === "string" ? row.period_end.slice(0, 10) : "";
    if (input.dateFrom && periodEnd < input.dateFrom) return false;
    if (input.dateTo && periodEnd > input.dateTo) return false;
    return true;
  });

  const truncated = filteredRows.length > MAX_SHADOW_REPORT_ROWS;
  const rows = truncated ? filteredRows.slice(0, MAX_SHADOW_REPORT_ROWS) : filteredRows;

  const evaluations: ShadowEvaluationEvent[] = [];
  const entries: ShadowMismatchEntry[] = [];
  const inferredCycles = new Map<string, ShadowCycleWindow>();

  for (const row of rows) {
    const rowId = typeof row.id === "string" ? row.id : String(evaluations.length);
    const periodStart =
      typeof row.period_start === "string" && ISO_DATE_RE.test(row.period_start.slice(0, 10))
        ? row.period_start.slice(0, 10)
        : undefined;
    const periodEnd = typeof row.period_end === "string" ? row.period_end.slice(0, 10) : "";
    if (!ISO_DATE_RE.test(periodEnd)) continue;

    if (periodStart) {
      inferredCycles.set(`${periodStart}..${periodEnd}`, { periodStart, periodEnd });
    }

    const opaqueEmployeeKey =
      typeof row.employment_id === "string" && row.employment_id.length > 0
        ? row.employment_id
        : `unmapped:${rowId}`;
    const rawOutcome =
      typeof row.outcome === "string" ? (row.outcome as ShadowEvaluationOutcome) : "error";
    const outcome: ShadowEvaluationOutcome = VALID_SHADOW_OUTCOMES.has(rawOutcome)
      ? rawOutcome
      : "error";

    evaluations.push({
      businessId: input.businessId,
      employeeId: opaqueEmployeeKey,
      ...(periodStart ? { periodStart } : {}),
      periodEnd,
      countryCode: typeof row.country_code === "string" ? row.country_code : null,
      rulesetId: typeof row.ruleset_id === "string" ? row.ruleset_id : null,
      rulesetVersion: typeof row.ruleset_version === "string" ? row.ruleset_version : null,
      outcome,
      ...(typeof row.blocked_reason === "string" && row.blocked_reason.length > 0
        ? { blockedReason: row.blocked_reason as BlockedReason }
        : {}),
      mismatchCount: toSafeNonNegativeInt(row.mismatch_count),
      durationMs: toSafeNonNegativeInt(row.duration_ms),
    });

    if (isPlainObject(row.deltas_minor)) {
      for (const [field, rawDelta] of Object.entries(row.deltas_minor)) {
        if (!isPlainObject(rawDelta)) continue;
        entries.push({
          businessId: input.businessId,
          employeeId: opaqueEmployeeKey,
          periodEnd,
          rulesetId: typeof row.ruleset_id === "string" ? row.ruleset_id : null,
          rulesetVersion: typeof row.ruleset_version === "string" ? row.ruleset_version : null,
          countryCode: typeof row.country_code === "string" ? row.country_code : null,
          field,
          legacyMinor:
            typeof rawDelta.legacyMinor === "number" && Number.isFinite(rawDelta.legacyMinor)
              ? Math.trunc(rawDelta.legacyMinor)
              : 0,
          packMinor:
            typeof rawDelta.packMinor === "number" && Number.isFinite(rawDelta.packMinor)
              ? Math.trunc(rawDelta.packMinor)
              : 0,
          ...(Array.isArray(rawDelta.legacyTags)
            ? { legacyTags: rawDelta.legacyTags.map(String) }
            : {}),
          ...(Array.isArray(rawDelta.packTags) ? { packTags: rawDelta.packTags.map(String) } : {}),
        });
      }
    }
  }

  const cyclesToCheck =
    input.cycles && input.cycles.length > 0
      ? input.cycles
      : Array.from(inferredCycles.values()).sort((a, b) =>
          a.periodEnd === b.periodEnd
            ? a.periodStart.localeCompare(b.periodStart)
            : a.periodEnd.localeCompare(b.periodEnd),
        );

  const reportResult = await buildServerShadowMismatchReport({
    supabase,
    businessId: input.businessId,
    legalEntityId: input.legalEntityId,
    cycles: cyclesToCheck,
    entries,
    evaluations,
    timeoutThresholdPct: input.timeoutThresholdPct,
    minPayCycles: input.minPayCycles,
    minComparedCoveragePct: input.minComparedCoveragePct,
    minEvaluations: input.minEvaluations,
    logger: params.logger,
  });

  const csv = buildShadowEvaluationsCsv(rows);
  const summary = {
    rowCount: rows.length,
    truncated,
    retentionDays: DEFAULT_SHADOW_RETENTION_DAYS,
    writeMetrics: params.writeMetrics ? { ...params.writeMetrics } : getGlobalShadowWriteMetrics(),
  };

  if (!reportResult.ok) {
    return {
      ok: false,
      status: "blocked",
      blocker: reportResult.blocker,
      error: reportResult.error,
      report: null,
      csv,
      summary,
    };
  }

  return {
    ok: true,
    status: "ok",
    report: reportResult.reports[0] ?? null,
    csv,
    summary,
  };
}
