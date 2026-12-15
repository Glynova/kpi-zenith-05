/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readServerEnv } from "@/lib/env";

const TAX_STATUS_VALUES = [
  "vat_registered",
  "non_vat",
  "exempt",
  "gst_registered",
  "sales_tax_registered",
  "other",
  "non_gst",
  "not_collecting",
  "not_registered",
] as const;

const shopSetupSchema = z.object({
  dbType: z.string().min(1).max(60),
  shopName: z.string().trim().min(1, "Enter your shop name.").max(160),
  country: z.string().trim().min(2).max(8),
  countryName: z.string().trim().min(1).max(160),
  packCountryCode: z.string().trim().min(2).max(8),
  taxStatus: z.enum(TAX_STATUS_VALUES),
  currencyCode: z.string().trim().min(3).max(8),
  timezone: z.string().trim().min(1).max(120),
  city: z.string().trim().max(240),
  multiShop: z.boolean().default(false),
  createNew: z.boolean().optional(),
  businessId: z.string().uuid().nullish(),
});

export type CompleteShopSetupServerResult =
  | { ok: true; useClientFallback: false; businessId: string; createdNew: boolean }
  | { ok: false; useClientFallback: true };

/**
 * Completes onboarding shop setup on the server when SUPABASE_SERVICE_ROLE_KEY is available.
 * Returns `{ useClientFallback: true }` when server admin credentials are not configured so
 * client-only deployments continue cleanly.
 */
export const completeShopSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => shopSetupSchema.parse(raw))
  .handler(async ({ data, context }): Promise<CompleteShopSetupServerResult> => {
    if (!readServerEnv("SUPABASE_URL") || !readServerEnv("SUPABASE_SERVICE_ROLE_KEY")) {
      return { ok: false, useClientFallback: true };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { performServerShopSetup } = await import("@/lib/setup.server");

    if (!data.createNew && data.businessId) {
      const { data: onboarding } = await (supabaseAdmin as any)
        .from("business_onboarding")
        .select("completed")
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (onboarding?.completed) {
        const { assertServerActiveSubscription } = await import("@/lib/subscription-guard.server");
        await assertServerActiveSubscription(supabaseAdmin as any, data.businessId);
      }
    }

    let userEmail: string | null =
      typeof context.claims?.email === "string" ? context.claims.email : null;
    if (!userEmail) {
      const { data: userRes } = await context.supabase.auth
        .getUser()
        .catch(() => ({ data: { user: null } }));
      userEmail = userRes?.user?.email ?? null;
    }

    const result = await performServerShopSetup(
      supabaseAdmin as any,
      context.userId,
      userEmail,
      {
        ...data,
        packCountryCode: data.packCountryCode,
      },
      context.supabase as any,
    );

    return {
      ok: true,
      useClientFallback: false,
      businessId: result.businessId,
      createdNew: result.createdNew,
    };
  });
