import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { resolveAuthUserWithOfflineFallback } from "@/lib/offline-resilience";
import {
  isLikelyOfflineError,
  isNavigatorOnline,
  loadLatestOfflineSnapshotForUser,
  loadOfflineAuthUser,
  saveOfflineAuthUser,
  withOfflineTimeout,
} from "@/lib/offline-store";
import type { AppRole } from "@/lib/permissions";
import { isRegularTimeClockOnly } from "@/lib/staff-auth";
import { getLocalPreviewAuthSession, loadLocalPreviewShop } from "@/lib/tax/local-fallback";
import { BUSINESS_STORAGE_KEY } from "@/lib/tenant-isolation";

type MembershipPreview = {
  business_id: string;
  role?: string | null;
  businesses?: { id?: string; status?: string | null } | null;
};

function resolveSavedBusinessId(): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(BUSINESS_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

async function resolveDestinationFromOfflineSnapshot(
  userId: string,
): Promise<"/cashier-home" | "/time-clock" | "/dashboard" | null> {
  const snap = await loadLatestOfflineSnapshotForUser(userId).catch(() => null);
  const memberships = ((snap?.memberships ?? []) as MembershipPreview[]).filter(
    (m) => m.businesses?.id && m.businesses?.status !== "deactivated",
  );
  const savedId = resolveSavedBusinessId();
  const activeMembership =
    (savedId ? memberships.find((m) => m.business_id === savedId) : null) ?? memberships[0];

  if (activeMembership?.role === "cashier") {
    return "/cashier-home";
  }

  const shopState =
    snap?.shopState && typeof snap.shopState === "object"
      ? (snap.shopState as { role?: string | null; isRegularStaff?: boolean })
      : null;
  if (shopState?.isRegularStaff) {
    return "/time-clock";
  }
  if (shopState?.role === "cashier") {
    return "/cashier-home";
  }
  if (activeMembership || shopState) {
    return "/dashboard";
  }
  return null;
}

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

  let cachedUserId: string | null = null;
  try {
    const authRes = await resolveAuthUserWithOfflineFallback({
      isOnline: isNavigatorOnline(),
      fetchUser: async () => {
        const { data, error } = await withOfflineTimeout(
          supabase.auth.getUser(),
          5000,
          "Auth check timed out",
        );
        if (error) {
          if (isLikelyOfflineError(error)) throw error;
          const status =
            typeof (error as { status?: unknown })?.status === "number"
              ? (error as { status: number }).status
              : null;
          if (status === 401 || status === 403) throw error;
          return null;
        }
        return data.user
          ? {
              id: data.user.id,
              email: data.user.email ?? "",
              name: String((data.user.user_metadata?.full_name ?? data.user.email ?? "").trim()),
            }
          : null;
      },
      fetchSessionUser: async () => {
        const sessionRes = await withOfflineTimeout(
          supabase.auth.getSession(),
          3000,
          "Session check timed out",
        );
        const u = sessionRes.data.session?.user;
        return u
          ? {
              id: u.id,
              email: u.email ?? "",
              name: String((u.user_metadata?.full_name ?? u.email ?? "").trim()),
            }
          : null;
      },
      loadCachedUser: loadOfflineAuthUser,
      saveCachedUser: saveOfflineAuthUser,
      isOfflineError: isLikelyOfflineError,
    });

    const userId = authRes.user?.id ?? null;
    const userEmail = authRes.user?.email ?? null;
    cachedUserId = userId;
    if (!userId) return "/onboarding";

    if (!isNavigatorOnline() || authRes.fromOfflineCache) {
      const offlineDest = await resolveDestinationFromOfflineSnapshot(userId);
      return offlineDest ?? "/dashboard";
    }

    const { data: memberships, error: memberErr } = await withOfflineTimeout(
      Promise.resolve(
        db
          .from("user_businesses")
          .select("business_id, role, businesses(*)")
          .eq("user_id", userId)
          .eq("status", "active"),
      ),
      5000,
      "Workspace lookup timed out",
    );

    if (memberErr) {
      if (isLikelyOfflineError(memberErr)) {
        const offlineDest = await resolveDestinationFromOfflineSnapshot(userId);
        return offlineDest ?? "/dashboard";
      }
      return "/onboarding";
    }

    const activeMemberships = ((memberships ?? []) as MembershipPreview[]).filter(
      (m) => m.businesses?.id && m.businesses?.status !== "deactivated",
    );
    if (!activeMemberships.length) return "/onboarding";

    const savedId = resolveSavedBusinessId();
    const activeMembership =
      (savedId ? activeMemberships.find((m) => m.business_id === savedId) : null) ??
      activeMemberships[0];

    if (activeMembership?.role === "cashier") {
      return "/cashier-home";
    }

    if (activeMembership?.business_id) {
      try {
        const { data: empRow } = await withOfflineTimeout(
          Promise.resolve(
            db
              .from("employees")
              .select("position")
              .eq("business_id", activeMembership.business_id)
              .eq("user_id", userId)
              .maybeSingle(),
          ),
          3500,
          "Staff role lookup timed out",
        );
        let position = empRow?.position ? String(empRow.position) : null;
        if (!position && userEmail) {
          const { data: empByEmail } = await withOfflineTimeout(
            Promise.resolve(
              db
                .from("employees")
                .select("position")
                .eq("business_id", activeMembership.business_id)
                .ilike("email", userEmail.trim())
                .maybeSingle(),
            ),
            3500,
            "Staff email role lookup timed out",
          );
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
  } catch (err) {
    if (cachedUserId && (!isNavigatorOnline() || isLikelyOfflineError(err))) {
      const offlineDest = await resolveDestinationFromOfflineSnapshot(cachedUserId);
      return offlineDest ?? "/dashboard";
    }
    const fallbackUser = await loadOfflineAuthUser().catch(() => null);
    if (fallbackUser?.id && (!isNavigatorOnline() || isLikelyOfflineError(err))) {
      const offlineDest = await resolveDestinationFromOfflineSnapshot(fallbackUser.id);
      return offlineDest ?? "/dashboard";
    }
    return "/onboarding";
  }
}
