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

    const { readServerEnv } = await import("@/lib/env");
    if (!readServerEnv("SUPABASE_URL") || !readServerEnv("SUPABASE_SERVICE_ROLE_KEY")) {
      return { found: false as const };
    }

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
  });

/** Records a referral-link click. Public by design (no account required). */
export const recordReferralClick = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        code: z.string().min(2).max(64),
        landingPath: z.string().max(300).optional(),
        referrer: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { partnerByReferralKey, referralVisitorHash } = await import("@/lib/affiliate.server");
    const admin = supabaseAdmin as any;
    const partner = await partnerByReferralKey(admin, data.code);
    if (!partner || partner.status !== "active") return { valid: false as const };
    const clientIp = getRequestHeader("cf-connecting-ip");
    const clickDay = new Date().toISOString().slice(0, 10);
    const visitorHash = await referralVisitorHash(partner.id, clickDay, clientIp);
    if (visitorHash) {
      const { error } = await admin.from("affiliate_clicks").insert({
        partner_id: partner.id,
        referral_code: partner.referral_code,
        landing_path: data.landingPath ?? null,
        referrer: data.referrer ?? null,
        visitor_hash: visitorHash,
        click_day: clickDay,
      });
      if (error && error.code !== "23505") throw new Error("Could not record this referral visit.");
    }
    return {
      valid: true as const,
      code: partner.referral_code as string,
      slug: (partner.referral_slug ?? null) as string | null,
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

    const { readServerEnv } = await import("@/lib/env");
    if (!readServerEnv("SUPABASE_URL") || !readServerEnv("SUPABASE_SERVICE_ROLE_KEY")) {
      return {
        ok: false as const,
        message: "Promo validation requires a live database connection.",
        reason: "Promo validation requires a live database connection.",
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
  const { readServerEnv } = await import("@/lib/env");

  let slug = extractPartnerReferralSlug(partner);
  if (!slug) {
    if (readServerEnv("SUPABASE_URL") && readServerEnv("SUPABASE_SERVICE_ROLE_KEY")) {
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

    const rows = (commissions ?? []) as any[];
    const { summariseLedger } = await import("@/lib/affiliate.server");
    const totals = summariseLedger(rows);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const thisMonth = rows
      .filter((r) => new Date(r.created_at) >= monthStart)
      .reduce((s, r) => s + Number(r.commission_amount ?? 0), 0);

    // Business names for the customers table (service-role read limited to the
    // partner's own referred businesses only).
    const ids = (referrals ?? []).map((r: any) => r.business_id).filter(Boolean);
    let businesses: any[] = [];
    let subscriptions: any[] = [];
    if (ids.length) {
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
    }

    const { data: promoCodes } = await supabase
      .from("promo_codes")
      .select("*")
      .eq("affiliate_partner_id", partnerId)
      .order("created_at", { ascending: false });

    const normalizedPartner = await ensureNormalizedPartnerSlug(partner, context);

    return {
      partner: normalizedPartner,
      referrals: (referrals ?? []) as any[],
      commissions: rows,
      payouts: (payouts ?? []) as any[],
      promoCodes: (promoCodes ?? []) as any[],
      businesses,
      subscriptions,
      clicks: clicks ?? 0,
      totals: { ...totals, thisMonth: Math.round(thisMonth * 100) / 100 },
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

    const { readServerEnv } = await import("@/lib/env");
    if (readServerEnv("SUPABASE_URL") && readServerEnv("SUPABASE_SERVICE_ROLE_KEY")) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { savePartnerReferralSlug } = await import("@/lib/affiliate.server");
      const saved = await savePartnerReferralSlug(supabaseAdmin as any, partner, check.slug);
      return { ok: true as const, referralSlug: saved.referralSlug };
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
        payoutDetails: z.record(z.string(), z.string()).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    // Approved partners only; privileged columns are additionally frozen by a
    // database trigger so a profile save can never change programme terms.
    const currentPartner = await requireActivePartner(context);
    const existingDetails = (currentPartner.payout_details ?? {}) as Record<string, string>;
    const mergedDetails = {
      ...existingDetails,
      ...(data.payoutDetails ?? {}),
    };
    const { error } = await context.supabase
      .from("affiliate_partners")
      .update({
        display_name: data.displayName,
        email: data.email,
        company: data.company ?? null,
        website: data.website ?? null,
        payout_method: data.payoutMethod ?? null,
        payout_details: mergedDetails,
      })
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
