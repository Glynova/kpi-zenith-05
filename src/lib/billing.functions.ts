/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { APP_URL } from "@/lib/invite-links";
import { getConfiguredAppOrigin } from "@/lib/checkout-origin";
import {
  ALL_ACCESS_SLUGS,
  DISCOUNT_SETTLEMENT_NOTE,
  PROVIDER_APPLIES_DISCOUNTS,
} from "@/lib/billing";

const businessInput = z.object({ businessId: z.string().uuid() });

/** Public real-time USD -> PHP exchange rate (with 15-min cache and fallback). */
export const getPublicUsdToPhpRate = createServerFn({ method: "GET" }).handler(async () => {
  const { getUsdToPhpRateInfo } = await import("@/lib/fx.server");
  return getUsdToPhpRateInfo();
});

/**
 * Self-heals missing All-Access subscription plans in hosted DBs where the
 * migration hasn't been pushed yet, returning seeded plans and entitlements.
 */
export const ensurePublicAllAccessPlans = createServerFn({ method: "POST" }).handler(async () => {
  const { readServerSupabaseEnv } = await import("@/lib/env");
  const { url, serviceRoleKey } = readServerSupabaseEnv();
  if (!url || !serviceRoleKey) {
    return { seeded: false, plans: [] as any[], entitlements: [] as any[] };
  }
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { ensureAllAccessPlansSeeded } = await import("@/lib/billing.server");
    const admin = supabaseAdmin as any;
    const plans = await ensureAllAccessPlansSeeded(admin);
    const planIds = plans.map((p: any) => p?.id).filter(Boolean);
    const { data: entitlements } =
      planIds.length > 0
        ? await admin.from("plan_entitlements").select("*").in("plan_id", planIds)
        : { data: [] };
    return {
      seeded: plans.length > 0,
      plans: plans as any[],
      entitlements: (entitlements ?? []) as any[],
    };
  } catch (err) {
    console.error("Failed to auto-seed All-Access catalog", err);
    return { seeded: false, plans: [] as any[], entitlements: [] as any[] };
  }
});

/**
 * Ensures a newly created business has an initial 14-day All-Access trial row
 * if the database trigger did not already create one. Never overwrites existing rows.
 */
export const ensureBusinessTrialSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => businessInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { readServerSupabaseEnv } = await import("@/lib/env");
    const { url, serviceRoleKey } = readServerSupabaseEnv();
    if (!url || !serviceRoleKey) {
      return { ensured: false };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { resolveOrSeedAllAccessPlan } = await import("@/lib/billing.server");
    const { ALL_ACCESS_TRIAL_DAYS } = await import("@/lib/billing");
    const admin = supabaseAdmin as any;

    const { data: existing } = await admin
      .from("subscriptions")
      .select("id")
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (existing?.id) return { ensured: true, created: false };

    const trialPlan = await resolveOrSeedAllAccessPlan(admin, "all_access_1m");
    if (!trialPlan?.id) return { ensured: false };

    const now = new Date();
    const trialEnds = new Date(
      now.getTime() +
        (Number(trialPlan.trial_days) > 0 ? Number(trialPlan.trial_days) : ALL_ACCESS_TRIAL_DAYS) *
          86_400_000,
    );

    const { error } = await admin.from("subscriptions").upsert(
      {
        business_id: data.businessId,
        plan_id: trialPlan.id,
        status: "trialing",
        trial_ends_at: trialEnds.toISOString(),
        current_period_start: now.toISOString(),
        current_period_end: trialEnds.toISOString(),
      },
      { onConflict: "business_id", ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
    return { ensured: true, created: true };
  });

async function assertAdmin(supabase: any, userId: string, businessId: string) {
  const { data, error } = await supabase
    .from("user_businesses")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !["owner", "admin"].includes(data.role)) {
    throw new Error("Only owners and admins can manage billing");
  }
  return data.role as string;
}

async function assertPlatformAdmin(supabase: any, _userId: string) {
  const { data, error } = await supabase.rpc("is_platform_admin");
  if (error) throw new Error(error.message);
  if (data !== true) throw new Error("Forbidden");
}

