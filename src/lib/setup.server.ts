/* eslint-disable @typescript-eslint/no-explicit-any */
import { ALL_ACCESS_TRIAL_DAYS } from "@/lib/billing";
import { resolveOrSeedAllAccessPlan } from "@/lib/billing.server";
import { defaultsForType, DEFAULT_SETTINGS } from "@/lib/business-config";
import { ensureDefaultLegalEntityFromBusiness } from "@/lib/payroll-entity-autosync";
import {
  isMissingSchemaTableError,
  MISSING_COMPLIANCE_TABLE_WARNING,
} from "@/lib/schema-cache-fallback";
import {
  deriveOnboardingTaxSummary,
  extractErrorMessage,
  insertBusinessMinimalWithMembership,
  isTriggerNullUserIdError,
} from "@/lib/setup-helpers";
import { createDefaultBusinessTaxProfile, createDefaultOtherSettings } from "@/lib/tax/packs";
import { saveBusinessTaxProfileWithClient, TAX_TABLES } from "@/lib/tax/service";
import type { CountryCode, TaxStatus } from "@/lib/tax/types";

type Admin = any;

export interface ServerShopSetupInput {
  dbType: string;
  shopName: string;
  country: string;
  countryName: string;
  packCountryCode: CountryCode;
  taxStatus: TaxStatus;
  currencyCode: string;
  timezone: string;
  city: string;
  multiShop: boolean;
  createNew?: boolean;
  businessId?: string | null;
  referralCode?: string | null;
}

const PACK_SEED_ROWS = [
  {
    country_code: "PH",
    country_name: "Philippines",
    currency_code: "PHP",
    timezone: "Asia/Manila",
    default_rounding_mode: "line",
    invoice_requirements: {
      requiresSequentialNumbering: true,
      requiresTin: true,
      requiresBranchCode: true,
      requiresRegisteredAddress: true,
      requiresVatBreakdown: true,
      requiresBuyerDetailsThreshold: 1000,
    },
    report_definitions: [
      "sales_journal",
      "purchase_journal",
      "cash_receipts",
      "cash_disbursements",
      "general_journal",
      "general_ledger",
      "ar_subsidiary",
      "ap_subsidiary",
      "relief_sls",
      "relief_slp",
      "bir_2550q",
      "bir_2551q",
      "bir_2307",
    ],
    eis_adapter_key: "ph_bir_eis",
    eis_enabled_by_default: false,
    verification_disclaimer:
      "Verify against current BIR issuances (NIRC, CREATE, EOPT, RR 6-2026, RMC 98-2026, RMC 110-2026).",
  },
  {
    country_code: "SG",
    country_name: "Singapore",
    currency_code: "SGD",
    timezone: "Asia/Singapore",
    default_rounding_mode: "line",
    invoice_requirements: {
      requiresSequentialNumbering: true,
      requiresTin: true,
      requiresBranchCode: false,
      requiresRegisteredAddress: true,
      requiresVatBreakdown: true,
    },
    report_definitions: ["sales_journal", "purchase_journal", "general_ledger", "sg_gst_f5"],
    eis_adapter_key: "peppol_stub",
    eis_enabled_by_default: false,
    verification_disclaimer: "Verify against current IRAS GST rules.",
  },
  {
    country_code: "US",
    country_name: "United States",
    currency_code: "USD",
    timezone: "America/New_York",
    default_rounding_mode: "document",
    invoice_requirements: {
      requiresSequentialNumbering: true,
      requiresTin: false,
      requiresBranchCode: false,
      requiresRegisteredAddress: true,
      requiresVatBreakdown: false,
    },
    report_definitions: [
      "sales_journal",
      "purchase_journal",
      "general_ledger",
      "us_sales_tax_summary",
    ],
    eis_adapter_key: "none",
    eis_enabled_by_default: false,
    verification_disclaimer:
      "Verify state, county, and municipal sales tax rates and nexus obligations.",
  },
  {
    country_code: "XX",
    country_name: "Generic VAT / GST Jurisdiction",
    currency_code: "USD",
    timezone: "UTC",
    default_rounding_mode: "line",
    invoice_requirements: {
      requiresSequentialNumbering: true,
      requiresTin: true,
      requiresBranchCode: false,
      requiresRegisteredAddress: true,
      requiresVatBreakdown: true,
    },
    report_definitions: [
      "sales_journal",
      "purchase_journal",
      "general_ledger",
      "generic_vat_return",
    ],
    eis_adapter_key: "peppol_stub",
    eis_enabled_by_default: false,
    verification_disclaimer:
      "Template country pack. Verify against local tax authority regulations.",
  },
];

