/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ALL_ACCESS_SLUGS } from "@/lib/billing";
import { capturePayPalCheckoutOrder, createPayPalCheckoutOrder } from "./paypal.server";

async function assertBillingAdmin(supabase: any, userId: string, businessId: string) {
  const { data, error } = await supabase
    .from("user_businesses")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !["owner", "admin"].includes(data.role)) {
    throw new Error("Only owners and admins can manage billing");
  }
}

export const createPayPalOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        planSlug: z.enum(ALL_ACCESS_SLUGS),
        planName: z.string().min(1).optional(),
        usdTotal: z.number().positive().optional(),
        promoCode: z.string().max(40).optional(),
        returnUrl: z.string().url(),
        cancelUrl: z.string().url(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertBillingAdmin(context.supabase as any, context.userId, data.businessId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return createPayPalCheckoutOrder(supabaseAdmin as any, {
      businessId: data.businessId,
      userId: context.userId,
      planSlug: data.planSlug,
      planName: data.planName,
      promoCode: data.promoCode ?? null,
      returnUrl: data.returnUrl,
      cancelUrl: data.cancelUrl,
    });
  });

export const capturePayPalOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        orderId: z.string().min(4).max(64),
        planSlug: z.enum(ALL_ACCESS_SLUGS),
        usdTotal: z.number().positive().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertBillingAdmin(context.supabase as any, context.userId, data.businessId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return capturePayPalCheckoutOrder(supabaseAdmin as any, {
      businessId: data.businessId,
      userId: context.userId,
      orderId: data.orderId,
      planSlug: data.planSlug,
    });
  });
