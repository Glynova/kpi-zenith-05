import { isMissingSchemaTableError } from "@/lib/schema-cache-fallback";

const LEGAL_ENTITIES_TABLE = "legal_entities";
const DEFAULT_ENTITY_CODE = "DEFAULT";
const ISO_COUNTRY_RE = /^[A-Z]{2}$/;
const ISO_CURRENCY_RE = /^[A-Z]{3}$/;
const BCP47_LOCALE_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;

const DEFAULT_COUNTRY_LOCALES: Record<string, string> = {
  PH: "en-PH",
  SG: "en-SG",
  US: "en-US",
  GB: "en-GB",
  AU: "en-AU",
  JP: "ja-JP",
  MY: "en-MY",
  ID: "id-ID",
  TH: "th-TH",
  VN: "vi-VN",
  KW: "en-KW",
  AE: "en-AE",
  CA: "en-CA",
  NZ: "en-NZ",
  IN: "en-IN",
  DE: "de-DE",
  FR: "fr-FR",
  ES: "es-ES",
  IT: "it-IT",
  NL: "nl-NL",
  BR: "pt-BR",
  KR: "ko-KR",
  CN: "zh-CN",
  TW: "zh-TW",
  HK: "en-HK",
  SA: "ar-SA",
  QA: "en-QA",
  ZA: "en-ZA",
  MX: "es-MX",
  PL: "pl-PL",
  SE: "sv-SE",
  NO: "nb-NO",
  DK: "da-DK",
  FI: "fi-FI",
  CH: "de-CH",
  AT: "de-AT",
  BE: "fr-BE",
  IE: "en-IE",
  PT: "pt-PT",
};

export interface LegalEntityRowLike {
  id: string;
  business_id?: string | null;
  code?: string | null;
  legal_name?: string | null;
  country_code?: string | null;
  currency_code?: string | null;
  locale?: string | null;
  is_default?: boolean | null;
}

export interface LegalEntitySyncSource {
  businessId: string;
  legalName?: string | null;
  countryCode?: string | null;
  currencyCode?: string | null;
  locale?: string | null;
}

export type LegalEntitySyncPlan =
  | { action: "noop" }
  | {
      action: "create";
      payload: {
        business_id: string;
        code: string;
        legal_name: string;
        country_code: string | null;
        currency_code: string | null;
        locale: string | null;
        is_default: true;
      };
    }
  | {
      action: "update";
      entityId: string;
      patch: Partial<{
        legal_name: string;
        country_code: string;
        currency_code: string;
        locale: string;
      }>;
    };

export type LegalEntityAutoSyncResult =
  | { status: "created"; entityId?: string }
  | { status: "updated"; entityId: string; updatedFields: string[] }
  | { status: "already_synced" }
  | { status: "skipped_missing_table" }
  | { status: "skipped_permission" }
  | { status: "skipped_error"; message: string };

