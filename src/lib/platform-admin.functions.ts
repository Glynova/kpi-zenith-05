/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Platform (SaaS) admin server functions.
 *
 * Every handler re-verifies platform-admin membership through the caller's own
 * authenticated client before the service-role client is loaded. Route
 * placement alone never grants access.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  isMissingSchemaTableError,
  MISSING_ADMIN_TABLE_WARNING,
} from "@/lib/schema-cache-fallback";

async function safeAdminList<T = any>(
  query: PromiseLike<{ data: T[] | null; error: any }>,
): Promise<T[]> {
  try {
    const res = await query;
    if (res.error) {
      if (isMissingSchemaTableError(res.error)) return [];
      throw new Error(res.error.message ?? "Database query failed.");
    }
    return (res.data ?? []) as T[];
  } catch (err) {
    if (isMissingSchemaTableError(err)) return [];
    throw err;
  }
}

async function safeAdminOne<T = any>(
  query: PromiseLike<{ data: T | null; error: any }>,
): Promise<T | null> {
  try {
    const res = await query;
    if (res.error) {
      if (isMissingSchemaTableError(res.error)) return null;
      throw new Error(res.error.message ?? "Database query failed.");
    }
    return (res.data ?? null) as T | null;
  } catch (err) {
    if (isMissingSchemaTableError(err)) return null;
    throw err;
  }
}

async function requirePlatformAdmin(
  context: any,
  required: "readonly" | "operations" | "superadmin" = "readonly",
) {
  const { data, error } = await context.supabase
    .from("platform_admins")
    .select("user_id")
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
  const { assertSupabaseAdminReady } = await import("@/lib/supabase-recovery.server");
  assertSupabaseAdminReady();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { assertPlatformAdminPermission } = await import("@/lib/admin-team.server");
  await assertPlatformAdminPermission(supabaseAdmin as any, context.userId, required);
  return supabaseAdmin as any;
}

const adminDateRangeInput = z
  .object({
    preset: z.enum(["today", "last7", "last30", "month", "all", "custom"]).optional(),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .optional()
  .default({});

export const adminOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => adminDateRangeInput.parse(d))
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context);
    const { resolveAdminOverview } = await import("@/lib/platform-admin.server");
    return resolveAdminOverview(admin, data);
  });

export const adminBusinesses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await requirePlatformAdmin(context);
    const { resolveAdminBusinessesList } = await import("@/lib/platform-admin.server");
    return resolveAdminBusinessesList(admin);
  });

export const adminUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await requirePlatformAdmin(context);
    const { resolveAdminUsersList } = await import("@/lib/platform-admin.server");
    return resolveAdminUsersList(admin);
  });

export const adminSubscriptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => adminDateRangeInput.parse(d))
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context);
    const { resolveAdminSubscriptions } = await import("@/lib/platform-admin.server");
    const { isAllAccessSlug } = await import("@/lib/billing");
    const result = await resolveAdminSubscriptions(admin, data);
    if (!result.plans.some((p: any) => p.status === "active" && isAllAccessSlug(p.slug))) {
      const { ensureAllAccessPlansSeeded } = await import("@/lib/billing.server");
      await ensureAllAccessPlansSeeded(admin);
      return resolveAdminSubscriptions(admin, data);
    }
    return result;
  });

export const adminEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await requirePlatformAdmin(context);
    const [events, businesses, logs] = await Promise.all([
      safeAdminList(
        admin
          .from("subscription_events")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200),
      ),
      safeAdminList(admin.from("businesses").select("id, name")),
      safeAdminList(
        admin.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200),
      ),
    ]);
    const bizMap = new Map<string, string>((businesses ?? []).map((b: any) => [b.id, b.name]));
    return {
      events: (events ?? []).map((e: any) => ({
        ...e,
        business_name: bizMap.get(e.business_id) ?? "—",
      })),
      auditLogs: (logs ?? []).map((l: any) => ({
        ...l,
        business_name: bizMap.get(l.business_id) ?? "—",
      })),
    };
  });

