import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { getLocalPreviewAuthSession } from "@/lib/tax/local-fallback";
import { BUSINESS_STORAGE_KEY } from "@/lib/tenant-isolation";

/**
 * Where a signed-in user should land:
 * - `/onboarding` if they do not belong to any active business yet
 * - `/dashboard` otherwise (expired subscriptions enter read-only workspace mode with a Billing banner)
 */
export async function postAuthDestination(): Promise<"/dashboard" | "/onboarding" | "/billing"> {
  if (!hasConfiguredSupabaseEnv()) {
    const previewAuth = getLocalPreviewAuthSession();
    return previewAuth.onboardingCompleted ? "/dashboard" : "/onboarding";
  }

  try {
    let userId: string | null = null;
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user?.id) {
      userId = data.user.id;
    } else if (typeof supabase.auth.getSession === "function") {
      const sessionRes = await supabase.auth
        .getSession()
        .catch(() => ({ data: { session: null } }));
      userId = sessionRes.data.session?.user?.id ?? null;
    }
    if (!userId) return "/onboarding";

    const { data: memberships, error: memberErr } = await db
      .from("user_businesses")
      .select("business_id, businesses(*)")
      .eq("user_id", userId)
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
