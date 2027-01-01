/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Affiliate partner + referral + promo server functions.
 *
 * Partner-scoped reads run through the caller's authenticated Supabase client
 * so RLS (`partner_id = current_partner_id()`) is the real security boundary;
 * the service-role client is only used for writes the partner may not perform
 * themselves (click capture, attribution, approvals).
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";

/**
 * Resolves the caller's partner record and refuses anything but an *approved*
 * (status = 'active') partner. The database enforces the same rule through
 * `current_partner_id()`, so a suspended or pending partner sees no rows even
 * if this check were bypassed.
 */
async function requireActivePartner(context: any) {
  const { data, error } = await context.supabase
    .from("affiliate_partners")
    .select("*")
    .eq("user_id", context.userId)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: approved affiliate partners only");
  return data as any;
}

/* ------------------------------------------------------- public: referrals */

function resolveReferralVisitorIdentity(visitorToken?: string): string {
  const cfIp = getRequestHeader("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;

  const realIp = getRequestHeader("x-real-ip")?.trim() || getRequestHeader("x-client-ip")?.trim();
  if (realIp) return realIp;

  const token = visitorToken?.trim();
  if (token) return `tok:${token.slice(0, 96)}`;

  const ua = getRequestHeader("user-agent")?.trim() ?? "";
  const lang = getRequestHeader("accept-language")?.trim() ?? "";
  if (ua || lang) return `hdr:${ua.slice(0, 64)}|${lang.slice(0, 24)}`;

  return "anon";
}

function isMissingRpcError(error: any): boolean {
  const code = String(error?.code ?? "");
  const message = String(error?.message ?? "").toLowerCase();
  return (
    code === "42883" ||
    code === "PGRST202" ||
    message.includes("could not find the function") ||
    message.includes("does not exist")
  );
}

/**
 * Resolves a public referral landing handle (`daraven.com/<username>` or `/r/<code>`).
 * Never exposes private partner details and rejects inactive/suspended/reserved paths.
 */
export const resolvePublicPartnerReferral = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) =>
    z
      .object({
        slugOrCode: z.string().min(1).max(64),
        isRootPath: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const clean = data.slugOrCode.trim().replace(/^@+/, "");
    if (!clean) return { found: false as const };

    const { RESERVED_REFERRAL_SLUGS } = await import("@/lib/affiliate-slug");
    if (data.isRootPath && RESERVED_REFERRAL_SLUGS.has(clean.toLowerCase())) {
      return { found: false as const };
    }

    const { readServerSupabaseEnv } = await import("@/lib/env");
    const envCfg = readServerSupabaseEnv();
    const hasUrl = Boolean(envCfg.url);
    const hasServiceRole = Boolean(envCfg.serviceRoleKey);
    const hasPublishable = Boolean(envCfg.publishableKey);

    if (!hasUrl) {
      return { found: false as const };
    }

    if (hasServiceRole) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { partnerByReferralKey } = await import("@/lib/affiliate.server");
      const partner = await partnerByReferralKey(supabaseAdmin as any, clean, {
        allowReservedRootLookup: !data.isRootPath,
      });
      if (!partner || partner.status !== "active") {
        return { found: false as const };
      }
      return {
        found: true as const,
        partnerName: partner.display_name as string,
        referralCode: partner.referral_code as string,
        referralSlug: (partner.referral_slug ?? null) as string | null,
      };
    }

    if (!hasPublishable) {
      return { found: false as const };
    }

    const { supabase } = await import("@/integrations/supabase/client");
    const { data: rows, error } = await (supabase.rpc as any)("resolve_public_partner_referral", {
      _key: clean,
      _is_root: Boolean(data.isRootPath),
    });
    if (error || !Array.isArray(rows) || !rows[0]?.found) {
      return { found: false as const };
    }
    const row = rows[0];
    return {
      found: true as const,
      partnerName: String(row.partner_name ?? ""),
      referralCode: String(row.referral_code ?? clean),
      referralSlug: (row.referral_slug ?? null) as string | null,
    };
  });

