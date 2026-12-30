/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute } from "@tanstack/react-router";

/**
 * PayPal webhook receiver endpoint at /api/public/webhooks/paypal.
 */
export const Route = createFileRoute("/api/public/webhooks/paypal")({
  server: {
    handlers: {
      GET: async () =>
        Response.json({
          endpoint: "/api/public/webhooks/paypal",
          method: "POST",
          status: "active",
        }),
      POST: async ({ request }) => {
        const raw = await request.text();
        let event: any;
        try {
          event = JSON.parse(raw);
        } catch {
          return new Response("Invalid payload", { status: 400 });
        }

        const eventType = event.event_type;
        const resource = event.resource;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as any;

        // If payment capture completed for an order with a custom_id (checkout_id)
        if (eventType === "PAYMENT.CAPTURE.COMPLETED" && resource) {
          const customId = resource.custom_id || resource.supplementary_data?.related_ids?.order_id;
          const orderId = resource.supplementary_data?.related_ids?.order_id || resource.id;

          if (customId) {
            const { data: checkout } = await admin
              .from("billing_checkouts")
              .select("*")
              .eq("id", customId)
              .maybeSingle();

            if (checkout && checkout.status !== "succeeded") {
              const { capturePayPalCheckoutOrder } = await import("@/lib/paypal.server");
              try {
                await capturePayPalCheckoutOrder(admin, {
                  businessId: checkout.business_id,
                  userId: checkout.created_by ?? null,
                  orderId: orderId,
                  planSlug: "all_access_1m",
                });
              } catch (err) {
                console.error("Automated PayPal webhook capture failed", err);
              }
            }
          }
        }

        return new Response("ok");
      },
    },
  },
});