/* ------------------------------------------------------------- affiliates */

export const adminAffiliates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await requirePlatformAdmin(context);
    const { getUsdToPhpRateInfo } = await import("@/lib/fx.server");
    const [applications, partners, referrals, commissions, payouts, settings, businesses, fx] =
      await Promise.all([
        safeAdminList(
          admin
            .from("affiliate_applications")
            .select("*")
            .order("created_at", { ascending: false }),
        ),
        safeAdminList(
          admin.from("affiliate_partners").select("*").order("created_at", { ascending: false }),
        ),
        safeAdminList(admin.from("affiliate_referrals").select("*")),
        safeAdminList(
          admin
            .from("affiliate_commissions")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(500),
        ),
        safeAdminList(
          admin.from("affiliate_payouts").select("*").order("created_at", { ascending: false }),
        ),
        safeAdminOne(
          admin.from("platform_settings").select("value").eq("key", "affiliate").maybeSingle(),
        ),
        safeAdminList(admin.from("businesses").select("id, name")),
        getUsdToPhpRateInfo(),
      ]);

    const {
      computeNextPayoutDate,
      evaluatePayoutEligibility,
      extractPartnerBankDetails,
      hasCompletePartnerBankDetails,
      parseAffiliateDefaultsConfig,
      summariseCommissionsByCurrency,
    } = await import("@/lib/affiliate");

    const defaultsRaw = (settings?.value ?? {}) as Record<string, any>;
    const defaultsConfig = parseAffiliateDefaultsConfig(defaultsRaw);
    const nextPayoutDate = computeNextPayoutDate(defaultsConfig.payoutSchedule);
    const businessNames = new Map<string, string>(
      (businesses ?? []).map((b: any) => [b.id, b.name]),
    );

    const byPartner = (id: string) => (commissions ?? []).filter((c: any) => c.partner_id === id);
    const partnerMap = new Map<string, any>();
    const enrichedPartners = (partners ?? []).map((p: any) => {
      const rows = byPartner(p.id);
      const currencyBreakdown = summariseCommissionsByCurrency(rows, fx.rate);
      const refs = (referrals ?? []).filter((r: any) => r.partner_id === p.id);
      const bankDetails = extractPartnerBankDetails(p);
      const bankComplete = hasCompletePartnerBankDetails(bankDetails);
      const payoutEligibility = evaluatePayoutEligibility({
        unpaidPhpEquivalent: currencyBreakdown.unbatched.phpEquivalent,
        minPayoutPhp: defaultsConfig.payoutSchedule.minPayoutPhp,
        bankComplete,
        partnerStatus: String(p.status ?? "active"),
      });
      const fallbackSlug =
        typeof p.payout_details?.referral_slug === "string" ? p.payout_details.referral_slug : null;
      const item = {
        ...p,
        referral_slug: p.referral_slug ?? fallbackSlug ?? null,
        referral_count: refs.length,
        active_count: refs.filter((r: any) => r.status === "active").length,
        attributed_revenue: currencyBreakdown.attributedRevenue.phpEquivalent,
        lifetime_commission: currencyBreakdown.lifetime.phpEquivalent,
        payout_balance: currencyBreakdown.unpaid.phpEquivalent,
        unbatched_balance: currencyBreakdown.unbatched.phpEquivalent,
        currencyBreakdown,
        bankDetails,
        bankComplete,
        payoutEligibility,
      };
      partnerMap.set(p.id, item);
      return item;
    });

    return {
      applications: applications ?? [],
      partners: enrichedPartners,
      referrals: referrals ?? [],
      commissions: (commissions ?? []).map((c: any) => ({
        ...c,
        business_name: c.business_id ? (businessNames.get(c.business_id) ?? "Shop") : "Shop",
        partner_name: partnerMap.get(c.partner_id)?.display_name ?? "Partner",
      })),
      payouts: (payouts ?? []).map((pay: any) => {
        const partner = partnerMap.get(pay.partner_id);
        return {
          ...pay,
          partner_name: partner?.display_name ?? "Partner",
          bankDetails: partner?.bankDetails ?? null,
        };
      }),
      defaults: defaultsRaw,
      defaultsConfig,
      nextPayoutDate,
      fxRate: fx.rate,
    };
  });

