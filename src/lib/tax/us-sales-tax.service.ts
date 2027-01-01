/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  computeCombinedRate,
  createBlankUsTaxSettings,
  roundHalfUp2,
  roundRate5,
  type UsComputedComponentLine,
  type UsSourcingRule,
  type UsTaxComponent,
  type UsTaxGroup,
  type UsTaxLineRecord,
  type UsTenantTaxSettings,
} from "./us-sales-tax";

const LOCAL_US_TAX_PREFIX = "daraven:us-tax-settings:";
const LOCAL_US_TAX_LINES_PREFIX = "daraven:us-tax-lines:";

function isMissingSchemaError(err: unknown): boolean {
  const rec = (err && typeof err === "object" ? err : {}) as { code?: string; message?: string };
  const code = String(rec.code ?? "");
  const msg = String(rec.message ?? "");
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    /does not exist|schema cache|Could not find the table/i.test(msg)
  );
}

function readLocalJson<T>(key: string): T | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    }
  } catch {
    // ignore storage read issues
  }
  return null;
}

function writeLocalJson(key: string, value: unknown): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // ignore storage quota issues
  }
}

export function getCachedUsTaxSettings(businessId: string): UsTenantTaxSettings | null {
  if (!businessId) return null;
  return readLocalJson<UsTenantTaxSettings>(`${LOCAL_US_TAX_PREFIX}${businessId}`);
}

export function cacheUsTaxSettings(businessId: string, settings: UsTenantTaxSettings): void {
  if (!businessId) return;
  writeLocalJson(`${LOCAL_US_TAX_PREFIX}${businessId}`, settings);
}

export async function loadUsTenantTaxSettings(
  businessId: string,
  profileFallback?: {
    homeState?: string;
    sourcingRule?: UsSourcingRule;
    usTaxConfig?: UsTenantTaxSettings | null;
  } | null,
  clientOverride?: any,
): Promise<UsTenantTaxSettings> {
  const fallback =
    profileFallback?.usTaxConfig ??
    getCachedUsTaxSettings(businessId) ??
    createBlankUsTaxSettings(profileFallback?.homeState ?? "");

  if (!businessId || (!clientOverride && !hasConfiguredSupabaseEnv())) {
    return fallback;
  }

  const client = clientOverride ?? db;
  try {
    const { data: settingsRow, error: settingsErr } = await client
      .from("tenant_tax_settings")
      .select("*")
      .eq("business_id", businessId)
      .maybeSingle();

    if (settingsErr) {
      if (isMissingSchemaError(settingsErr)) return fallback;
      console.warn("[us-tax] Failed to load tenant_tax_settings:", settingsErr);
      return fallback;
    }
    if (!settingsRow) return fallback;

    const { data: groupRows, error: groupErr } = await client
      .from("tax_groups")
      .select("*")
      .eq("business_id", businessId)
      .order("is_default", { ascending: false });

    if (groupErr) {
      if (isMissingSchemaError(groupErr)) return fallback;
      console.warn("[us-tax] Failed to load tax_groups:", groupErr);
      return fallback;
    }

    const activeGroupRow =
      (groupRows ?? []).find((g: any) => g.id === settingsRow.default_tax_group_id) ??
      (groupRows ?? []).find((g: any) => g.is_default) ??
      (groupRows ?? [])[0];

    if (!activeGroupRow) return fallback;

    const { data: compRows, error: compErr } = await client
      .from("tax_components")
      .select("*")
      .eq("business_id", businessId)
      .eq("tax_group_id", activeGroupRow.id)
      .order("sort_order", { ascending: true });

    if (compErr && !isMissingSchemaError(compErr)) {
      console.warn("[us-tax] Failed to load tax_components:", compErr);
    }

    const components: UsTaxComponent[] = (compRows ?? []).map((c: any, idx: number) => ({
      id: String(c.id),
      componentType: c.component_type,
      label: String(c.label ?? ""),
      ratePercent: roundRate5(Number(c.rate_percent ?? 0)),
      isActive: c.is_active !== false,
      sortOrder: Number(c.sort_order ?? idx + 1),
    }));

    const combinedRate =
      components.length > 0
        ? computeCombinedRate(components)
        : roundRate5(Number(activeGroupRow.combined_rate ?? 0));

    const activeGroup: UsTaxGroup = {
      id: String(activeGroupRow.id),
      name: String(activeGroupRow.name ?? "U.S. Sales Tax"),
      stateCode: String(activeGroupRow.state_code ?? settingsRow.state_code ?? ""),
      city: activeGroupRow.city ?? settingsRow.city ?? "",
      county: activeGroupRow.county ?? settingsRow.county ?? "",
      postalCode: activeGroupRow.postal_code ?? settingsRow.postal_code ?? "",
      presetKey: activeGroupRow.preset_key ?? settingsRow.preset_key ?? "custom_us",
      sourcingRule: activeGroupRow.sourcing_rule === "DESTINATION" ? "DESTINATION" : "ORIGIN",
      combinedRate,
      isActive: activeGroupRow.is_active !== false,
      isDefault: activeGroupRow.is_default !== false,
      components,
    };

    const hydrated: UsTenantTaxSettings = {
      countryCode: "US",
      stateCode: String(settingsRow.state_code ?? ""),
      city: String(settingsRow.city ?? ""),
      county: String(settingsRow.county ?? ""),
      postalCode: String(settingsRow.postal_code ?? ""),
      sourcingRule: settingsRow.sourcing_rule === "DESTINATION" ? "DESTINATION" : "ORIGIN",
      taxInclusivePricing: Boolean(settingsRow.tax_inclusive_pricing),
      presetKey: String(settingsRow.preset_key ?? activeGroup.presetKey ?? "custom_us"),
      defaultTaxGroupId: activeGroup.id,
      activeGroup,
    };
    cacheUsTaxSettings(businessId, hydrated);
    return hydrated;
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[us-tax] Unexpected error loading US tax settings:", err);
    }
    return fallback;
  }
}

