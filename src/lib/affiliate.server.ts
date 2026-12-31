/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Server-only affiliate + promo engine.
 *
 * This module is the single place where commissions are created or reversed.
 * It is called from authenticated server functions and from the existing
 * PayMongo webhook route — no second billing truth is introduced.
 */
import {
  computeCommission,
  computeDiscount,
  DEFAULT_COMMISSION_RATE,
  isCycleEligible,
  isPromoEligibleForPlan,
  MIN_SUBSCRIPTION_PAYABLE_PHP,
  normalizeCommissionCurrency,
  parseAffiliateDefaultsConfig,
  round2,
  summariseCommissionsByCurrency,
  type CommissionDuration,
  type DiscountType,
  type PromoValidationError,
} from "@/lib/affiliate";

import {
  buildCandidateReferralSlugs,
  deriveBaseReferralSlug,
  RESERVED_REFERRAL_SLUGS,
  validateReferralSlug,
} from "@/lib/affiliate-slug";

type Admin = any;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function hasActiveBusinessMembership(
  membership: { status?: string | null } | null | undefined,
): boolean {
  return membership?.status === "active";
}

export function isMissingReferralSlugColumnError(error: any): boolean {
  const code = String(error?.code ?? "");
  const message = String(error?.message ?? "").toLowerCase();
  return (
    (code === "42703" ||
      code === "PGRST204" ||
      message.includes("does not exist") ||
      message.includes("schema cache")) &&
    message.includes("referral_slug")
  );
}

export function extractPartnerReferralSlug(partner: any): string | null {
  const direct = typeof partner?.referral_slug === "string" ? partner.referral_slug.trim() : "";
  if (direct) return direct.toLowerCase();
  const details = partner?.payout_details as Record<string, unknown> | null | undefined;
  const fallback = typeof details?.referral_slug === "string" ? details.referral_slug.trim() : "";
  return fallback ? fallback.toLowerCase() : null;
}