/** Minimal structural shape matching Supabase client queries used here. */
export interface LegalEntitySyncClient {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/**
 * Normalizes a 2-letter ISO 3166-1 country code while rejecting the generic "XX"
 * tax-pack fallback sentinel and invalid values.
 */
export function sanitizeIsoCountryCode(raw?: string | null): string | null {
  const clean = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (!clean || clean === "XX" || !ISO_COUNTRY_RE.test(clean)) return null;
  return clean;
}

/** Normalizes a 3-letter ISO 4217 currency code. */
export function sanitizeIsoCurrencyCode(raw?: string | null): string | null {
  const clean = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (!clean || !ISO_CURRENCY_RE.test(clean)) return null;
  return clean;
}

/** Validates a BCP-47 locale tag (for example "en-PH" or "ja-JP"). */
export function sanitizeBcp47Locale(raw?: string | null): string | null {
  const clean = String(raw ?? "").trim();
  if (!clean || !BCP47_LOCALE_RE.test(clean)) return null;
  return clean;
}

/** Derives a safe default BCP-47 locale for a valid 2-letter ISO country code. */
export function resolveDefaultLocaleForCountry(countryCode?: string | null): string | null {
  const iso = sanitizeIsoCountryCode(countryCode);
  if (!iso) return null;
  return DEFAULT_COUNTRY_LOCALES[iso] ?? `en-${iso}`;
}

function cleanLegalName(raw?: string | null): string {
  return String(raw ?? "")
    .trim()
    .slice(0, 160);
}

/**
 * Pure planner that decides whether to create the default legal entity, fill ONLY
 * blank fields on the existing default entity, or leave everything untouched.
 * Confirmed payroll countries and existing values are never overwritten.
 */
export function planDefaultLegalEntitySync(
  existingRows: readonly LegalEntityRowLike[],
  source: LegalEntitySyncSource,
): LegalEntitySyncPlan {
  const sourceName = cleanLegalName(source.legalName);
  const sourceCountry = sanitizeIsoCountryCode(source.countryCode);
  const sourceCurrency = sanitizeIsoCurrencyCode(source.currencyCode);
  const sourceLocale = sanitizeBcp47Locale(source.locale);

  if (existingRows.length === 0) {
    if (!sourceName) return { action: "noop" };
    return {
      action: "create",
      payload: {
        business_id: source.businessId,
        code: DEFAULT_ENTITY_CODE,
        legal_name: sourceName,
        country_code: sourceCountry,
        currency_code: sourceCurrency,
        locale: sourceLocale ?? resolveDefaultLocaleForCountry(sourceCountry),
        is_default: true,
      },
    };
  }

  const target =
    existingRows.find((row) => Boolean(row.is_default)) ??
    (existingRows.length === 1 ? existingRows[0] : null);
  if (!target?.id) {
    return { action: "noop" };
  }

  const existingName = cleanLegalName(target.legal_name);
  const existingCountry = sanitizeIsoCountryCode(target.country_code);
  const existingCurrency = sanitizeIsoCurrencyCode(target.currency_code);
  const existingLocale = sanitizeBcp47Locale(target.locale);

  const patch: Partial<{
    legal_name: string;
    country_code: string;
    currency_code: string;
    locale: string;
  }> = {};

  if (!existingName && sourceName) {
    patch.legal_name = sourceName;
  }
  if (!existingCountry && sourceCountry) {
    patch.country_code = sourceCountry;
  }
  if (!existingCurrency && sourceCurrency) {
    patch.currency_code = sourceCurrency;
  }
  if (!existingLocale) {
    // Derive fallback locale from the entity's confirmed country first so we never
    // mismatch locale with an already-confirmed payroll country.
    const effectiveCountry = existingCountry ?? sourceCountry;
    const derivedLocale = sourceLocale ?? resolveDefaultLocaleForCountry(effectiveCountry);
    if (derivedLocale) {
      patch.locale = derivedLocale;
    }
  }

  if (Object.keys(patch).length === 0) {
    return { action: "noop" };
  }

  return {
    action: "update",
    entityId: target.id,
    patch,
  };
}

function readDbErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  const rec = error as Record<string, unknown>;
  return typeof rec.code === "string" ? rec.code : "";
}

function readDbErrorMessage(error: unknown): string {
  if (!error) return "unknown error";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  const rec = error as Record<string, unknown>;
  return typeof rec.message === "string" ? rec.message : String(error);
}

function classifyWriteFailure(error: unknown): LegalEntityAutoSyncResult {
  if (isMissingSchemaTableError(error, LEGAL_ENTITIES_TABLE)) {
    return { status: "skipped_missing_table" };
  }
  const code = readDbErrorCode(error);
  if (code === "23505") {
    return { status: "already_synced" };
  }
  if (code === "42501") {
    return { status: "skipped_permission" };
  }
  return { status: "skipped_error", message: readDbErrorMessage(error) };
}

/**
 * Ensures a business has a default legal entity populated from its setup details.
 * Strictly non-destructive (fills blank fields only) and non-blocking when
 * `public.legal_entities` is absent, read-only for the caller, or concurrently created.
 */
