/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  COUNTRY_PACKS,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./packs";
import type { CountryPackConfig } from "./types";
import { TAX_TABLES } from "./service";

import { readServerEnv } from "@/lib/env";
import {
  isMissingSchemaTableError,
  MISSING_ADMIN_TABLE_WARNING,
} from "@/lib/schema-cache-fallback";

export type AdminCountryPackSummary = {
  countryCode: string;
  countryName: string;
  currencyCode: string;
  timezone: string;
  eisAdapterKey: string;
  verificationDisclaimer: string;
  version: number;
};

export function toAdminCountryPackSummary(value: unknown): AdminCountryPackSummary {
  const row = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const rawCountryCode = row["country_code"] ?? row["countryCode"];
  const countryCode = typeof rawCountryCode === "string" ? rawCountryCode : "XX";
  const fallback =
    Object.values(COUNTRY_PACKS).find((pack) => pack.countryCode === countryCode) ??
    COUNTRY_PACKS.XX;
  const text = (snake: string, camel: string, fallbackValue: string): string => {
    const raw = row[snake] ?? row[camel];
    return typeof raw === "string" ? raw : fallbackValue;
  };
  const rawVersion = Number(row["version"] ?? fallback.version);

  return {
    countryCode,
    countryName: text("country_name", "countryName", fallback.countryName),
    currencyCode: text("currency_code", "currencyCode", fallback.currencyCode),
    timezone: text("timezone", "timezone", fallback.timezone),
    eisAdapterKey: text("eis_adapter_key", "eisAdapterKey", fallback.eisAdapterKey),
    verificationDisclaimer: text(
      "verification_disclaimer",
      "verificationDisclaimer",
      fallback.verificationDisclaimer,
    ),
    version: Number.isFinite(rawVersion) ? rawVersion : (fallback as CountryPackConfig).version,
  };
}

async function verifyPlatformAdminMembership(
  context: any,
  required: "readonly" | "operations" | "superadmin" = "readonly",
) {
  const { data, error } = await context.supabase
    .from("platform_admins")
    .select("user_id, role")
    .eq("user_id", context.userId)
    .eq("status", "active")
    .maybeSingle();
  if (error) {
    if (isMissingSchemaTableError(error, "platform_admins")) {
      throw new Error(MISSING_ADMIN_TABLE_WARNING);
    }
    throw new Error(error.message);
  }
  if (!data) throw new Error("Forbidden");

  const hasAdminCreds = Boolean(
    readServerEnv("SUPABASE_URL") && readServerEnv("SUPABASE_SERVICE_ROLE_KEY"),
  );
  if (hasAdminCreds) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertPlatformAdminPermission } = await import("@/lib/admin-team.server");
    await assertPlatformAdminPermission(supabaseAdmin as any, context.userId, required);
    return;
  }

  const { normalizePlatformAdminRole } = await import("@/lib/admin-roles");
  const role = normalizePlatformAdminRole(data.role, { hasAnySuperadmin: false });
  if (required === "superadmin" && role !== "superadmin") {
    throw new Error("Forbidden: Superadmin access is required for this action.");
  }
  if (required === "operations" && role === "readonly") {
    throw new Error("Forbidden: Read-only admin members cannot modify platform data.");
  }
}

