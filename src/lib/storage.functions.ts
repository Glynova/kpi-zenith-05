/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Authenticated server helper that verifies active membership in the caller's
 * business workspace and ensures both private Supabase Storage buckets exist
 * (`product-images` and `backups`). Never exposes service-role keys.
 */
export const ensureProductImagesBucket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { assertSupabaseAdminReady } = await import("@/lib/supabase-recovery.server");
    assertSupabaseAdminReady();

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;

    // Verify caller is an active member of the requested workspace before provisioning buckets.
    const { data: membership, error: memberErr } = await admin
      .from("user_businesses")
      .select("role, status")
      .eq("business_id", data.businessId)
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();

    if (memberErr) {
      throw new Error("Could not verify workspace membership.");
    }
    if (!membership || membership.role === "auditor") {
      throw new Error("Forbidden: active write access to this business is required.");
    }

    const { ensureRequiredStorageBuckets } = await import("@/lib/storage.server");
    const result = await ensureRequiredStorageBuckets(admin);
    return { ok: true, ensured: result.ensured, created: result.created };
  });
