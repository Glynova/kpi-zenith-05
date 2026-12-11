import { supabase } from "@/integrations/supabase/client";
import { hasEntitledSubscriptionRow } from "@/lib/billing";
import { db } from "@/lib/db";
import { BUSINESS_STORAGE_KEY } from "@/lib/tenant-isolation";

/**
 * Where a signed-in user should land:
 * - `/onboarding` if they do not belong to any active business yet
 * - `/billing` if their active business has no active trial or paid plan
 * - `/dashboard` otherwise
 */
export async function postAuthDestination(): Promise<"/dashboard" | "/onboarding" | "/billing"> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return "/onboarding";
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

  let storedBusinessId: string | null = null;
  try {
    storedBusinessId =
      typeof window !== "undefined" ? window.localStorage.getItem(BUSINESS_STORAGE_KEY) : null;
  } catch {
    storedBusinessId = null;
  }

  const targetBusinessId =
    activeMemberships.find((m) => String(m.business_id) === storedBusinessId)?.business_id ??
    activeMemberships[0].business_id;

  const { data: sub, error: subErr } = await db
    .from("subscriptions")
    .select("status, trial_ends_at")
    .eq("business_id", targetBusinessId)
    .maybeSingle();

  if (!subErr && !hasEntitledSubscriptionRow(sub)) {
    return "/billing";
  }

  return "/dashboard";
}