/** Billing history for the current business (payments + invoices + events). */
export const getBillingHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => businessInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: membership, error: memberErr } = await supabase
      .from("user_businesses")
      .select("role")
      .eq("business_id", data.businessId)
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();
    if (memberErr) throw new Error(memberErr.message);
    if (!membership) throw new Error("You do not have access to this business");
    const [payments, invoices, events] = await Promise.all([
      supabase
        .from("subscription_payments")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("billing_invoices")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("subscription_events")
        .select("id, event_type, created_at")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    return {
      payments: (payments.data ?? []) as any[],
      invoices: (invoices.data ?? []) as any[],
      events: (events.data ?? []) as any[],
    };
  });

/** Non-sensitive integration status for the admin "Billing diagnostics" panel. */
export const getBillingDiagnostics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => businessInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { readConfig, resolveWebhookSecrets } = await import("@/lib/paymongo.server");
    const cfg = readConfig();
    const wh = resolveWebhookSecrets();
    const activeSecret = cfg.mode === "test" ? wh.test : wh.live;
    const { data: sub } = await context.supabase
      .from("subscriptions")
      .select("paymongo_subscription_id, paymongo_customer_id, test_mode, status")
      .eq("business_id", data.businessId)
      .maybeSingle();
    const { data: plans } = await context.supabase
      .from("subscription_plans")
      .select("slug, paymongo_plan_id");
    const { readServerSupabaseEnv } = await import("@/lib/env");
    const { url, serviceRoleKey } = readServerSupabaseEnv();
    let lastEvent: { created_at?: string } | null = null;
    if (url && serviceRoleKey) {
      const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
      // Scoped to the caller's administered business — never a cross-business read.
      const res = await (sa as any)
        .from("subscription_events")
        .select("created_at")
        .eq("business_id", data.businessId)
        .not("external_event_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      lastEvent = res?.data ?? null;
    }
    return {
      secretKeyConfigured: cfg.configured,
      publicKeyConfigured: !!cfg.publicKey,
      // "Configured" = a secret is present for the active mode. Whether it matches
      // PayMongo can only be proven by a verified delivery (see lastVerifiedWebhookAt).
      webhookSecretConfigured: !!activeSecret,
      webhookSecretSource: cfg.mode === "test" ? wh.sources.test : wh.sources.live,
      lastVerifiedWebhookAt: lastEvent?.created_at ?? null,
      secretKeyMatchesMode: !!cfg.secretKey && cfg.secretKey.startsWith(`sk_${cfg.mode}_`),
      mode: cfg.mode,
      qrphOneTimeReady: cfg.configured && !!activeSecret,
      recurringBillingReady: false,
      plansSynced: (plans ?? []).filter((p: any) => p.paymongo_plan_id).map((p: any) => p.slug),
      subscriptionLinked: !!(sub as any)?.paymongo_subscription_id,
      customerLinked: !!(sub as any)?.paymongo_customer_id,
      testMode: (sub as any)?.test_mode ?? true,
      status: (sub as any)?.status ?? null,
    };
  });