export async function ensureDefaultLegalEntityFromBusiness(
  client: LegalEntitySyncClient,
  source: LegalEntitySyncSource,
): Promise<LegalEntityAutoSyncResult> {
  if (!source.businessId) {
    return { status: "already_synced" };
  }

  try {
    const { data: existingRows, error: readErr } = await client
      .from(LEGAL_ENTITIES_TABLE)
      .select("id, business_id, code, legal_name, country_code, currency_code, locale, is_default")
      .eq("business_id", source.businessId);

    if (readErr) {
      return classifyWriteFailure(readErr);
    }

    const plan = planDefaultLegalEntitySync(
      Array.isArray(existingRows) ? (existingRows as LegalEntityRowLike[]) : [],
      source,
    );

    if (plan.action === "noop") {
      return { status: "already_synced" };
    }

    if (plan.action === "create") {
      const { data: inserted, error: insertErr } = await client
        .from(LEGAL_ENTITIES_TABLE)
        .insert(plan.payload)
        .select("id")
        .maybeSingle();

      if (insertErr) {
        return classifyWriteFailure(insertErr);
      }
      return {
        status: "created",
        entityId: inserted?.id ? String(inserted.id) : undefined,
      };
    }

    const { error: updateErr } = await client
      .from(LEGAL_ENTITIES_TABLE)
      .update(plan.patch)
      .eq("business_id", source.businessId)
      .eq("id", plan.entityId);

    if (updateErr) {
      return classifyWriteFailure(updateErr);
    }

    return {
      status: "updated",
      entityId: plan.entityId,
      updatedFields: Object.keys(plan.patch),
    };
  } catch (err) {
    return classifyWriteFailure(err);
  }
}

const EMPLOYMENTS_TABLE = "employments";

export interface EnsurePrimaryEmploymentsResult {
  employmentIdByEmployeeId: Record<string, string>;
  createdCount: number;
  status: "ready" | "skipped_missing_table" | "skipped_permission" | "skipped_error";
  message?: string;
}

function pickPreferredLegalEntityId(rows: readonly LegalEntityRowLike[]): string | null {
  const chosen = rows.find((row) => Boolean(row.is_default)) ?? rows[0];
  return chosen?.id ? String(chosen.id) : null;
}

function pickExistingEmploymentIds(
  rows: readonly Record<string, unknown>[],
): Record<string, string> {
  const map: Record<string, string> = {};
  const isPrimaryMap: Record<string, boolean> = {};
  for (const row of rows) {
    const empId = row.employee_id ? String(row.employee_id) : "";
    const id = row.id ? String(row.id) : "";
    if (!empId || !id) continue;
    const isPrimary = Boolean(row.is_primary);
    if (!map[empId] || (isPrimary && !isPrimaryMap[empId])) {
      map[empId] = id;
      isPrimaryMap[empId] = isPrimary;
    }
  }
  return map;
}

function classifyEmploymentFailure(
  error: unknown,
  table: string,
  employmentIdByEmployeeId: Record<string, string>,
  createdCount: number,
): EnsurePrimaryEmploymentsResult {
  if (isMissingSchemaTableError(error, table)) {
    return { employmentIdByEmployeeId, createdCount, status: "skipped_missing_table" };
  }
  if (readDbErrorCode(error) === "42501") {
    return { employmentIdByEmployeeId, createdCount, status: "skipped_permission" };
  }
  return {
    employmentIdByEmployeeId,
    createdCount,
    status: "skipped_error",
    message: readDbErrorMessage(error),
  };
}

/**
 * Ensures every listed employee in a business has a primary `public.employments` row
 * linked to the business's default legal entity. Strictly idempotent and safe against
 * concurrent inserts so saving statutory settings never fails solely because an employee
 * was added after the initial payroll backfill.
 */
