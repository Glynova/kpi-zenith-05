import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { BUSINESS_STORAGE_KEY } from "@/lib/tenant-isolation";

/**
 * Where a signed-in user should land:
 * - `/onboarding` if they do not belong to any active business yet
 * - `/dashboard` otherwise (expired subscriptions enter read-only workspace mode with a Billing banner)
 */
export async function postAuthDestination(): Promise<"/dashboard" | "/onboarding" | "/billing"> {
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return "/onboarding";
    const { data: memberships, error: memberErr } = await db
      .from("user_businesses")
      .select("business_id, businesses(*)")
      .eq("user_id", data.user.id)
      .eq("status", "active");
    const activeMemberships = (
      (memberships ?? []) as Array<{
        business_id: string;
        businesses?: { id?: string; status?: string | null } | null;
      }>
    ).filter((m) => m.businesses?.id && m.businesses?.status !== "deactivated");
    if (memberErr || !activeMemberships.length) return "/onboarding";

    void BUSINESS_STORAGE_KEY;
    return "/dashboard";
  } catch {
    return "/onboarding";
  }
}
