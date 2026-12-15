/* eslint-disable @typescript-eslint/no-explicit-any --
 * PayMongo delivers loosely-typed JSON and the admin client bypasses generated
 * table types on purpose here; every value is narrowed before use. */
import { createFileRoute } from "@tanstack/react-router";

import {
  cycleKeyFor,
  INVOICE_STATUS_MAP,
  nextStatusAfterFailure,
  SUBSCRIPTION_STATUS_MAP,
  toIso,
} from "@/lib/paymongo-events";
import { resolveWebhookSecrets, verifyWebhookSignatureDetailed } from "@/lib/paymongo.server";

/**
 * PayMongo webhook receiver.
 *
 * - The raw request body is read as text FIRST and the HMAC-SHA256 signature is
 *   verified against PAYMONGO_WEBHOOK_SECRET before anything is parsed or
 *   persisted (requests are rejected when the secret is missing).
 * - Events are recorded by their PayMongo id, so replays are idempotent.
 * - Only ids, amounts and statuses are stored — never card data.
 * - Every recognised or unrecognised event answers 2xx quickly; only signature
 *   or payload failures answer 4xx.
 */

type PayMongoEvent = {
  data?: {
    id?: string;
    attributes?: {
      type?: string;
      data?: { id?: string; attributes?: Record<string, unknown> };
    };
  };
};

