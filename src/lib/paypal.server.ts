/* eslint-disable @typescript-eslint/no-explicit-any --
 * Admin client bypasses generated table types; values are narrowed before use. */
/**
 * PayPal REST API server client and checkout/capture orchestration.
 * Server-only: credentials are read from environment variables and never exposed
 * to the browser. Uses PayPal's direct REST API and official webhook verification.
 */

import { computeUsdPromoDiscount, PROMO_ERROR_MESSAGE } from "@/lib/affiliate";
import {
  ALL_ACCESS_SLUGS,
  resolvePlanPhpAmount,
  resolvePlanUsdAmount,
  termMonthsForPlan,
} from "@/lib/billing";
import { readServerEnv } from "@/lib/env";
import { getUsdToPhpRateInfo } from "@/lib/fx.server";
import { nextPeriodEnd } from "@/lib/qrph-core";

const LIVE_BASE = "https://api-m.paypal.com";
const SANDBOX_BASE = "https://api-m.sandbox.paypal.com";

function getBaseUrl(): string {
  const mode = (readServerEnv("PAYPAL_MODE") || "live").toLowerCase();
  return mode === "sandbox" ? SANDBOX_BASE : LIVE_BASE;
}

export function isPayPalWebhookConfigured(): boolean {
  return Boolean(
    readServerEnv("PAYPAL_WEBHOOK_ID") &&
    readServerEnv("PAYPAL_CLIENT_ID") &&
    readServerEnv("PAYPAL_SECRET"),
  );
}

async function getAccessToken(): Promise<string> {
  const clientId = readServerEnv("PAYPAL_CLIENT_ID");
  const clientSecret = readServerEnv("PAYPAL_SECRET");
  if (!clientId || !clientSecret) {
    throw new Error("PayPal credentials (PAYPAL_CLIENT_ID and PAYPAL_SECRET) are not configured.");
  }

  const res = await fetch(`${getBaseUrl()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PayPal authentication failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

async function getRequestContext(): Promise<{
  url: string;
  headers: Record<string, string>;
}> {
  const token = await getAccessToken();
  return {
    url: getBaseUrl(),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
}

export type PayPalWebhookVerificationResult =
  { valid: true } | { valid: false; status: 401 | 503; reason: string };

/**
 * Verifies an incoming PayPal webhook payload against PayPal's official
 * `/v1/notifications/verify-webhook-signature` endpoint.
 */
export async function verifyPayPalWebhookSignature(
  headers: Headers,
  webhookEvent: unknown,
  deps: {
    fetchImpl?: typeof fetch;
    webhookId?: string | null;
    getContext?: typeof getRequestContext;
  } = {},
): Promise<PayPalWebhookVerificationResult> {
  const webhookId =
    deps.webhookId !== undefined ? deps.webhookId : readServerEnv("PAYPAL_WEBHOOK_ID");
  if (!webhookId) {
    return { valid: false, status: 503, reason: "PayPal webhook verification is not configured." };
  }

  const authAlgo = headers.get("paypal-auth-algo")?.trim();
  const certUrl = headers.get("paypal-cert-url")?.trim();
  const transmissionId = headers.get("paypal-transmission-id")?.trim();
  const transmissionSig = headers.get("paypal-transmission-sig")?.trim();
  const transmissionTime = headers.get("paypal-transmission-time")?.trim();

  if (!authAlgo || !certUrl || !transmissionId || !transmissionSig || !transmissionTime) {
    return { valid: false, status: 401, reason: "Missing PayPal signature headers." };
  }

  const getContext = deps.getContext ?? getRequestContext;
  const fetchImpl = deps.fetchImpl ?? fetch;

  try {
    const ctx = await getContext();
    const res = await fetchImpl(`${ctx.url}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: ctx.headers,
      body: JSON.stringify({
        auth_algo: authAlgo,
        cert_url: certUrl,
        transmission_id: transmissionId,
        transmission_sig: transmissionSig,
        transmission_time: transmissionTime,
        webhook_id: webhookId,
        webhook_event: webhookEvent,
      }),
    });
    if (!res.ok) {
      return { valid: false, status: 401, reason: "PayPal signature verification failed." };
    }
    const data = (await res.json().catch(() => null)) as { verification_status?: string } | null;
    if (data?.verification_status !== "SUCCESS") {
      return { valid: false, status: 401, reason: "Invalid PayPal webhook signature." };
    }
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      status: 503,
      reason: err instanceof Error ? err.message : "Could not reach PayPal verification endpoint.",
    };
  }
}

