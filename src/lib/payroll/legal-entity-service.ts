import { isMissingSchemaTableError } from "@/lib/schema-cache-fallback";

import { PAYROLL_TABLES } from "./engine-flag";
import type { PayrollProfileDbClient } from "./profile-repository";

const ZERO_UUID = "00000000-0000-0000-0000-000000000000";

export interface LegalEntitySummary {
  id: string;
  businessId: string;
  code: string;
  legalName: string;
  countryCode: string | null;
  currencyCode: string | null;
  locale: string | null;
  taxIdLast4: string | null;
  fiscalYearStartMonth: number;
  fiscalYearStartDay: number;
  isDefault: boolean;
  employmentCount: number;
  needsCountryConfirmation: boolean;
}

export interface SaveLegalEntityInput {
  id?: string | null;
  businessId: string;
  code: string;
  legalName: string;
  countryCode: string | null;
  currencyCode: string | null;
  locale: string | null;
  fiscalYearStartMonth?: number;
  fiscalYearStartDay?: number;
  isDefault?: boolean;
  existingEmploymentCount?: number;
}

export const COMMON_PAYROLL_COUNTRIES: ReadonlyArray<{
  code: string;
  name: string;
  defaultCurrency: string;
  defaultLocale: string;
}> = [
  { code: "PH", name: "Philippines", defaultCurrency: "PHP", defaultLocale: "en-PH" },
  { code: "SG", name: "Singapore", defaultCurrency: "SGD", defaultLocale: "en-SG" },
  { code: "US", name: "United States", defaultCurrency: "USD", defaultLocale: "en-US" },
  { code: "GB", name: "United Kingdom", defaultCurrency: "GBP", defaultLocale: "en-GB" },
  { code: "AU", name: "Australia", defaultCurrency: "AUD", defaultLocale: "en-AU" },
  { code: "JP", name: "Japan", defaultCurrency: "JPY", defaultLocale: "ja-JP" },
  { code: "MY", name: "Malaysia", defaultCurrency: "MYR", defaultLocale: "en-MY" },
  { code: "ID", name: "Indonesia", defaultCurrency: "IDR", defaultLocale: "id-ID" },
  { code: "TH", name: "Thailand", defaultCurrency: "THB", defaultLocale: "th-TH" },
  { code: "VN", name: "Vietnam", defaultCurrency: "VND", defaultLocale: "vi-VN" },
  { code: "KW", name: "Kuwait", defaultCurrency: "KWD", defaultLocale: "en-KW" },
  { code: "AE", name: "United Arab Emirates", defaultCurrency: "AED", defaultLocale: "en-AE" },
];

export const COMMON_CURRENCY_OPTIONS: readonly string[] = [
  "PHP",
  "USD",
  "SGD",
  "GBP",
  "EUR",
  "AUD",
  "JPY",
  "MYR",
  "IDR",
  "THB",
  "VND",
  "KWD",
  "AED",
];

function readErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  const rec = error as Record<string, unknown>;
  return typeof rec.code === "string" ? rec.code : "";
}

function readErrorMessage(error: unknown): string {
  if (!error) return "unknown error";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  const rec = error as Record<string, unknown>;
  return typeof rec.message === "string" ? rec.message : String(error);
}

/**
 * Formats Postgres / PostgREST errors for legal entity operations into actionable messages
 * while preserving missing-table text so schema setup detection stays reliable.
 */
export function formatLegalEntityDbError(action: string, error: unknown): string {
  const code = readErrorCode(error);
  const raw = readErrorMessage(error);
  if (isMissingSchemaTableError(error, PAYROLL_TABLES.legalEntities)) {
    return `Could not ${action}: ${raw}`;
  }
  if (code === "23505") {
    if (/legal_entities_business_code_uniq|\(business_id,\s*code\)|\bcode\b/i.test(raw)) {
      return "An entity with that code already exists in this workspace. Choose a unique entity code.";
    }
    if (/one_default/i.test(raw)) {
      return "Another legal entity is already marked as the default. Refresh and try again.";
    }
    return `Could not ${action}: duplicate legal entity record.`;
  }
  if (code === "42501" || /row-level security/i.test(raw)) {
    return "Only workspace owners or admins can manage legal entities.";
  }
  if (code === "23503") {
    return "This legal entity is still linked to employees or payslips and cannot be deleted yet. Reassign them first.";
  }
  return `Could not ${action}: ${raw}`;
}

function cleanNullableUpper(raw?: string | null, pattern?: RegExp): string | null {
  const clean = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (!clean) return null;
  if (pattern && !pattern.test(clean)) {
    throw new Error(`Invalid code "${clean}".`);
  }
  return clean;
}

function cleanNullableLocale(raw?: string | null): string | null {
  const clean = String(raw ?? "").trim();
  if (!clean) return null;
  if (!/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(clean)) {
    throw new Error(`Invalid locale "${clean}". Use a BCP-47 tag such as en-PH or en-US.`);
  }
  return clean;
}

