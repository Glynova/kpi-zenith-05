import { createFileRoute } from "@tanstack/react-router";

import { processWebhookEvent } from "@/lib/billing.server";
import { resolveWebhookSecrets, verifyWebhookSignatureDetailed } from "@/lib/paymongo.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/webhooks/paymongo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawBody = await request.text();
        const sigHeader = request.headers.get("paymongo-signature");
        const secrets = resolveWebhookSecrets();

        if (!secrets.test && !secrets.live) {
          return Response.json(
            { ok: false, error: "PayMongo webhook secrets are not configured." },
            { status: 503 },
          );
        }

        const check = await verifyWebhookSignatureDetailed(rawBody, sigHeader, secrets, {
          toleranceSeconds: 300,
        });
        if (!check.valid || !check.mode) {
          return Response.json({ ok: false, error: "Invalid webhook signature." }, { status: 401 });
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
          payload = JSON.parse(rawBody) as typeof payload;
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
        }

        const attrs = payload.data?.attributes;
        if (!attrs?.type) {
          return Response.json({ ok: true, ignored: true });
        }

        const outcome = await processWebhookEvent(supabaseAdmin as never, {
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
