/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  createPayPalOrder as serverCreateOrder,
  capturePayPalOrder as serverCaptureOrder,
} from "./paypal.server";
import { upsertBusinessSubscription } from "./billing.server";

export const createPayPalOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        planSlug: z.string().min(1),
        planName: z.string().min(1),
        usdTotal: z.number().positive(),
        returnUrl: z.string().url(),
        cancelUrl: z.string().url(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: canWrite, error: permErr } = await supabase.rpc("can_write_business", {
      _business_id: data.businessId,
    });
    if (permErr) throw new Error(permErr.message);
    if (!canWrite) throw new Error("You don't have permission to manage billing");

    const result = await serverCreateOrder({
      amountUsd: data.usdTotal,
      returnUrl: data.returnUrl,
      cancelUrl: data.cancelUrl,
      planName: data.planName,
    });

    return result;
  });

export const capturePayPalOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        orderId: z.string().min(1),
        planSlug: z.string().min(1),
        usdTotal: z.number().positive(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: canWrite, error: permErr } = await supabase.rpc("can_write_business", {
      _business_id: data.businessId,
    });
    if (permErr) throw new Error(permErr.message);
    if (!canWrite) throw new Error("You don't have permission to manage billing");

    const captureRes = await serverCaptureOrder(data.orderId);
    if (captureRes.status !== "COMPLETED") {
      throw new Error(`PayPal order not completed. Status: ${captureRes.status}`);
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    // Activate subscription in DB upon successful capture
    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

    await upsertBusinessSubscription(admin, {
      businessId: data.businessId,
      planSlug: data.planSlug,
      status: "active",
      currentPeriodStart: now.toISOString(),
      currentPeriodEnd: periodEnd,
      provider: "paypal",
      providerSubscriptionId: captureRes.id,
    });

    return { success: true, captureId: captureRes.id };
  });
