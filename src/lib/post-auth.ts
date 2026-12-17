import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import type { AppRole } from "@/lib/permissions";
import { isRegularTimeClockOnly } from "@/lib/staff-auth";
import { getLocalPreviewAuthSession, loadLocalPreviewShop } from "@/lib/tax/local-fallback";
import { BUSINESS_STORAGE_KEY } from "@/lib/tenant-isolation";

/**
 * Where a signed-in user should land:
 * - `/onboarding` if they do not belong to any active business yet
 * - `/time-clock` when the signed-in member has the `Regular` staff role
 * - `/cashier-home` when the active member role is `cashier`
 * - `/dashboard` otherwise (expired subscriptions enter read-only workspace mode with a Billing banner)
 */
export async function postAuthDestination(): Promise<
  "/cashier-home" | "/time-clock" | "/dashboard" | "/onboarding" | "/billing"
> {
  if (!hasConfiguredSupabaseEnv()) {
    const previewAuth = getLocalPreviewAuthSession();
    if (!previewAuth.onboardingCompleted) return "/onboarding";
    const previewShop = loadLocalPreviewShop();
    const emailKey = String(previewAuth.email ?? "")
      .trim()
      .toLowerCase();
    const matchedStaff = (previewShop.staff ?? []).find(
      (s) =>
        (previewAuth.userId && s.userId === previewAuth.userId) ||
        (emailKey && s.email.trim().toLowerCase() === emailKey),
    );
    if (
      isRegularTimeClockOnly({
        workspaceRole: (previewAuth.role as AppRole | undefined) ?? null,
        staffRole: matchedStaff?.role,
      })
    ) {
      return "/time-clock";
    }
    return previewAuth.role === "cashier" ? "/cashier-home" : "/dashboard";
  }

  try {
    let userId: string | null = null;
    let userEmail: string | null = null;
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user?.id) {
      userId = data.user.id;
      userEmail = data.user.email ?? null;
    } else if (typeof supabase.auth.getSession === "function") {
      const sessionRes = await supabase.auth
        .getSession()
        .catch(() => ({ data: { session: null } }));
      userId = sessionRes.data.session?.user?.id ?? null;
      userEmail = sessionRes.data.session?.user?.email ?? null;
    }
    if (!userId) return "/onboarding";

    const { data: memberships, error: memberErr } = await db
      .from("user_businesses")
      .select("business_id, role, businesses(*)")
      .eq("user_id", userId)
      .eq("status", "active");
    const activeMemberships = (
      (memberships ?? []) as Array<{
        business_id: string;
        role?: string | null;
        businesses?: { id?: string; status?: string | null } | null;
      }>
    ).filter((m) => m.businesses?.id && m.businesses?.status !== "deactivated");
    if (memberErr || !activeMemberships.length) return "/onboarding";

    let savedId: string | null = null;
    try {
      savedId =
        typeof window !== "undefined" ? window.localStorage.getItem(BUSINESS_STORAGE_KEY) : null;
    } catch {
      savedId = null;
    }
    const activeMembership =
      (savedId ? activeMemberships.find((m) => m.business_id === savedId) : null) ??
      activeMemberships[0];

    if (activeMembership?.role === "cashier") {
      return "/cashier-home";
    }

    if (activeMembership?.business_id) {
      try {
        const { data: empRow } = await db
          .from("employees")
          .select("position")
          .eq("business_id", activeMembership.business_id)
          .eq("user_id", userId)
          .maybeSingle();
        let position = empRow?.position ? String(empRow.position) : null;
        if (!position && userEmail) {
          const { data: empByEmail } = await db
            .from("employees")
            .select("position")
            .eq("business_id", activeMembership.business_id)
            .ilike("email", userEmail.trim())
            .maybeSingle();
          position = empByEmail?.position ? String(empByEmail.position) : null;
        }
        if (
          isRegularTimeClockOnly({
            workspaceRole: (activeMembership.role as AppRole | undefined) ?? null,
            staffRole: position,
          })
        ) {
          return "/time-clock";
        }
      } catch {
        // non-fatal; fall back to default route
      }
    }

    return "/dashboard";
  } catch {
    return "/onboarding";
  }
}