/** Sync the Pro / Business plans into PayMongo (admin action, idempotent). */
export const syncPaymongoPlans = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => businessInput.parse(d))
  .handler(async ({ data, context }) => {
    // Plans are global: only platform admins may create/link provider plans.
    await assertPlatformAdmin(context.supabase, context.userId);
    const { readConfig } = await import("@/lib/paymongo.server");
    const cfg = readConfig();
    if (!cfg.configured) {
      return { configured: false, mode: cfg.mode, synced: [] as string[], results: [] as any[] };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { syncPlans } = await import("@/lib/billing.server");
    const results = await syncPlans(supabaseAdmin as any, cfg.mode);
    const failed = results.filter((r) => r.status === "error");
    return {
      configured: true,
      mode: cfg.mode,
      results,
      synced: results.filter((r) => r.providerPlanId && r.status !== "error").map((r) => r.slug),
      error: failed.length ? failed.map((r) => `${r.name}: ${r.error}`).join("; ") : undefined,
    };
  });

/**
 * Instantly activate an All-Access subscription when a validated promo code
 * brings the total due to ₱0.00 (100% off or fixed discount >= plan price).
 * Never trusts client-supplied totals and bypasses payment gateways completely.
 */
export const activateFreePromoSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    businessInput
      .extend({
        planSlug: z.enum(ALL_ACCESS_SLUGS),
        promoCode: z.string().min(1).max(40),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    const { resolveOrSeedAllAccessPlan, upsertBusinessSubscription } =
      await import("@/lib/billing.server");
    const plan = await resolveOrSeedAllAccessPlan(admin, data.planSlug);
    if (!plan) return { ok: false as const, reason: "Selected plan was not found." };

    const { getUsdToPhpRateInfo } = await import("@/lib/fx.server");
    const { resolvePlanPhpAmount, resolvePlanUsdAmount, termMonthsForPlan } =
      await import("@/lib/billing");
    const fx = await getUsdToPhpRateInfo();
    const phpAmount = resolvePlanPhpAmount(plan.price, plan.currency, fx.rate);
    const usdAmount = resolvePlanUsdAmount(plan.price, plan.currency, fx.rate);

    const { redeemPromoCode, validatePromoCode } = await import("@/lib/affiliate.server");
    const { computeUsdPromoDiscount, PROMO_ERROR_MESSAGE } = await import("@/lib/affiliate");
    const check = await validatePromoCode(admin, {
      code: data.promoCode,
      businessId: data.businessId,
      planSlug: data.planSlug,
      amount: phpAmount,
    });
    if (!check.ok) {
      return {
        ok: false as const,
        reason: PROMO_ERROR_MESSAGE[check.error] ?? "This promo code cannot be used.",
      };
    }
    const usdPromo = computeUsdPromoDiscount({
      usdAmount,
      discountType: check.promo.discount_type,
      discountValue: Number(check.promo.discount_value),
      fxRate: fx.rate,
    });
    const isFreeEligible =
      check.finalAmount <= 0 || (usdPromo.finalUsd <= 0 && check.minimumApplied);
    if (!isFreeEligible) {
      return {
        ok: false as const,
        reason: "This promo code does not cover 100% of the plan total.",
      };
    }

    const start = new Date();
    const end = new Date(start);
    const termMonths = termMonthsForPlan(plan);
    end.setMonth(end.getMonth() + termMonths);

    const sub = await upsertBusinessSubscription(admin, {
      businessId: data.businessId,
      planSlug: data.planSlug,
      status: "active",
      currentPeriodStart: start.toISOString(),
      currentPeriodEnd: end.toISOString(),
      provider: "promo_free",
      testMode: false,
    });

    await redeemPromoCode(admin, {
      check,
      businessId: data.businessId,
      subscriptionId: sub?.id ?? null,
      planId: plan.id,
      userId: context.userId,
      providerApplied: true,
    });

    return {
      ok: true as const,
      planSlug: data.planSlug,
      promoCode: String(check.promo.code),
      currentPeriodEnd: end.toISOString(),
    };
  });

/**
 * Begin a plan change. When PayMongo is configured a subscription is created
 * there and we store only its id; otherwise we return a clean unconfigured
 * result so the UI can explain what is missing instead of faking billing.
 */
export const startSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    businessInput
      .extend({
        planSlug: z.enum(ALL_ACCESS_SLUGS),
        promoCode: z.string().max(40).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    const { resolveOrSeedAllAccessPlan } = await import("@/lib/billing.server");
    const plan = await resolveOrSeedAllAccessPlan(admin, data.planSlug);
    if (!plan) throw new Error("Plan not found");

    const { getUsdToPhpRateInfo } = await import("@/lib/fx.server");
    const { resolvePlanPhpAmount, resolvePlanUsdAmount, termLabelForPlan, termMonthsForPlan } =
      await import("@/lib/billing");
    const fx = await getUsdToPhpRateInfo();
    const phpAmount = resolvePlanPhpAmount(plan.price, plan.currency, fx.rate);
    const usdAmount = resolvePlanUsdAmount(plan.price, plan.currency, fx.rate);
    const termMonths = termMonthsForPlan(plan);
    const termLabel = termLabelForPlan(plan);

    // Promo codes are always validated server-side against the authoritative PHP amount;
    // a client-supplied discount is never trusted.
    const { validatePromoCode } = await import("@/lib/affiliate.server");
    const { PROMO_ERROR_MESSAGE } = await import("@/lib/affiliate");
    let promoCheck: Awaited<ReturnType<typeof validatePromoCode>> | null = null;
    if (data.promoCode?.trim() && phpAmount > 0) {
      promoCheck = await validatePromoCode(admin, {
        code: data.promoCode,
        businessId: data.businessId,
        planSlug: data.planSlug,
        amount: phpAmount,
      });
      if (!promoCheck.ok) {
        return {
          ok: false,
          configured: true,
          reason: PROMO_ERROR_MESSAGE[promoCheck.error],
          checkoutUrl: null,
        };
      }
    }

    const { data: sub } = await admin
      .from("subscriptions")
      .select("*")
      .eq("business_id", data.businessId)
      .maybeSingle();

    const { paymongo, readConfig } = await import("@/lib/paymongo.server");
    const cfg = readConfig();
    if (!cfg.configured) {
      return {
        ok: false,
        configured: false,
        reason: "PayMongo secret key is not configured.",
        checkoutUrl: null,
      };
    }

    // One-time hosted checkout: pays the converted PHP total for the selected term
    // (1, 3, 6, 12, 24, 36, or 60 months); `checkout_session.payment.paid` extends
    // the subscription by `termMonthsForPlan(plan)`.
    const oneTimeCheckout = async () => {
      const { data: business } = await admin
        .from("businesses")
        .select("name, email")
        .eq("id", data.businessId)
        .maybeSingle();
      const { toCentavos } = await import("@/lib/qrph-core");
      const rawAmount = promoCheck?.ok ? Number(promoCheck.finalAmount) : phpAmount;
      const amount = Math.max(1, rawAmount);
      const amountCentavos = toCentavos(amount);
      const { data: row, error } = await admin
        .from("billing_checkouts")
        .insert({
          business_id: data.businessId,
          plan_id: plan.id,
          created_by: context.userId,
          amount: amountCentavos / 100,
          amount_centavos: amountCentavos,
          currency: "PHP",
          test_mode: cfg.mode !== "live",
          payment_method_type: "checkout_session",
          promo_code: promoCheck?.ok ? promoCheck.promo.code : null,
          promo_snapshot: promoCheck?.ok
            ? {
                code: promoCheck.promo.code,
                promoId: promoCheck.promo.id,
                description: promoCheck.promo.description ?? null,
                duration: promoCheck.promo.duration,
                discountType: promoCheck.promo.discount_type,
                discountValue: promoCheck.promo.discount_value,
                originalAmount: promoCheck.originalAmount,
                discountAmount: promoCheck.discountAmount,
                finalAmount: promoCheck.finalAmount,
                minimumApplied: promoCheck.minimumApplied,
                usdAmount,
                fxRate: fx.rate,
              }
            : { usdAmount, fxRate: fx.rate },
        })
        .select("id")
        .single();
      if (error) throw error;
      const origin = getConfiguredAppOrigin(process.env["APP_URL"] || APP_URL);
      const session = await paymongo.client().createCheckoutSession({
        amount: amountCentavos / 100,
        name: `Daraven All-Access — ${termLabel}`,
        description: `Daraven All-Access (${termLabel} · $${usdAmount} USD @ ₱${fx.rate.toFixed(2)})`,
        email: business?.email || (context.claims as any)?.email || undefined,
        successUrl: `${origin}/billing?checkout=success`,
        cancelUrl: `${origin}/billing?checkout=cancelled`,
        reference: row.id,
        metadata: {
          checkout_id: row.id,
          business_id: data.businessId,
          plan_id: plan.id,
          plan_slug: plan.slug,
          term_months: String(termMonths),
          usd_amount: String(usdAmount),
          fx_rate: String(fx.rate),
          ...(promoCheck?.ok ? { promo_code: String(promoCheck.promo.code) } : {}),
          app: "daraven",
        },
      });
      const url = session.data.attributes.checkout_url;
      await admin
        .from("billing_checkouts")
        .update({ paymongo_payment_intent_id: session.data.id, next_action_url: url })
        .eq("id", row.id);
      return {
        ok: true,
        configured: true,
        checkoutUrl: url,
        effectiveAt: new Date().toISOString(),
        discountApplied: promoCheck?.ok
          ? {
              code: promoCheck.promo.code as string,
              discountAmount: promoCheck.discountAmount,
              finalAmount: promoCheck.finalAmount,
              minimumApplied: promoCheck.minimumApplied,
              providerApplied: true,
              settlement: promoCheck.minimumApplied
                ? "Discount applied with ₱1.00 PayMongo minimum charge."
                : "Discount deducted directly from checkout total.",
            }
          : null,
      };
    };

    // Multi-year terms (> 12 mos) or immediate-discount promos use one-time hosted checkout directly.
    if (termMonths > 12 || promoCheck?.ok) {
      try {
        return await oneTimeCheckout();
      } catch (e) {
        console.error("Checkout session failed", e);
        return {
          ok: false,
          configured: true,
          reason: "Checkout could not be started. Please try again or contact support.",
          checkoutUrl: null,
        };
      }
    }

    // Auto-sync once (creates the plan at PayMongo, or re-creates it if the price changed).
    try {
      const { ensureProviderPlan } = await import("@/lib/billing.server");
      plan.paymongo_plan_id = await ensureProviderPlan(admin, plan, cfg.mode);
    } catch (err) {
      console.error("PayMongo plan sync failed; using one-time checkout", err);
      try {
        return await oneTimeCheckout();
      } catch (e) {
        console.error("Checkout session failed", e);
        return {
          ok: false,
          configured: true,
          reason: "Checkout could not be started. Please try again or contact support.",
          checkoutUrl: null,
        };
      }
    }

    // Ensure a PayMongo customer exists for the business owner.
    let customerId: string | null = sub?.paymongo_customer_id ?? null;
    if (!customerId) {
      const { data: business } = await admin
        .from("businesses")
        .select("name, email, phone")
        .eq("id", data.businessId)
        .maybeSingle();
      const email = business?.email || (context.claims as any)?.email;
      if (!email) {
        return {
          ok: false,
          configured: true,
          reason: "Add a billing email to the business profile before subscribing.",
          checkoutUrl: null,
        };
      }
      const customer = await paymongo.createCustomer({
        firstName: (business?.name ?? "Daraven").slice(0, 30),
        lastName: "Account",
        email,
        phone: business?.phone ?? undefined,
        idempotencyKey: `cust-${data.businessId}`,
      });
      customerId = customer.data.id;
    }

    let created: Awaited<ReturnType<typeof paymongo.createSubscription>>;
    try {
      created = await paymongo.createSubscription({
        customerId,
        planId: plan.paymongo_plan_id,
        idempotencyKey: `sub-${data.businessId}-${plan.slug}`,
      });
    } catch (err) {
      console.error("PayMongo subscription failed; using one-time checkout", err);
      return await oneTimeCheckout();
    }
    const attrs = created.data.attributes as Record<string, any>;

    await admin.from("subscriptions").upsert(
      {
        business_id: data.businessId,
        plan_id: plan.id,
        paymongo_customer_id: customerId,
        paymongo_subscription_id: created.data.id,
        status: attrs["status"] === "active" ? "active" : "incomplete",
        test_mode: cfg.mode !== "live",
        current_period_start: attrs["current_period_start"] ?? new Date().toISOString(),
        current_period_end: attrs["next_billing_schedule"] ?? null,
      },
      { onConflict: "business_id" },
    );
    await admin.from("subscription_events").insert({
      business_id: data.businessId,
      event_type: "subscription.created",
      payload: { plan: plan.slug, paymongo_subscription_id: created.data.id },
    });

    return {
      ok: true,
      configured: true,
      checkoutUrl: (attrs["checkout_url"] as string) ?? null,
      effectiveAt: new Date().toISOString(),
      discountApplied: null,
    };
  });

export const cancelSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => businessInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: sub } = await admin
      .from("subscriptions")
      .select("*")
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!sub) throw new Error("No subscription to cancel");

    if (sub.paymongo_subscription_id) {
      const { paymongo, readConfig } = await import("@/lib/paymongo.server");
      if (readConfig().configured) {
        try {
          await paymongo.cancelSubscription(sub.paymongo_subscription_id);
        } catch {
          /* keep local cancellation even if the provider call fails */
        }
      }
    }

    await admin
      .from("subscriptions")
      .update({ cancel_at_period_end: true, cancelled_at: new Date().toISOString() })
      .eq("id", sub.id);
    await admin.from("subscription_events").insert({
      subscription_id: sub.id,
      business_id: data.businessId,
      event_type: "subscription.cancel_requested",
      payload: {},
    });
    // Data is never deleted; access continues until the period ends.
    return { ok: true, accessUntil: sub.current_period_end ?? sub.trial_ends_at ?? null };
  });