/** Records a referral-link click. Public by design (no account required). */
export const recordReferralClick = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        code: z.string().min(2).max(64),
        landingPath: z.string().max(300).optional(),
        referrer: z.string().max(500).optional(),
        visitorToken: z.string().max(128).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { readServerSupabaseEnv } = await import("@/lib/env");
    const envCfg = readServerSupabaseEnv();
    if (!envCfg.url) {
      return { valid: false as const };
    }

    const { referralVisitorHash } = await import("@/lib/affiliate.server");
    const clickDay = new Date().toISOString().slice(0, 10);
    const visitorIdentity = resolveReferralVisitorIdentity(data.visitorToken);

    if (envCfg.serviceRoleKey) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { partnerByReferralKey } = await import("@/lib/affiliate.server");
      const admin = supabaseAdmin as any;
      const partner = await partnerByReferralKey(admin, data.code);
      if (!partner || partner.status !== "active") return { valid: false as const };
      const visitorHash = await referralVisitorHash(partner.id, clickDay, visitorIdentity);
      if (visitorHash) {
        const { error } = await admin.from("affiliate_clicks").insert({
          partner_id: partner.id,
          referral_code: partner.referral_code,
          landing_path: data.landingPath ?? null,
          referrer: data.referrer ?? null,
          visitor_hash: visitorHash,
          click_day: clickDay,
        });
        if (error && error.code !== "23505") {
          throw new Error("Could not record this referral visit.");
        }
      }
      return {
        valid: true as const,
        code: partner.referral_code as string,
        slug: (partner.referral_slug ?? null) as string | null,
      };
    }

    if (!envCfg.publishableKey) {
      return { valid: false as const };
    }

    const cleanKey = data.code.trim().replace(/^@+/, "").toLowerCase();
    const visitorHash = await referralVisitorHash(cleanKey, clickDay, visitorIdentity);
    const { supabase } = await import("@/integrations/supabase/client");
    const { data: rows, error } = await (supabase.rpc as any)("record_partner_referral_click", {
      _key: data.code,
      _landing_path: data.landingPath,
      _referrer: data.referrer,
      _visitor_hash: visitorHash ?? undefined,
    });
    if (error || !Array.isArray(rows) || !rows[0]?.valid) {
      return { valid: false as const };
    }
    return {
      valid: true as const,
      code: String(rows[0].code ?? data.code),
      slug: (rows[0].slug ?? null) as string | null,
    };
  });

/**
 * Persists referral attribution against a business (called right after the
 * workspace is created). First attribution wins.
 */
export const attachReferralToBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: z.string().uuid(), code: z.string().min(2).max(64) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { hasActiveBusinessMembership } = await import("@/lib/affiliate.server");
    // The caller must belong to the business they are attributing.
    const { data: membership } = await context.supabase
      .from("user_businesses")
      .select("id, status")
      .eq("business_id", data.businessId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!hasActiveBusinessMembership(membership)) throw new Error("Forbidden");

    const { readServerSupabaseEnv } = await import("@/lib/env");
    const envCfg = readServerSupabaseEnv();
    if (envCfg.url && envCfg.serviceRoleKey) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { attachReferral, partnerByReferralKey } = await import("@/lib/affiliate.server");
      const admin = supabaseAdmin as any;
      const partner = await partnerByReferralKey(admin, data.code);
      if (!partner || partner.status !== "active") return { attributed: false as const };
      // Partners can't refer their own workspaces.
      if (partner.user_id === context.userId) return { attributed: false as const };
      await attachReferral(admin, {
        businessId: data.businessId,
        userId: context.userId,
        partnerId: partner.id,
        referralCode: partner.referral_code,
        source: "referral_link",
      });
      return { attributed: true as const, partner: partner.display_name as string };
    }

    const { data: rows, error } = await (context.supabase.rpc as any)(
      "attach_partner_referral_to_business",
      {
        _business_id: data.businessId,
        _code: data.code,
      },
    );
    if (error || !Array.isArray(rows) || !rows[0]?.attributed) {
      return { attributed: false as const };
    }
    return {
      attributed: true as const,
      partner: String(rows[0].partner_name ?? ""),
    };
  });

