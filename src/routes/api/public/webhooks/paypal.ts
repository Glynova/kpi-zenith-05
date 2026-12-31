import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/webhooks/paypal")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let webhookEvent: Record<string, unknown>;
        try {
          webhookEvent = (await request.json()) as Record<string, unknown>;
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
        }

        const { verifyPayPalWebhookSignature } = await import("@/lib/paypal.server");
        const verification = await verifyPayPalWebhookSignature(request.headers, webhookEvent);
        if (!verification.valid) {
          return Response.json(
            { ok: false, error: verification.reason },
            { status: verification.status },
          );
        }

        return Response.json({
          ok: true,
          eventType: typeof webhookEvent.event_type === "string" ? webhookEvent.event_type : null,
        });
      },
    },
  },
});
