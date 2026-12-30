/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute } from "@tanstack/react-router";

import { ALL_ACCESS_SLUGS, DEFAULT_ALL_ACCESS_SLUG, type AllAccessSlug } from "@/lib/billing";
import { isPayPalWebhookConfigured, verifyPayPalWebhookSignature } from "@/lib/paypal.server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isAllAccessSlug(value: unknown): value is AllAccessSlug {
  return typeof value === "string" && (ALL_ACCESS_SLUGS as readonly string[]).includes(value);
}

/**
 * PayPal webhook receiver endpoint at /api/public/webhooks/paypal.
 *
 * - Reads raw JSON payload and verifies the cryptographic signature via PayPal's
 *   official `/v1/notifications/verify-webhook-signature` endpoint before mutating state.
 * - Resolves the actual selected subscription plan from the stored checkout record
 *   (preserving all existing prices, terms, and promos unchanged).
 */
export const Route = createFileRoute("/api/public/webhooks/paypal")({
  server: {
    handlers: {
      GET: async () =>
        Response.json({
          endpoint: "/api/public/webhooks/paypal",
          method: "POST",
          status: "active",
          signatureVerification: "paypal-verify-webhook-signature",
          webhookIdConfigured: isPayPalWebhookConfigured(),
        }),
      POST: async ({ request }) => {
        const raw = await request.text();
        let event: any;
        try {
          event = JSON.parse(raw);
        } catch {
          return new Response("Invalid payload", { status: 400 });
        }

        const verification = await verifyPayPalWebhookSignature(request.headers, event);
        if (!verification.valid) {
          return new Response(verification.reason, { status: verification.status });
        }

        const eventType = String(event?.event_type ?? "");
        const resource = event?.resource;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as any;

        if (eventType === "PAYMENT.CAPTURE.COMPLETED" && resource) {
          const customId =
            typeof resource.custom_id === "string" ? resource.custom_id.trim() : null;
          const relatedOrderId =
            typeof resource.supplementary_data?.related_ids?.order_id === "string"
              ? resource.supplementary_data.related_ids.order_id.trim()
              : null;
          const orderId =
            relatedOrderId || (typeof resource.id === "string" ? resource.id.trim() : "");

          let checkout: any = null;
          if (customId && UUID_RE.test(customId)) {
            const { data } = await admin
              .from("billing_checkouts")
              .select("*")
              .eq("id", customId)
              .maybeSingle();
            checkout = data ?? null;
          }
          if (!checkout && orderId) {
            const { data } = await admin
              .from("billing_checkouts")
              .select("*")
              .eq("paymongo_payment_intent_id", `paypal:${orderId}`)
              .maybeSingle();
            checkout = data ?? null;
          }

          if (checkout && checkout.status !== "succeeded" && orderId) {
            let resolvedPlanSlug: AllAccessSlug = DEFAULT_ALL_ACCESS_SLUG;
            if (checkout.plan_id) {
              const { data: planRow } = await admin
                .from("subscription_plans")
                .select("slug")
                .eq("id", checkout.plan_id)
                .maybeSingle();
              if (isAllAccessSlug(planRow?.slug)) {
                resolvedPlanSlug = planRow.slug;
              }
            }

            const { capturePayPalCheckoutOrder } = await import("@/lib/paypal.server");
            try {
              await capturePayPalCheckoutOrder(admin, {
                businessId: checkout.business_id,
                userId: checkout.created_by ?? null,
                orderId,
                planSlug: resolvedPlanSlug,
              });
            } catch (err) {
              console.error("Automated PayPal webhook capture failed", err);
              return new Response("Capture failed", { status: 500 });
            }
          }
        }

        return new Response("ok");
      },
    },
  },
});
