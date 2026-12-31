import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/webhooks/paymongo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawBody = await request.text();
        const signatureHeader = request.headers.get("paymongo-signature");
        const { resolveWebhookSecrets, verifyWebhookSignatureDetailed } =
          await import("@/lib/paymongo.server");
        const secrets = resolveWebhookSecrets();
        if (!secrets.test && !secrets.live) {
          return Response.json(
            { ok: false, error: "PayMongo webhook secret is not configured." },
            { status: 503 },
          );
        }

        const check = await verifyWebhookSignatureDetailed(rawBody, signatureHeader, secrets);
        if (!check.valid || !check.mode) {
          return Response.json(
            { ok: false, error: "Invalid PayMongo webhook signature." },
            { status: 401 },
          );
        }

        let payload: {
          data?: {
            id?: string;
            attributes?: {
              type?: string;
              livemode?: boolean;
              data?: { id?: string; type?: string; attributes?: Record<string, unknown> };
            };
          };
        };
        try {
          payload = JSON.parse(rawBody);
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
        }

        const attrs = payload.data?.attributes;
        if (!attrs?.type) {
          return Response.json(
            { ok: false, error: "Missing webhook event type." },
            { status: 400 },
          );
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { processWebhookEvent } = await import("@/lib/billing.server");
        const outcome = await processWebhookEvent(supabaseAdmin, {
          eventId: payload.data?.id ?? null,
          type: attrs.type,
          livemode: typeof attrs.livemode === "boolean" ? attrs.livemode : null,
          resource: attrs.data ?? null,
          signatureMode: check.mode,
        });

        return Response.json({ ok: true, ...outcome });
      },
    },
  },
});