export async function saveUsTenantTaxSettings(
  businessId: string,
  settings: UsTenantTaxSettings,
  clientOverride?: any,
): Promise<{ settings: UsTenantTaxSettings; syncedToTables: boolean }> {
  const combinedRate = computeCombinedRate(settings.activeGroup.components);
  const normalized: UsTenantTaxSettings = {
    ...settings,
    countryCode: "US",
    taxInclusivePricing: false,
    activeGroup: {
      ...settings.activeGroup,
      combinedRate,
      sourcingRule: settings.sourcingRule,
      stateCode: settings.stateCode,
      city: settings.city,
      county: settings.county,
      postalCode: settings.postalCode,
      presetKey: settings.presetKey,
    },
  };

  cacheUsTaxSettings(businessId, normalized);
  if (!businessId || (!clientOverride && !hasConfiguredSupabaseEnv())) {
    return { settings: normalized, syncedToTables: false };
  }

  const client = clientOverride ?? db;
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      normalized.activeGroup.id,
    );

    const groupPayload: Record<string, any> = {
      business_id: businessId,
      name: normalized.activeGroup.name.trim() || "U.S. Sales Tax",
      country_code: "US",
      state_code: normalized.stateCode || null,
      city: normalized.city || null,
      county: normalized.county || null,
      postal_code: normalized.postalCode || null,
      preset_key: normalized.presetKey || "custom_us",
      sourcing_rule: normalized.sourcingRule,
      combined_rate: combinedRate,
      is_active: true,
      is_default: true,
    };

    let groupId = isUuid ? normalized.activeGroup.id : "";
    if (groupId) {
      const { error } = await client
        .from("tax_groups")
        .update(groupPayload)
        .eq("id", groupId)
        .eq("business_id", businessId);
      if (error) {
        if (isMissingSchemaError(error)) return { settings: normalized, syncedToTables: false };
        throw error;
      }
    } else {
      const { data: createdGroup, error } = await client
        .from("tax_groups")
        .insert(groupPayload)
        .select("id")
        .single();
      if (error) {
        if (isMissingSchemaError(error)) return { settings: normalized, syncedToTables: false };
        throw error;
      }
      groupId = String(createdGroup.id);
    }

    await client
      .from("tax_components")
      .delete()
      .eq("business_id", businessId)
      .eq("tax_group_id", groupId);

    const compRows = normalized.activeGroup.components.map((c, idx) => ({
      business_id: businessId,
      tax_group_id: groupId,
      component_type: c.componentType,
      label: c.label.trim() || c.componentType,
      rate_percent: roundRate5(c.ratePercent),
      is_active: c.isActive !== false,
      sort_order: idx + 1,
    }));

    if (compRows.length > 0) {
      const { error: compErr } = await client.from("tax_components").insert(compRows);
      if (compErr && !isMissingSchemaError(compErr)) throw compErr;
    }

    const { error: settingsErr } = await client.from("tenant_tax_settings").upsert(
      {
        business_id: businessId,
        country_code: "US",
        state_code: normalized.stateCode || null,
        city: normalized.city || null,
        county: normalized.county || null,
        postal_code: normalized.postalCode || null,
        sourcing_rule: normalized.sourcingRule,
        tax_inclusive_pricing: false,
        default_tax_group_id: groupId,
        preset_key: normalized.presetKey || "custom_us",
      },
      { onConflict: "business_id" },
    );
    if (settingsErr && !isMissingSchemaError(settingsErr)) throw settingsErr;

    // Keep business_settings.tax_rate aligned with the combined U.S. sales tax rate for legacy validation.
    await client
      .from("business_settings")
      .update({
        tax_rate: combinedRate,
        prices_include_tax: false,
      })
      .eq("business_id", businessId);

    const updated: UsTenantTaxSettings = {
      ...normalized,
      defaultTaxGroupId: groupId,
      activeGroup: { ...normalized.activeGroup, id: groupId },
    };
    cacheUsTaxSettings(businessId, updated);
    return { settings: updated, syncedToTables: true };
  } catch (err) {
    if (isMissingSchemaError(err)) {
      return { settings: normalized, syncedToTables: false };
    }
    console.warn("[us-tax] Could not persist U.S. tax tables; cached locally:", err);
    return { settings: normalized, syncedToTables: false };
  }
}

