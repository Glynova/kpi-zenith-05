/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { CreatePoGmailDraftResult, GmailConnectorStatus } from "@/lib/gmail-connector.server";

export const getGmailConnectorStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GmailConnectorStatus> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getUserGmailConnectorStatus } = await import("@/lib/gmail-connector.server");
    return getUserGmailConnectorStatus(supabaseAdmin as any, context.userId);
  });

export const saveGmailBrokerConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        providerToken: z.string().max(4096).nullable().optional(),
        providerRefreshToken: z.string().max(4096).nullable().optional(),
        googleEmail: z.string().email().max(320).nullable().optional(),
        scope: z.string().max(1024).nullable().optional(),
        useGatewayProbe: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<GmailConnectorStatus> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { saveUserGmailBrokerConnection } = await import("@/lib/gmail-connector.server");
    return saveUserGmailBrokerConnection(supabaseAdmin as any, {
      userId: context.userId,
      providerToken: data.providerToken ?? null,
      providerRefreshToken: data.providerRefreshToken ?? null,
      googleEmail: data.googleEmail ?? null,
      scope: data.scope ?? null,
      useGatewayProbe: Boolean(data.useGatewayProbe),
    });
  });

export const disconnectGmailBrokerConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: true }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { disconnectUserGmailConnection } = await import("@/lib/gmail-connector.server");
    return disconnectUserGmailConnection(supabaseAdmin as any, context.userId);
  });

export const createPoGmailDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        poId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<CreatePoGmailDraftResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { createPoGmailDraftOnServer } = await import("@/lib/gmail-connector.server");
    return createPoGmailDraftOnServer(supabaseAdmin as any, context.supabase as any, {
      userId: context.userId,
      businessId: data.businessId,
      poId: data.poId,
    });
  });