export const resumeSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => businessInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { data: sub } = await admin
      .from("subscriptions")
      .select("*")
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!sub) throw new Error("No subscription found");
    await admin
      .from("subscriptions")
      .update({ cancel_at_period_end: false, cancelled_at: null })
      .eq("id", sub.id);
    await admin.from("subscription_events").insert({
      subscription_id: sub.id,
      business_id: data.businessId,
      event_type: "subscription.resumed",
      payload: {},
    });
    return { ok: true };
  });

/** Platform-wide billing overview for internal admins. */

export const platformBillingOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertPlatformAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const [{ data: subs }, { data: plans }, { data: payments }] = await Promise.all([
      admin
        .from("subscriptions")
        .select(
          "id, business_id, plan_id, status, trial_ends_at, current_period_end, businesses(name)",
        )
        .order("created_at", { ascending: false }),
      admin.from("subscription_plans").select("*").order("sort_order"),
      admin
        .from("subscription_payments")
        .select("id, business_id, amount, currency, status, paid_at, created_at")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);
    const { isAllAccessSlug, resolvePlanUsdAmount, termMonthsForPlan } =
      await import("@/lib/billing");
    let resolvedPlans = (plans ?? []) as any[];
    if (!resolvedPlans.some((p: any) => p.status === "active" && isAllAccessSlug(p.slug))) {
      const { ensureAllAccessPlansSeeded } = await import("@/lib/billing.server");
      await ensureAllAccessPlansSeeded(admin);
      const { data: reloadedPlans } = await admin
        .from("subscription_plans")
        .select("*")
        .order("sort_order");
      if (reloadedPlans) resolvedPlans = reloadedPlans;
    }
    const { getUsdToPhpRateInfo } = await import("@/lib/fx.server");
    const fx = await getUsdToPhpRateInfo();
    const planMap = new Map<string, any>(resolvedPlans.map((p: any) => [p.id as string, p]));
    const mrr = (subs ?? [])
      .filter((s: any) => s.status === "active")
      .reduce((sum: number, s: any) => {
        const p = planMap.get(s.plan_id);
        if (!p) return sum;
        const usd = resolvePlanUsdAmount(p.price, p.currency, fx.rate);
        return sum + usd / termMonthsForPlan(p);
      }, 0);
    return {
      subscriptions: (subs ?? []).map((s: any) => ({
        ...s,
        plan_name: planMap.get(s.plan_id)?.name ?? "—",
        plan_price: Number(planMap.get(s.plan_id)?.price ?? 0),
        plan_currency: planMap.get(s.plan_id)?.currency ?? "USD",
        business_name: s.businesses?.name ?? "—",
      })),
      plans: resolvedPlans,
      payments: payments ?? [],
      mrr: Math.round(mrr * 100) / 100,
    };
  });

