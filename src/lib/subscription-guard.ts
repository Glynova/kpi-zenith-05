import { useBusiness } from "@/lib/business-context";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  isLikelyOfflineError,
  isNavigatorOnline,
  loadOfflineAuthUser,
  loadOfflineWorkspaceSnapshot,
  withOfflineTimeout,
} from "@/lib/offline-store";
import {
  SUBSCRIPTION_READ_ONLY_ERROR,
  SubscriptionReadOnlyError,
  assertSubscriptionWritable,
  describeExpiredSubscription,
  isSubscriptionReadOnlyError,
  isSubscriptionWriteAllowed,
  type SubscriptionLike,
} from "@/lib/subscription-guard-core";
import { useSubscription } from "@/lib/use-subscription";

export {
  SUBSCRIPTION_READ_ONLY_ERROR,
  SubscriptionReadOnlyError,
  assertSubscriptionWritable,
  describeExpiredSubscription,
  isSubscriptionReadOnlyError,
  isSubscriptionWriteAllowed,
};

async function checkCachedOfflineSubscriptionAllowed(businessId: string): Promise<boolean> {
  const cachedUser = await loadOfflineAuthUser().catch(() => null);
  if (!cachedUser?.id) return true;
  const snap = await loadOfflineWorkspaceSnapshot(cachedUser.id, businessId).catch(() => null);
  if (snap && snap.subscription !== undefined) {
    return isSubscriptionWriteAllowed(snap.subscription as SubscriptionLike | null);
  }
  return true;
}

export async function isBusinessSubscriptionWriteAllowed(businessId: string): Promise<boolean> {
  if (!businessId) return false;
  if (!hasConfiguredSupabaseEnv()) return true;
  if (!isNavigatorOnline()) {
    return checkCachedOfflineSubscriptionAllowed(businessId);
  }
  try {
    const { data, error } = await withOfflineTimeout(
      Promise.resolve(
        db
          .from("subscriptions")
          .select(
            "status, trial_ends_at, current_period_end, cancel_at_period_end, paymongo_subscription_id",
          )
          .eq("business_id", businessId)
          .maybeSingle(),
      ),
      4500,
      "Subscription check timed out",
    );
    if (error) {
      if (isLikelyOfflineError(error)) {
        return checkCachedOfflineSubscriptionAllowed(businessId);
      }
      return false;
    }
    return isSubscriptionWriteAllowed(data);
  } catch (err) {
    if (isLikelyOfflineError(err)) {
      return checkCachedOfflineSubscriptionAllowed(businessId);
    }
    return false;
  }
}

export async function assertActiveBusinessSubscription(businessId: string): Promise<void> {
  if (!businessId) throw new SubscriptionReadOnlyError("Select a business first.");
  if (!hasConfiguredSupabaseEnv()) return;
  const allowed = await isBusinessSubscriptionWriteAllowed(businessId);
  if (!allowed) {
    throw new SubscriptionReadOnlyError();
  }
}

/**
 * Shared client hook indicating whether the active business may perform mutations.
 * Keeps data readable, printable, and exportable while expired.
 */
export function useWorkspaceWriteAccess() {
  const { businessId, loading: businessLoading } = useBusiness();
  const sub = useSubscription();

  const checking = Boolean(businessId) && (businessLoading || sub.loading);
  const isReadOnly = Boolean(businessId && !checking && !sub.error && !sub.hasActiveAccess);
  const copy = describeExpiredSubscription({
    status: sub.status,
    trialExpired: sub.trialExpired,
    periodExpired: sub.periodExpired,
  });

  return {
    checking,
    isReadOnly,
    canWrite: !isReadOnly,
    headline: copy.headline,
    detail: copy.detail,
    status: sub.status,
    trialExpired: sub.trialExpired,
    periodExpired: sub.periodExpired,
  };
}