const REGIME_SEED_ROWS = [
  {
    id: "10000000-0000-4000-8000-000000000101",
    country_code: "PH",
    code: "PH_VAT",
    name: "Philippines VAT Registered",
    regime_type: "vat",
    version: 1,
  },
  {
    id: "10000000-0000-4000-8000-000000000102",
    country_code: "PH",
    code: "PH_NON_VAT",
    name: "Philippines Non-VAT (Percentage Tax)",
    regime_type: "percentage_tax",
    version: 1,
  },
  {
    id: "10000000-0000-4000-8000-000000000201",
    country_code: "SG",
    code: "SG_GST",
    name: "Singapore GST Registered",
    regime_type: "gst",
    version: 1,
  },
  {
    id: "10000000-0000-4000-8000-000000000301",
    country_code: "US",
    code: "US_SALES_TAX",
    name: "United States State/Local Sales Tax",
    regime_type: "sales_tax",
    version: 1,
  },
  {
    id: "10000000-0000-4000-8000-000000000401",
    country_code: "XX",
    code: "XX_VAT",
    name: "Generic Standard VAT/GST",
    regime_type: "vat",
    version: 1,
  },
];

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function ensureReferenceTaxPacks(admin: Admin) {
  try {
    await Promise.all([
      admin
        .from(TAX_TABLES.countryPackConfigs)
        .upsert(PACK_SEED_ROWS, { onConflict: "country_code", ignoreDuplicates: true }),
      admin.from(TAX_TABLES.taxRegimes).upsert(REGIME_SEED_ROWS, {
        onConflict: "country_code,code,version",
        ignoreDuplicates: true,
      }),
    ]);
  } catch {
    // Tables may not exist yet on partially migrated databases; tax/service handles missing relations.
  }
}

export async function ensureTrialSubscription(admin: Admin, businessId: string) {
  const { data: existing } = await admin
    .from("subscriptions")
    .select("id")
    .eq("business_id", businessId)
    .maybeSingle();
  if (existing?.id) return;

  const trialPlan = await resolveOrSeedAllAccessPlan(admin, "all_access_1m");
  if (!trialPlan?.id) return;

  const now = new Date();
  const days =
    Number(trialPlan.trial_days) > 0 ? Number(trialPlan.trial_days) : ALL_ACCESS_TRIAL_DAYS;
  const trialEnds = new Date(now.getTime() + days * 86_400_000);

  await admin.from("subscriptions").upsert(
    {
      business_id: businessId,
      plan_id: trialPlan.id,
      status: "trialing",
      trial_ends_at: trialEnds.toISOString(),
      current_period_start: now.toISOString(),
      current_period_end: trialEnds.toISOString(),
    },
    { onConflict: "business_id", ignoreDuplicates: true },
  );
}