/* --------------------------------------------------------------- promo API */

export const previewPromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        code: z.string().min(1).max(40),
        planSlug: z.string().min(1).max(60),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: membership } = await context.supabase
      .from("user_businesses")
      .select("role, status")
      .eq("business_id", data.businessId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!membership || (membership.status && membership.status !== "active")) {
      throw new Error("Forbidden");
    }

    const { classifySupabaseServiceRoleKey, readServerSupabaseEnv } = await import("@/lib/env");
    const envCfg = readServerSupabaseEnv();
    if (
      !envCfg.url ||
      !envCfg.serviceRoleKey ||
      classifySupabaseServiceRoleKey(envCfg.serviceRoleKey) === "publishable_mistake"
    ) {
      return {
        ok: false as const,
        message: "Promo validation requires a live database connection with a valid server key.",
        reason: "Promo validation requires a live database connection with a valid server key.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { validatePromoCode } = await import("@/lib/affiliate.server");
    const { computeUsdPromoDiscount, PROMO_ERROR_MESSAGE } = await import("@/lib/affiliate");
    const { getUsdToPhpRateInfo } = await import("@/lib/fx.server");
    const {
      ALL_ACCESS_SLUGS,
      DISCOUNT_SETTLEMENT_NOTE,
      PROVIDER_APPLIES_DISCOUNTS,
      resolvePlanPhpAmount,
      resolvePlanUsdAmount,
      termSpecForSlug,
    } = await import("@/lib/billing");
    if (!ALL_ACCESS_SLUGS.includes(data.planSlug as (typeof ALL_ACCESS_SLUGS)[number])) {
      throw new Error("Unsupported plan");
    }

    const admin = supabaseAdmin as any;
    const spec = termSpecForSlug(data.planSlug);
    if (!spec) throw new Error("Plan not found");
    const { data: planRow } = await admin
      .from("subscription_plans")
      .select("slug, price, currency, status")
      .eq("slug", data.planSlug)
      .maybeSingle();
    const plan = planRow?.status === "active" ? planRow : null;

    const fx = await getUsdToPhpRateInfo();
    const rawPrice = plan ? plan.price : spec.totalUsd;
    const rawCurrency = plan ? plan.currency : "USD";
    const phpAmount = resolvePlanPhpAmount(rawPrice, rawCurrency, fx.rate);
    const usdAmount = resolvePlanUsdAmount(rawPrice, rawCurrency, fx.rate);

    const check = await validatePromoCode(admin, {
      code: data.code,
      businessId: data.businessId,
      planSlug: data.planSlug,
      amount: phpAmount,
    });
    if (!check.ok)
      return {
        ok: false as const,
        message: PROMO_ERROR_MESSAGE[check.error],
        reason: PROMO_ERROR_MESSAGE[check.error],
      };

    const usdPromo = computeUsdPromoDiscount({
      usdAmount,
      discountType: check.promo.discount_type,
      discountValue: Number(check.promo.discount_value),
      fxRate: fx.rate,
    });

    return {
      ok: true as const,
      code: check.promo.code as string,
      description: (check.promo.description as string) ?? null,
      discountType: check.promo.discount_type as string,
      discountValue: Number(check.promo.discount_value),
      duration: check.promo.duration as string,
      currency: "PHP" as const,
      usdAmount,
      usdOriginalAmount: usdPromo.originalUsd,
      usdDiscountAmount: usdPromo.discountUsd,
      usdFinalAmount: usdPromo.finalUsd,
      usdMinimumApplied: usdPromo.minimumApplied,
      fxRate: fx.rate,
      originalAmount: check.originalAmount,
      discountAmount: check.discountAmount,
      finalAmount: check.finalAmount,
      minimumApplied: check.minimumApplied,
      providerApplied: PROVIDER_APPLIES_DISCOUNTS,
      settlement: DISCOUNT_SETTLEMENT_NOTE,
    };
  });

/* ------------------------------------------------------------ applications */

