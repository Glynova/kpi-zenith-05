/* eslint-disable @typescript-eslint/no-explicit-any */
import { createDefaultPackRegistry } from "./payroll/index";
import {
  buildGenericSimulationPreview,
  GENERIC_RULESET_CODE,
  parseGenericRulesetV1,
} from "./payroll/packs/generic-pack";
import {
  mapSupabaseRulesetRow,
  STATUTORY_RULESET_SELECT_COLUMNS,
  type SupabaseRulesetRow,
} from "./payroll/ruleset-repository";
import type { PayFrequency, StatutoryRulesetRecord } from "./payroll/types";

export const RULESET_ADMIN_ROLES = new Set(["owner", "admin"]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertIsoDate(raw: string, label: string): string {
  const value = String(raw ?? "").trim();
  if (!ISO_DATE_RE.test(value)) {
    throw new Error(`${label} must be a YYYY-MM-DD date.`);
  }
  return value;
}

async function getCallerBusinessRole(supabase: any, businessId: string): Promise<string> {
  const { data: role, error } = await supabase.rpc("business_role", {
    _business_id: businessId,
  });
  if (error || !role) {
    throw new Error("You do not have access to this workspace.");
  }
  return String(role).trim().toLowerCase();
}

async function assertRulesetAdmin(supabase: any, businessId: string): Promise<string> {
  const role = await getCallerBusinessRole(supabase, businessId);
  if (!RULESET_ADMIN_ROLES.has(role)) {
    throw new Error("Only owner or admin roles can manage payroll rulesets.");
  }
  return role;
}

async function loadAndAssertUnsupportedEntity(
  supabase: any,
  businessId: string,
  legalEntityId: string,
): Promise<{ id: string; countryCode: string; currencyCode: string | null }> {
  const { data, error } = await supabase
    .from("legal_entities")
    .select("id, country_code, currency_code")
    .eq("business_id", businessId)
    .eq("id", legalEntityId)
    .maybeSingle();

  if (error || !data) {
    throw new Error("Legal entity not found or inaccessible.");
  }

  const countryCode = String(data.country_code ?? "")
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    throw new Error("Confirm this legal entity's payroll country before configuring custom rules.");
  }

  const registry = createDefaultPackRegistry();
  if (registry.has(countryCode)) {
    throw new Error(
      `Statutory rules for ${countryCode} are provided by the built-in ${countryCode} pack. Custom generic rules are only allowed for countries without a built-in pack.`,
    );
  }

  return {
    id: String(data.id),
    countryCode,
    currencyCode:
      typeof data.currency_code === "string" && data.currency_code.trim()
        ? data.currency_code.trim().toUpperCase()
        : null,
  };
}

export async function listGenericRulesetsCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
}): Promise<{ rulesets: StatutoryRulesetRecord[]; isAdmin: boolean }> {
  const role = await getCallerBusinessRole(params.supabase, params.businessId);
  const isAdmin = RULESET_ADMIN_ROLES.has(role);

  let query = params.supabase
    .from("statutory_rulesets")
    .select(STATUTORY_RULESET_SELECT_COLUMNS)
    .eq("business_id", params.businessId)
    .eq("legal_entity_id", params.legalEntityId)
    .eq("code", GENERIC_RULESET_CODE)
    .order("effective_from", { ascending: false });

  if (!isAdmin) {
    query = query.in("status", ["active", "retired"]);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to list payroll rulesets: ${error.message}`);
  }

  const rulesets = ((data ?? []) as SupabaseRulesetRow[]).map(mapSupabaseRulesetRow);
  return { rulesets, isAdmin };
}

export async function getGenericRulesetDraftCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  rulesetId: string;
}): Promise<StatutoryRulesetRecord> {
  await assertRulesetAdmin(params.supabase, params.businessId);

  const { data, error } = await params.supabase
    .from("statutory_rulesets")
    .select(STATUTORY_RULESET_SELECT_COLUMNS)
    .eq("business_id", params.businessId)
    .eq("legal_entity_id", params.legalEntityId)
    .eq("id", params.rulesetId)
    .eq("code", GENERIC_RULESET_CODE)
    .eq("status", "draft")
    .maybeSingle();

  if (error || !data) {
    throw new Error("Draft ruleset not found.");
  }
  return mapSupabaseRulesetRow(data as SupabaseRulesetRow);
}

export async function createGenericRulesetDraftCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  version: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  data: unknown;
}): Promise<StatutoryRulesetRecord> {
  await assertRulesetAdmin(params.supabase, params.businessId);
  const entity = await loadAndAssertUnsupportedEntity(
    params.supabase,
    params.businessId,
    params.legalEntityId,
  );

  const version = String(params.version ?? "").trim();
  if (!version || version.length > 32) {
    throw new Error("Version must be between 1 and 32 characters.");
  }
  const effectiveFrom = assertIsoDate(params.effectiveFrom, "effectiveFrom");
  const effectiveTo = params.effectiveTo ? assertIsoDate(params.effectiveTo, "effectiveTo") : null;
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw new Error("effectiveTo cannot be earlier than effectiveFrom.");
  }

  const parsedData = parseGenericRulesetV1(params.data);

  const { data, error } = await params.supabase
    .from("statutory_rulesets")
    .insert({
      business_id: params.businessId,
      legal_entity_id: params.legalEntityId,
      country_code: entity.countryCode,
      code: GENERIC_RULESET_CODE,
      version,
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
      status: "draft",
      data_json: parsedData,
    })
    .select(STATUTORY_RULESET_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Could not create draft ruleset: ${error?.message ?? "unknown error"}`);
  }
  return mapSupabaseRulesetRow(data as SupabaseRulesetRow);
}

export async function updateGenericRulesetDraftCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  rulesetId: string;
  version: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  data: unknown;
}): Promise<StatutoryRulesetRecord> {
  await assertRulesetAdmin(params.supabase, params.businessId);
  await loadAndAssertUnsupportedEntity(params.supabase, params.businessId, params.legalEntityId);

  const version = String(params.version ?? "").trim();
  if (!version || version.length > 32) {
    throw new Error("Version must be between 1 and 32 characters.");
  }
  const effectiveFrom = assertIsoDate(params.effectiveFrom, "effectiveFrom");
  const effectiveTo = params.effectiveTo ? assertIsoDate(params.effectiveTo, "effectiveTo") : null;
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw new Error("effectiveTo cannot be earlier than effectiveFrom.");
  }

  const parsedData = parseGenericRulesetV1(params.data);

  const { data, error } = await params.supabase
    .from("statutory_rulesets")
    .update({
      version,
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
      data_json: parsedData,
    })
    .eq("business_id", params.businessId)
    .eq("legal_entity_id", params.legalEntityId)
    .eq("id", params.rulesetId)
    .eq("code", GENERIC_RULESET_CODE)
    .eq("status", "draft")
    .select(STATUTORY_RULESET_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Could not update draft ruleset: ${error.message}`);
  }
  if (!data) {
    throw new Error("Draft ruleset not found or is no longer editable.");
  }
  return mapSupabaseRulesetRow(data as SupabaseRulesetRow);
}

export async function cloneGenericRulesetCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  sourceRulesetId: string;
  newVersion: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
}): Promise<StatutoryRulesetRecord> {
  await assertRulesetAdmin(params.supabase, params.businessId);
  const entity = await loadAndAssertUnsupportedEntity(
    params.supabase,
    params.businessId,
    params.legalEntityId,
  );

  const newVersion = String(params.newVersion ?? "").trim();
  if (!newVersion || newVersion.length > 32) {
    throw new Error("New version must be between 1 and 32 characters.");
  }
  const effectiveFrom = assertIsoDate(params.effectiveFrom, "effectiveFrom");
  const effectiveTo = params.effectiveTo ? assertIsoDate(params.effectiveTo, "effectiveTo") : null;
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw new Error("effectiveTo cannot be earlier than effectiveFrom.");
  }

  const { data: source, error: sourceErr } = await params.supabase
    .from("statutory_rulesets")
    .select("data_json")
    .eq("business_id", params.businessId)
    .eq("legal_entity_id", params.legalEntityId)
    .eq("id", params.sourceRulesetId)
    .eq("code", GENERIC_RULESET_CODE)
    .maybeSingle();

  if (sourceErr || !source) {
    throw new Error("Source ruleset not found.");
  }

  const parsedData = parseGenericRulesetV1(source.data_json);

  const { data, error } = await params.supabase
    .from("statutory_rulesets")
    .insert({
      business_id: params.businessId,
      legal_entity_id: params.legalEntityId,
      country_code: entity.countryCode,
      code: GENERIC_RULESET_CODE,
      version: newVersion,
      effective_from: effectiveFrom,
      effective_to: effectiveTo,
      status: "draft",
      data_json: parsedData,
    })
    .select(STATUTORY_RULESET_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Could not clone ruleset: ${error?.message ?? "unknown error"}`);
  }
  return mapSupabaseRulesetRow(data as SupabaseRulesetRow);
}