export const reviewAffiliateApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        applicationId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
        notes: z.string().max(1000).optional(),
        commissionRate: z.number().min(0).max(100).optional(),
        commissionDuration: z
          .enum(["lifetime", "12_months", "6_months", "first_payment"])
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    const { data: application } = await admin
      .from("affiliate_applications")
      .select("*")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (!application) throw new Error("Application not found");

    await admin
      .from("affiliate_applications")
      .update({
        status: data.decision,
        review_notes: data.notes ?? null,
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", data.applicationId);

    if (data.decision !== "approved") return { ok: true, partnerId: null };

    const { data: existing } = await admin
      .from("affiliate_partners")
      .select("id")
      .eq("user_id", application.user_id)
      .maybeSingle();
    if (existing) return { ok: true, partnerId: existing.id as string };

    const {
      affiliateDefaults,
      generateReferralCode,
      generateReferralSlug,
      isMissingReferralSlugColumnError,
    } = await import("@/lib/affiliate.server");
    const defaults = await affiliateDefaults(admin);
    const code = await generateReferralCode(admin, application.full_name);
    const slug = await generateReferralSlug(admin, application.full_name, code);
    const basePartnerRow = {
      user_id: application.user_id,
      application_id: application.id,
      display_name: application.full_name,
      email: application.email,
      company: application.company,
      website: application.website,
      referral_code: code,
      commission_rate: data.commissionRate ?? defaults.rate,
      commission_duration: data.commissionDuration ?? defaults.duration,
    };

    let { data: partner, error } = await admin
      .from("affiliate_partners")
      .insert({ ...basePartnerRow, referral_slug: slug })
      .select("id")
      .maybeSingle();

    if (error && isMissingReferralSlugColumnError(error)) {
      const retry = await admin
        .from("affiliate_partners")
        .insert({ ...basePartnerRow, payout_details: { referral_slug: slug } })
        .select("id")
        .maybeSingle();
      partner = retry.data;
      error = retry.error;
    }

    if (error) throw new Error(error.message);
    return { ok: true, partnerId: partner?.id as string };
  });