export const applyAsAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        fullName: z.string().min(2).max(120),
        email: z.string().email(),
        company: z.string().max(120).optional(),
        website: z.string().max(200).optional(),
        audience: z.string().max(1000).optional(),
        motivation: z.string().max(2000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("affiliate_applications").insert({
      user_id: context.userId,
      full_name: data.fullName,
      email: data.email,
      company: data.company ?? null,
      website: data.website ?? null,
      audience: data.audience ?? null,
      motivation: data.motivation ?? null,
    });
    if (error) {
      if ((error as any).code === "23505")
        throw new Error("You already have an application under review.");
      throw new Error(error.message);
    }
    return { ok: true };
  });

async function ensureNormalizedPartnerSlug(partner: any, context: any) {
  if (!partner) return null;
  const { deriveBaseReferralSlug } = await import("@/lib/affiliate-slug");
  const { extractPartnerReferralSlug, generateReferralSlug, savePartnerReferralSlug } =
    await import("@/lib/affiliate.server");
  const { readServerSupabaseEnv } = await import("@/lib/env");

  let slug = extractPartnerReferralSlug(partner);
  if (!slug) {
    const envCfg = readServerSupabaseEnv();
    if (envCfg.url && envCfg.serviceRoleKey) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const generated = await generateReferralSlug(
          supabaseAdmin as any,
          String(partner.display_name ?? ""),
          String(partner.referral_code ?? ""),
          String(partner.id),
        );
        const saved = await savePartnerReferralSlug(supabaseAdmin as any, partner, generated);
        slug = saved.referralSlug;
      } catch {
        /* fallback handled below */
      }
    }
    if (!slug) {
      const derived = deriveBaseReferralSlug(
        String(partner.display_name ?? ""),
        String(partner.referral_code ?? ""),
      );
      slug = derived;
      try {
        const nextDetails = {
          ...((partner.payout_details as Record<string, unknown> | null | undefined) ?? {}),
          referral_slug: derived,
        };
        await context.supabase
          .from("affiliate_partners")
          .update({ payout_details: nextDetails })
          .eq("user_id", context.userId);
      } catch {
        /* non-fatal; returned payload still carries derived referral_slug */
      }
    }
  }
  return { ...partner, referral_slug: slug };
}

/** Partner record + latest application for the signed-in user. */
export const getMyAffiliateStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [{ data: partner }, { data: application }] = await Promise.all([
      context.supabase
        .from("affiliate_partners")
        .select("*")
        .eq("user_id", context.userId)
        .maybeSingle(),
      context.supabase
        .from("affiliate_applications")
        .select("*")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    const normalizedPartner = await ensureNormalizedPartnerSlug(partner, context);
    return { partner: normalizedPartner as any, application: (application ?? null) as any };
  });

/* ---------------------------------------------------------- partner portal */