export async function activateGenericRulesetCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  rulesetId: string;
}): Promise<StatutoryRulesetRecord> {
  await assertRulesetAdmin(params.supabase, params.businessId);
  await loadAndAssertUnsupportedEntity(params.supabase, params.businessId, params.legalEntityId);

  const { data: draft, error: draftErr } = await params.supabase
    .from("statutory_rulesets")
    .select(STATUTORY_RULESET_SELECT_COLUMNS)
    .eq("business_id", params.businessId)
    .eq("legal_entity_id", params.legalEntityId)
    .eq("id", params.rulesetId)
    .eq("code", GENERIC_RULESET_CODE)
    .eq("status", "draft")
    .maybeSingle();

  if (draftErr || !draft) {
    throw new Error("Draft ruleset not found or already activated.");
  }

  // Re-validate payload before activation.
  parseGenericRulesetV1(draft.data_json);

  // Explicit precheck for finalized payslips (DB trigger also enforces as backstop).
  const { data: hasOverlap, error: overlapErr } = await params.supabase.rpc(
    "has_finalized_payslips_in_range",
    {
      _ruleset_id: draft.id,
      _business_id: params.businessId,
      _legal_entity_id: params.legalEntityId,
      _country_code: draft.country_code,
      _effective_from: draft.effective_from,
      _effective_to: draft.effective_to,
    },
  );
  if (overlapErr) {
    throw new Error(`Could not verify finalized payslip periods: ${overlapErr.message}`);
  }
  if (hasOverlap) {
    throw new Error(
      "Cannot activate this ruleset because its effective period overlaps finalized payslip records.",
    );
  }

  const { data, error } = await params.supabase
    .from("statutory_rulesets")
    .update({ status: "active" })
    .eq("business_id", params.businessId)
    .eq("legal_entity_id", params.legalEntityId)
    .eq("id", params.rulesetId)
    .eq("code", GENERIC_RULESET_CODE)
    .eq("status", "draft")
    .select(STATUTORY_RULESET_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Could not activate ruleset: ${error.message}`);
  }
  if (!data) {
    throw new Error("Ruleset could not be activated.");
  }
  return mapSupabaseRulesetRow(data as SupabaseRulesetRow);
}

export async function retireOrCloseGenericRulesetCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  rulesetId: string;
  action: "retire" | "close_effective_to";
  effectiveTo?: string | null;
}): Promise<StatutoryRulesetRecord> {
  await assertRulesetAdmin(params.supabase, params.businessId);
  await loadAndAssertUnsupportedEntity(params.supabase, params.businessId, params.legalEntityId);

  if (params.action === "close_effective_to") {
    const closeDate = assertIsoDate(params.effectiveTo ?? "", "effectiveTo");
    const { data, error } = await params.supabase
      .from("statutory_rulesets")
      .update({ effective_to: closeDate })
      .eq("business_id", params.businessId)
      .eq("legal_entity_id", params.legalEntityId)
      .eq("id", params.rulesetId)
      .eq("code", GENERIC_RULESET_CODE)
      .eq("status", "active")
      .select(STATUTORY_RULESET_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw new Error(`Could not close effective end date: ${error.message}`);
    }
    if (!data) {
      throw new Error("Active ruleset not found or already closed.");
    }
    return mapSupabaseRulesetRow(data as SupabaseRulesetRow);
  }

  const updatePayload: Record<string, unknown> = { status: "retired" };
  if (params.effectiveTo) {
    updatePayload.effective_to = assertIsoDate(params.effectiveTo, "effectiveTo");
  }

  const { data, error } = await params.supabase
    .from("statutory_rulesets")
    .update(updatePayload)
    .eq("business_id", params.businessId)
    .eq("legal_entity_id", params.legalEntityId)
    .eq("id", params.rulesetId)
    .eq("code", GENERIC_RULESET_CODE)
    .eq("status", "active")
    .select(STATUTORY_RULESET_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Could not retire ruleset: ${error.message}`);
  }
  if (!data) {
    throw new Error("Active ruleset not found or already retired.");
  }
  return mapSupabaseRulesetRow(data as SupabaseRulesetRow);
}

export async function deleteGenericRulesetDraftCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  rulesetId: string;
}): Promise<{ deletedId: string }> {
  await assertRulesetAdmin(params.supabase, params.businessId);
  await loadAndAssertUnsupportedEntity(params.supabase, params.businessId, params.legalEntityId);

  const { data, error } = await params.supabase
    .from("statutory_rulesets")
    .delete()
    .eq("business_id", params.businessId)
    .eq("legal_entity_id", params.legalEntityId)
    .eq("id", params.rulesetId)
    .eq("code", GENERIC_RULESET_CODE)
    .eq("status", "draft")
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(`Could not delete draft ruleset: ${error.message}`);
  }
  if (!data) {
    throw new Error("Draft ruleset not found or cannot be deleted.");
  }
  return { deletedId: String(data.id) };
}

export async function simulateGenericRulesetCore(params: {
  supabase: any;
  businessId: string;
  legalEntityId: string;
  rulesetData: unknown;
  sampleGrossPay: string;
  sampleBasicPay?: string | null;
  payFrequency?: PayFrequency;
}) {
  await assertRulesetAdmin(params.supabase, params.businessId);
  const entity = await loadAndAssertUnsupportedEntity(
    params.supabase,
    params.businessId,
    params.legalEntityId,
  );
  return buildGenericSimulationPreview({
    rulesetData: params.rulesetData,
    countryCode: entity.countryCode,
    sampleGrossPay: params.sampleGrossPay,
    sampleBasicPay: params.sampleBasicPay,
    payFrequency: params.payFrequency,
  });
}
