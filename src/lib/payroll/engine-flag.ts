/**
 * Feature-flag and table-name definitions for Phase 3 multi-country payroll rollout.
 *
 * Modes (ordered lowest to highest exposure):
 * - `LEGACY`: Compute and serve legacy `computePhStatutoryDeductions` only (default).
 * - `SHADOW`: Compute both legacy and pack engine, log integer minor-unit mismatches
 *             per employee (no PII), and ALWAYS serve legacy output.
 * - `PACK`:   Compute and serve the multi-country pack engine (`PackRegistry` + rulesets).
 *
 * Rollback: flip `business_settings.extra.payroll_engine_mode` or set server-side
 * `PAYROLL_ENGINE_MAX_MODE=LEGACY` to revert instantly without code changes or data loss.
 */

export type PayrollEngineMode = "LEGACY" | "SHADOW" | "PACK";

const MODE_RANK: Record<PayrollEngineMode, number> = {
  LEGACY: 0,
  SHADOW: 1,
  PACK: 2,
};

/**
 * Shared table-name constants mirroring `TAX_TABLES` / `POS_READING_TABLES` conventions
 * while Phase 1 migrations await staging application and `types.ts` regeneration.
 */
export const PAYROLL_TABLES = {
  legalEntities: "legal_entities",
  employments: "employments",
  payrollProfiles: "payroll_profiles",
  employeeGovernmentIds: "employee_government_ids",
  statutoryRulesets: "statutory_rulesets",
  payslipLines: "payslip_lines",
  payroll: "payroll",
  businessSettings: "business_settings",
  shadowEvaluations: "shadow_evaluations",
} as const;

export function parsePayrollEngineMode(raw: unknown): PayrollEngineMode | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toUpperCase();
  if (normalized === "LEGACY" || normalized === "SHADOW" || normalized === "PACK") {
    return normalized;
  }
  return null;
}

/**
 * Emergency kill switch: reads `PAYROLL_ENGINE_MAX_MODE` dynamically on EVERY call
 * (never cached at module load/boot) so flipping the env var rolls back every tenant
 * immediately on the next request.
 * Returns `null` in browser runtimes or when unset/invalid.
 */
export function readServerMaxPayrollEngineMode(
  env?: Record<string, string | undefined>,
): PayrollEngineMode | null {
  const source = env ?? (typeof process !== "undefined" ? process.env : undefined);
  if (!source) return null;
  return parsePayrollEngineMode(source.PAYROLL_ENGINE_MAX_MODE);
}

/**
 * Resolves the effective payroll engine mode for a tenant.
 *
 * Rules:
 * - Unknown / unset tenant flag defaults safely to `"LEGACY"`.
 * - If `globalMaxMode` is supplied (e.g. from `PAYROLL_ENGINE_MAX_MODE`), the effective
 *   mode is capped to `min(tenantMode, globalMaxMode)` so incidents can roll back all
 *   tenants instantaneously.
 */
export function resolvePayrollEngineMode(params: {
  tenantMode?: unknown;
  globalMaxMode?: unknown;
}): PayrollEngineMode {
  const tenant = parsePayrollEngineMode(params.tenantMode) ?? "LEGACY";
  const cap = parsePayrollEngineMode(params.globalMaxMode);
  if (!cap) return tenant;
  return MODE_RANK[tenant] <= MODE_RANK[cap] ? tenant : cap;
}

/**
 * Reads the per-tenant `payroll_engine_mode` stored in `business_settings.extra`.
 */
export function readTenantPayrollEngineModeFromExtra(
  extra: Record<string, unknown> | null | undefined,
): PayrollEngineMode {
  if (!extra || typeof extra !== "object") return "LEGACY";
  return parsePayrollEngineMode(extra.payroll_engine_mode) ?? "LEGACY";
}