export const updateAffiliatePartner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        partnerId: z.string().uuid(),
        status: z.enum(["active", "suspended", "revoked"]).optional(),
        commissionRate: z.number().min(0).max(100).optional(),
        commissionDuration: z
          .enum(["lifetime", "12_months", "6_months", "first_payment"])
          .optional(),
        notes: z.string().max(2000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    const patch: Record<string, any> = {};
    if (data.status) patch["status"] = data.status;
    if (data.commissionRate != null) patch["commission_rate"] = data.commissionRate;
    if (data.commissionDuration) patch["commission_duration"] = data.commissionDuration;
    if (data.notes != null) patch["notes"] = data.notes;
    const { error } = await admin.from("affiliate_partners").update(patch).eq("id", data.partnerId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateAffiliateDefaults = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        rate: z.number().min(0).max(100),
        duration: z.enum(["lifetime", "12_months", "6_months", "first_payment"]),
        payoutCadence: z.enum(["monthly", "semi_monthly", "weekly", "manual"]).optional(),
        payoutDay: z.number().int().min(1).max(31).optional(),
        secondPayoutDay: z.number().int().min(1).max(31).optional(),
        weekday: z.number().int().min(0).max(6).optional(),
        minPayoutPhp: z.number().min(0).max(1_000_000).optional(),
        nextPayoutOverrideDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        scheduleNote: z.string().max(300).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "superadmin");
    const { parseAffiliateDefaultsConfig, serializeAffiliateDefaultsConfig } =
      await import("@/lib/affiliate");
    const { data: existing } = await admin
      .from("platform_settings")
      .select("value")
      .eq("key", "affiliate")
      .maybeSingle();
    const currentRaw = ((existing?.value ?? {}) as Record<string, unknown>) || {};
    const parsed = parseAffiliateDefaultsConfig(currentRaw);

    const nextConfig = {
      defaultCommissionRate: data.rate,
      defaultCommissionDuration: data.duration,
      payoutSchedule: {
        cadence: data.payoutCadence ?? parsed.payoutSchedule.cadence,
        payoutDay: data.payoutDay ?? parsed.payoutSchedule.payoutDay,
        secondPayoutDay: data.secondPayoutDay ?? parsed.payoutSchedule.secondPayoutDay,
        weekday: data.weekday ?? parsed.payoutSchedule.weekday,
        minPayoutPhp: data.minPayoutPhp ?? parsed.payoutSchedule.minPayoutPhp,
        nextPayoutOverrideDate:
          data.nextPayoutOverrideDate !== undefined
            ? data.nextPayoutOverrideDate
            : parsed.payoutSchedule.nextPayoutOverrideDate,
        scheduleNote:
          data.scheduleNote !== undefined ? data.scheduleNote : parsed.payoutSchedule.scheduleNote,
      },
    };

    const nextValue = {
      ...currentRaw,
      ...serializeAffiliateDefaultsConfig(nextConfig),
    };

    const { error } = await admin.from("platform_settings").upsert(
      {
        key: "affiliate",
        value: nextValue,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (error) throw new Error(error.message);
    return { ok: true, defaultsConfig: nextConfig };
  });

export const setCommissionStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        commissionIds: z.array(z.string().uuid()).min(1),
        status: z.enum(["pending", "approved", "paid", "cancelled"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    const { error } = await admin
      .from("affiliate_commissions")
      .update({ status: data.status })
      .in("id", data.commissionIds)
      .neq("status", "reversed");
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Creates a payout batch from a partner's unbatched pending/approved commissions in PHP equivalent. */
export const createAffiliatePayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        partnerId: z.string().uuid(),
        notes: z.string().max(500).optional(),
        overrideMinimum: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "superadmin");
    const { getUsdToPhpRateInfo } = await import("@/lib/fx.server");
    const {
      extractPartnerBankDetails,
      formatCommissionMoney,
      formatPartnerBankSummary,
      parseAffiliateDefaultsConfig,
      round2,
      summariseCommissionsByCurrency,
    } = await import("@/lib/affiliate");

    const [{ data: partner }, { data: rows }, { data: settings }, fx] = await Promise.all([
      admin
        .from("affiliate_partners")
        .select("id, display_name, status, payout_method, payout_details")
        .eq("id", data.partnerId)
        .maybeSingle(),
      admin
        .from("affiliate_commissions")
        .select("id, commission_amount, net_amount, currency, status, entry_type, payout_id")
        .eq("partner_id", data.partnerId)
        .is("payout_id", null)
        .in("status", ["pending", "approved"]),
      admin.from("platform_settings").select("value").eq("key", "affiliate").maybeSingle(),
      getUsdToPhpRateInfo(),
    ]);

    if (!partner) throw new Error("Partner not found");
    const list = (rows ?? []) as any[];
    if (!list.length) throw new Error("No unbatched commissions for this partner");

    const breakdown = summariseCommissionsByCurrency(list, fx.rate);
    const amountPhp = round2(breakdown.unbatched.phpEquivalent);
    if (amountPhp <= 0) throw new Error("Payout balance is zero");

    const defaultsConfig = parseAffiliateDefaultsConfig(
      (settings?.value ?? {}) as Record<string, unknown>,
    );
    const minPhp = defaultsConfig.payoutSchedule.minPayoutPhp;
    if (!data.overrideMinimum && amountPhp < minPhp) {
      throw new Error(
        `Unpaid balance (${formatCommissionMoney(amountPhp, "PHP")}) is below the minimum payout threshold of ${formatCommissionMoney(minPhp, "PHP")}.`,
      );
    }

    const bankDetails = extractPartnerBankDetails(partner);
    const bankSnapshot = formatPartnerBankSummary(bankDetails);
    const fxNote =
      breakdown.unbatched.usd > 0
        ? `Includes ${formatCommissionMoney(breakdown.unbatched.usd, "USD", { decimals: true })} converted at ₱${fx.rate.toFixed(2)}/USD`
        : null;
    const noteParts = [bankSnapshot, fxNote, data.notes?.trim() || null].filter(Boolean);

    const { data: payout, error } = await admin
      .from("affiliate_payouts")
      .insert({
        partner_id: data.partnerId,
        amount: amountPhp,
        currency: "PHP",
        method: partner.payout_method || bankDetails.method || null,
        status: "pending",
        notes: noteParts.join(" · ").slice(0, 500) || null,
      })
      .select("id")
      .maybeSingle();
    if (error || !payout) throw new Error(error?.message ?? "Could not create payout batch.");

    await admin
      .from("affiliate_commissions")
      .update({ payout_id: payout.id, status: "approved" })
      .in(
        "id",
        list.map((r) => r.id),
      );
    return {
      ok: true,
      payoutId: payout.id as string,
      amount: amountPhp,
      currency: "PHP" as const,
      fxRate: fx.rate,
    };
  });

