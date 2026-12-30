import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readServerSupabaseEnv } from "@/lib/env";
import type { StaffPinVerifyResult } from "@/lib/staff-pins";

const BusinessIdInputSchema = z.object({
  businessId: z.string().uuid(),
});

const SetStaffPinFallbackInputSchema = z.object({
  businessId: z.string().uuid(),
  employeeId: z.string().uuid(),
  pin: z.string().trim().max(6).nullable(),
});

const VerifyStaffPinFallbackInputSchema = z.object({
  businessId: z.string().uuid(),
  pin: z.string().trim().min(1).max(6),
  requiredRoles: z.array(z.string()).nullable().optional(),
  employeeId: z.string().uuid().nullable().optional(),
});

export const getStaffPinStatusesFallback = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => BusinessIdInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { runGetStaffPinStatusesFallback } = await import("@/lib/staff-pins.server");
    const { serviceRoleKey } = readServerSupabaseEnv();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return runGetStaffPinStatusesFallback(
      {
        db: serviceRoleKey ? supabaseAdmin : context.supabase,
        userClient: context.supabase,
        userId: context.userId,
        hasAdminConfig: Boolean(serviceRoleKey),
      },
      data,
    );
  });

export const setStaffPinFallback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SetStaffPinFallbackInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { runSetStaffPinFallback } = await import("@/lib/staff-pins.server");
    const { serviceRoleKey } = readServerSupabaseEnv();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return runSetStaffPinFallback(
      {
        db: serviceRoleKey ? supabaseAdmin : context.supabase,
        userClient: context.supabase,
        userId: context.userId,
        hasAdminConfig: Boolean(serviceRoleKey),
      },
      data,
    );
  });

export const verifyStaffPinFallback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => VerifyStaffPinFallbackInputSchema.parse(input))
  .handler(async ({ data, context }): Promise<StaffPinVerifyResult> => {
    const { runVerifyStaffPinFallback } = await import("@/lib/staff-pins.server");
    const { serviceRoleKey } = readServerSupabaseEnv();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return runVerifyStaffPinFallback(
      {
        db: serviceRoleKey ? supabaseAdmin : context.supabase,
        userClient: context.supabase,
        userId: context.userId,
        hasAdminConfig: Boolean(serviceRoleKey),
      },
      data,
    );
  });