export const getPartnerDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const partner = await requireActivePartner(context);
    const partnerId = partner.id as string;

    const [{ data: referrals }, { data: commissions }, { data: payouts }, { count: clicks }] =
      await Promise.all([
        supabase
          .from("affiliate_referrals")
          .select("*")
          .eq("partner_id", partnerId)
          .order("created_at", { ascending: false }),
        supabase
          .from("affiliate_commissions")
          .select("*")
          .eq("partner_id", partnerId)
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("affiliate_payouts")
          .select("*")
          .eq("partner_id", partnerId)
          .order("created_at", { ascending: false }),
        supabase
          .from("affiliate_clicks")
          .select("id", { count: "exact", head: true })
          .eq("partner_id", partnerId),
      ]);

    const { getUsdToPhpRateInfo } = await import("@/lib/fx.server");
    const fx = await getUsdToPhpRateInfo();

    const rows = (commissions ?? []) as any[];
    const { summariseLedger } = await import("@/lib/affiliate.server");
    const {
      computeNextPayoutDate,
      extractPartnerBankDetails,
      hasCompletePartnerBankDetails,
      parseAffiliateDefaultsConfig,
    } = await import("@/lib/affiliate");
    const totals = summariseLedger(rows, fx.rate);

    const { readServerSupabaseEnv } = await import("@/lib/env");
    const envCfg = readServerSupabaseEnv();
    const hasServiceRole = Boolean(envCfg.url && envCfg.serviceRoleKey);

    let rawSchedule: Record<string, unknown> | null = null;
    if (hasServiceRole) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: settingsRow } = await (supabaseAdmin as any)
          .from("platform_settings")
          .select("value")
          .eq("key", "affiliate")
          .maybeSingle();
        rawSchedule = (settingsRow?.value ?? null) as Record<string, unknown> | null;
      } catch {
        /* fallback below */
      }
    }
    if (!rawSchedule) {
      const { data: rpcValue, error: rpcError } = await (supabase.rpc as any)(
        "get_affiliate_payout_schedule",
      );
      if (!rpcError && rpcValue && typeof rpcValue === "object") {
        rawSchedule = rpcValue as Record<string, unknown>;
      } else {
        const { data: settingsRow } = await supabase
          .from("platform_settings")
          .select("value")
          .eq("key", "affiliate")
          .maybeSingle();
        rawSchedule = (settingsRow?.value ?? null) as Record<string, unknown> | null;
      }
    }
    const defaultsConfig = parseAffiliateDefaultsConfig(rawSchedule);
    const nextPayoutDate = computeNextPayoutDate(defaultsConfig.payoutSchedule);

    // Business names for the customers table (service-role read limited to the
    // partner's own referred businesses only).
    const ids = (referrals ?? []).map((r: any) => r.business_id).filter(Boolean);
    let businesses: any[] = [];
    let subscriptions: any[] = [];
    if (ids.length) {
      if (hasServiceRole) {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as any;
        const [{ data: b }, { data: s }] = await Promise.all([
          admin.from("businesses").select("id, name, created_at").in("id", ids),
          admin
            .from("subscriptions")
            .select(
              "business_id, status, plan_id, current_period_end, trial_ends_at, subscription_plans(name, price, currency)",
            )
            .in("business_id", ids),
        ]);
        businesses = b ?? [];
        subscriptions = s ?? [];
      } else {
        const { data: rpcRows } = await (supabase.rpc as any)("get_my_referred_businesses");
        if (Array.isArray(rpcRows)) {
          businesses = rpcRows.map((row) => ({
            id: row.business_id,
            name: row.business_name,
            created_at: row.business_created_at,
          }));
          subscriptions = rpcRows
            .filter((row) => row.sub_status != null)
            .map((row) => ({
              business_id: row.business_id,
              status: row.sub_status,
              plan_id: row.plan_id,
              current_period_end: row.current_period_end,
              trial_ends_at: row.trial_ends_at,
              subscription_plans: row.plan_name
                ? {
                    name: row.plan_name,
                    price: row.plan_price,
                    currency: row.plan_currency,
                  }
                : null,
            }));
        }
      }
    }

    const { data: promoCodes } = await supabase
      .from("promo_codes")
      .select("*")
      .eq("affiliate_partner_id", partnerId)
      .order("created_at", { ascending: false });

    const normalizedPartner = await ensureNormalizedPartnerSlug(partner, context);
    const bankDetails = extractPartnerBankDetails(normalizedPartner);
    const bankComplete = hasCompletePartnerBankDetails(bankDetails);

    return {
      partner: normalizedPartner,
      referrals: (referrals ?? []) as any[],
      commissions: rows,
      payouts: (payouts ?? []) as any[],
      promoCodes: (promoCodes ?? []) as any[],
      businesses,
      subscriptions,
      clicks: clicks ?? 0,
      fxRate: fx.rate,
      payoutSchedule: defaultsConfig.payoutSchedule,
      nextPayoutDate,
      bankDetails,
      bankComplete,
      totals: {
        lifetime: totals.lifetime,
        pending: totals.pending,
        paid: totals.paid,
        reversed: totals.reversed,
        thisMonth: totals.breakdown.thisMonth.phpEquivalent,
        breakdown: totals.breakdown,
      },
    };
  });