export const updateAffiliatePayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        payoutId: z.string().uuid(),
        status: z.enum(["pending", "processing", "paid", "failed", "cancelled"]),
        reference: z.string().max(120).optional(),
        method: z.string().max(60).optional(),
        notes: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "superadmin");
    const paid = data.status === "paid";
    const releaseCommissions = data.status === "failed" || data.status === "cancelled";

    const updatePatch: Record<string, unknown> = {
      status: data.status,
      paid_at: paid ? new Date().toISOString() : null,
    };
    if (data.reference !== undefined) updatePatch["reference"] = data.reference.trim() || null;
    if (data.method !== undefined) updatePatch["method"] = data.method.trim() || null;
    if (data.notes !== undefined) updatePatch["notes"] = data.notes.trim() || null;

    const { error } = await admin
      .from("affiliate_payouts")
      .update(updatePatch)
      .eq("id", data.payoutId);
    if (error) throw new Error(error.message);

    if (paid) {
      await admin
        .from("affiliate_commissions")
        .update({ status: "paid" })
        .eq("payout_id", data.payoutId)
        .neq("status", "reversed");
    } else if (releaseCommissions) {
      await admin
        .from("affiliate_commissions")
        .update({ payout_id: null, status: "pending" })
        .eq("payout_id", data.payoutId)
        .neq("status", "reversed");
    }
    return { ok: true };
  });

/* ------------------------------------------------------------ promo codes */

const promoInput = z.object({
  code: z.string().min(3).max(40),
  description: z.string().max(300).optional(),
  discountType: z.enum(["percentage", "fixed"]),
  discountValue: z.number().positive(),
  duration: z.enum(["first_payment", "forever", "12_months", "6_months", "3_months"]),
  applicablePlans: z.array(z.string().min(1).max(60)).default([]),
  minAmount: z.number().min(0).nullable().optional(),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
  maxRedemptions: z.number().int().min(1).nullable().optional(),
  maxPerBusiness: z.number().int().min(1).nullable().optional(),
  active: z.boolean().default(true),
  showInBanner: z.boolean().optional().default(false),
  affiliatePartnerId: z.string().uuid().nullable().optional(),
});

const HEADER_PROMO_SETTING_KEY = "header_promo_banner";

function isMissingBannerColumnError(error: unknown): boolean {
  const msg = String((error as { message?: string } | null)?.message ?? error ?? "");
  const code = String((error as { code?: string } | null)?.code ?? "");
  return code === "PGRST204" || code === "42703" || msg.includes("show_in_banner");
}