export const Route = createFileRoute("/api/public/webhooks/paymongo")({
  server: {
    handlers: {
      // Non-sensitive readiness probe (never reveals the secret itself).
      GET: async () =>
        Response.json({
          endpoint: "/api/public/webhooks/paymongo",
          method: "POST",
          signatureVerification: "hmac-sha256 (te/li)",
          webhookSecretConfigured: (() => {
            const w = resolveWebhookSecrets();
            return !!(w.test || w.live);
          })(),
        }),
      POST: async ({ request }) => {
        // 1. Raw body, untouched, for HMAC verification.
        const raw = await request.text();
        const secrets = resolveWebhookSecrets();
        const sig = await verifyWebhookSignatureDetailed(
          raw,
          request.headers.get("paymongo-signature"),
          { test: secrets.test, live: secrets.live },
          { toleranceSeconds: 600 },
        );
        if (!sig.valid || !sig.mode) return new Response("Invalid signature", { status: 401 });

        let event: PayMongoEvent;
        try {
          event = JSON.parse(raw) as PayMongoEvent;
        } catch {
          return new Response("Invalid payload", { status: 400 });
        }

        const eventId = event.data?.id;
        const type = event.data?.attributes?.type ?? "unknown";
        const resource = event.data?.attributes?.data;
        const attrs = (resource?.attributes ?? {}) as Record<string, any>;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as any;

        // Plan QR Ph checkouts (one-time, tenant-matched, idempotent).
        {
          const { processPlanQrPhEvent } = await import("@/lib/plan-qrph.server");
          const r = await processPlanQrPhEvent(admin, {
            signatureMode: sig.mode,
            eventId: eventId ?? null,
            type,
            resourceId: resource?.id ?? null,
            attrs,
            livemode: (event.data?.attributes as any)?.livemode,
          });
          if (r.handled) return new Response(`ok (${r.outcome})`);
        }

        // QR Ph invoice payments (separate from subscriptions). Settlement is
        // idempotent and only applies when the paid amount matches the QR.
        const intentId =
          (attrs["payment_intent_id"] as string | undefined) ??
          (type.startsWith("qrph") ? resource?.id : undefined);
        if (intentId) {
          const { data: qrRow } = await admin
            .from("qrph_payments")
            .select("id")
            .eq("payment_intent_id", intentId)
            .maybeSingle();
          if (qrRow) {
            if (type === "payment.paid") {
              const { error } = await admin.rpc("apply_qrph_payment", {
                _intent_id: intentId,
                _amount_centavos: Number(attrs["amount"] ?? 0),
                _payment_id: resource?.id ?? null,
              });
              if (error) {
                console.error("QR Ph settle failed", error);
                return new Response("error", { status: 500 });
              }
            } else if (type === "payment.failed" || type === "qrph.expired") {
              await admin
                .from("qrph_payments")
                .update({
                  status: type === "payment.failed" ? "failed" : "expired",
                  updated_at: new Date().toISOString(),
                })
                .eq("id", qrRow.id)
                .eq("status", "pending");
            }
            return new Response("ok");
          }
        }

        // 2. Idempotency: a repeated delivery hits the unique external_event_id.
        if (eventId) {
          const { data: seen } = await admin
            .from("subscription_events")
            .select("id")
            .eq("external_event_id", eventId)
            .maybeSingle();
          if (seen) return new Response("ok (duplicate)");
        }

        // 2b. One-time plan checkout paid -> activate / extend by the selected term months.
        if (type === "checkout_session.payment.paid" && resource?.id) {
          const meta = (attrs["metadata"] ?? {}) as Record<string, string>;
          const { data: co } = await admin
            .from("billing_checkouts")
            .select("*")
            .eq("paymongo_payment_intent_id", resource.id)
            .maybeSingle();
          if (
            !co ||
            co.status === "completed" ||
            co.status === "succeeded" ||
            meta["checkout_id"] !== co.id
          ) {
            return new Response("ok");
          }
          const payments = (attrs["payments"] ?? []) as { id: string; attributes?: any }[];
          const paidCentavos = payments.reduce((t, p) => t + Number(p.attributes?.amount ?? 0), 0);
          if (paidCentavos < Math.round(Number(co.amount) * 100)) {
            return new Response("ok (amount mismatch)");
          }
          const [{ data: existing }, { data: coPlan }] = await Promise.all([
            admin
              .from("subscriptions")
              .select("id, plan_id, current_period_end, status")
              .eq("business_id", co.business_id)
              .maybeSingle(),
            admin
              .from("subscription_plans")
              .select("id, slug, billing_interval")
              .eq("id", co.plan_id)
              .maybeSingle(),
          ]);
          const { termMonthsForPlan } = await import("@/lib/billing");
          const months = termMonthsForPlan(coPlan);
          const now = new Date();
          const prevEnd = existing?.current_period_end
            ? new Date(existing.current_period_end)
            : null;
          const base = existing?.plan_id === co.plan_id && prevEnd && prevEnd > now ? prevEnd : now;
          const end = new Date(base);
          end.setUTCMonth(end.getUTCMonth() + months);
          await admin.from("subscriptions").upsert(
            {
              business_id: co.business_id,
              plan_id: co.plan_id,
              status: "active",
              test_mode: co.test_mode,
              trial_ends_at: null,
              cancelled_at: null,
              cancel_at_period_end: false,
              pending_plan_id: null,
              pending_plan_effective_at: null,
              current_period_start: now.toISOString(),
              current_period_end: end.toISOString(),
            },
            { onConflict: "business_id" },
          );
          const { data: s2 } = await admin
            .from("subscriptions")
            .select("id, business_id, plan_id, status, current_period_start")
            .eq("business_id", co.business_id)
            .maybeSingle();
          await admin
            .from("billing_checkouts")
            .update({ status: "completed", completed_at: now.toISOString() })
            .eq("id", co.id);
          await admin.from("subscription_events").insert({
            subscription_id: s2?.id ?? null,
            business_id: co.business_id,
            event_type: type,
            external_event_id: eventId ?? null,
            payload: { checkout_id: co.id, amount: Number(co.amount), months },
          });
          await admin.from("billing_invoices").upsert(
            {
              business_id: co.business_id,
              subscription_id: s2?.id ?? null,
              external_invoice_id: `cs:${resource.id}`,
              amount: paidCentavos / 100,
              currency: "PHP",
              status: "paid",
              paid_at: now.toISOString(),
            },
            { onConflict: "external_invoice_id" },
          );
          if (s2 && (co.promo_code || co.promo_snapshot?.code)) {
            try {
              const { redeemCheckoutPromoSnapshot } = await import("@/lib/affiliate.server");
              await redeemCheckoutPromoSnapshot(admin, {
                checkoutId: co.id,
                promoCode: co.promo_code,
                promoSnapshot: co.promo_snapshot,
                businessId: co.business_id,
                subscriptionId: s2.id,
                planId: co.plan_id,
                planSlug: coPlan?.slug ?? "all_access_1m",
                fallbackAmount: Number(co.amount),
                userId: co.created_by ?? null,
                providerApplied: true,
              });
            } catch (e) {
              console.error("Promo redemption failed for checkout_session", co.id, e);
            }
          }
          if (s2) {
            const { recordCommissionForPayment, setReferralStatus } =
              await import("@/lib/affiliate.server");
            const snapDiscount =
              (co.promo_code || co.promo_snapshot?.code) &&
              Number.isFinite(Number(co.promo_snapshot?.discountAmount))
                ? Number(co.promo_snapshot.discountAmount)
                : undefined;
            await recordCommissionForPayment(admin, {
              businessId: co.business_id,
              subscriptionId: s2.id,
              collectedAmount: paidCentavos / 100,
              currency: "PHP",
              discountAmount: snapDiscount,
              externalReference: `checkout:${resource.id}`,
              cycleKey: `checkout:${co.id}`,
              sourceType: "payment",
            });
            await setReferralStatus(admin, co.business_id, "active");
          }
          return new Response("ok");
        }

        // 3. Locate the Daraven subscription this event belongs to.
        const subscriptionExternalId: string | undefined = type.startsWith("subscription.invoice")
          ? (attrs["subscription_id"] as string | undefined)
          : type.startsWith("subscription")
            ? resource?.id
            : (attrs["subscription_id"] as string | undefined);

        let sub: any = null;
        if (subscriptionExternalId) {
          const { data } = await admin
            .from("subscriptions")
            .select("id, business_id, plan_id, status, current_period_start")
            .eq("paymongo_subscription_id", subscriptionExternalId)
            .maybeSingle();
          sub = data;
        }

        const { error: eventError } = await admin.from("subscription_events").insert({
          subscription_id: sub?.id ?? null,
          business_id: sub?.business_id ?? null,
          event_type: type,
          external_event_id: eventId ?? null,
          payload: {
            type,
            resource_id: resource?.id ?? null,
            status: attrs["status"] ?? null,
            amount: attrs["amount"] ?? null,
          },
        });
        // Unique violation = concurrent duplicate delivery; still a success.
        if (eventError && (eventError as any).code === "23505") {
          return new Response("ok (duplicate)");
        }

        if (sub) {
          // 4a. Subscription lifecycle.
          const mapped = SUBSCRIPTION_STATUS_MAP[type];
          if (mapped) {
            await admin
              .from("subscriptions")
              .update({
                status: mapped,
                current_period_start: toIso(attrs["current_period_start"]) ?? undefined,
                current_period_end:
                  toIso(attrs["next_billing_schedule"]) ??
                  toIso(attrs["current_period_end"]) ??
                  undefined,
                cancelled_at: mapped === "cancelled" ? new Date().toISOString() : null,
              })
              .eq("id", sub.id);
          }

          // 4b. Subscription invoices.
          const invoiceStatus = INVOICE_STATUS_MAP[type];
          if (invoiceStatus && resource?.id) {
            const paid = invoiceStatus === "paid";
            await admin.from("billing_invoices").upsert(
              {
                business_id: sub.business_id,
                subscription_id: sub.id,
                external_invoice_id: resource.id,
                invoice_number:
                  (attrs["number"] as string) ?? (attrs["invoice_number"] as string) ?? null,
                amount: Number(attrs["amount"] ?? attrs["total"] ?? 0) / 100,
                currency: (attrs["currency"] as string) ?? "PHP",
                status: invoiceStatus,
                due_date: toIso(attrs["due_date"]) ?? null,
                paid_at: paid ? (toIso(attrs["paid_at"]) ?? new Date().toISOString()) : null,
              },
              { onConflict: "external_invoice_id" },
            );

            if (paid) {
              await admin
                .from("subscriptions")
                .update({ status: "active", cancelled_at: null })
                .eq("id", sub.id);
              // Affiliate engine: collected revenue -> commission ledger entry.
              const { recordCommissionForPayment } = await import("@/lib/affiliate.server");
              await recordCommissionForPayment(admin, {
                businessId: sub.business_id,
                subscriptionId: sub.id,
                collectedAmount: Number(attrs["amount"] ?? attrs["total"] ?? 0) / 100,
                currency: (attrs["currency"] as string) ?? "PHP",
                externalReference: `invoice:${resource.id}`,
                cycleKey: cycleKeyFor(sub, attrs, resource?.id),
                sourceType: "invoice",
              });
            }

            if (invoiceStatus === "void") {
              const { reverseCommissionFor } = await import("@/lib/affiliate.server");
              await reverseCommissionFor(admin, `invoice:${resource.id}`, "Invoice voided");
            }

            if (invoiceStatus === "payment_failed") {
              // Retries are handled by PayMongo; we escalate past_due -> unpaid
              // on a second failure. Tenant data is never removed.
              const next = nextStatusAfterFailure(sub.status);
              await admin.from("subscriptions").update({ status: next }).eq("id", sub.id);
            }
          }

          // 4c. Refunds / reversals clawback the matching commission entry.
          if (
            type.startsWith("payment.refunded") ||
            type.startsWith("payment.reversed") ||
            type.startsWith("refund.")
          ) {
            const { reverseCommissionFor } = await import("@/lib/affiliate.server");
            const paymentRef = (attrs["payment_id"] as string) ?? resource?.id;
            const invoiceRef = attrs["invoice_id"] as string | undefined;
            if (paymentRef)
              await reverseCommissionFor(admin, `payment:${paymentRef}`, "Payment refunded");
            if (invoiceRef)
              await reverseCommissionFor(admin, `invoice:${invoiceRef}`, "Payment refunded");
            if (paymentRef) {
              await admin
                .from("subscription_payments")
                .update({ status: "refunded" })
                .eq("paymongo_payment_id", paymentRef);
            }
          } else if (type.startsWith("payment.")) {
            // 4d. Individual payments.
            const paid = type === "payment.paid";
            const { data: paymentRow } = await admin
              .from("subscription_payments")
              .upsert(
                {
                  business_id: sub.business_id,
                  subscription_id: sub.id,
                  paymongo_payment_id: resource?.id ?? null,
                  amount: Number(attrs["amount"] ?? 0) / 100,
                  currency: (attrs["currency"] as string) ?? "PHP",
                  status: paid ? "paid" : "failed",
                  paid_at: paid ? new Date().toISOString() : null,
                  failure_reason: paid
                    ? null
                    : ((attrs["last_payment_error"] as string) ?? "Payment failed"),
                },
                { onConflict: "paymongo_payment_id" },
              )
              .select("id")
              .maybeSingle();
            if (paid) {
              await admin
                .from("subscriptions")
                .update({ status: "active", cancelled_at: null })
                .eq("id", sub.id);
              // The cycle key is shared with the invoice path, so a cycle can
              // never be commissioned twice regardless of event ordering or
              // whether PayMongo links the payment to an invoice.
              const { recordCommissionForPayment } = await import("@/lib/affiliate.server");
              await recordCommissionForPayment(admin, {
                businessId: sub.business_id,
                subscriptionId: sub.id,
                paymentId: paymentRow?.id ?? null,
                collectedAmount: Number(attrs["amount"] ?? 0) / 100,
                currency: (attrs["currency"] as string) ?? "PHP",
                externalReference: `payment:${resource?.id}`,
                cycleKey: cycleKeyFor(sub, attrs, (attrs["invoice_id"] as string) ?? null),
                sourceType: "payment",
              });
            } else {
              const next = nextStatusAfterFailure(sub.status);
              await admin.from("subscriptions").update({ status: next }).eq("id", sub.id);
            }
          }

          // 4e. Referral status mirrors the subscription lifecycle.
          {
            const { setReferralStatus } = await import("@/lib/affiliate.server");
            const mappedStatus = SUBSCRIPTION_STATUS_MAP[type];
            if (mappedStatus === "cancelled")
              await setReferralStatus(admin, sub.business_id, "cancelled");
            else if (mappedStatus === "past_due")
              await setReferralStatus(admin, sub.business_id, "past_due");
          }
        }

        // 5. Unrecognised events are acknowledged so PayMongo stops retrying.
        return new Response("ok");
      },
    },
  },
});
