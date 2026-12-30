import { PAYROLL_TABLES } from "./engine-flag";
import type { PayrollProfileDbClient } from "./profile-repository";
import type { PayrollWarning, StatutoryLine } from "./types";

export interface PayrollRowImmutabilityState {
  id: string;
  isLegacy: boolean;
  finalizedAt: string | null;
}

export interface PayslipLineSnapshotInsert {
  business_id: string;
  payroll_id: string;
  employment_id: string | null;
  ruleset_id: string | null;
  component_code: string;
  label: string;
  side: StatutoryLine["side"];
  amount_minor: number;
  currency_code: string;
  currency_minor_unit: number;
  is_manual_override: boolean;
  is_finalized: boolean;
  metadata_json: Record<string, unknown>;
}

/**
 * Returns `true` when a payroll row must NEVER be recomputed or overwritten.
 * - Pre-refactor `payroll.is_legacy = true` rows are permanently frozen without `payslip_lines`.
 * - Any row with `finalized_at` set or existing `payslip_lines.is_finalized = true` is frozen.
 */
export function isPayrollRowImmutable(
  row: PayrollRowImmutabilityState | null | undefined,
  existingLines: readonly { is_finalized?: boolean }[] = [],
): boolean {
  if (!row) return false;
  if (row.isLegacy) return true;
  if (row.finalizedAt) return true;
  return existingLines.some((line) => line.is_finalized === true);
}

/**
 * Builds immutable `payslip_lines` snapshot payloads for a NEW finalization only.
 * Records `ruleset_id`, `currency_code`, `currency_minor_unit`, exact integer `amount_minor`,
 * and warnings in `metadata_json`.
 */
export function buildPayslipLineSnapshots(params: {
  businessId: string;
  payrollId: string;
  employmentId?: string | null;
  rulesetId?: string | null;
  rulesetCode?: string | null;
  rulesetVersion?: string | null;
  lines: readonly StatutoryLine[];
  warnings?: readonly PayrollWarning[];
  isFinalized?: boolean;
}): PayslipLineSnapshotInsert[] {
  const finalized = params.isFinalized !== false;
  const warnings = params.warnings ? [...params.warnings] : [];
  const rulesetMeta =
    params.rulesetCode || params.rulesetVersion
      ? {
          rulesetCode: params.rulesetCode ?? null,
          rulesetVersion: params.rulesetVersion ?? null,
        }
      : {};

  return params.lines.map((line) => ({
    business_id: params.businessId,
    payroll_id: params.payrollId,
    employment_id: params.employmentId ?? null,
    ruleset_id: params.rulesetId ?? null,
    component_code: line.componentCode,
    label: line.label,
    side: line.side,
    amount_minor: line.amountMinor,
    currency_code: line.currencyCode,
    currency_minor_unit: line.currencyMinorUnit,
    is_manual_override: line.isManualOverride,
    is_finalized: finalized,
    metadata_json: {
      ...(line.metadata ?? {}),
      ...rulesetMeta,
      jurisdiction: line.jurisdiction,
      ...(warnings.length > 0 ? { warnings } : {}),
    },
  }));
}

export type FinalizePayslipResult =
  | {
      status: "skipped_legacy" | "skipped_already_finalized";
      payrollId: string;
      insertedLines: 0;
    }
  | {
      status: "finalized";
      payrollId: string;
      insertedLines: number;
      finalizedAt: string;
    };

/**
 * Persists `payslip_lines` snapshots for a newly finalized payroll run.
 * - Never touches legacy rows (`is_legacy = true`).
 * - Never recomputes or overwrites already-finalized rows (`is_finalized = true`).
 * - Records `cross_border_warning`, `legal_entity_id`, `employment_id`, `currency_code`,
 *   and `finalized_at` on `public.payroll`.
 */
export async function finalizePayslipSnapshot(params: {
  client: PayrollProfileDbClient;
  businessId: string;
  payrollId: string;
  legalEntityId?: string | null;
  employmentId?: string | null;
  currencyCode: string;
  rulesetId?: string | null;
  rulesetCode?: string | null;
  rulesetVersion?: string | null;
  lines: readonly StatutoryLine[];
  warnings?: readonly PayrollWarning[];
  finalizedAt?: string;
}): Promise<FinalizePayslipResult> {
  const { data: payrollRow, error: readErr } = await params.client
    .from(PAYROLL_TABLES.payroll)
    .select("id, is_legacy, finalized_at")
    .eq("business_id", params.businessId)
    .eq("id", params.payrollId)
    .maybeSingle();

  if (readErr) {
    throw new Error(`Could not inspect payroll row before finalization: ${readErr.message}`);
  }
  if (!payrollRow) {
    throw new Error(`Payroll row ${params.payrollId} not found in business ${params.businessId}.`);
  }

  if (payrollRow.is_legacy === true) {
    return {
      status: "skipped_legacy",
      payrollId: params.payrollId,
      insertedLines: 0,
    };
  }

  const { data: existingLines, error: linesErr } = await params.client
    .from(PAYROLL_TABLES.payslipLines)
    .select("id, is_finalized")
    .eq("business_id", params.businessId)
    .eq("payroll_id", params.payrollId);

  if (linesErr) {
    throw new Error(`Could not check existing payslip_lines: ${linesErr.message}`);
  }

  const rowState: PayrollRowImmutabilityState = {
    id: String(payrollRow.id),
    isLegacy: Boolean(payrollRow.is_legacy),
    finalizedAt: payrollRow.finalized_at ? String(payrollRow.finalized_at) : null,
  };

  if (
    isPayrollRowImmutable(
      rowState,
      Array.isArray(existingLines) ? (existingLines as { is_finalized?: boolean }[]) : [],
    )
  ) {
    return {
      status: "skipped_already_finalized",
      payrollId: params.payrollId,
      insertedLines: 0,
    };
  }

  const snapshots = buildPayslipLineSnapshots({
    businessId: params.businessId,
    payrollId: params.payrollId,
    employmentId: params.employmentId,
    rulesetId: params.rulesetId,
    rulesetCode: params.rulesetCode,
    rulesetVersion: params.rulesetVersion,
    lines: params.lines,
    warnings: params.warnings,
    isFinalized: true,
  });

  if (snapshots.length > 0) {
    const { error: insertErr } = await params.client
      .from(PAYROLL_TABLES.payslipLines)
      .insert(snapshots);
    if (insertErr) {
      throw new Error(`Could not insert finalized payslip_lines: ${insertErr.message}`);
    }
  }

  const finalizedAt = params.finalizedAt ?? new Date().toISOString();
  const crossBorderWarning =
    params.warnings?.find((w) => w.code === "CROSS_BORDER")?.message ??
    params.warnings?.find((w) => w.code === "LEGACY_COUNTRY_UNCONFIRMED")?.message ??
    null;

  const { error: updateErr } = await params.client
    .from(PAYROLL_TABLES.payroll)
    .update({
      legal_entity_id: params.legalEntityId ?? null,
      employment_id: params.employmentId ?? null,
      currency_code: params.currencyCode,
      cross_border_warning: crossBorderWarning,
      finalized_at: finalizedAt,
      is_legacy: false,
    })
    .eq("business_id", params.businessId)
    .eq("id", params.payrollId);

  if (updateErr) {
    throw new Error(`Could not mark payroll row finalized: ${updateErr.message}`);
  }

  return {
    status: "finalized",
    payrollId: params.payrollId,
    insertedLines: snapshots.length,
    finalizedAt,
  };
}