async function readHeaderPromoSetting(
  admin: any,
): Promise<{ exists: boolean; promoId: string | null }> {
  try {
    const { data, error } = await admin
      .from("platform_settings")
      .select("value")
      .eq("key", HEADER_PROMO_SETTING_KEY)
      .maybeSingle();
    if (error || !data) return { exists: false, promoId: null };
    let parsedValue: unknown = data.value;
    if (typeof parsedValue === "string") {
      try {
        parsedValue = JSON.parse(parsedValue);
      } catch {
        return { exists: true, promoId: null };
      }
    }
    const raw = (parsedValue as { promo_id?: unknown } | null)?.promo_id;
    const promoId = typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
    return { exists: true, promoId };
  } catch {
    return { exists: false, promoId: null };
  }
}

async function readHeaderPromoId(admin: any): Promise<string | null> {
  const setting = await readHeaderPromoSetting(admin);
  return setting.promoId;
}

async function writeHeaderPromoId(admin: any, promoId: string | null): Promise<void> {
  const { error } = await admin.from("platform_settings").upsert(
    {
      key: HEADER_PROMO_SETTING_KEY,
      value: { promo_id: promoId },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) throw new Error(error.message);
}

export const adminPromoCodes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await requirePlatformAdmin(context);
    const [codes, redemptions, partners, headerSetting] = await Promise.all([
      safeAdminList(
        admin.from("promo_codes").select("*").order("created_at", { ascending: false }),
      ),
      safeAdminList(
        admin
          .from("promo_code_redemptions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(300),
      ),
      safeAdminList(
        admin.from("affiliate_partners").select("id, display_name, referral_code, status"),
      ),
      readHeaderPromoSetting(admin),
    ]);
    const normalizedCodes = (codes ?? []).map((c: any) => {
      const hasBannerCol = Object.prototype.hasOwnProperty.call(c, "show_in_banner");
      const pinned = headerSetting.exists
        ? c.id === headerSetting.promoId && (!hasBannerCol || Boolean(c.show_in_banner))
        : Boolean(c.show_in_banner);
      return {
        ...c,
        show_in_banner: pinned,
      };
    });
    return { codes: normalizedCodes, redemptions: redemptions ?? [], partners: partners ?? [] };
  });

export const upsertPromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => promoInput.extend({ id: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    if (data.discountType === "percentage" && data.discountValue > 100) {
      throw new Error("A percentage discount cannot exceed 100%");
    }
    const startsAt = data.startsAt?.trim() ? new Date(data.startsAt).toISOString() : null;
    const endsAt = data.endsAt?.trim() ? new Date(data.endsAt).toISOString() : null;
    if (startsAt && endsAt && new Date(endsAt).getTime() < new Date(startsAt).getTime()) {
      throw new Error("End date must be on or after the start date");
    }

    const cleanCode = data.code.trim().toUpperCase();
    const baseRow = {
      code: cleanCode,
      description: data.description?.trim() || null,
      discount_type: data.discountType,
      discount_value: data.discountValue,
      duration: data.duration,
      applicable_plans: data.applicablePlans,
      min_amount: data.minAmount ?? null,
      starts_at: startsAt,
      ends_at: endsAt,
      max_redemptions: data.maxRedemptions ?? null,
      max_per_business: data.maxPerBusiness === undefined ? 1 : data.maxPerBusiness,
      active: data.active,
      affiliate_partner_id: data.affiliatePartnerId ?? null,
    };

    const rowWithBanner = { ...baseRow, show_in_banner: data.showInBanner };
    let savedId: string | null = data.id ?? null;

    if (data.showInBanner) {
      const clearRes = await admin
        .from("promo_codes")
        .update({ show_in_banner: false })
        .eq("show_in_banner", true);
      if (clearRes.error && !isMissingBannerColumnError(clearRes.error)) {
        throw new Error(clearRes.error.message);
      }
    }

    let writeRes = data.id
      ? await admin
          .from("promo_codes")
          .update(rowWithBanner)
          .eq("id", data.id)
          .select("id")
          .single()
      : await admin
          .from("promo_codes")
          .insert({ ...rowWithBanner, created_by: context.userId })
          .select("id")
          .single();

    if (writeRes.error && isMissingBannerColumnError(writeRes.error)) {
      writeRes = data.id
        ? await admin.from("promo_codes").update(baseRow).eq("id", data.id).select("id").single()
        : await admin
            .from("promo_codes")
            .insert({ ...baseRow, created_by: context.userId })
            .select("id")
            .single();
    }

    if (writeRes.error) {
      if ((writeRes.error as any).code === "23505") throw new Error("That code already exists");
      throw new Error(writeRes.error.message);
    }

    if (writeRes.data?.id) savedId = String(writeRes.data.id);

    if (data.showInBanner && savedId) {
      await writeHeaderPromoId(admin, savedId);
    } else if (!data.showInBanner && savedId) {
      const currentBannerId = await readHeaderPromoId(admin);
      if (currentBannerId === savedId) {
        await writeHeaderPromoId(admin, null);
      }
    }

    return { ok: true };
  });