export async function ensurePrimaryEmploymentsForEmployees(
  client: LegalEntitySyncClient,
  source: LegalEntitySyncSource & { employeeIds: readonly string[] },
): Promise<EnsurePrimaryEmploymentsResult> {
  const uniqueIds = Array.from(new Set(source.employeeIds.map((id) => id.trim()).filter(Boolean)));
  const employmentIdByEmployeeId: Record<string, string> = {};
  let createdCount = 0;

  if (!source.businessId || uniqueIds.length === 0) {
    return { employmentIdByEmployeeId, createdCount, status: "ready" };
  }

  try {
    const { data: existingEmpRows, error: empReadErr } = await client
      .from(EMPLOYMENTS_TABLE)
      .select("id, employee_id, is_primary")
      .eq("business_id", source.businessId)
      .in("employee_id", uniqueIds);

    if (empReadErr) {
      return classifyEmploymentFailure(
        empReadErr,
        EMPLOYMENTS_TABLE,
        employmentIdByEmployeeId,
        createdCount,
      );
    }

    if (Array.isArray(existingEmpRows)) {
      Object.assign(
        employmentIdByEmployeeId,
        pickExistingEmploymentIds(existingEmpRows as Record<string, unknown>[]),
      );
    }

    const missingIds = uniqueIds.filter((id) => !employmentIdByEmployeeId[id]);
    if (missingIds.length === 0) {
      return { employmentIdByEmployeeId, createdCount, status: "ready" };
    }

    const { data: existingEntities, error: entityReadErr } = await client
      .from(LEGAL_ENTITIES_TABLE)
      .select("id, is_default")
      .eq("business_id", source.businessId);

    if (entityReadErr) {
      return classifyEmploymentFailure(
        entityReadErr,
        LEGAL_ENTITIES_TABLE,
        employmentIdByEmployeeId,
        createdCount,
      );
    }

    let legalEntityId = Array.isArray(existingEntities)
      ? pickPreferredLegalEntityId(existingEntities as LegalEntityRowLike[])
      : null;

    if (!legalEntityId) {
      const syncResult = await ensureDefaultLegalEntityFromBusiness(client, {
        ...source,
        legalName: cleanLegalName(source.legalName) || "Workspace Legal Entity",
      });
      if (syncResult.status === "created" && syncResult.entityId) {
        legalEntityId = syncResult.entityId;
      } else if (syncResult.status === "skipped_missing_table") {
        return { employmentIdByEmployeeId, createdCount, status: "skipped_missing_table" };
      } else if (syncResult.status === "skipped_permission") {
        return { employmentIdByEmployeeId, createdCount, status: "skipped_permission" };
      } else {
        const { data: refreshedEntities } = await client
          .from(LEGAL_ENTITIES_TABLE)
          .select("id, is_default")
          .eq("business_id", source.businessId);
        legalEntityId = Array.isArray(refreshedEntities)
          ? pickPreferredLegalEntityId(refreshedEntities as LegalEntityRowLike[])
          : null;
      }
    }

    if (!legalEntityId) {
      return {
        employmentIdByEmployeeId,
        createdCount,
        status: "skipped_error",
        message: "No legal entity available for employment creation.",
      };
    }

    const country = sanitizeIsoCountryCode(source.countryCode);

    for (const employeeId of missingIds) {
      const { data: inserted, error: insertErr } = await client
        .from(EMPLOYMENTS_TABLE)
        .insert({
          business_id: source.businessId,
          employee_id: employeeId,
          legal_entity_id: legalEntityId,
          work_country: country,
          tax_residency: country,
          pay_frequency: "semi_monthly",
          is_primary: true,
        })
        .select("id")
        .maybeSingle();

      if (!insertErr && inserted?.id) {
        employmentIdByEmployeeId[employeeId] = String(inserted.id);
        createdCount += 1;
        continue;
      }

      if (insertErr && readDbErrorCode(insertErr) === "23505") {
        const { data: existingRow } = await client
          .from(EMPLOYMENTS_TABLE)
          .select("id")
          .eq("business_id", source.businessId)
          .eq("employee_id", employeeId)
          .order("is_primary", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existingRow?.id) {
          employmentIdByEmployeeId[employeeId] = String(existingRow.id);
        }
        continue;
      }

      if (insertErr) {
        return classifyEmploymentFailure(
          insertErr,
          EMPLOYMENTS_TABLE,
          employmentIdByEmployeeId,
          createdCount,
        );
      }
    }

    return { employmentIdByEmployeeId, createdCount, status: "ready" };
  } catch (err) {
    return classifyEmploymentFailure(
      err,
      EMPLOYMENTS_TABLE,
      employmentIdByEmployeeId,
      createdCount,
    );
  }
}
