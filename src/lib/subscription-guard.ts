import { useBusiness } from "@/lib/business-context";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  SUBSCRIPTION_READ_ONLY_ERROR,
  SubscriptionReadOnlyError,
  assertSubscriptionWritable,
  describeExpiredSubscription,
  isSubscriptionReadOnlyError,
  isSubscriptionWriteAllowed,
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

export async function isBusinessSubscriptionWriteAllowed(businessId: string): Promise<boolean> {
  if (!businessId) return false;
  if (!hasConfiguredSupabaseEnv()) return true;
  const { data, error } = await db
    .from("subscriptions")
    .select(
      "status, trial_ends_at, current_period_end, cancel_at_period_end, paymongo_subscription_id",
    )
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) return false;
  return isSubscriptionWriteAllowed(data);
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