export const setPromoCodeActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), active: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    const { error } = await admin
      .from("promo_codes")
      .update({ active: data.active })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setPromoCodeBanner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), showInBanner: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    const currentBannerId = await readHeaderPromoId(admin);
    if (data.showInBanner) {
      await writeHeaderPromoId(admin, data.id);
    } else if (currentBannerId === data.id) {
      await writeHeaderPromoId(admin, null);
    }

    // Best-effort sync to promo_codes.show_in_banner when the migration has been applied
    if (data.showInBanner) {
      const clearRes = await admin
        .from("promo_codes")
        .update({ show_in_banner: false })
        .neq("id", data.id)
        .eq("show_in_banner", true);
      if (clearRes.error && !isMissingBannerColumnError(clearRes.error)) {
        throw new Error(clearRes.error.message);
      }
    }
    const syncRes = await admin
      .from("promo_codes")
      .update({ show_in_banner: data.showInBanner })
      .eq("id", data.id);
    if (syncRes.error && !isMissingBannerColumnError(syncRes.error)) {
      throw new Error(syncRes.error.message);
    }

    return { ok: true };
  });

export const getPublicHeaderPromo = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { selectPublicHeaderPromo } = await import("@/lib/promo-banner");
    const admin = supabaseAdmin as any;

    const headerSetting = await readHeaderPromoSetting(admin);

    // Explicit unpin overrides any legacy show_in_banner flags — show 14-day trial fallback.
    if (headerSetting.exists && !headerSetting.promoId) {
      return null;
    }

    const fullColumns =
      "id, code, description, discount_type, discount_value, starts_at, ends_at, active, show_in_banner, affiliate_partner_id, max_redemptions, redemption_count, created_at";
    const fallbackColumns =
      "id, code, description, discount_type, discount_value, starts_at, ends_at, active, affiliate_partner_id, max_redemptions, redemption_count, created_at";

    const rows: any[] = [];

    if (headerSetting.promoId) {
      let pinnedRes = await admin
        .from("promo_codes")
        .select(fullColumns)
        .eq("id", headerSetting.promoId)
        .eq("active", true)
        .eq("show_in_banner", true)
        .maybeSingle();

      if (pinnedRes.error && isMissingBannerColumnError(pinnedRes.error)) {
        pinnedRes = await admin
          .from("promo_codes")
          .select(fallbackColumns)
          .eq("id", headerSetting.promoId)
          .eq("active", true)
          .maybeSingle();
      }

      if (!pinnedRes.error && pinnedRes.data) {
        rows.push(pinnedRes.data);
      }
    } else {
      // No explicit platform_settings pin row yet — check only explicitly flagged rows.
      const flaggedRes = await admin
        .from("promo_codes")
        .select(fullColumns)
        .eq("active", true)
        .eq("show_in_banner", true)
        .order("created_at", { ascending: false })
        .limit(10);

      if (!flaggedRes.error && Array.isArray(flaggedRes.data)) {
        rows.push(...flaggedRes.data);
      }
    }

    if (rows.length === 0) return null;
    return selectPublicHeaderPromo(rows, Date.now(), {
      pinnedId: headerSetting.promoId,
      hasExplicitPinSetting: headerSetting.exists,
    });
  } catch {
    return null;
  }
});