export async function recordInvoiceTaxLines(
  input: {
    businessId: string;
    documentType?: "pos_sale" | "invoice" | "credit_note";
    documentId: string;
    documentNumber?: string | null;
    documentDate?: string;
    taxGroupId?: string | null;
    taxGroupName?: string | null;
    components: UsComputedComponentLine[];
  },
  clientOverride?: any,
): Promise<void> {
  if (!input.businessId || !input.documentId || input.components.length === 0) return;
  const docDate = (input.documentDate || new Date().toISOString()).slice(0, 10);

  const localKey = `${LOCAL_US_TAX_LINES_PREFIX}${input.businessId}`;
  const existingLocal = readLocalJson<UsTaxLineRecord[]>(localKey) ?? [];
  const nextLocal: UsTaxLineRecord[] = [
    ...input.components.map((c) => ({
      documentId: input.documentId,
      documentDate: docDate,
      componentType: c.componentType,
      label: c.label,
      ratePercent: c.ratePercent,
      grossAmount: roundHalfUp2(c.grossAmount),
      exemptAmount: roundHalfUp2(c.exemptAmount),
      taxableAmount: roundHalfUp2(c.taxableAmount),
      taxAmount: roundHalfUp2(c.taxAmount),
      sourcingRule: c.sourcingRule,
      stateCode: c.stateCode,
      taxExempt: c.taxExempt,
    })),
    ...existingLocal.filter((r) => r.documentId !== input.documentId),
  ].slice(0, 2000);
  writeLocalJson(localKey, nextLocal);

  if (!clientOverride && !hasConfiguredSupabaseEnv()) return;
  const client = clientOverride ?? db;
  const validGroupUuid =
    input.taxGroupId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.taxGroupId)
      ? input.taxGroupId
      : null;

  try {
    const rows = input.components.map((c) => ({
      business_id: input.businessId,
      document_type: input.documentType ?? "pos_sale",
      document_id: input.documentId,
      document_number: input.documentNumber ?? null,
      document_date: docDate,
      tax_group_id: validGroupUuid,
      tax_group_name: input.taxGroupName ?? null,
      component_type: c.componentType,
      label: c.label,
      rate_percent: roundRate5(c.ratePercent),
      gross_amount: roundHalfUp2(c.grossAmount),
      exempt_amount: roundHalfUp2(c.exemptAmount),
      taxable_amount: roundHalfUp2(c.taxableAmount),
      tax_amount: roundHalfUp2(c.taxAmount),
      sourcing_rule: c.sourcingRule,
      state_code: c.stateCode || null,
      tax_exempt: Boolean(c.taxExempt),
      exemption_certificate_no: c.exemptionCertificateNo ?? null,
    }));
    const { error } = await client.from("invoice_tax_lines").insert(rows);
    if (error && !isMissingSchemaError(error)) {
      console.warn("[us-tax] Failed to insert invoice_tax_lines:", error);
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[us-tax] Unexpected error inserting invoice_tax_lines:", err);
    }
  }
}

export async function loadUsInvoiceTaxLines(
  businessId: string,
  startDate?: string,
  endDate?: string,
  clientOverride?: any,
): Promise<UsTaxLineRecord[]> {
  const localRecords =
    readLocalJson<UsTaxLineRecord[]>(`${LOCAL_US_TAX_LINES_PREFIX}${businessId}`) ?? [];

  if (!businessId || (!clientOverride && !hasConfiguredSupabaseEnv())) {
    return localRecords;
  }

  const client = clientOverride ?? db;
  try {
    let query = client
      .from("invoice_tax_lines")
      .select("*")
      .eq("business_id", businessId)
      .order("document_date", { ascending: false })
      .limit(2000);
    if (startDate) query = query.gte("document_date", startDate);
    if (endDate) query = query.lte("document_date", endDate);

    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaError(error)) return localRecords;
      console.warn("[us-tax] Could not load invoice_tax_lines:", error);
      return localRecords;
    }

    const dbRecords: UsTaxLineRecord[] = (data ?? []).map((r: any) => ({
      documentId: String(r.document_id),
      documentDate: String(r.document_date ?? "").slice(0, 10),
      componentType: r.component_type,
      label: String(r.label ?? ""),
      ratePercent: roundRate5(Number(r.rate_percent ?? 0)),
      grossAmount: roundHalfUp2(Number(r.gross_amount ?? 0)),
      exemptAmount: roundHalfUp2(Number(r.exempt_amount ?? 0)),
      taxableAmount: roundHalfUp2(Number(r.taxable_amount ?? 0)),
      taxAmount: roundHalfUp2(Number(r.tax_amount ?? 0)),
      sourcingRule: r.sourcing_rule === "DESTINATION" ? "DESTINATION" : "ORIGIN",
      stateCode: r.state_code ?? null,
      taxExempt: Boolean(r.tax_exempt),
    }));

    return dbRecords.length > 0 ? dbRecords : localRecords;
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[us-tax] Unexpected error loading invoice_tax_lines:", err);
    }
    return localRecords;
  }
}
