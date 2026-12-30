import { normalizeStaffStatutoryConfig, type StaffStatutoryConfig } from "@/lib/payroll-statutory";
import {
  resolveDefaultLocaleForCountry,
  sanitizeIsoCountryCode,
} from "@/lib/payroll-entity-autosync";

import { PAYROLL_TABLES, type PayrollEngineMode } from "./engine-flag";
import type { StatutoryDeductionMode } from "./types";

export type PayrollProfileSource = "payroll_profiles" | "legacy_json" | "default";

export interface LegalEntityContext {
  id: string;
  businessId: string;
  code: string;
  legalName: string;
  countryCode: string | null;
  currencyCode: string | null;
  locale: string | null;
}

export interface EmploymentContext {
  id: string;
  businessId: string;
  employeeId: string;
  legalEntityId: string;
  workCountry: string | null;
  taxResidency: string | null;
  payFrequency: string;
  isPrimary: boolean;
}

export interface PayrollProfileRecord {
  id: string;
  businessId: string;
  employmentId: string;
  statutoryMode: StatutoryDeductionMode;
  countryPackVersion: string | null;
  taxStatus: string;
  componentFlags: Record<string, boolean>;
  manualOverrides: Record<string, number | null>;
  labels: Record<string, string | null>;
  legacySource: string | null;
}

export interface EmployeePayrollContext {
  businessId: string;
  employeeId: string;
  source: PayrollProfileSource;
  config: StaffStatutoryConfig;
  legacySource: string | null;
  legalEntity: LegalEntityContext | null;
  employment: EmploymentContext | null;
  profile: PayrollProfileRecord | null;
}

export function legacyModeToCanonical(mode: StaffStatutoryConfig["mode"]): StatutoryDeductionMode {
  if (mode === "auto") return "AUTO";
  if (mode === "manual") return "MANUAL";
  return "OFF";
}