export type PayPalOrderResult = {
  orderId: string;
  approvalUrl: string;
};

function assertHttpUrl(raw: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid PayPal ${label} URL.`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Invalid PayPal ${label} protocol.`);
  }
  return parsed.toString();
}

function assertOrderId(orderId: string): string {
  const trimmed = orderId.trim();
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(trimmed)) {
    throw new Error("Invalid PayPal order reference.");
  }
  return trimmed;
}

export async function createPayPalOrder(input: {
  amountUsd: number;
  returnUrl: string;
  cancelUrl: string;
  planName: string;
  customId?: string;
}): Promise<PayPalOrderResult> {
  if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) {
    throw new Error("Invalid PayPal order amount.");
  }
  const safeReturnUrl = assertHttpUrl(input.returnUrl, "return");
  const safeCancelUrl = assertHttpUrl(input.cancelUrl, "cancel");

  const ctx = await getRequestContext();
  const res = await fetch(`${ctx.url}/v2/checkout/orders`, {
    method: "POST",
    headers: ctx.headers,
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: {
            currency_code: "USD",
            value: input.amountUsd.toFixed(2),
          },
          description: `Daraven All-Access Subscription - ${input.planName}`,
          ...(input.customId ? { custom_id: input.customId.slice(0, 127) } : {}),
        },
      ],
      application_context: {
        return_url: safeReturnUrl,
        cancel_url: safeCancelUrl,
        user_action: "PAY_NOW",
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to create PayPal order (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    id: string;
    links: { href: string; rel: string }[];
  };

  const approvalLink = data.links.find((l) => l.rel === "approve");
  if (!approvalLink?.href) {
    throw new Error("PayPal did not return an approval URL.");
  }

  return {
    orderId: data.id,
    approvalUrl: approvalLink.href,
  };
}

