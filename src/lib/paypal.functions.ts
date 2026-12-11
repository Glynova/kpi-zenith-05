/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ALL_ACCESS_SLUGS, resolvePlanUsdAmount, termMonthsForPlan } from "@/lib/billing";
import { getUsdToPhpRateInfo } from "@/lib/fx.server";
import { nextPeriodEnd } from "@/lib/qrph-core";
import {
  createPayPalOrder as serverCreateOrder,
  capturePayPalOrder as serverCaptureOrder,
} from "./paypal.server";
import { resolveOrSeedAllAccessPlan, upsertBusinessSubscription } from "./billing.server";

async function assertBillingAdmin(supabase: any, userId: string, businessId: string) {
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
}

export const createPayPalOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        planSlug: z.enum(ALL_ACCESS_SLUGS),
        planName: z.string().min(1).optional(),
        usdTotal: z.number().positive().optional(),
        returnUrl: z.string().url(),
        cancelUrl: z.string().url(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertBillingAdmin(context.supabase as any, context.userId, data.businessId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const plan = await resolveOrSeedAllAccessPlan(admin, data.planSlug);
    if (!plan) throw new Error("Selected billing plan could not be resolved.");

    const fx = await getUsdToPhpRateInfo();
    const authoritativeUsd = resolvePlanUsdAmount(plan.price, plan.currency, fx.rate);
    if (!Number.isFinite(authoritativeUsd) || authoritativeUsd <= 0) {
      throw new Error("Invalid billing plan amount.");
    }

    return serverCreateOrder({
      amountUsd: authoritativeUsd,
      returnUrl: data.returnUrl,
      cancelUrl: data.cancelUrl,
      planName: String(plan.name ?? data.planName ?? data.planSlug),
    });
  });

export const capturePayPalOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        orderId: z.string().min(4).max(64),
        planSlug: z.enum(ALL_ACCESS_SLUGS),
        usdTotal: z.number().positive().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertBillingAdmin(context.supabase as any, context.userId, data.businessId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const externalInvoiceId = `paypal:${data.orderId}`;

    const { data: existingInvoice } = await admin
      .from("billing_invoices")
      .select("id, business_id")
      .eq("external_invoice_id", externalInvoiceId)
      .maybeSingle();

    if (existingInvoice) {
      if (existingInvoice.business_id !== data.businessId) {
        throw new Error("This PayPal payment belongs to a different business.");
      }
      const { data: currentSub } = await admin
        .from("subscriptions")
        .select("current_period_end")
        .eq("business_id", data.businessId)
        .maybeSingle();
      return {
        success: true,
        captureId: data.orderId,
        currentPeriodEnd: currentSub?.current_period_end ?? null,
        duplicate: true,
      };
    }

    const plan = await resolveOrSeedAllAccessPlan(admin, data.planSlug);
    if (!plan) throw new Error("Selected billing plan could not be resolved.");

    const captureRes = await serverCaptureOrder(data.orderId);
    if (captureRes.status !== "COMPLETED") {
      throw new Error(`PayPal order not completed. Status: ${captureRes.status}`);
    }

    const { data: currentSub } = await admin
      .from("subscriptions")
      .select("id, plan_id, current_period_end")
      .eq("business_id", data.businessId)
      .maybeSingle();

    const now = new Date();
    const months = termMonthsForPlan(plan);
    const { start, end } = nextPeriodEnd(now, currentSub ?? null, plan.id, months);

    const updatedSub = await upsertBusinessSubscription(admin, {
      businessId: data.businessId,
      planSlug: plan.slug,
      status: "active",
      currentPeriodStart: start.toISOString(),
      currentPeriodEnd: end.toISOString(),
      provider: "paypal",
      providerSubscriptionId: captureRes.captureId || captureRes.id,
      testMode: false,
    });

    const fx = await getUsdToPhpRateInfo();
    const fallbackUsd = resolvePlanUsdAmount(plan.price, plan.currency, fx.rate);
    const paidAmountUsd = captureRes.capturedAmountUsd ?? fallbackUsd;

    await admin.from("billing_invoices").upsert(
      {
        business_id: data.businessId,
        subscription_id: updatedSub?.id ?? null,
        external_invoice_id: externalInvoiceId,
        amount: paidAmountUsd,
        currency: "USD",
        status: "paid",
        paid_at: now.toISOString(),
      },
      { onConflict: "external_invoice_id" },
    );

    if (updatedSub?.id) {
      try {
        const { recordCommissionForPayment } = await import("@/lib/affiliate.server");
        await recordCommissionForPayment(admin, {
          businessId: data.businessId,
          subscriptionId: updatedSub.id,
          collectedAmount: paidAmountUsd,
          currency: "USD",
          externalReference: externalInvoiceId,
          cycleKey: `paypal:${data.orderId}`,
          sourceType: "payment",
        });
      } catch (err) {
        console.error("Affiliate commission failed for PayPal checkout", data.orderId, err);
      }
    }

    return {
      success: true,
      captureId: captureRes.captureId || captureRes.id,
      currentPeriodEnd: end.toISOString(),
      duplicate: false,
    };
  });