export const amIPlatformAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("platform_admins")
      .select("user_id, role")
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();
    if (error) {
      const { isMissingSchemaTableError, MISSING_ADMIN_TABLE_WARNING } =
        await import("@/lib/schema-cache-fallback");
      if (isMissingSchemaTableError(error, "platform_admins")) {
        throw new Error(MISSING_ADMIN_TABLE_WARNING);
      }
      throw new Error(error.message);
    }
    if (!data) {
      return {
        isPlatformAdmin: false,
        role: null,
        capabilities: null,
        adminConfigIssue: null as {
          status: "unconfigured" | "invalid_key" | "unreachable";
          missingKeys: string[];
          keyKind: import("@/lib/env").SupabaseServiceRoleKeyKind;
          message: string;
        } | null,
      };
    }
    const { classifySupabaseServiceRoleKey, readServerSupabaseEnv } = await import("@/lib/env");
    const { url, publishableKey, serviceRoleKey } = readServerSupabaseEnv();
    const keyKind = classifySupabaseServiceRoleKey(serviceRoleKey);
    const missingKeys = [
      ...(!url ? ["SUPABASE_URL"] : []),
      ...(!publishableKey ? ["SUPABASE_PUBLISHABLE_KEY"] : []),
      ...(!serviceRoleKey ? ["SUPABASE_SERVICE_ROLE_KEY"] : []),
    ];
    let adminConfigIssue: {
      status: "unconfigured" | "invalid_key" | "unreachable";
      missingKeys: string[];
      keyKind: import("@/lib/env").SupabaseServiceRoleKeyKind;
      message: string;
    } | null = null;

    if (missingKeys.length > 0) {
      adminConfigIssue = {
        status: "unconfigured",
        missingKeys,
        keyKind,
        message: `Missing required server secret(s): ${missingKeys.join(", ")}. Set them in Settings > Secrets.`,
      };
    } else if (keyKind === "publishable_mistake") {
      adminConfigIssue = {
        status: "invalid_key",
        missingKeys: [],
        keyKind,
        message:
          "SUPABASE_SERVICE_ROLE_KEY looks like a publishable or anon key. Replace it in Settings > Secrets with the Supabase service role / secret key.",
      };
    } else {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { resolvePlatformAdminAccess } = await import("@/lib/admin-team.server");
        const resolved = await resolvePlatformAdminAccess(supabaseAdmin as any, context.userId);
        if (resolved) {
          return {
            isPlatformAdmin: true,
            role: resolved.role,
            capabilities: resolved.capabilities,
            adminConfigIssue: null,
          };
        }
      } catch (err) {
        const { isSupabaseKeyOrAuthError } = await import("@/lib/supabase-recovery.server");
        const isKeyErr = isSupabaseKeyOrAuthError(err);
        adminConfigIssue = {
          status: isKeyErr ? "invalid_key" : "unreachable",
          missingKeys: [],
          keyKind,
          message: isKeyErr
            ? "Supabase rejected the configured SUPABASE_SERVICE_ROLE_KEY. Verify the latest service role / secret key in Settings > Secrets."
            : "Could not reach Supabase with the server admin key. Check SUPABASE_URL and retry.",
        };
      }
    }
    const { getAdminCapabilities, normalizePlatformAdminRole } = await import("@/lib/admin-roles");
    const role = normalizePlatformAdminRole(data.role, { hasAnySuperadmin: false });
    return {
      isPlatformAdmin: true,
      role,
      capabilities: getAdminCapabilities(role),
      adminConfigIssue,
    };
  });

