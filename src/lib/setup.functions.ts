/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readServerSupabaseEnv } from "@/lib/env";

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
  referralCode: z.string().trim().max(64).nullish(),
});

export type CompleteShopSetupServerResult =
  | {
      ok: true;
      useClientFallback: false;
      businessId: string;
      createdNew: boolean;
      warnings?: string[];
    }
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
    const { url, serviceRoleKey } = readServerSupabaseEnv();
    if (!url || !serviceRoleKey) {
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
    let metadataReferralCode: string | null =
      typeof (context.claims as Record<string, any> | undefined)?.user_metadata?.referral_code ===
      "string"
        ? (context.claims as Record<string, any>).user_metadata.referral_code
        : null;

    if (!userEmail || (!data.referralCode && !metadataReferralCode)) {
      const { data: userRes } = await context.supabase.auth
        .getUser()
        .catch(() => ({ data: { user: null } }));
      userEmail = userEmail ?? userRes?.user?.email ?? null;
      if (
        !metadataReferralCode &&
        typeof userRes?.user?.user_metadata?.referral_code === "string"
      ) {
        metadataReferralCode = userRes.user.user_metadata.referral_code;
      }
    }

    const result = await performServerShopSetup(
      supabaseAdmin as any,
      context.userId,
      userEmail,
      {
        ...data,
        packCountryCode: data.packCountryCode,
        referralCode: data.referralCode || metadataReferralCode || null,
      },
      context.supabase as any,
    );

    return {
      ok: true,
      useClientFallback: false,
      businessId: result.businessId,
      createdNew: result.createdNew,
      ...(result.warnings?.length ? { warnings: result.warnings } : {}),
    };
  });