export async function capturePayPalOrder(orderId: string): Promise<{
  status: string;
  id: string;
  captureId: string;
  capturedAmountUsd: number | null;
  capturedCurrency: string | null;
}> {
  const safeOrderId = assertOrderId(orderId);
  const ctx = await getRequestContext();
  const res = await fetch(
    `${ctx.url}/v2/checkout/orders/${encodeURIComponent(safeOrderId)}/capture`,
    {
      method: "POST",
      headers: ctx.headers,
    },
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to capture PayPal order (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    id: string;
    status: string;
    purchase_units?: Array<{
      payments?: {
        captures?: Array<{
          id?: string;
          status?: string;
          amount?: { value?: string; currency_code?: string };
        }>;
      };
    }>;
  };

  const firstCapture = data.purchase_units?.[0]?.payments?.captures?.[0];
  const parsedAmount = firstCapture?.amount?.value ? Number(firstCapture.amount.value) : NaN;
  const capturedAmountUsd =
    Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.round(parsedAmount * 100) / 100 : null;
  const capturedCurrency = firstCapture?.amount?.currency_code ?? null;

  return {
    status: data.status,
    id: data.id,
    captureId: firstCapture?.id || data.id,
    capturedAmountUsd,
    capturedCurrency,
  };
}

export type PayPalCheckoutDeps = {
  createOrder?: typeof createPayPalOrder;
  captureOrder?: typeof capturePayPalOrder;
  getFxRate?: typeof getUsdToPhpRateInfo;
  resolvePlan?: (admin: any, slug: string) => Promise<any>;
  upsertSubscription?: (admin: any, input: any) => Promise<any>;
};

export async function createPayPalCheckoutOrder(
  admin: any,
  input: {
    businessId: string;
    userId: string;
    planSlug: (typeof ALL_ACCESS_SLUGS)[number];
    planName?: string;
    promoCode?: string | null;
    returnUrl: string;
    cancelUrl: string;
  },
  deps: PayPalCheckoutDeps = {},
) {
  const resolvePlan =
    deps.resolvePlan ??
    (async (a: any, slug: string) => {
      const { resolveOrSeedAllAccessPlan } = await import("@/lib/billing.server");
      return resolveOrSeedAllAccessPlan(a, slug);
    });
  const getFx = deps.getFxRate ?? getUsdToPhpRateInfo;
  const gatewayCreateOrder = deps.createOrder ?? createPayPalOrder;

  const plan = await resolvePlan(admin, input.planSlug);
  if (!plan) throw new Error("Selected billing plan could not be resolved.");

  const fx = await getFx();
  const basePhp = resolvePlanPhpAmount(plan.price, plan.currency, fx.rate);
  const baseUsd = resolvePlanUsdAmount(plan.price, plan.currency, fx.rate);
  if (!Number.isFinite(baseUsd) || baseUsd <= 0) {
    throw new Error("Invalid billing plan amount.");
  }

  let finalUsd = baseUsd;
  let promoCode: string | null = null;
  let discountUsd = 0;
  let promoSnapshot: Record<string, unknown> = {
    gateway: "paypal",
    currency: "USD",
    usdAmount: baseUsd,
    fxRate: fx.rate,
  };

  if (input.promoCode?.trim()) {
    const { validatePromoCode } = await import("@/lib/affiliate.server");
    const check = await validatePromoCode(admin, {
      code: input.promoCode,
      businessId: input.businessId,
      planSlug: plan.slug,
      amount: basePhp,
    });
    if (!check.ok) {
      throw new Error(PROMO_ERROR_MESSAGE[check.error] ?? "Invalid promo code.");
    }
    const usdPromo = computeUsdPromoDiscount({
      usdAmount: baseUsd,
      discountType: check.promo.discount_type,
      discountValue: Number(check.promo.discount_value),
      fxRate: fx.rate,
    });
    finalUsd = usdPromo.finalUsd;
    discountUsd = usdPromo.discountUsd;
    if (finalUsd <= 0) {
      throw new Error(
        "This promo code covers 100% of the plan total. Use free activation instead of PayPal.",
      );
    }
    promoCode = String(check.promo.code);
    promoSnapshot = {
      gateway: "paypal",
      code: promoCode,
      promoId: check.promo.id,
      description: check.promo.description ?? null,
      duration: check.promo.duration,
      discountType: check.promo.discount_type,
      discountValue: Number(check.promo.discount_value),
      currency: "USD",
      originalAmount: usdPromo.originalUsd,
      discountAmount: usdPromo.discountUsd,
      finalAmount: usdPromo.finalUsd,
      minimumApplied: usdPromo.minimumApplied,
      phpOriginalAmount: check.originalAmount,
      phpDiscountAmount: check.discountAmount,
      phpFinalAmount: check.finalAmount,
      phpMinimumApplied: check.minimumApplied,
      fxRate: fx.rate,
    };
  }

  const isSandbox = (readServerEnv("PAYPAL_MODE") || "live").toLowerCase() === "sandbox";
  const { data: checkoutRow, error: checkoutErr } = await admin
    .from("billing_checkouts")
    .insert({
      business_id: input.businessId,
      plan_id: plan.id,
      created_by: input.userId,
      status: "pending",
      amount: finalUsd,
      currency: "USD",
      test_mode: isSandbox,
      // `billing_checkouts_payment_method_type_check` permits NULL or PayMongo method types;
      // PayPal provenance is stored in `promo_snapshot.gateway` and `paymongo_payment_intent_id`.
      payment_method_type: null,
      promo_code: promoCode,
      promo_snapshot: promoSnapshot,
    })
    .select("id")
    .single();
  if (checkoutErr || !checkoutRow?.id) {
    throw new Error("Could not initialize billing checkout.");
  }

  try {
    const orderRes = await gatewayCreateOrder({
      amountUsd: finalUsd,
      returnUrl: input.returnUrl,
      cancelUrl: input.cancelUrl,
      planName: String(plan.name ?? input.planName ?? input.planSlug),
      customId: String(checkoutRow.id),
    });

    await admin
      .from("billing_checkouts")
      .update({
        status: "awaiting_action",
        paymongo_payment_intent_id: `paypal:${orderRes.orderId}`,
        next_action_url: orderRes.approvalUrl,
        updated_at: new Date().toISOString(),
      })
      .eq("id", checkoutRow.id);

    return {
      orderId: orderRes.orderId,
      approvalUrl: orderRes.approvalUrl,
      checkoutId: String(checkoutRow.id),
      amountUsd: finalUsd,
      originalUsd: baseUsd,
      discountUsd,
      promoCode,
    };
  } catch (err) {
    const reason =
      err instanceof Error ? err.message.slice(0, 500) : "Could not create PayPal order";
    await admin
      .from("billing_checkouts")
      .update({
        status: "failed",
        failure_reason: reason,
        updated_at: new Date().toISOString(),
      })
      .eq("id", checkoutRow.id);
    throw err;
  }
}

export async function capturePayPalCheckoutOrder(
  admin: any,
  input: {
    businessId: string;
    userId: string | null;
    orderId: string;
    planSlug: (typeof ALL_ACCESS_SLUGS)[number];
  },
  deps: PayPalCheckoutDeps = {},
) {
  const safeOrderId = assertOrderId(input.orderId);
  const externalInvoiceId = `paypal:${safeOrderId}`;

  const { data: existingInvoice } = await admin
    .from("billing_invoices")
    .select("id, business_id, amount")
    .eq("external_invoice_id", externalInvoiceId)
    .maybeSingle();

  if (existingInvoice) {
    if (existingInvoice.business_id !== input.businessId) {
      throw new Error("This PayPal payment belongs to a different business.");
    }
    const { data: currentSub } = await admin
      .from("subscriptions")
      .select("current_period_end")
      .eq("business_id", input.businessId)
      .maybeSingle();
    return {
      success: true,
      captureId: safeOrderId,
      currentPeriodEnd: currentSub?.current_period_end ?? null,
      duplicate: true,
      amountUsd: Number(existingInvoice.amount ?? 0) || null,
      promoCode: null as string | null,
    };
  }

  const { data: checkout } = await admin
    .from("billing_checkouts")
    .select("*")
    .eq("paymongo_payment_intent_id", externalInvoiceId)
    .maybeSingle();

  if (checkout && checkout.business_id !== input.businessId) {
    throw new Error("This PayPal payment belongs to a different business.");
  }

  if (checkout && checkout.status === "succeeded") {
    const { data: currentSub } = await admin
      .from("subscriptions")
      .select("current_period_end")
      .eq("business_id", input.businessId)
      .maybeSingle();
    return {
      success: true,
      captureId: safeOrderId,
      currentPeriodEnd: currentSub?.current_period_end ?? null,
      duplicate: true,
      amountUsd: Number(checkout.amount ?? 0) || null,
      promoCode: (checkout.promo_code as string | null) ?? null,
    };
  }

  const resolvePlan =
    deps.resolvePlan ??
    (async (a: any, slug: string) => {
      const { resolveOrSeedAllAccessPlan } = await import("@/lib/billing.server");
      return resolveOrSeedAllAccessPlan(a, slug);
    });
  const getFx = deps.getFxRate ?? getUsdToPhpRateInfo;
  const gatewayCaptureOrder = deps.captureOrder ?? capturePayPalOrder;
  const upsertSubscription =
    deps.upsertSubscription ??
    (async (a: any, opts: any) => {
      const { upsertBusinessSubscription } = await import("@/lib/billing.server");
      return upsertBusinessSubscription(a, opts);
    });

  let plan: any = null;
  if (checkout?.plan_id) {
    const { data: planById } = await admin
      .from("subscription_plans")
      .select("*")
      .eq("id", checkout.plan_id)
      .maybeSingle();
    plan = planById ?? null;
  }
  if (!plan) {
    plan = await resolvePlan(admin, input.planSlug);
  }
  if (!plan) throw new Error("Selected billing plan could not be resolved.");

  const captureRes = await gatewayCaptureOrder(safeOrderId);
  if (captureRes.status !== "COMPLETED") {
    throw new Error(`PayPal order not completed. Status: ${captureRes.status}`);
  }
  if (captureRes.capturedCurrency && captureRes.capturedCurrency.toUpperCase() !== "USD") {
    throw new Error("Captured PayPal currency did not match USD checkout.");
  }
  if (
    checkout &&
    captureRes.capturedAmountUsd != null &&
    Number(checkout.amount) > 0 &&
    Math.abs(captureRes.capturedAmountUsd - Number(checkout.amount)) > 0.01
  ) {
    throw new Error("Captured PayPal amount did not match checkout total.");
  }

  const now = new Date();
  if (checkout) {
    const { data: claimed } = await admin
      .from("billing_checkouts")
      .update({
        status: "succeeded",
        completed_at: now.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", checkout.id)
      .in("status", ["pending", "awaiting_action", "processing"])
      .select("id");
    if (!claimed || claimed.length === 0) {
      const { data: currentSub } = await admin
        .from("subscriptions")
        .select("current_period_end")
        .eq("business_id", input.businessId)
        .maybeSingle();
      return {
        success: true,
        captureId: captureRes.captureId || captureRes.id,
        currentPeriodEnd: currentSub?.current_period_end ?? null,
        duplicate: true,
        amountUsd: Number(checkout.amount ?? 0) || null,
        promoCode: (checkout.promo_code as string | null) ?? null,
      };
    }
  }

  const { data: currentSub } = await admin
    .from("subscriptions")
    .select("id, plan_id, current_period_end")
    .eq("business_id", input.businessId)
    .maybeSingle();

  const months = termMonthsForPlan(plan);
  const { start, end } = nextPeriodEnd(now, currentSub ?? null, plan.id, months);

  const updatedSub = await upsertSubscription(admin, {
    businessId: input.businessId,
    planSlug: plan.slug,
    status: "active",
    currentPeriodStart: start.toISOString(),
    currentPeriodEnd: end.toISOString(),
    provider: "paypal",
    providerSubscriptionId: captureRes.captureId || captureRes.id,
    testMode: Boolean(checkout?.test_mode),
  });

  const fx = await getFx();
  const fallbackUsd = resolvePlanUsdAmount(plan.price, plan.currency, fx.rate);
  const paidAmountUsd =
    captureRes.capturedAmountUsd ??
    (checkout && Number(checkout.amount) > 0 ? Number(checkout.amount) : fallbackUsd);

  const promoSnap = (checkout?.promo_snapshot ?? null) as Record<string, any> | null;
  const checkoutPromoCode =
    (checkout?.promo_code as string | null | undefined) ??
    (typeof promoSnap?.["code"] === "string" ? (promoSnap["code"] as string) : null);

  await admin.from("billing_invoices").upsert(
    {
      business_id: input.businessId,
      subscription_id: updatedSub?.id ?? null,
      external_invoice_id: externalInvoiceId,
      amount: paidAmountUsd,
      currency: "USD",
      status: "paid",
      paid_at: now.toISOString(),
      description: checkoutPromoCode
        ? `All-Access ${plan.name} (Promo ${checkoutPromoCode})`
        : `All-Access ${plan.name}`,
    },
    { onConflict: "external_invoice_id" },
  );

  if (updatedSub?.id && checkout && checkoutPromoCode) {
    try {
      const { redeemCheckoutPromoSnapshot, setReferralStatus } =
        await import("@/lib/affiliate.server");
      await redeemCheckoutPromoSnapshot(admin, {
        checkoutId: checkout.id,
        promoCode: checkoutPromoCode,
        promoSnapshot: promoSnap,
        businessId: input.businessId,
        subscriptionId: updatedSub.id,
        planId: plan.id,
        planSlug: plan.slug,
        fallbackAmount: paidAmountUsd,
        userId: checkout.created_by ?? input.userId ?? null,
        providerApplied: true,
      });
      await setReferralStatus(admin, input.businessId, "active");
    } catch (err) {
      console.error("Promo redemption failed for PayPal checkout", safeOrderId, err);
    }
  }

  if (updatedSub?.id) {
    try {
      const { recordCommissionForPayment } = await import("@/lib/affiliate.server");
      const snapDiscount =
        checkoutPromoCode && Number.isFinite(Number(promoSnap?.["discountAmount"]))
          ? Number(promoSnap?.["discountAmount"])
          : undefined;
      await recordCommissionForPayment(admin, {
        businessId: input.businessId,
        subscriptionId: updatedSub.id,
        collectedAmount: paidAmountUsd,
        currency: "USD",
        discountAmount: snapDiscount,
        fxRate: fx.rate,
        externalReference: externalInvoiceId,
        cycleKey: checkout ? `checkout:${checkout.id}` : `paypal:${safeOrderId}`,
        sourceType: "payment",
      });
    } catch (err) {
      console.error("Affiliate commission failed for PayPal checkout", safeOrderId, err);
    }
  }

  return {
    success: true,
    captureId: captureRes.captureId || captureRes.id,
    currentPeriodEnd: end.toISOString(),
    duplicate: false,
    amountUsd: paidAmountUsd,
    promoCode: checkoutPromoCode ?? null,
  };
}