/** Start a one-time QR Ph payment for an All-Access term (USD converted to PHP on the server). */
export const startPlanQrPh = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    businessInput
      .extend({
        planSlug: z.enum(ALL_ACCESS_SLUGS),
        promoCode: z.string().max(40).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { readConfig } = await import("@/lib/paymongo.server");
    const cfg = readConfig();
    if (!cfg.secretKey) throw new Error("Online payments are not configured yet.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { startPlanQrPh: start } = await import("@/lib/plan-qrph.server");
    return start(supabaseAdmin as any, {
      businessId: data.businessId,
      planSlug: data.planSlug,
      promoCode: data.promoCode,
      userId: context.userId,
      mode: cfg.mode,
      secret: cfg.secretKey,
      base: cfg.apiBase,
    });
  });

/** Read-only status of a plan QR Ph checkout (never activates anything). */
export const getPlanQrPhStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => businessInput.extend({ checkoutId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await (supabaseAdmin as any)
      .from("billing_checkouts")
      .select("status, failure_reason, expires_at")
      .eq("id", data.checkoutId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!row) throw new Error("Checkout not found");
    return row as { status: string; failure_reason: string | null; expires_at: string };
  });

/** Submit a Philippines Early Adopter Manual GCash (₱1,000 / 1 yr) request for Admin approval. */
export const submitManualGcashPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    businessInput
      .extend({
        referenceNumber: z.string().trim().min(6, "Enter your GCash reference number.").max(64),
        receiptPath: z.string().trim().min(5, "Upload your GCash receipt screenshot.").max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { assertSupabaseAdminReady } = await import("@/lib/supabase-recovery.server");
    assertSupabaseAdminReady();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { submitManualGcashPaymentRequest } = await import("@/lib/manual-payments.server");
    return submitManualGcashPaymentRequest(supabaseAdmin as any, {
      businessId: data.businessId,
      userId: context.userId,
      userEmail: (context.claims as any)?.email ?? null,
      referenceNumber: data.referenceNumber,
      receiptPath: data.receiptPath,
    });
  });

/** Read the latest Manual GCash verification status for the active business. */
export const getManualGcashPaymentStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => businessInput.parse(d))
  .handler(async ({ data, context }) => {
    const { data: membership, error: memberErr } = await context.supabase
      .from("user_businesses")
      .select("role")
      .eq("business_id", data.businessId)
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();
    if (memberErr) throw new Error(memberErr.message);
    if (!membership) throw new Error("You do not have access to this business");

    const { readServerSupabaseEnv } = await import("@/lib/env");
    const { url, serviceRoleKey } = readServerSupabaseEnv();
    if (!url || !serviceRoleKey) {
      return null;
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getLatestManualGcashPaymentForBusiness } = await import("@/lib/manual-payments.server");
    return getLatestManualGcashPaymentForBusiness(supabaseAdmin as any, data.businessId);
  });
