/* eslint-disable @typescript-eslint/no-explicit-any */
import { PAYROLL_TABLES } from "./payroll/engine-flag";

export const LEGAL_ENTITY_ADMIN_ROLES = new Set(["owner", "admin"]);

export interface ConfirmLegalEntityCountryInput {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  countryCode: string;
  currencyCode?: string | null;
  locale?: string | null;
}

export interface ConfirmLegalEntityCountryResult {
  id: string;
  countryCode: string;
  currencyCode: string | null;
  locale: string | null;
}

async function assertLegalEntityAdmin(supabase: any, businessId: string): Promise<string> {
  const { data: role, error } = await supabase.rpc("business_role", {
    _business_id: businessId,
  });
  const normalizedRole = String(role ?? "").toLowerCase();
  if (error || !LEGAL_ENTITY_ADMIN_ROLES.has(normalizedRole)) {
    throw new Error("Only owner or admin roles can confirm the payroll country.");
  }
  return normalizedRole;
}

/**
 * Server-side confirmation of a legal entity's payroll country.
 * Enforces owner/admin role explicitly; RLS (`legal_entities_write`) and the
 * `trg_audit_legal_entities` trigger remain active as database backstops.
 */
export async function confirmLegalEntityCountryCore(
  params: ConfirmLegalEntityCountryInput,
): Promise<ConfirmLegalEntityCountryResult> {
  await assertLegalEntityAdmin(params.supabase, params.businessId);

  const countryCode = String(params.countryCode ?? "")
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    throw new Error("Select a valid 2-letter ISO payroll country code.");
  }

  const updatePayload: Record<string, unknown> = {
    country_code: countryCode,
  };

  if (params.currencyCode !== undefined) {
    const cleanCurrency =
      params.currencyCode === null
        ? null
        : String(params.currencyCode).trim().toUpperCase() || null;
    if (cleanCurrency !== null && !/^[A-Z]{3}$/.test(cleanCurrency)) {
      throw new Error("Currency code must be a valid 3-letter ISO code.");
    }
    updatePayload.currency_code = cleanCurrency;
  }

  if (params.locale !== undefined) {
    const cleanLocale = params.locale === null ? null : String(params.locale).trim() || null;
    if (cleanLocale !== null && !/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(cleanLocale)) {
      throw new Error("Locale must be a valid BCP-47 tag (for example en-PH or en-US).");
    }
    updatePayload.locale = cleanLocale;
  }

  const { data, error } = await params.supabase
    .from(PAYROLL_TABLES.legalEntities)
    .update(updatePayload)
    .eq("business_id", params.businessId)
    .eq("id", params.legalEntityId)
    .select("id, country_code, currency_code, locale")
    .maybeSingle();

  if (error) {
    throw new Error(`Could not confirm payroll country: ${error.message}`);
  }
  if (!data) {
    throw new Error("Legal entity not found or update rejected by workspace permissions.");
  }

  return {
    id: String(data.id),
    countryCode: String(data.country_code),
    currencyCode:
      typeof data.currency_code === "string" && data.currency_code.trim()
        ? data.currency_code.trim().toUpperCase()
        : null,
    locale: typeof data.locale === "string" && data.locale.trim() ? data.locale.trim() : null,
  };
}