async function requirePlatformAdmin(
  context: any,
  required: "readonly" | "operations" | "superadmin" = "superadmin",
) {
  await verifyPlatformAdminMembership(context, required);
  const { assertSupabaseAdminReady } = await import("@/lib/supabase-recovery.server");
  assertSupabaseAdminReady();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

export const adminGetCountryPacks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await verifyPlatformAdminMembership(context);

    const defaultHostedEis = {
      hosted_eis_provider_mode: false,
      accreditation_status: "not_accredited",
      compliance_note:
        "Verify against BIR RMC 110-2026 accreditation requirements before offering hosted e-invoicing to tenants.",
    };

    const hasAdminCreds = Boolean(
      readServerEnv("SUPABASE_URL") && readServerEnv("SUPABASE_SERVICE_ROLE_KEY"),
    );
    if (!hasAdminCreds) {
      return {
        packs: Object.values(COUNTRY_PACKS).map(toAdminCountryPackSummary),
        regimes: SEEDED_REGIMES,
        rules: SEEDED_RULES,
        withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
        hostedEis: defaultHostedEis,
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const safeRows = async (query: PromiseLike<{ data: any[] | null; error: any }>) => {
      try {
        const res = await query;
        if (res.error && isMissingSchemaTableError(res.error)) return [];
        return res.data ?? [];
      } catch (err) {
        if (isMissingSchemaTableError(err)) return [];
        throw err;
      }
    };
    const safeSingle = async (query: PromiseLike<{ data: any | null; error: any }>) => {
      try {
        const res = await query;
        if (res.error && isMissingSchemaTableError(res.error)) return null;
        return res.data ?? null;
      } catch (err) {
        if (isMissingSchemaTableError(err)) return null;
        throw err;
      }
    };
    const [packs, regimes, rules, wht, hosted] = await Promise.all([
      safeRows(admin.from(TAX_TABLES.countryPackConfigs).select("*").order("country_code")),
      safeRows(admin.from(TAX_TABLES.taxRegimes).select("*").order("country_code")),
      safeRows(admin.from(TAX_TABLES.taxRules).select("*").order("code")),
      safeRows(admin.from(TAX_TABLES.withholdingCategories).select("*").order("atc_code")),
      safeSingle(
        admin
          .from("platform_settings")
          .select("value")
          .eq("key", "rmc_110_2026_hosted_eis")
          .maybeSingle(),
      ),
    ]);

    return {
      packs: (packs.length ? packs : Object.values(COUNTRY_PACKS)).map(toAdminCountryPackSummary),
      regimes: regimes.length ? regimes : SEEDED_REGIMES,
      rules: rules.length ? rules : SEEDED_RULES,
      withholdingCategories: wht.length ? wht : SEEDED_WITHHOLDING_CATEGORIES,
      hostedEis: hosted?.value ?? defaultHostedEis,
    };
  });

const PublishRuleVersionSchema = z.object({
  regimeId: z.string().uuid(),
  ruleGroupKey: z.string().min(2),
  code: z.string().min(2),
  name: z.string().min(2),
  rate: z.number().min(0).max(100),
  taxCategory: z.enum([
    "output_tax",
    "input_tax",
    "withholding",
    "statutory_discount",
    "exempt",
    "zero_rated",
  ]),
  scope: z.enum(["sales", "purchases", "both"]),
  appliesTo: z.enum(["goods", "services", "all"]),
  validFrom: z.string().min(10),
  issuanceNote: z.string().min(3),
});

export const adminPublishRuleVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(PublishRuleVersionSchema)
  .handler(async ({ context, data }) => {
    const admin = await requirePlatformAdmin(context);

    const { data: existing } = await admin
      .from(TAX_TABLES.taxRules)
      .select("id, version")
      .eq("regime_id", data.regimeId)
      .eq("rule_group_key", data.ruleGroupKey)
      .order("version", { ascending: false })
      .limit(1);

    const prevVersion = Number(existing?.[0]?.version ?? 0);
    const nextVersion = prevVersion + 1;

    // Close out valid_to on previous active rule without altering its historical rate
    if (existing?.[0]?.id) {
      await admin.from(TAX_TABLES.taxRules).update({ is_archived: true }).eq("id", existing[0].id);
    }

    const { data: inserted, error } = await admin
      .from(TAX_TABLES.taxRules)
      .insert({
        regime_id: data.regimeId,
        rule_group_key: data.ruleGroupKey,
        code: data.code.toUpperCase(),
        name: data.name,
        rate: data.rate,
        tax_category: data.taxCategory,
        scope: data.scope,
        applies_to: data.appliesTo,
        valid_from: data.validFrom,
        version: nextVersion,
        is_locked: true,
        issuance_note: data.issuanceNote,
        created_by: context.userId,
      })
      .select("*")
      .single();

    if (error) throw new Error(error.message);

    await admin.from(TAX_TABLES.settingsAuditLogs).insert({
      business_id: null,
      actor_user_id: context.userId,
      entity_name: "tax_rules",
      entity_id: inserted.id,
      field_name: "publish_version",
      old_value: { version: prevVersion },
      new_value: { version: nextVersion, rate: data.rate, validFrom: data.validFrom },
      effective_date: data.validFrom,
      reason: data.issuanceNote,
    });

    return { rule: inserted };
  });

const HostedEisFlagSchema = z.object({
  hosted_eis_provider_mode: z.boolean(),
  accreditation_status: z.enum(["not_accredited", "application_pending", "accredited"]),
  compliance_note: z.string().min(5),
});

export const adminSaveHostedEisFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(HostedEisFlagSchema)
  .handler(async ({ context, data }) => {
    const admin = await requirePlatformAdmin(context);
    const { error } = await admin.from("platform_settings").upsert(
      {
        key: "rmc_110_2026_hosted_eis",
        value: data,
        updated_by: context.userId,
      },
      { onConflict: "key" },
    );
    if (error) throw new Error(error.message);

    await admin.from(TAX_TABLES.settingsAuditLogs).insert({
      business_id: null,
      actor_user_id: context.userId,
      entity_name: "platform_settings",
      entity_id: "rmc_110_2026_hosted_eis",
      field_name: "hosted_eis_provider_mode",
      old_value: null,
      new_value: data,
      reason: "Platform admin updated RMC 110-2026 hosted EIS configuration flag",
    });

    return { saved: true };
  });