/* ------------------------------------------- user & business lifecycle */

export const adminInspectUserDeletion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ targetUserId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "superadmin");
    const { inspectUserDeletion } = await import("@/lib/platform-admin.server");
    return inspectUserDeletion(admin, context.userId, data.targetUserId);
  });

export const adminDeleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ targetUserId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "superadmin");
    const { deleteUserAccountByAdmin } = await import("@/lib/platform-admin.server");
    return deleteUserAccountByAdmin(admin, context.userId, data.targetUserId);
  });

export const adminTransferOwnership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        newOwnerUserId: z.string().uuid(),
        previousOwnerAction: z.enum(["demote", "remove"]).optional(),
        previousOwnerUserId: z.string().uuid().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "superadmin");
    const { transferBusinessOwnership } = await import("@/lib/platform-admin.server");
    return transferBusinessOwnership(admin, context.userId, data);
  });

export const adminSetBusinessLifecycle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        action: z.enum(["deactivate", "restore"]),
        reason: z.string().max(400).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "superadmin");
    const { setBusinessLifecycle } = await import("@/lib/platform-admin.server");
    return setBusinessLifecycle(admin, context.userId, data);
  });

const adminTaxStatusValues = [
  "vat_registered",
  "non_vat",
  "exempt",
  "gst_registered",
  "sales_tax_registered",
  "other",
  "non_gst",
  "not_collecting",
  "not_registered",
] as const;

export const adminSetUpUserBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        mode: z.enum(["full", "starter"]),
        targetUserId: z.string().uuid(),
        existingBusinessId: z.string().uuid().nullish(),
        shopName: z.string().trim().min(1, "Enter a shop name.").max(160),
        dbType: z.string().min(1).max(60),
        country: z.string().trim().min(2).max(8).optional(),
        countryName: z.string().trim().min(1).max(160).optional(),
        packCountryCode: z.string().trim().min(2).max(8).optional(),
        taxStatus: z.enum(adminTaxStatusValues).optional(),
        currencyCode: z.string().trim().min(3).max(8).optional(),
        timezone: z.string().trim().min(1).max(120).optional(),
        city: z.string().trim().max(240).optional(),
        multiShop: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    const { setUpUserBusinessByAdmin } = await import("@/lib/platform-admin.server");
    return setUpUserBusinessByAdmin(admin, context.userId, data);
  });

export const adminInviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        email: z.string().email("Enter a valid email address."),
        fullName: z.string().max(120).optional(),
        role: z.enum(["administrator", "support", "user"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const required = data.role === "administrator" ? "superadmin" : "operations";
    const admin = await requirePlatformAdmin(context, required);
    const { inviteMemberByAdmin } = await import("@/lib/platform-admin.server");
    return inviteMemberByAdmin(admin, context.userId, data);
  });

export const adminDemoRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await requirePlatformAdmin(context, "readonly");
    const { listDemoRequestsForAdmin } = await import("@/lib/demo-requests.server");
    return listDemoRequestsForAdmin(admin);
  });

export const adminUpdateDemoRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().trim().min(1).max(120),
        status: z.enum(["new", "scheduled", "completed"]),
        notes: z.string().max(2000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    const { updateDemoRequestByAdmin } = await import("@/lib/demo-requests.server");
    return updateDemoRequestByAdmin(admin, context.userId, data);
  });

export const adminReviewManualPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        requestId: z.string().trim().min(1).max(120),
        decision: z.enum(["approved", "rejected"]),
        rejectionReason: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await requirePlatformAdmin(context, "operations");
    const { reviewManualGcashPaymentByAdmin } = await import("@/lib/manual-payments.server");
    return reviewManualGcashPaymentByAdmin(admin, context.userId, data);
  });