export function getUnconfirmedPayrollCountrySummary(entities: readonly LegalEntitySummary[]): {
  unconfirmedEntities: LegalEntitySummary[];
  affectedEmployeeCount: number;
  hasUnconfirmedCountry: boolean;
} {
  const unconfirmedEntities = entities.filter(
    (e) => e.needsCountryConfirmation && (e.isDefault || e.employmentCount > 0),
  );
  const affectedEmployeeCount = unconfirmedEntities.reduce((sum, e) => sum + e.employmentCount, 0);
  return {
    unconfirmedEntities,
    affectedEmployeeCount,
    hasUnconfirmedCountry: unconfirmedEntities.length > 0,
  };
}

/**
 * Loads all legal entities for a business along with employment counts and country-confirmation flags.
 */
export async function listLegalEntitiesWithCounts(
  client: PayrollProfileDbClient,
  businessId: string,
): Promise<LegalEntitySummary[]> {
  const [entitiesRes, employmentsRes] = await Promise.all([
    client
      .from(PAYROLL_TABLES.legalEntities)
      .select(
        "id, business_id, code, legal_name, country_code, currency_code, locale, tax_id_last4, fiscal_year_start_month, fiscal_year_start_day, is_default",
      )
      .eq("business_id", businessId)
      .order("is_default", { ascending: false })
      .order("code", { ascending: true }),
    client.from(PAYROLL_TABLES.employments).select("legal_entity_id").eq("business_id", businessId),
  ]);

  if (entitiesRes.error) {
    throw new Error(formatLegalEntityDbError("load legal entities", entitiesRes.error));
  }

  const counts = new Map<string, number>();
  if (!employmentsRes.error && Array.isArray(employmentsRes.data)) {
    for (const row of employmentsRes.data as Array<Record<string, unknown>>) {
      const entityId = String(row.legal_entity_id ?? "");
      if (!entityId) continue;
      counts.set(entityId, (counts.get(entityId) ?? 0) + 1);
    }
  }

  const rows = Array.isArray(entitiesRes.data)
    ? (entitiesRes.data as Array<Record<string, unknown>>)
    : [];

  return rows.map((row) => {
    const id = String(row.id);
    const countryCode =
      typeof row.country_code === "string" && row.country_code.trim()
        ? row.country_code.trim().toUpperCase()
        : null;
    return {
      id,
      businessId: String(row.business_id),
      code: String(row.code ?? "DEFAULT"),
      legalName: String(row.legal_name ?? ""),
      countryCode,
      currencyCode:
        typeof row.currency_code === "string" && row.currency_code.trim()
          ? row.currency_code.trim().toUpperCase()
          : null,
      locale: typeof row.locale === "string" && row.locale.trim() ? row.locale.trim() : null,
      taxIdLast4:
        typeof row.tax_id_last4 === "string" && row.tax_id_last4.trim()
          ? row.tax_id_last4.trim()
          : null,
      fiscalYearStartMonth: Number(row.fiscal_year_start_month ?? 1) || 1,
      fiscalYearStartDay: Number(row.fiscal_year_start_day ?? 1) || 1,
      isDefault: Boolean(row.is_default),
      employmentCount: counts.get(id) ?? 0,
      needsCountryConfirmation: countryCode === null,
    };
  });
}