export const updatePartnerReferralSlug = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ slug: z.string().min(1).max(64) }).parse(d))
  .handler(async ({ data, context }) => {
    const partner = await requireActivePartner(context);
    const { validateReferralSlug } = await import("@/lib/affiliate-slug");
    const check = validateReferralSlug(data.slug);
    if (!check.ok) throw new Error(check.error);

    const { readServerSupabaseEnv } = await import("@/lib/env");
    const envCfg = readServerSupabaseEnv();
    if (envCfg.url && envCfg.serviceRoleKey) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { savePartnerReferralSlug } = await import("@/lib/affiliate.server");
      const saved = await savePartnerReferralSlug(supabaseAdmin as any, partner, check.slug);
      return { ok: true as const, referralSlug: saved.referralSlug };
    }

    const { data: updatedSlug, error: rpcError } = await (context.supabase.rpc as any)(
      "update_my_partner_referral_slug",
      { _slug: check.slug },
    );
    if (!rpcError) {
      return {
        ok: true as const,
        referralSlug: typeof updatedSlug === "string" && updatedSlug ? updatedSlug : check.slug,
      };
    }
    if (!isMissingRpcError(rpcError)) {
      throw new Error(rpcError.message);
    }

    const nextDetails = {
      ...((partner.payout_details as Record<string, unknown> | null | undefined) ?? {}),
      referral_slug: check.slug,
    };
    const { error } = await context.supabase
      .from("affiliate_partners")
      .update({ payout_details: nextDetails })
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true as const, referralSlug: check.slug };
  });

export const updatePartnerProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        displayName: z.string().min(2).max(120),
        email: z.string().email(),
        company: z.string().max(120).optional(),
        website: z.string().max(200).optional(),
        payoutMethod: z.string().max(60).optional(),
        bankName: z.string().max(120).optional(),
        accountName: z.string().max(120).optional(),
        accountNumber: z.string().max(120).optional(),
        payoutDetails: z.record(z.string(), z.string()).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    // Approved partners only; privileged columns are additionally frozen by a
    // database trigger so a profile save can never change programme terms.
    const currentPartner = await requireActivePartner(context);
    const existingDetails = (currentPartner.payout_details ?? {}) as Record<string, unknown>;
    const legacyDetails = data.payoutDetails ?? {};

    const resolvedMethod = (data.payoutMethod ?? currentPartner.payout_method ?? "").trim();
    const resolvedBankName = (
      data.bankName ??
      legacyDetails["bank_name"] ??
      legacyDetails["bankName"] ??
      (resolvedMethod && resolvedMethod.toLowerCase() !== "bank transfer" ? resolvedMethod : "")
    ).trim();
    const resolvedAccountName = (
      data.accountName ??
      legacyDetails["account_name"] ??
      legacyDetails["accountName"] ??
      ""
    ).trim();
    const resolvedAccountNumber = (
      data.accountNumber ??
      legacyDetails["account_number"] ??
      legacyDetails["accountNumber"] ??
      ""
    ).trim();

    if (
      resolvedMethod.toLowerCase() === "bank transfer" &&
      (resolvedAccountNumber || resolvedAccountName) &&
      !resolvedBankName
    ) {
      throw new Error("Please select or enter your bank name for Bank transfer payouts.");
    }
    if (
      (resolvedAccountNumber || resolvedBankName) &&
      (!resolvedAccountName || !resolvedAccountNumber)
    ) {
      throw new Error("Please enter both the payout account holder name and account number.");
    }

    const { sanitizePartnerPayoutDetailsForSave } = await import("@/lib/affiliate");
    const mergedDetails = sanitizePartnerPayoutDetailsForSave(existingDetails, {
      method: resolvedMethod,
      bankName: resolvedBankName,
      accountName: resolvedAccountName,
      accountNumber: resolvedAccountNumber,
    });

    const { error } = await context.supabase
      .from("affiliate_partners")
      .update({
        display_name: data.displayName.trim(),
        email: data.email.trim(),
        company: data.company ?? null,
        website: data.website ?? null,
        payout_method: resolvedMethod || null,
        payout_details: mergedDetails as NonNullable<Json>,
      })
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