export async function performServerShopSetup(
  admin: Admin,
  userId: string,
  userEmail: string | null,
  input: ServerShopSetupInput,
  userClient?: Admin,
  options?: { allowAdminOverride?: boolean },
): Promise<{ businessId: string; createdNew: boolean; warnings?: string[] }> {
  const warnings: string[] = [];
  const cleanName = input.shopName.trim();
  if (!cleanName) throw new Error("Enter your shop name.");
  const cleanCountry = input.country.trim().toUpperCase();
  const cleanCurrency = input.currencyCode.trim().toUpperCase();
  const cleanTimezone = input.timezone.trim();
  const cleanCity = input.city.trim();

  const { taxName, taxRate, taxInclusive, isPhVat, complianceVatType } = deriveOnboardingTaxSummary(
    input.packCountryCode,
    input.taxStatus,
  );

  let bizId = !input.createNew && input.businessId ? input.businessId : null;
  let createdNew = false;

  if (bizId) {
    if (!options?.allowAdminOverride) {
      const { data: membership, error: memberErr } = await admin
        .from("user_businesses")
        .select("role")
        .eq("business_id", bizId)
        .eq("user_id", userId)
        .eq("status", "active")
        .maybeSingle();
      if (memberErr) {
        throw new Error(extractErrorMessage(memberErr, "Could not verify shop access."));
      }
      if (!membership || !["owner", "admin"].includes(String(membership.role))) {
        throw new Error("Only shop owners and admins can update shop setup.");
      }
    }

    const { error: updErr } = await admin
      .from("businesses")
      .update({
        name: cleanName,
        type: input.dbType,
        country: cleanCountry,
        currency: cleanCurrency,
        timezone: cleanTimezone,
        address: cleanCity || null,
      })
      .eq("id", bizId);
    if (updErr) throw new Error(extractErrorMessage(updErr, "Could not update shop details."));
  } else {
    createdNew = true;
    const { data: biz, error: insErr } = await admin
      .from("businesses")
      .insert({
        name: cleanName,
        type: input.dbType,
        country: cleanCountry,
        currency: cleanCurrency,
        timezone: cleanTimezone,
        address: cleanCity || null,
        created_by: userId,
      })
      .select("id")
      .single();

    if (insErr) {
      if (isTriggerNullUserIdError(insErr) && userClient) {
        bizId = await insertBusinessMinimalWithMembership(userClient, userId, {
          name: cleanName,
          type: input.dbType,
          country: cleanCountry,
          currency: cleanCurrency,
          timezone: cleanTimezone,
          address: cleanCity || null,
        });
      } else {
        throw new Error(extractErrorMessage(insErr, "Could not create shop."));
      }
    } else {
      if (!biz?.id) throw new Error("Failed to create shop.");
      bizId = String(biz.id);
    }

    const { error: memErr } = await admin.from("user_businesses").upsert(
      {
        business_id: bizId,
        user_id: userId,
        role: "owner",
        status: "active",
      },
      { onConflict: "user_id,business_id", ignoreDuplicates: true },
    );
    if (memErr) throw new Error(extractErrorMessage(memErr, "Could not assign shop ownership."));

    const seedDefaultsTask = Promise.resolve(
      admin.rpc("seed_business_defaults", { _business_id: bizId }),
    ).catch(() => null);
    await Promise.all([
      withTimeout(seedDefaultsTask, 5000),
      withTimeout(
        ensureTrialSubscription(admin, bizId).catch(() => null),
        5000,
      ),
    ]);
  }

  const preset = defaultsForType(input.dbType);

  const upsertSettingsTask = async () => {
    const { data: existingSettings } = await admin
      .from("business_settings")
      .select("extra")
      .eq("business_id", bizId)
      .maybeSingle();
    const prevExtra =
      existingSettings?.extra && typeof existingSettings.extra === "object"
        ? (existingSettings.extra as Record<string, unknown>)
        : {};
    const mergedExtra = {
      ...prevExtra,
      tour_completed: existingSettings ? (prevExtra.tour_completed ?? false) : false,
    };

    const { error: settingsErr } = await admin.from("business_settings").upsert(
      {
        business_id: bizId,
        ...DEFAULT_SETTINGS,
        ...preset,
        track_locations: false,
        enable_stock_transfers: false,
        tax_name: taxName,
        tax_rate: taxRate,
        tax_inclusive: taxInclusive,
        extra: mergedExtra,
      },
      { onConflict: "business_id" },
    );
    if (settingsErr) {
      throw new Error(extractErrorMessage(settingsErr, "Could not save shop settings."));
    }
  };

  const upsertComplianceTask = async () => {
    const { error: compErr } = await admin.from("business_compliance").upsert(
      {
        business_id: bizId,
        jurisdiction: input.packCountryCode,
        legal_name: cleanName,
        is_vat_registered: isPhVat,
        vat_registration_type: complianceVatType,
        business_address: cleanCity || null,
        base_currency: cleanCurrency,
        timezone: cleanTimezone,
      },
      { onConflict: "business_id" },
    );
    if (compErr) {
      if (isMissingSchemaTableError(compErr, "business_compliance")) {
        warnings.push(MISSING_COMPLIANCE_TABLE_WARNING);
      } else {
        throw new Error(extractErrorMessage(compErr, "Could not save shop compliance settings."));
      }
    }
  };

  const ensureWarehouseTask = async () => {
    const { data: whRows, error: whReadErr } = await admin
      .from("warehouses")
      .select("id,is_active")
      .eq("business_id", bizId)
      .limit(20);
    if (whReadErr)
      throw new Error(extractErrorMessage(whReadErr, "Could not verify default location."));
    const activeWhRows = (whRows ?? []).filter((w: any) => w.is_active !== false);
    if (!activeWhRows.length) {
      const { error: whErr } = await admin.from("warehouses").insert({
        business_id: bizId,
        name: cleanName,
        location: cleanCity || null,
        type: "store",
        is_default: true,
        is_active: true,
      });
      if (whErr) throw new Error(extractErrorMessage(whErr, "Could not create default location."));
    }
  };

  await Promise.all([
    upsertSettingsTask(),
    upsertComplianceTask(),
    ensureWarehouseTask(),
    withTimeout(ensureReferenceTaxPacks(admin), 4000),
  ]);

  const defaultTaxProfile = createDefaultBusinessTaxProfile(bizId, {
    countryCode: input.packCountryCode,
    taxStatus: input.taxStatus,
    legalEntityName: cleanName,
    registeredAddress: cleanCity,
    ...(input.packCountryCode === "XX"
      ? {
          other: {
            ...createDefaultOtherSettings(),
            jurisdictionName: input.countryName,
          },
        }
      : {}),
  });

  const markOnboardingTask = async () => {
    const { error: onbErr } = await admin.from("business_onboarding").upsert(
      {
        business_id: bizId,
        completed: true,
        completed_at: new Date().toISOString(),
        current_step: 2,
      },
      { onConflict: "business_id" },
    );
    if (onbErr) throw new Error(extractErrorMessage(onbErr, "Could not mark setup complete."));
  };

  const legalEntityTask = withTimeout(
    Promise.resolve(
      ensureDefaultLegalEntityFromBusiness(admin, {
        businessId: bizId,
        legalName: cleanName,
        countryCode: cleanCountry,
        currencyCode: cleanCurrency,
      }),
    ).catch(() => null),
    4000,
  );

  const cleanRef = input.referralCode?.trim();
  const referralTask =
    cleanRef && !options?.allowAdminOverride
      ? withTimeout(
          (async () => {
            try {
              const { attachReferral, partnerByReferralKey } =
                await import("@/lib/affiliate.server");
              const partner = await partnerByReferralKey(admin, cleanRef);
              if (partner && partner.status === "active" && partner.user_id !== userId) {
                await attachReferral(admin, {
                  businessId: bizId,
                  userId,
                  partnerId: partner.id,
                  referralCode: partner.referral_code,
                  source: "referral_link",
                });
              }
            } catch {
              // Referral attribution is best-effort and must never fail onboarding completion.
            }
          })(),
          4000,
        )
      : Promise.resolve(null);

  await Promise.all([
    saveBusinessTaxProfileWithClient(admin, defaultTaxProfile, null, userEmail, {
      currencyCode: cleanCurrency,
      timezone: cleanTimezone,
    }),
    markOnboardingTask(),
    legalEntityTask,
    referralTask,
  ]);

  return {
    businessId: bizId,
    createdNew,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