/** Daily privacy-preserving visitor key used to avoid repeat referral-click inflation. */
export async function referralVisitorHash(
  partnerId: string,
  day: string,
  clientIp: string | null | undefined,
): Promise<string | null> {
  const ip = clientIp?.trim();
  if (!ip || ip.length > 100) return null;
  const bytes = new TextEncoder().encode(`${partnerId}\n${day}\n${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomCode(len = 8) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

/** Collision-safe referral code (retries against the unique index). */
export async function generateReferralCode(admin: Admin, seed?: string): Promise<string> {
  const prefix = (seed ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 6);
  for (let i = 0; i < 12; i++) {
    const candidate = (prefix ? `${prefix}${randomCode(4)}` : randomCode(8)).slice(0, 16);
    const { data } = await admin
      .from("affiliate_partners")
      .select("id")
      .eq("referral_code", candidate)
      .maybeSingle();
    if (!data) return candidate;
  }
  return randomCode(12);
}

/** Collision-safe, reserved-path-safe username slug derived from a partner's name. */
export async function generateReferralSlug(
  admin: Admin,
  displayName: string,
  fallbackSeed?: string,
  excludePartnerId?: string,
): Promise<string> {
  const candidates = buildCandidateReferralSlugs(displayName, fallbackSeed, 30);
  for (const candidate of candidates) {
    const { data, error } = await admin
      .from("affiliate_partners")
      .select("id")
      .ilike("referral_slug", candidate)
      .maybeSingle();
    if (error && isMissingReferralSlugColumnError(error)) {
      return candidate;
    }
    if (!data || (excludePartnerId && data.id === excludePartnerId)) {
      return candidate;
    }
  }
  const suffix = randomCode(4).toLowerCase();
  const base = candidates[0] ?? "partner";
  return `${base.slice(0, 30 - suffix.length - 1).replace(/-+$/g, "")}-${suffix}`;
}

export async function affiliateDefaults(admin: Admin) {
  const { data } = await admin
    .from("platform_settings")
    .select("value")
    .eq("key", "affiliate")
    .maybeSingle();
  const raw = (data?.value ?? {}) as Record<string, any>;
  const parsed = parseAffiliateDefaultsConfig(raw);
  return {
    rate: parsed.defaultCommissionRate,
    duration: parsed.defaultCommissionDuration,
    cookieDays: Number(raw["cookie_days"] ?? 30),
    schedule: parsed.payoutSchedule,
    raw,
  };
}

/**
 * Resolves a partner by either editable `referral_slug` or immutable `referral_code`.
 * Supports pre-migration fallback via `payout_details.referral_slug` when the
 * `referral_slug` column has not yet been migrated.
 */
export async function partnerByReferralKey(
  admin: Admin,
  key: string,
  opts?: { allowReservedRootLookup?: boolean },
) {
  const trimmed = key.trim().replace(/^@+/, "");
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  // 1. Direct lookup on referral_slug column
  const slugRes = await admin
    .from("affiliate_partners")
    .select("id, referral_code, referral_slug, display_name, user_id, status, payout_details")
    .ilike("referral_slug", lower)
    .maybeSingle();

  const missingSlugCol = Boolean(slugRes.error && isMissingReferralSlugColumnError(slugRes.error));

  if (!slugRes.error && slugRes.data) {
    return {
      ...slugRes.data,
      referral_slug: extractPartnerReferralSlug(slugRes.data),
    };
  }

  // 2. Metadata fallback (`payout_details.referral_slug`) works both pre-migration and
  // when saved via authenticated partner session without service-role key.
  const metaCols = missingSlugCol
    ? "id, referral_code, display_name, user_id, status, payout_details"
    : "id, referral_code, referral_slug, display_name, user_id, status, payout_details";
  const legacySlugRes = await admin
    .from("affiliate_partners")
    .select(metaCols)
    .eq("payout_details->>referral_slug", lower)
    .maybeSingle();
  if (!legacySlugRes.error && legacySlugRes.data) {
    return {
      ...legacySlugRes.data,
      referral_slug: extractPartnerReferralSlug(legacySlugRes.data),
    };
  }

  if (opts?.allowReservedRootLookup === false && RESERVED_REFERRAL_SLUGS.has(lower)) {
    return null;
  }

  // 3. Fallback lookup by immutable referral_code (preserves legacy /r/<code> links)
  const codeRes = await admin
    .from("affiliate_partners")
    .select(metaCols)
    .ilike("referral_code", trimmed)
    .maybeSingle();

  if (codeRes.data) {
    return {
      ...codeRes.data,
      referral_slug: extractPartnerReferralSlug(codeRes.data),
    };
  }

  // 4. Fallback for active partners whose row hasn't been backfilled yet:
  // match deterministic derived name slug (`deriveBaseReferralSlug`).
  const activeQuery = admin.from("affiliate_partners").select(metaCols).eq("status", "active");
  const activeRes =
    typeof activeQuery.limit === "function" ? await activeQuery.limit(500) : await activeQuery;
  const activeRows = Array.isArray(activeRes?.data)
    ? activeRes.data
    : activeRes?.data
      ? [activeRes.data]
      : [];
  for (const row of activeRows) {
    if (extractPartnerReferralSlug(row)) continue;
    const derived = deriveBaseReferralSlug(
      String(row.display_name ?? ""),
      String(row.referral_code ?? ""),
    );
    if (derived === lower) {
      return {
        ...row,
        referral_slug: derived,
      };
    }
  }

  return null;
}

export async function partnerByCode(admin: Admin, code: string) {
  return partnerByReferralKey(admin, code);
}

/**
 * Validates, checks uniqueness, and saves an active partner's `referral_slug`.
 * Runs via service-role `admin` client because database triggers freeze direct
 * partner mutations to `referral_slug`.
 */
export async function savePartnerReferralSlug(
  admin: Admin,
  partner: { id: string; payout_details?: Record<string, unknown> | null },
  rawSlug: string,
): Promise<{ referralSlug: string }> {
  const check = validateReferralSlug(rawSlug);
  if (!check.ok) throw new Error(check.error);
  const slug = check.slug;

  const existing = await admin
    .from("affiliate_partners")
    .select("id")
    .ilike("referral_slug", slug)
    .maybeSingle();

  if (existing.error && isMissingReferralSlugColumnError(existing.error)) {
    const legacyTaken = await admin
      .from("affiliate_partners")
      .select("id")
      .eq("payout_details->>referral_slug", slug)
      .maybeSingle();
    if (legacyTaken.data && legacyTaken.data.id !== partner.id) {
      throw new Error("That username is already taken. Try another one.");
    }
    const nextDetails = {
      ...(partner.payout_details ?? {}),
      referral_slug: slug,
    };
    const { error: legacyErr } = await admin
      .from("affiliate_partners")
      .update({ payout_details: nextDetails })
      .eq("id", partner.id);
    if (legacyErr) throw new Error(legacyErr.message);
    return { referralSlug: slug };
  }

  if (existing.error) throw new Error(existing.error.message);
  if (existing.data && existing.data.id !== partner.id) {
    throw new Error("That username is already taken. Try another one.");
  }

  const { error } = await admin
    .from("affiliate_partners")
    .update({ referral_slug: slug })
    .eq("id", partner.id);
  if (error) {
    if ((error as any).code === "23505") {
      throw new Error("That username is already taken. Try another one.");
    }
    throw new Error(error.message);
  }
  return { referralSlug: slug };
}

/* ------------------------------------------------------------------ promo */

export type PromoCheck =
  | {
      ok: true;
      promo: any;
      originalAmount: number;
      discountAmount: number;
      finalAmount: number;
      minimumApplied: boolean;
    }
  | { ok: false; error: PromoValidationError };

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/**
 * Server-side promo validation. The client never computes a discount; it only
 * displays what this function returns.
 */
export async function validatePromoCode(
  admin: Admin,
  opts: { code: string; businessId: string; planSlug: string; amount: number },
): Promise<PromoCheck> {
  const code = opts.code.trim().toUpperCase();
  if (!code) return { ok: false, error: "not_found" };

  const { data: promo, error: promoErr } = await admin
    .from("promo_codes")
    .select("*")
    .ilike("code", escapeIlikePattern(code))
    .maybeSingle();
  if (promoErr) {
    throw new Error(`Could not validate promo code: ${promoErr.message}`);
  }
  if (
    !promo ||
    String(promo.code ?? "")
      .trim()
      .toUpperCase() !== code
  ) {
    return { ok: false, error: "not_found" };
  }
  if (!promo.active) return { ok: false, error: "inactive" };

  const now = Date.now();
  if (promo.starts_at && new Date(promo.starts_at).getTime() > now)
    return { ok: false, error: "not_started" };
  if (promo.ends_at && new Date(promo.ends_at).getTime() < now)
    return { ok: false, error: "expired" };

  const plans: string[] = promo.applicable_plans ?? [];
  if (!isPromoEligibleForPlan(plans, opts.planSlug))
    return { ok: false, error: "plan_not_eligible" };

  if (promo.min_amount != null && Number(opts.amount) < Number(promo.min_amount))
    return { ok: false, error: "below_minimum" };

  if (
    promo.max_redemptions != null &&
    Number(promo.redemption_count ?? 0) >= Number(promo.max_redemptions)
  )
    return { ok: false, error: "limit_reached" };

  if (promo.max_per_business != null) {
    const { count, error: countErr } = await admin
      .from("promo_code_redemptions")
      .select("id", { count: "exact", head: true })
      .eq("promo_code_id", promo.id)
      .eq("business_id", opts.businessId);
    if (countErr) {
      throw new Error(`Could not verify promo usage limit: ${countErr.message}`);
    }
    if ((count ?? 0) >= Number(promo.max_per_business))
      return { ok: false, error: "business_limit_reached" };
  }

  const { discount, final, minimumApplied } = computeDiscount(
    Number(opts.amount),
    promo.discount_type as DiscountType,
    Number(promo.discount_value),
    { minFinalAmount: MIN_SUBSCRIPTION_PAYABLE_PHP },
  );
  return {
    ok: true,
    promo,
    originalAmount: round2(Number(opts.amount)),
    discountAmount: discount,
    finalAmount: final,
    minimumApplied,
  };
}

/**
 * Persist the redemption plus a frozen snapshot of the applied discount, so
 * later edits to the promo code can never rewrite historical billing.
 * Idempotent when `checkoutId` is provided so webhook replays never double-count.
 */
export async function redeemPromoCode(
  admin: Admin,
  args: {
    check: Extract<PromoCheck, { ok: true }>;
    businessId: string;
    subscriptionId: string | null;
    planId: string | null;
    userId: string | null;
    checkoutId?: string | null;
    /**
     * True only when the payment provider actually charged the discounted
     * amount. One-time PayMongo hosted checkouts & QR Ph intents apply the
     * discount directly; fixed provider subscriptions record manual credit.
     */
    providerApplied?: boolean;
  },
) {
  const { promo, originalAmount, discountAmount, finalAmount } = args.check;

  if (args.checkoutId) {
    try {
      const { data: existingRedemption } = await admin
        .from("promo_code_redemptions")
        .select("id")
        .eq("checkout_id", args.checkoutId)
        .maybeSingle();
      if (existingRedemption) return { redeemed: false as const, duplicate: true as const };
    } catch {
      /* Older schemas without checkout_id column fall back cleanly below. */
    }
  }

  const baseRedemption = {
    promo_code_id: promo.id,
    code: promo.code,
    business_id: args.businessId,
    subscription_id: args.subscriptionId,
    plan_id: args.planId,
    redeemed_by: args.userId,
    original_amount: originalAmount,
    discount_amount: discountAmount,
    final_amount: finalAmount,
  };

  let redemptionErr: any = null;
  if (args.checkoutId) {
    const res = await admin
      .from("promo_code_redemptions")
      .insert({ ...baseRedemption, checkout_id: args.checkoutId });
    redemptionErr = res?.error ?? null;
    // Fallback if database has not yet applied migration adding checkout_id.
    const errMsg = String(redemptionErr?.message ?? "");
    if (redemptionErr && (redemptionErr.code === "42703" || errMsg.includes("checkout_id"))) {
      const retry = await admin.from("promo_code_redemptions").insert(baseRedemption);
      redemptionErr = retry?.error ?? null;
    }
  } else {
    const res = await admin.from("promo_code_redemptions").insert(baseRedemption);
    redemptionErr = res?.error ?? null;
  }

  if (redemptionErr?.code === "23505") {
    return { redeemed: false as const, duplicate: true as const };
  }
  if (redemptionErr) {
    throw new Error(redemptionErr.message);
  }

  const { data: latestPromo } = await admin
    .from("promo_codes")
    .select("redemption_count")
    .eq("id", promo.id)
    .maybeSingle();
  const nextCount = Number(latestPromo?.redemption_count ?? promo.redemption_count ?? 0) + 1;

  const { error: countUpdateErr } = await admin
    .from("promo_codes")
    .update({ redemption_count: nextCount })
    .eq("id", promo.id);
  if (countUpdateErr) {
    console.warn("[Promo] Could not update redemption_count:", countUpdateErr.message);
  }

  // Retire any previous discount for this business before recording the new one.
  await admin
    .from("subscription_discounts")
    .update({ active: false })
    .eq("business_id", args.businessId)
    .eq("active", true);

  const { error: discountInsertErr } = await admin.from("subscription_discounts").insert({
    business_id: args.businessId,
    subscription_id: args.subscriptionId,
    promo_code_id: promo.id,
    code: promo.code,
    discount_type: promo.discount_type,
    discount_value: promo.discount_value,
    discount_amount: discountAmount,
    original_amount: originalAmount,
    final_amount: finalAmount,
    duration: promo.duration,
    active: true,
    provider_applied: args.providerApplied === true,
    fulfilment_status: args.providerApplied === true ? "provider_applied" : "manual_credit_pending",
  });
  if (discountInsertErr) {
    console.warn("[Promo] Could not insert subscription_discounts row:", discountInsertErr.message);
  }

  // A promo code owned by a partner also attributes the business to them when
  // no referral-link attribution exists yet (deterministic: link wins).
  if (promo.affiliate_partner_id) {
    await attachReferral(admin, {
      businessId: args.businessId,
      userId: args.userId,
      partnerId: promo.affiliate_partner_id,
      referralCode: promo.code,
      promoCodeId: promo.id,
      source: "promo_code",
    });
  }
  return { redeemed: true as const, duplicate: false as const };
}

/**
 * Redeem a promo frozen in `billing_checkouts.promo_snapshot` during verified
 * payment settlement. Using the frozen snapshot prevents post-checkout window
 * expiration or cap races from dropping redemptions after payment was collected.
 */
export async function redeemCheckoutPromoSnapshot(
  admin: Admin,
  args: {
    checkoutId: string;
    promoCode: string | null | undefined;
    promoSnapshot?: Record<string, any> | null;
    businessId: string;
    subscriptionId: string | null;
    planId: string | null;
    planSlug: string;
    fallbackAmount: number;
    userId: string | null;
    providerApplied: boolean;
  },
) {
  const snapshot = args.promoSnapshot ?? null;
  const code = (args.promoCode || (snapshot?.["code"] as string | undefined) || "")
    .trim()
    .toUpperCase();
  if (!code) return { redeemed: false as const, duplicate: false as const };

  const promoId = typeof snapshot?.["promoId"] === "string" ? snapshot["promoId"] : null;
  let promo: any = null;
  if (promoId) {
    const { data } = await admin.from("promo_codes").select("*").eq("id", promoId).maybeSingle();
    promo = data ?? null;
  }
  if (!promo) {
    const { data } = await admin
      .from("promo_codes")
      .select("*")
      .ilike("code", escapeIlikePattern(code))
      .maybeSingle();
    if (
      data &&
      String(data.code ?? "")
        .trim()
        .toUpperCase() === code
    ) {
      promo = data;
    }
  }

  if (promo) {
    const snapOrig = Number(snapshot?.["originalAmount"]);
    const snapDisc = Number(snapshot?.["discountAmount"]);
    const snapFinal = Number(snapshot?.["finalAmount"]);
    if (
      Number.isFinite(snapOrig) &&
      snapOrig >= 0 &&
      Number.isFinite(snapDisc) &&
      snapDisc >= 0 &&
      Number.isFinite(snapFinal) &&
      snapFinal >= 0
    ) {
      return redeemPromoCode(admin, {
        check: {
          ok: true,
          promo,
          originalAmount: round2(snapOrig),
          discountAmount: round2(snapDisc),
          finalAmount: round2(snapFinal),
          minimumApplied: Boolean(snapshot?.["minimumApplied"]),
        },
        checkoutId: args.checkoutId,
        businessId: args.businessId,
        subscriptionId: args.subscriptionId,
        planId: args.planId,
        userId: args.userId,
        providerApplied: args.providerApplied,
      });
    }
  }

  const check = await validatePromoCode(admin, {
    code,
    businessId: args.businessId,
    planSlug: args.planSlug,
    amount: Number.isFinite(Number(snapshot?.["originalAmount"]))
      ? Number(snapshot?.["originalAmount"])
      : Number(args.fallbackAmount),
  });
  if (!check.ok) return { redeemed: false as const, duplicate: false as const };

  return redeemPromoCode(admin, {
    check,
    checkoutId: args.checkoutId,
    businessId: args.businessId,
    subscriptionId: args.subscriptionId,
    planId: args.planId,
    userId: args.userId,
    providerApplied: args.providerApplied,
  });
}

/* -------------------------------------------------------------- referrals */

/**
 * Attribution is persisted against the business row, not a cookie.
 * The first attribution wins — a business is never re-assigned to a new
 * partner, which keeps the commission ledger deterministic.
 */
export async function attachReferral(
  admin: Admin,
  args: {
    businessId: string;
    userId: string | null;
    partnerId: string;
    referralCode: string;
    promoCodeId?: string | null;
    source: "referral_link" | "promo_code" | "manual";
  },
) {
  const { data: existing } = await admin
    .from("affiliate_referrals")
    .select("id")
    .eq("business_id", args.businessId)
    .maybeSingle();
  if (existing) return existing.id as string;

  const { data, error } = await admin
    .from("affiliate_referrals")
    .insert({
      partner_id: args.partnerId,
      business_id: args.businessId,
      user_id: args.userId,
      referral_code: args.referralCode,
      promo_code_id: args.promoCodeId ?? null,
      attribution_source: args.source,
      status: "signed_up",
    })
    .select("id")
    .maybeSingle();
  if (error && (error as any).code !== "23505") throw new Error(error.message);
  return (data?.id as string) ?? null;
}

export async function setReferralStatus(admin: Admin, businessId: string, status: string) {
  await admin
    .from("affiliate_referrals")
    .update({
      status,
      ...(status === "cancelled" ? { cancelled_at: new Date().toISOString() } : {}),
    })
    .eq("business_id", businessId);
}

/* ------------------------------------------------------------ commissions */

/**
 * Create the commission ledger entry for a collected payment.
 *
 * - Idempotent: `external_reference` is unique per entry type, so a webhook
 *   replay can never double-pay a partner.
 * - Commission is calculated on NET collected revenue (after discount).
 * - Renewals increment `period_index`; the partner's configured duration
 *   decides when recurring commission stops.
 */
export async function recordCommissionForPayment(
  admin: Admin,
  args: {
    businessId: string;
    subscriptionId: string | null;
    collectedAmount: number;
    currency?: string;
    discountAmount?: number;
    fxRate?: number;
    externalReference: string;
    paymentId?: string | null;
    invoiceId?: string | null;
    sourceType?: "payment" | "invoice";
    /**
     * Deterministic billing-cycle identity. Both `subscription.invoice.paid`
     * and `payment.paid` for the same cycle resolve to the same key, and a
     * partial unique index makes the second insert a no-op. No time heuristics.
     */
    cycleKey?: string | null;
  },
) {
  const collected = round2(Number(args.collectedAmount) || 0);
  if (collected <= 0) return null;
  const currency = normalizeCommissionCurrency(args.currency);

  const { data: referral } = await admin
    .from("affiliate_referrals")
    .select("*")
    .eq("business_id", args.businessId)
    .maybeSingle();
  if (!referral) return null;

  const { data: partner } = await admin
    .from("affiliate_partners")
    .select("*")
    .eq("id", referral.partner_id)
    .maybeSingle();
  if (!partner || partner.status !== "active") return null;

  const { count } = await admin
    .from("affiliate_commissions")
    .select("id", { count: "exact", head: true })
    .eq("referral_id", referral.id)
    .eq("entry_type", "earning");
  const periodIndex = (count ?? 0) + 1;

  if (!isCycleEligible(partner.commission_duration as CommissionDuration, periodIndex)) {
    return null;
  }

  // Deterministic guard: one earning per subscription billing cycle.
  if (args.cycleKey && args.subscriptionId) {
    const { count: existing } = await admin
      .from("affiliate_commissions")
      .select("id", { count: "exact", head: true })
      .eq("subscription_id", args.subscriptionId)
      .eq("entry_type", "earning")
      .eq("cycle_key", args.cycleKey);
    if ((existing ?? 0) > 0) return null;
  }

  // Only a discount the payment provider actually charged reduces the gross;
  // match discount currency safely against collected payment currency so PHP
  // discounts never distort USD checkouts (or vice versa).
  let discountAmount = 0;
  if (args.discountAmount != null && Number.isFinite(Number(args.discountAmount))) {
    discountAmount = round2(Math.max(0, Number(args.discountAmount)));
  } else {
    const { data: discount } = await admin
      .from("subscription_discounts")
      .select(
        "discount_amount, original_amount, final_amount, discount_type, discount_value, provider_applied",
      )
      .eq("business_id", args.businessId)
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (discount?.provider_applied) {
      const recordedDiscount = round2(Math.max(0, Number(discount.discount_amount ?? 0)));
      const recordedFinal = Number(discount.final_amount);
      const hasRecordedFinal = Number.isFinite(recordedFinal) && recordedFinal >= 0;
      const matchesCurrencyScale =
        !hasRecordedFinal || Math.abs(recordedFinal - collected) <= Math.max(1, collected * 0.1);

      if (matchesCurrencyScale) {
        discountAmount = recordedDiscount;
      } else if (
        discount.discount_type === "percentage" &&
        Number(discount.discount_value) > 0 &&
        Number(discount.discount_value) < 100
      ) {
        const pct = Number(discount.discount_value);
        const derivedOriginal = round2(collected / (1 - pct / 100));
        discountAmount = round2(Math.max(0, derivedOriginal - collected));
      } else if (
        currency === "USD" &&
        args.fxRate &&
        Number.isFinite(args.fxRate) &&
        args.fxRate > 0
      ) {
        discountAmount = round2(recordedDiscount / args.fxRate);
      }
    }
  }

  const rawRate = Number(partner.commission_rate ?? DEFAULT_COMMISSION_RATE);
  const rate = Number.isFinite(rawRate)
    ? Math.min(100, Math.max(0, round2(rawRate)))
    : DEFAULT_COMMISSION_RATE;
  const commission = computeCommission(collected, rate);

  const { error } = await admin.from("affiliate_commissions").insert({
    partner_id: partner.id,
    referral_id: referral.id,
    business_id: args.businessId,
    subscription_id: args.subscriptionId,
    payment_id: args.paymentId ?? null,
    invoice_id: args.invoiceId ?? null,
    source_type: args.sourceType ?? "payment",
    external_reference: args.externalReference,
    cycle_key: args.cycleKey ?? null,
    entry_type: "earning",
    gross_amount: round2(collected + discountAmount),
    discount_amount: discountAmount,
    net_amount: collected,
    commission_rate: rate,
    commission_amount: commission,
    currency,
    period_index: periodIndex,
    status: "pending",
  });
  // 23505 = replayed webhook delivery or same cycle from a second event source.
  if (error && (error as any).code === "23505") return null;
  if (error) throw new Error(error.message);

  await admin
    .from("affiliate_referrals")
    .update({
      status: "active",
      first_paid_at: referral.first_paid_at ?? new Date().toISOString(),
    })
    .eq("id", referral.id);

  return commission;
}

/**
 * Refund / chargeback / reversal: the original entry is marked reversed and a
 * negative ledger entry is appended. Nothing is deleted.
 */
export async function reverseCommissionFor(
  admin: Admin,
  externalReference: string,
  note = "Payment reversed",
) {
  const { data: original } = await admin
    .from("affiliate_commissions")
    .select("*")
    .eq("external_reference", externalReference)
    .eq("entry_type", "earning")
    .maybeSingle();
  if (!original || original.status === "reversed") return null;

  const { error } = await admin.from("affiliate_commissions").insert({
    partner_id: original.partner_id,
    referral_id: original.referral_id,
    business_id: original.business_id,
    subscription_id: original.subscription_id,
    payment_id: original.payment_id,
    invoice_id: original.invoice_id,
    source_type: original.source_type,
    external_reference: externalReference,
    entry_type: "reversal",
    gross_amount: -Number(original.gross_amount),
    discount_amount: -Number(original.discount_amount),
    net_amount: -Number(original.net_amount),
    commission_rate: original.commission_rate,
    commission_amount: -Number(original.commission_amount),
    currency: original.currency,
    period_index: original.period_index,
    status: "reversed",
    reverses_id: original.id,
    note,
  });
  if (error && (error as any).code !== "23505") throw new Error(error.message);

  await admin
    .from("affiliate_commissions")
    .update({ status: "reversed", note })
    .eq("id", original.id);
  return true;
}

/** Aggregated partner balances derived from the ledger (currency-aware, never a stored total). */
export function summariseLedger(rows: any[], usdToPhpRate = 58) {
  const breakdown = summariseCommissionsByCurrency(rows, usdToPhpRate);
  return {
    lifetime: breakdown.lifetime.phpEquivalent,
    pending: breakdown.unpaid.phpEquivalent,
    paid: breakdown.paid.phpEquivalent,
    reversed: breakdown.reversed.phpEquivalent,
    breakdown,
  };
}