export function canonicalModeToLegacy(mode: StatutoryDeductionMode): StaffStatutoryConfig["mode"] {
  if (mode === "AUTO") return "auto";
  if (mode === "MANUAL") return "manual";
  return "off";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readNullableString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Converts a `public.payroll_profiles` database row into the normalized
 * `StaffStatutoryConfig` shape consumed by existing callers and golden snapshots.
 */
export function payrollProfileRowToStaffConfig(row: {
  statutory_mode?: unknown;
  tax_status?: unknown;
  component_flags?: unknown;
  manual_overrides?: unknown;
  labels?: unknown;
}): StaffStatutoryConfig {
  const modeRaw = String(row.statutory_mode ?? "OFF").toUpperCase();
  const mode: StaffStatutoryConfig["mode"] =
    modeRaw === "AUTO" ? "auto" : modeRaw === "MANUAL" ? "manual" : "off";

  const flags = asRecord(row.component_flags);
  const manuals = asRecord(row.manual_overrides);
  const labels = asRecord(row.labels);

  return normalizeStaffStatutoryConfig({
    mode,
    taxStatus: readNullableString(row.tax_status) ?? "Regular",
    includeSss: flags.includeSss !== false,
    includePhilHealth: flags.includePhilHealth !== false,
    includePagIbig: flags.includePagIbig !== false,
    includeWithholdingTax: flags.includeWithholdingTax !== false,
    manualSss: readNullableNumber(manuals.manualSss),
    manualPhilHealth: readNullableNumber(manuals.manualPhilHealth),
    manualPagIbig: readNullableNumber(manuals.manualPagIbig),
    manualWithholdingTax: readNullableNumber(manuals.manualWithholdingTax),
    allowanceLabel: readNullableString(labels.allowanceLabel),
    otherDeductionLabel: readNullableString(labels.otherDeductionLabel),
  });
}

/**
 * Serializes a normalized `StaffStatutoryConfig` into a `public.payroll_profiles` write payload.
 */
export function staffConfigToPayrollProfilePayload(params: {
  businessId: string;
  employmentId: string;
  config: Partial<StaffStatutoryConfig>;
  countryPackVersion?: string | null;
  updatedBy?: string | null;
}): {
  business_id: string;
  employment_id: string;
  statutory_mode: StatutoryDeductionMode;
  country_pack_version: string | null;
  tax_status: string;
  component_flags: Record<string, boolean>;
  manual_overrides: Record<string, number | null>;
  labels: Record<string, string | null>;
  updated_by: string | null;
} {
  const clean = normalizeStaffStatutoryConfig(params.config);
  return {
    business_id: params.businessId,
    employment_id: params.employmentId,
    statutory_mode: legacyModeToCanonical(clean.mode),
    country_pack_version: params.countryPackVersion ?? null,
    tax_status: clean.taxStatus,
    component_flags: {
      includeSss: clean.includeSss,
      includePhilHealth: clean.includePhilHealth,
      includePagIbig: clean.includePagIbig,
      includeWithholdingTax: clean.includeWithholdingTax,
    },
    manual_overrides: {
      manualSss: clean.manualSss,
      manualPhilHealth: clean.manualPhilHealth,
      manualPagIbig: clean.manualPagIbig,
      manualWithholdingTax: clean.manualWithholdingTax,
    },
    labels: {
      allowanceLabel: clean.allowanceLabel,
      otherDeductionLabel: clean.otherDeductionLabel,
    },
    updated_by: params.updatedBy ?? null,
  };
}

export interface PayrollProfileDbClient {
  from(table: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function mapLegalEntity(row: Record<string, unknown>): LegalEntityContext {
  return {
    id: String(row.id),
    businessId: String(row.business_id),
    code: String(row.code ?? "DEFAULT"),
    legalName: String(row.legal_name ?? ""),
    countryCode: readNullableString(row.country_code),
    currencyCode: readNullableString(row.currency_code),
    locale: readNullableString(row.locale),
  };
}

function mapEmployment(row: Record<string, unknown>): EmploymentContext {
  return {
    id: String(row.id),
    businessId: String(row.business_id),
    employeeId: String(row.employee_id),
    legalEntityId: String(row.legal_entity_id),
    workCountry: readNullableString(row.work_country),
    taxResidency: readNullableString(row.tax_residency),
    payFrequency: String(row.pay_frequency ?? "semi_monthly"),
    isPrimary: Boolean(row.is_primary),
  };
}

function mapProfile(row: Record<string, unknown>): PayrollProfileRecord {
  const modeRaw = String(row.statutory_mode ?? "OFF").toUpperCase();
  const statutoryMode: StatutoryDeductionMode =
    modeRaw === "AUTO" ? "AUTO" : modeRaw === "MANUAL" ? "MANUAL" : "OFF";
  const flags = asRecord(row.component_flags);
  const manuals = asRecord(row.manual_overrides);
  const labels = asRecord(row.labels);

  return {
    id: String(row.id),
    businessId: String(row.business_id),
    employmentId: String(row.employment_id),
    statutoryMode,
    countryPackVersion: readNullableString(row.country_pack_version),
    taxStatus: readNullableString(row.tax_status) ?? "Regular",
    componentFlags: {
      includeSss: flags.includeSss !== false,
      includePhilHealth: flags.includePhilHealth !== false,
      includePagIbig: flags.includePagIbig !== false,
      includeWithholdingTax: flags.includeWithholdingTax !== false,
    },
    manualOverrides: {
      manualSss: readNullableNumber(manuals.manualSss),
      manualPhilHealth: readNullableNumber(manuals.manualPhilHealth),
      manualPagIbig: readNullableNumber(manuals.manualPagIbig),
      manualWithholdingTax: readNullableNumber(manuals.manualWithholdingTax),
    },
    labels: {
      allowanceLabel: readNullableString(labels.allowanceLabel),
      otherDeductionLabel: readNullableString(labels.otherDeductionLabel),
    },
    legacySource: readNullableString(row.legacy_source),
  };
}

/**
 * Mode-aware dual-read loader for a single business:
 * - In `LEGACY` mode: reads `legacyJsonConfigs` (`business_settings.extra.staff_statutory_configs`)
 *   FIRST, falling back to `payroll_profiles` only when no legacy JSON entry exists.
 * - In `SHADOW` / `PACK` mode (default): reads `payroll_profiles` FIRST, falling back to
 *   `legacyJsonConfigs` when no `payroll_profiles` row exists.
 */
export function mergeDualReadPayrollContexts(params: {
  businessId: string;
  employeeIds: readonly string[];
  legalEntityRows: readonly Record<string, unknown>[];
  employmentRows: readonly Record<string, unknown>[];
  profileRows: readonly Record<string, unknown>[];
  legacyJsonConfigs?: Record<string, Partial<StaffStatutoryConfig> | undefined> | null;
  engineMode?: PayrollEngineMode;
  fallbackBusinessCountry?: string | null;
}): Record<string, EmployeePayrollContext> {
  const businessEntityRows = params.legalEntityRows.filter(
    (row) => String(row.business_id) === params.businessId,
  );
  const entitiesById = new Map<string, LegalEntityContext>();
  let defaultEntityId: string | null = null;
  for (const row of businessEntityRows) {
    const entity = mapLegalEntity(row);
    entitiesById.set(entity.id, entity);
    if (!defaultEntityId && Boolean(row.is_default)) {
      defaultEntityId = entity.id;
    }
  }
  if (!defaultEntityId && businessEntityRows.length === 1) {
    defaultEntityId = String(businessEntityRows[0].id);
  }
  const fallbackCountry = sanitizeIsoCountryCode(params.fallbackBusinessCountry);
  const enrichDefaultEntityCountry = (
    entity: LegalEntityContext | null,
  ): LegalEntityContext | null => {
    if (!entity) return null;
    if (entity.countryCode || !fallbackCountry || entity.id !== defaultEntityId) {
      return entity;
    }
    return {
      ...entity,
      countryCode: fallbackCountry,
      locale: entity.locale ?? resolveDefaultLocaleForCountry(fallbackCountry),
    };
  };
  const defaultEntity = defaultEntityId
    ? enrichDefaultEntityCountry(entitiesById.get(defaultEntityId) ?? null)
    : null;

  const primaryEmploymentByEmp = new Map<string, EmploymentContext>();
  for (const row of params.employmentRows) {
    if (String(row.business_id) !== params.businessId) continue;
    const emp = mapEmployment(row);
    const prev = primaryEmploymentByEmp.get(emp.employeeId);
    if (!prev || (emp.isPrimary && !prev.isPrimary)) {
      primaryEmploymentByEmp.set(emp.employeeId, emp);
    }
  }

  const profileByEmploymentId = new Map<string, PayrollProfileRecord>();
  const rawProfileRowByEmploymentId = new Map<string, Record<string, unknown>>();
  for (const row of params.profileRows) {
    if (String(row.business_id) !== params.businessId) continue;
    const profile = mapProfile(row);
    profileByEmploymentId.set(profile.employmentId, profile);
    rawProfileRowByEmploymentId.set(profile.employmentId, row);
  }

  const allEmployeeIds = new Set<string>(params.employeeIds);
  for (const empId of primaryEmploymentByEmp.keys()) allEmployeeIds.add(empId);
  for (const empId of Object.keys(params.legacyJsonConfigs ?? {})) allEmployeeIds.add(empId);

  const preferLegacyJson = params.engineMode === "LEGACY";

  const out: Record<string, EmployeePayrollContext> = {};
  for (const employeeId of allEmployeeIds) {
    if (!employeeId) continue;
    const employment = primaryEmploymentByEmp.get(employeeId) ?? null;
    const legalEntity = employment
      ? enrichDefaultEntityCountry(entitiesById.get(employment.legalEntityId) ?? defaultEntity)
      : defaultEntity;
    const profile = employment ? (profileByEmploymentId.get(employment.id) ?? null) : null;
    const rawProfile = employment ? (rawProfileRowByEmploymentId.get(employment.id) ?? null) : null;
    const legacyCfg = params.legacyJsonConfigs?.[employeeId];
    const hasLegacyCfg = Boolean(legacyCfg && typeof legacyCfg === "object");

    const buildLegacyContext = (): EmployeePayrollContext => ({
      businessId: params.businessId,
      employeeId,
      source: "legacy_json",
      config: normalizeStaffStatutoryConfig(legacyCfg),
      legacySource: "staff_statutory_configs",
      legalEntity,
      employment,
      profile,
    });

    const buildProfileContext = (): EmployeePayrollContext => ({
      businessId: params.businessId,
      employeeId,
      source: "payroll_profiles",
      config: payrollProfileRowToStaffConfig(rawProfile!),
      legacySource: profile!.legacySource,
      legalEntity,
      employment,
      profile,
    });

    if (preferLegacyJson) {
      if (hasLegacyCfg) {
        out[employeeId] = buildLegacyContext();
        continue;
      }
      if (profile && rawProfile) {
        out[employeeId] = buildProfileContext();
        continue;
      }
    } else {
      if (profile && rawProfile) {
        out[employeeId] = buildProfileContext();
        continue;
      }
      if (hasLegacyCfg) {
        out[employeeId] = buildLegacyContext();
        continue;
      }
    }

    out[employeeId] = {
      businessId: params.businessId,
      employeeId,
      source: "default",
      config: normalizeStaffStatutoryConfig(null),
      legacySource: null,
      legalEntity,
      employment,
      profile: null,
    };
  }

  return out;
}

/**
 * Dual-read loader backed by Supabase (or compatible mock/client).
 * Gracefully degrades to legacy JSON reads if Phase 1 tables are not yet present in an
 * environment during rollout.
 */
export async function loadBusinessPayrollContexts(params: {
  client: PayrollProfileDbClient;
  businessId: string;
  employeeIds?: readonly string[];
  legacyJsonConfigs?: Record<string, Partial<StaffStatutoryConfig> | undefined> | null;
  engineMode?: PayrollEngineMode;
  fallbackBusinessCountry?: string | null;
}): Promise<Record<string, EmployeePayrollContext>> {
  const [entitiesRes, employmentsRes, profilesRes] = await Promise.all([
    Promise.resolve(
      params.client
        .from(PAYROLL_TABLES.legalEntities)
        .select(
          "id, business_id, code, legal_name, country_code, currency_code, locale, is_default",
        )
        .eq("business_id", params.businessId),
    ).catch(() => ({ data: null, error: { message: "unavailable" } })),
    Promise.resolve(
      params.client
        .from(PAYROLL_TABLES.employments)
        .select(
          "id, business_id, employee_id, legal_entity_id, work_country, tax_residency, pay_frequency, is_primary",
        )
        .eq("business_id", params.businessId),
    ).catch(() => ({ data: null, error: { message: "unavailable" } })),
    Promise.resolve(
      params.client
        .from(PAYROLL_TABLES.payrollProfiles)
        .select(
          "id, business_id, employment_id, statutory_mode, country_pack_version, tax_status, component_flags, manual_overrides, labels, legacy_source",
        )
        .eq("business_id", params.businessId),
    ).catch(() => ({ data: null, error: { message: "unavailable" } })),
  ]);

  const legalEntityRows =
    !entitiesRes.error && Array.isArray(entitiesRes.data)
      ? (entitiesRes.data as Record<string, unknown>[])
      : [];
  const employmentRows =
    !employmentsRes.error && Array.isArray(employmentsRes.data)
      ? (employmentsRes.data as Record<string, unknown>[])
      : [];
  const profileRows =
    !profilesRes.error && Array.isArray(profilesRes.data)
      ? (profilesRes.data as Record<string, unknown>[])
      : [];

  return mergeDualReadPayrollContexts({
    businessId: params.businessId,
    employeeIds: params.employeeIds ?? [],
    legalEntityRows,
    employmentRows,
    profileRows,
    legacyJsonConfigs: params.legacyJsonConfigs,
    engineMode: params.engineMode,
    fallbackBusinessCountry: params.fallbackBusinessCountry,
  });
}

async function resolveOrThrowEmploymentId(params: {
  client: PayrollProfileDbClient;
  businessId: string;
  employeeId: string;
}): Promise<string> {
  const { data: employment, error } = await params.client
    .from(PAYROLL_TABLES.employments)
    .select("id, is_primary")
    .eq("business_id", params.businessId)
    .eq("employee_id", params.employeeId)
    .order("is_primary", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Could not resolve employment record: ${error.message}`);
  }
  if (!employment?.id) {
    throw new Error(
      `No employment record found for employee ${params.employeeId}. Run the payroll backfill or create an employment before updating statutory settings.`,
    );
  }
  return String(employment.id);
}

export type PayrollConfigStore = "payroll_profiles" | "legacy_json";

/**
 * Structured, PII-free failure record emitted when a dual-write or reconcile operation fails.
 * Never includes employee names, emails, government IDs, or statutory config payloads.
 */
export interface DualWriteFailureEvent {
  businessId: string;
  employeeIds: string[];
  operation: "save" | "bulk_save" | "reconcile";
  succeededStore: PayrollConfigStore | "none";
  failedStore: PayrollConfigStore;
  reason: string;
  reconcileRequired: boolean;
  reconcileHint: string;
}

export interface DualWriteLogger {
  logFailure(event: DualWriteFailureEvent): void;
}

export const consoleDualWriteLogger: DualWriteLogger = {
  logFailure(event) {
    // Intentionally excludes PII, government IDs, and statutory config payloads.
    if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error("[payroll:dual-write-failure]", JSON.stringify(event));
    }
  },
};

export class PayrollDualWriteError extends Error {
  readonly code = "PAYROLL_DUAL_WRITE_FAILURE";
  readonly operation: DualWriteFailureEvent["operation"];
  readonly businessId: string;
  readonly employeeIds: string[];
  readonly succeededStore: PayrollConfigStore | "none";
  readonly failedStore: PayrollConfigStore;
  readonly reconcileRequired: boolean;
  readonly reconcileHint: string;
  readonly causeMessage: string;

  constructor(event: DualWriteFailureEvent) {
    super(
      `Payroll dual-write failed during ${event.operation} (succeeded=${event.succeededStore}, failed=${event.failedStore}): ${event.reason}. ${event.reconcileHint}`,
    );
    this.name = "PayrollDualWriteError";
    this.operation = event.operation;
    this.businessId = event.businessId;
    this.employeeIds = event.employeeIds;
    this.succeededStore = event.succeededStore;
    this.failedStore = event.failedStore;
    this.reconcileRequired = event.reconcileRequired;
    this.reconcileHint = event.reconcileHint;
    this.causeMessage = event.reason;
  }
}

function reportAndThrowDualWriteError(
  logger: DualWriteLogger | undefined,
  event: DualWriteFailureEvent,
): never {
  const effectiveLogger = logger ?? consoleDualWriteLogger;
  try {
    effectiveLogger.logFailure(event);
  } catch {
    // Never let a broken logger mask the surfaced PayrollDualWriteError.
  }
  throw new PayrollDualWriteError(event);
}

function toSafeErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  return typeof err === "string" && err.trim().length > 0 ? err.trim() : "unknown error";
}

function canonicalConfigKey(config: Partial<StaffStatutoryConfig> | null | undefined): string {
  const c = normalizeStaffStatutoryConfig(config);
  return JSON.stringify({
    mode: c.mode,
    taxStatus: c.taxStatus,
    includeSss: c.includeSss,
    includePhilHealth: c.includePhilHealth,
    includePagIbig: c.includePagIbig,
    includeWithholdingTax: c.includeWithholdingTax,
    manualSss: c.manualSss,
    manualPhilHealth: c.manualPhilHealth,
    manualPagIbig: c.manualPagIbig,
    manualWithholdingTax: c.manualWithholdingTax,
    allowanceLabel: c.allowanceLabel,
    otherDeductionLabel: c.otherDeductionLabel,
  });
}

async function upsertPayrollProfileRowOnly(params: {
  client: PayrollProfileDbClient;
  businessId: string;
  employeeId: string;
  config: StaffStatutoryConfig;
  employmentId?: string | null;
  updatedBy?: string | null;
}): Promise<PayrollProfileRecord> {
  const employmentId =
    params.employmentId ??
    (await resolveOrThrowEmploymentId({
      client: params.client,
      businessId: params.businessId,
      employeeId: params.employeeId,
    }));

  const payload = staffConfigToPayrollProfilePayload({
    businessId: params.businessId,
    employmentId,
    config: params.config,
    updatedBy: params.updatedBy,
  });

  const { data, error } = await params.client
    .from(PAYROLL_TABLES.payrollProfiles)
    .upsert(payload, { onConflict: "employment_id" })
    .select(
      "id, business_id, employment_id, statutory_mode, country_pack_version, tax_status, component_flags, manual_overrides, labels, legacy_source",
    )
    .single();

  if (error) {
    throw new Error(`Could not save payroll profile: ${error.message}`);
  }

  return mapProfile(data as Record<string, unknown>);
}

/**
 * Mirrors saved employee statutory configs into `business_settings.extra.staff_statutory_configs`
 * while preserving all unrelated `extra` keys. Required during dual-write rollout so rolling
 * back from `SHADOW`/`PACK` to `LEGACY` never reads stale config.
 * Retiring the legacy JSON mirror is a separate, explicit post-cutover step.
 */
export async function dualWriteLegacyJsonConfigs(params: {
  client: PayrollProfileDbClient;
  businessId: string;
  updates: Record<string, StaffStatutoryConfig>;
}): Promise<void> {
  const employeeIds = Object.keys(params.updates);
  if (employeeIds.length === 0) return;

  const { data: settingsRow, error: readErr } = await params.client
    .from(PAYROLL_TABLES.businessSettings)
    .select("extra")
    .eq("business_id", params.businessId)
    .maybeSingle();

  if (readErr) {
    throw new Error(`Could not read business_settings for dual-write: ${readErr.message}`);
  }

  const currentExtra = asRecord(settingsRow?.extra);
  const currentConfigs = asRecord(currentExtra.staff_statutory_configs);
  const nextConfigs: Record<string, unknown> = { ...currentConfigs };

  for (const [employeeId, cfg] of Object.entries(params.updates)) {
    nextConfigs[employeeId] = normalizeStaffStatutoryConfig(cfg);
  }

  const { error: writeErr } = await params.client
    .from(PAYROLL_TABLES.businessSettings)
    .update({
      extra: {
        ...currentExtra,
        staff_statutory_configs: nextConfigs,
      },
    })
    .eq("business_id", params.businessId);

  if (writeErr) {
    throw new Error(`Could not dual-write legacy staff_statutory_configs: ${writeErr.message}`);
  }
}

/**
 * Dual-write persistence for a single employee's statutory config.
 *
 * Failure contract (never swallowed, always logged PII-free as `PayrollDualWriteError`):
 * - `writeOrder: "profile_first"` (default):
 *   - If `payroll_profiles` fails -> legacy JSON is untouched (`succeededStore: "none"`, `reconcileRequired: false`).
 *   - If `payroll_profiles` succeeds and legacy JSON fails -> `succeededStore: "payroll_profiles"`, `reconcileRequired: true`; reconcile via `reconcilePayrollDualWrite({ sourceStore: "payroll_profiles" })`.
 * - `writeOrder: "legacy_first"`:
 *   - If legacy JSON fails -> `payroll_profiles` is untouched (`succeededStore: "none"`, `reconcileRequired: false`).
 *   - If legacy JSON succeeds and `payroll_profiles` fails -> `succeededStore: "legacy_json"`, `reconcileRequired: true`; reconcile via `reconcilePayrollDualWrite({ sourceStore: "legacy_json" })`.
 */
export async function savePayrollProfile(params: {
  client: PayrollProfileDbClient;
  businessId: string;
  employeeId: string;
  config: Partial<StaffStatutoryConfig>;
  employmentId?: string | null;
  updatedBy?: string | null;
  dualWriteLegacyJson?: boolean;
  writeOrder?: "profile_first" | "legacy_first";
  dualWriteLogger?: DualWriteLogger;
}): Promise<PayrollProfileRecord> {
  const cleanConfig = normalizeStaffStatutoryConfig(params.config);
  const shouldDualWrite = params.dualWriteLegacyJson !== false;
  const writeOrder = params.writeOrder ?? "profile_first";

  if (!shouldDualWrite) {
    try {
      return await upsertPayrollProfileRowOnly({
        client: params.client,
        businessId: params.businessId,
        employeeId: params.employeeId,
        employmentId: params.employmentId,
        config: cleanConfig,
        updatedBy: params.updatedBy,
      });
    } catch (err) {
      reportAndThrowDualWriteError(params.dualWriteLogger, {
        businessId: params.businessId,
        employeeIds: [params.employeeId],
        operation: "save",
        succeededStore: "none",
        failedStore: "payroll_profiles",
        reason: toSafeErrorMessage(err),
        reconcileRequired: false,
        reconcileHint: "Retry save; neither store was modified by this call.",
      });
    }
  }

  if (writeOrder === "legacy_first") {
    try {
      await dualWriteLegacyJsonConfigs({
        client: params.client,
        businessId: params.businessId,
        updates: { [params.employeeId]: cleanConfig },
      });
    } catch (err) {
      reportAndThrowDualWriteError(params.dualWriteLogger, {
        businessId: params.businessId,
        employeeIds: [params.employeeId],
        operation: "save",
        succeededStore: "none",
        failedStore: "legacy_json",
        reason: toSafeErrorMessage(err),
        reconcileRequired: false,
        reconcileHint: "Retry save; payroll_profiles was not modified.",
      });
    }

    try {
      return await upsertPayrollProfileRowOnly({
        client: params.client,
        businessId: params.businessId,
        employeeId: params.employeeId,
        employmentId: params.employmentId,
        config: cleanConfig,
        updatedBy: params.updatedBy,
      });
    } catch (err) {
      reportAndThrowDualWriteError(params.dualWriteLogger, {
        businessId: params.businessId,
        employeeIds: [params.employeeId],
        operation: "save",
        succeededStore: "legacy_json",
        failedStore: "payroll_profiles",
        reason: toSafeErrorMessage(err),
        reconcileRequired: true,
        reconcileHint: "Run reconcilePayrollDualWrite with sourceStore='legacy_json'.",
      });
    }
  }

  // Default: write payroll_profiles first, then mirror to legacy JSON.
  let savedRecord: PayrollProfileRecord;
  try {
    savedRecord = await upsertPayrollProfileRowOnly({
      client: params.client,
      businessId: params.businessId,
      employeeId: params.employeeId,
      employmentId: params.employmentId,
      config: cleanConfig,
      updatedBy: params.updatedBy,
    });
  } catch (err) {
    reportAndThrowDualWriteError(params.dualWriteLogger, {
      businessId: params.businessId,
      employeeIds: [params.employeeId],
      operation: "save",
      succeededStore: "none",
      failedStore: "payroll_profiles",
      reason: toSafeErrorMessage(err),
      reconcileRequired: false,
      reconcileHint: "Retry save; legacy_json was not modified.",
    });
  }

  try {
    await dualWriteLegacyJsonConfigs({
      client: params.client,
      businessId: params.businessId,
      updates: { [params.employeeId]: cleanConfig },
    });
  } catch (err) {
    reportAndThrowDualWriteError(params.dualWriteLogger, {
      businessId: params.businessId,
      employeeIds: [params.employeeId],
      operation: "save",
      succeededStore: "payroll_profiles",
      failedStore: "legacy_json",
      reason: toSafeErrorMessage(err),
      reconcileRequired: true,
      reconcileHint: "Run reconcilePayrollDualWrite with sourceStore='payroll_profiles'.",
    });
  }

  return savedRecord;
}

/**
 * Dual-write bulk update for multiple employees' statutory configs.
 * Merges `patch` over each employee's current config, upserts `public.payroll_profiles`,
 * and mirrors all updates in one `business_settings.extra.staff_statutory_configs` write
 * so rolling back to `LEGACY` never reads stale config.
 *
 * Partial failures never swallow errors; they emit a PII-free `DualWriteFailureEvent`
 * and throw `PayrollDualWriteError` identifying the lagging store to reconcile.
 */
export async function bulkSavePayrollProfiles(params: {
  client: PayrollProfileDbClient;
  businessId: string;
  employeeIds: readonly string[];
  patch: Partial<StaffStatutoryConfig>;
  existingContexts?: Record<string, EmployeePayrollContext>;
  updatedBy?: string | null;
  dualWriteLegacyJson?: boolean;
  writeOrder?: "profile_first" | "legacy_first";
  dualWriteLogger?: DualWriteLogger;
}): Promise<number> {
  const uniqueIds = Array.from(new Set(params.employeeIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  const shouldDualWrite = params.dualWriteLegacyJson !== false;
  const writeOrder = params.writeOrder ?? "profile_first";

  const mergedEntries = uniqueIds.map((employeeId) => {
    const existing = params.existingContexts?.[employeeId];
    return {
      employeeId,
      employmentId: existing?.employment?.id ?? null,
      config: normalizeStaffStatutoryConfig({
        ...(existing?.config ?? {}),
        ...params.patch,
      }),
    };
  });

  const legacyUpdates: Record<string, StaffStatutoryConfig> = {};
  for (const entry of mergedEntries) {
    legacyUpdates[entry.employeeId] = entry.config;
  }

  if (shouldDualWrite && writeOrder === "legacy_first") {
    try {
      await dualWriteLegacyJsonConfigs({
        client: params.client,
        businessId: params.businessId,
        updates: legacyUpdates,
      });
    } catch (err) {
      reportAndThrowDualWriteError(params.dualWriteLogger, {
        businessId: params.businessId,
        employeeIds: uniqueIds,
        operation: "bulk_save",
        succeededStore: "none",
        failedStore: "legacy_json",
        reason: toSafeErrorMessage(err),
        reconcileRequired: false,
        reconcileHint: "Retry bulk save; payroll_profiles was not modified.",
      });
    }

    let saved = 0;
    for (const entry of mergedEntries) {
      try {
        await upsertPayrollProfileRowOnly({
          client: params.client,
          businessId: params.businessId,
          employeeId: entry.employeeId,
          employmentId: entry.employmentId,
          config: entry.config,
          updatedBy: params.updatedBy,
        });
        saved += 1;
      } catch (err) {
        reportAndThrowDualWriteError(params.dualWriteLogger, {
          businessId: params.businessId,
          employeeIds: uniqueIds,
          operation: "bulk_save",
          succeededStore: "legacy_json",
          failedStore: "payroll_profiles",
          reason: toSafeErrorMessage(err),
          reconcileRequired: true,
          reconcileHint: "Run reconcilePayrollDualWrite with sourceStore='legacy_json'.",
        });
      }
    }
    return saved;
  }

  // Default: upsert all payroll_profiles rows, then batch-mirror legacy JSON.
  let saved = 0;
  for (const entry of mergedEntries) {
    try {
      await upsertPayrollProfileRowOnly({
        client: params.client,
        businessId: params.businessId,
        employeeId: entry.employeeId,
        employmentId: entry.employmentId,
        config: entry.config,
        updatedBy: params.updatedBy,
      });
      saved += 1;
    } catch (err) {
      reportAndThrowDualWriteError(params.dualWriteLogger, {
        businessId: params.businessId,
        employeeIds: uniqueIds,
        operation: "bulk_save",
        succeededStore: saved > 0 ? "payroll_profiles" : "none",
        failedStore: "payroll_profiles",
        reason: toSafeErrorMessage(err),
        reconcileRequired: saved > 0,
        reconcileHint:
          saved > 0
            ? "Partial bulk upsert committed; run reconcilePayrollDualWrite with sourceStore='payroll_profiles' after fixing the failed employee."
            : "Retry bulk save; neither store was modified.",
      });
    }
  }

  if (shouldDualWrite) {
    try {
      await dualWriteLegacyJsonConfigs({
        client: params.client,
        businessId: params.businessId,
        updates: legacyUpdates,
      });
    } catch (err) {
      reportAndThrowDualWriteError(params.dualWriteLogger, {
        businessId: params.businessId,
        employeeIds: uniqueIds,
        operation: "bulk_save",
        succeededStore: "payroll_profiles",
        failedStore: "legacy_json",
        reason: toSafeErrorMessage(err),
        reconcileRequired: true,
        reconcileHint: "Run reconcilePayrollDualWrite with sourceStore='payroll_profiles'.",
      });
    }
  }

  return saved;
}

export interface PayrollDualWriteReconcileResult {
  businessId: string;
  sourceStore: PayrollConfigStore;
  targetStore: PayrollConfigStore;
  checkedCount: number;
  driftedCount: number;
  repairedCount: number;
  skippedWithoutEmploymentCount: number;
  repairedEmployeeIds: string[];
}

/**
 * Reconciles drift between `public.payroll_profiles` and `business_settings.extra.staff_statutory_configs`
 * after a partial dual-write failure. Copies normalized configs from `sourceStore` into the
 * lagging store (`payroll_profiles -> legacy_json` in SHADOW/PACK, `legacy_json -> payroll_profiles` in LEGACY).
 */
export async function reconcilePayrollDualWrite(params: {
  client: PayrollProfileDbClient;
  businessId: string;
  sourceStore: PayrollConfigStore;
  employeeIds?: readonly string[];
  legacyJsonConfigs?: Record<string, Partial<StaffStatutoryConfig> | undefined> | null;
  updatedBy?: string | null;
  dualWriteLogger?: DualWriteLogger;
}): Promise<PayrollDualWriteReconcileResult> {
  const targetStore: PayrollConfigStore =
    params.sourceStore === "payroll_profiles" ? "legacy_json" : "payroll_profiles";

  const [employmentsRes, profilesRes, settingsRes] = await Promise.all([
    params.client
      .from(PAYROLL_TABLES.employments)
      .select(
        "id, business_id, employee_id, legal_entity_id, work_country, tax_residency, pay_frequency, is_primary",
      )
      .eq("business_id", params.businessId),
    params.client
      .from(PAYROLL_TABLES.payrollProfiles)
      .select(
        "id, business_id, employment_id, statutory_mode, country_pack_version, tax_status, component_flags, manual_overrides, labels, legacy_source",
      )
      .eq("business_id", params.businessId),
    params.legacyJsonConfigs !== undefined
      ? Promise.resolve({
          data: { extra: { staff_statutory_configs: params.legacyJsonConfigs } },
          error: null,
        })
      : params.client
          .from(PAYROLL_TABLES.businessSettings)
          .select("extra")
          .eq("business_id", params.businessId)
          .maybeSingle(),
  ]);

  if (employmentsRes.error) {
    throw new Error(
      `Could not read employments for reconciliation: ${employmentsRes.error.message}`,
    );
  }
  if (profilesRes.error) {
    throw new Error(
      `Could not read payroll_profiles for reconciliation: ${profilesRes.error.message}`,
    );
  }
  if (settingsRes.error) {
    throw new Error(
      `Could not read business_settings for reconciliation: ${settingsRes.error.message}`,
    );
  }

  const employmentRows = Array.isArray(employmentsRes.data)
    ? (employmentsRes.data as Record<string, unknown>[])
    : [];
  const profileRows = Array.isArray(profilesRes.data)
    ? (profilesRes.data as Record<string, unknown>[])
    : [];
  const legacyMap = asRecord(asRecord(settingsRes.data?.extra).staff_statutory_configs) as Record<
    string,
    Partial<StaffStatutoryConfig> | undefined
  >;

  const primaryEmploymentByEmp = new Map<string, EmploymentContext>();
  for (const row of employmentRows) {
    if (String(row.business_id) !== params.businessId) continue;
    const emp = mapEmployment(row);
    const prev = primaryEmploymentByEmp.get(emp.employeeId);
    if (!prev || (emp.isPrimary && !prev.isPrimary)) {
      primaryEmploymentByEmp.set(emp.employeeId, emp);
    }
  }

  const rawProfileByEmploymentId = new Map<string, Record<string, unknown>>();
  for (const row of profileRows) {
    if (String(row.business_id) !== params.businessId) continue;
    rawProfileByEmploymentId.set(String(row.employment_id), row);
  }

  const scopedIds =
    params.employeeIds && params.employeeIds.length > 0
      ? new Set(params.employeeIds.filter(Boolean))
      : new Set<string>([...primaryEmploymentByEmp.keys(), ...Object.keys(legacyMap)]);

  let checkedCount = 0;
  let driftedCount = 0;
  let skippedWithoutEmploymentCount = 0;
  const repairedEmployeeIds: string[] = [];

  if (params.sourceStore === "payroll_profiles") {
    const updates: Record<string, StaffStatutoryConfig> = {};
    for (const employeeId of scopedIds) {
      const employment = primaryEmploymentByEmp.get(employeeId);
      const rawProfile = employment ? rawProfileByEmploymentId.get(employment.id) : undefined;
      if (!rawProfile) continue;
      checkedCount += 1;
      const profileCfg = payrollProfileRowToStaffConfig(rawProfile);
      const legacyCfg = legacyMap[employeeId];
      const hasLegacy = Boolean(legacyCfg && typeof legacyCfg === "object");
      if (!hasLegacy || canonicalConfigKey(profileCfg) !== canonicalConfigKey(legacyCfg)) {
        driftedCount += 1;
        updates[employeeId] = profileCfg;
      }
    }

    const updateIds = Object.keys(updates);
    if (updateIds.length > 0) {
      try {
        await dualWriteLegacyJsonConfigs({
          client: params.client,
          businessId: params.businessId,
          updates,
        });
        repairedEmployeeIds.push(...updateIds);
      } catch (err) {
        reportAndThrowDualWriteError(params.dualWriteLogger, {
          businessId: params.businessId,
          employeeIds: updateIds,
          operation: "reconcile",
          succeededStore: "payroll_profiles",
          failedStore: "legacy_json",
          reason: toSafeErrorMessage(err),
          reconcileRequired: true,
          reconcileHint: "Re-run reconcilePayrollDualWrite with sourceStore='payroll_profiles'.",
        });
      }
    }
  } else {
    for (const employeeId of scopedIds) {
      const legacyCfg = legacyMap[employeeId];
      if (!legacyCfg || typeof legacyCfg !== "object") continue;
      checkedCount += 1;
      const normalizedLegacy = normalizeStaffStatutoryConfig(legacyCfg);
      const employment = primaryEmploymentByEmp.get(employeeId);
      if (!employment) {
        driftedCount += 1;
        skippedWithoutEmploymentCount += 1;
        continue;
      }
      const rawProfile = rawProfileByEmploymentId.get(employment.id);
      const profileCfg = rawProfile ? payrollProfileRowToStaffConfig(rawProfile) : null;
      if (!profileCfg || canonicalConfigKey(normalizedLegacy) !== canonicalConfigKey(profileCfg)) {
        driftedCount += 1;
        try {
          await upsertPayrollProfileRowOnly({
            client: params.client,
            businessId: params.businessId,
            employeeId,
            employmentId: employment.id,
            config: normalizedLegacy,
            updatedBy: params.updatedBy,
          });
          repairedEmployeeIds.push(employeeId);
        } catch (err) {
          reportAndThrowDualWriteError(params.dualWriteLogger, {
            businessId: params.businessId,
            employeeIds: [employeeId],
            operation: "reconcile",
            succeededStore: "legacy_json",
            failedStore: "payroll_profiles",
            reason: toSafeErrorMessage(err),
            reconcileRequired: true,
            reconcileHint: "Re-run reconcilePayrollDualWrite with sourceStore='legacy_json'.",
          });
        }
      }
    }
  }

  return {
    businessId: params.businessId,
    sourceStore: params.sourceStore,
    targetStore,
    checkedCount,
    driftedCount,
    repairedCount: repairedEmployeeIds.length,
    skippedWithoutEmploymentCount,
    repairedEmployeeIds,
  };
}
