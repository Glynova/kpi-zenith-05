import { createFileRoute } from "@tanstack/react-router";

import { isAllAccessSlug } from "@/lib/billing";
import { capturePayPalCheckoutOrder, verifyPayPalWebhookSignature } from "@/lib/paypal.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/webhooks/paypal")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let event: {
          id?: string;
          event_type?: string;
          resource?: {
            id?: string;
            custom_id?: string;
            supplementary_data?: { related_ids?: { order_id?: string } };
          };
        };
        try {
          event = (await request.json()) as typeof event;
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
        }

        const verification = await verifyPayPalWebhookSignature(request.headers, event);
        if (!verification.valid) {
          return Response.json(
            { ok: false, error: verification.reason },
            { status: verification.status },
          );
        }

        if (event.event_type !== "PAYMENT.CAPTURE.COMPLETED") {
          return Response.json({ ok: true, ignored: true });
        }

        const orderId =
          event.resource?.supplementary_data?.related_ids?.order_id ?? event.resource?.id ?? null;
        if (!orderId) {
          return Response.json({ ok: true, ignored: true });
        }

        const admin = supabaseAdmin as unknown as {
          from: (table: string) => {
            select: (cols: string) => {
              eq: (
                col: string,
                val: string,
              ) => {
                maybeSingle: () => Promise<{
                  data: {
                    business_id?: string;
                    user_id?: string | null;
                    plan_id?: string | null;
                  } | null;
                  error: { message: string } | null;
                }>;
              };
            };
          };
        };

        const { data: checkout } = await admin
          .from("billing_checkouts")
          .select("business_id, user_id, plan_id")
          .eq("external_checkout_id", orderId)
          .maybeSingle();

        if (!checkout?.business_id || !checkout.plan_id) {
          return Response.json({ ok: true, unmatched: true });
        }

        const { data: planRow } = await admin
          .from("subscription_plans")
          .select("slug")
          .eq("id", checkout.plan_id)
          .maybeSingle();

        const planSlug =
          planRow && typeof (planRow as { slug?: unknown }).slug === "string"
            ? (planRow as { slug: string }).slug
            : "";

        if (!isAllAccessSlug(planSlug)) {
          return Response.json(
            { ok: false, error: "Unknown subscription plan for PayPal checkout." },
            { status: 500 },
          );
        }

        try {
          await capturePayPalCheckoutOrder(supabaseAdmin, {
            businessId: checkout.business_id,
            userId: checkout.user_id ?? null,
            orderId,
            planSlug,
          });
          return Response.json({ ok: true, processed: true });
        } catch (err) {
          console.error("[paypal-webhook] capture failed:", err);
          return Response.json(
            { ok: false, error: err instanceof Error ? err.message : "Capture failed." },
            { status: 500 },
          );
        }
      },
    },
  },
});