export async function saveLegalEntity(
  client: PayrollProfileDbClient,
  input: SaveLegalEntityInput,
): Promise<LegalEntitySummary> {
  const code = String(input.code ?? "")
    .trim()
    .toUpperCase();
  const legalName = String(input.legalName ?? "").trim();
  if (!code || code.length > 32) {
    throw new Error("Entity code is required (max 32 characters).");
  }
  if (!legalName || legalName.length > 160) {
    throw new Error("Legal entity name is required (max 160 characters).");
  }

  const countryCode = cleanNullableUpper(input.countryCode, /^[A-Z]{2}$/);
  const currencyCode = cleanNullableUpper(input.currencyCode, /^[A-Z]{3}$/);
  const locale = cleanNullableLocale(input.locale);
  const fiscalYearStartMonth = Math.min(
    12,
    Math.max(1, Math.trunc(input.fiscalYearStartMonth ?? 1)),
  );
  const fiscalYearStartDay = Math.min(31, Math.max(1, Math.trunc(input.fiscalYearStartDay ?? 1)));

  const payload = {
    business_id: input.businessId,
    code,
    legal_name: legalName,
    country_code: countryCode,
    currency_code: currencyCode,
    locale,
    fiscal_year_start_month: fiscalYearStartMonth,
    fiscal_year_start_day: fiscalYearStartDay,
    ...(typeof input.isDefault === "boolean" ? { is_default: input.isDefault } : {}),
  };

  let previousDefaultId: string | null = null;
  if (input.isDefault) {
    const excludeId = input.id ?? ZERO_UUID;
    const prevRes = await client
      .from(PAYROLL_TABLES.legalEntities)
      .select("id")
      .eq("business_id", input.businessId)
      .eq("is_default", true)
      .neq("id", excludeId);

    if (prevRes.error) {
      throw new Error(formatLegalEntityDbError("update default legal entity", prevRes.error));
    }

    const prevRow = Array.isArray(prevRes.data)
      ? (prevRes.data[0] as Record<string, unknown> | undefined)
      : undefined;
    if (prevRow?.id) {
      previousDefaultId = String(prevRow.id);
      const clearRes = await client
        .from(PAYROLL_TABLES.legalEntities)
        .update({ is_default: false })
        .eq("business_id", input.businessId)
        .eq("is_default", true)
        .neq("id", excludeId);

      if (clearRes.error) {
        throw new Error(formatLegalEntityDbError("update default legal entity", clearRes.error));
      }
    }
  }

  const query = input.id
    ? client
        .from(PAYROLL_TABLES.legalEntities)
        .update(payload)
        .eq("business_id", input.businessId)
        .eq("id", input.id)
    : client.from(PAYROLL_TABLES.legalEntities).insert(payload);

  const { data, error } = await query
    .select(
      "id, business_id, code, legal_name, country_code, currency_code, locale, tax_id_last4, fiscal_year_start_month, fiscal_year_start_day, is_default",
    )
    .single();

  if (error || !data) {
    if (previousDefaultId) {
      try {
        await client
          .from(PAYROLL_TABLES.legalEntities)
          .update({ is_default: true })
          .eq("business_id", input.businessId)
          .eq("id", previousDefaultId);
      } catch {
        // Best-effort restore; preserve original save error below.
      }
    }
    throw new Error(formatLegalEntityDbError("save legal entity", error ?? "unknown error"));
  }

  const row = data as Record<string, unknown>;
  const savedCountry =
    typeof row.country_code === "string" && row.country_code.trim()
      ? row.country_code.trim().toUpperCase()
      : null;

  return {
    id: String(row.id),
    businessId: String(row.business_id),
    code: String(row.code),
    legalName: String(row.legal_name),
    countryCode: savedCountry,
    currencyCode:
      typeof row.currency_code === "string" && row.currency_code.trim()
        ? row.currency_code.trim().toUpperCase()
        : null,
    locale: typeof row.locale === "string" && row.locale.trim() ? row.locale.trim() : null,
    taxIdLast4:
      typeof row.tax_id_last4 === "string" && row.tax_id_last4.trim()
        ? row.tax_id_last4.trim()
        : null,
    fiscalYearStartMonth: Number(row.fiscal_year_start_month ?? 1) || 1,
    fiscalYearStartDay: Number(row.fiscal_year_start_day ?? 1) || 1,
    isDefault: Boolean(row.is_default),
    employmentCount: input.id ? Math.max(0, input.existingEmploymentCount ?? 0) : 0,
    needsCountryConfirmation: savedCountry === null,
  };
}

export async function confirmLegalEntityCountry(
  client: PayrollProfileDbClient,
  params: {
    businessId: string;
    legalEntityId: string;
    countryCode: string;
    currencyCode?: string | null;
    locale?: string | null;
  },
): Promise<void> {
  const countryCode = cleanNullableUpper(params.countryCode, /^[A-Z]{2}$/);
  if (!countryCode) {
    throw new Error("Select a valid 2-letter payroll country code.");
  }
  const updatePayload: Record<string, unknown> = {
    country_code: countryCode,
  };
  if (params.currencyCode !== undefined) {
    updatePayload.currency_code = cleanNullableUpper(params.currencyCode, /^[A-Z]{3}$/);
  }
  if (params.locale !== undefined) {
    updatePayload.locale = cleanNullableLocale(params.locale);
  }

  const { error } = await client
    .from(PAYROLL_TABLES.legalEntities)
    .update(updatePayload)
    .eq("business_id", params.businessId)
    .eq("id", params.legalEntityId);

  if (error) {
    throw new Error(formatLegalEntityDbError("confirm payroll country", error));
  }
}

export async function deleteLegalEntity(
  client: PayrollProfileDbClient,
  businessId: string,
  legalEntityId: string,
): Promise<void> {
  const { data: employments, error: countErr } = await client
    .from(PAYROLL_TABLES.employments)
    .select("id")
    .eq("business_id", businessId)
    .eq("legal_entity_id", legalEntityId)
    .limit(1);

  if (countErr && !isMissingSchemaTableError(countErr, PAYROLL_TABLES.employments)) {
    throw new Error(formatLegalEntityDbError("verify legal entity references", countErr));
  }
  if (Array.isArray(employments) && employments.length > 0) {
    throw new Error(
      "Cannot delete this legal entity while employees are assigned to it. Reassign employees first.",
    );
  }

  const { error } = await client
    .from(PAYROLL_TABLES.legalEntities)
    .delete()
    .eq("business_id", businessId)
    .eq("id", legalEntityId);

  if (error) {
    throw new Error(formatLegalEntityDbError("delete legal entity", error));
  }
}
