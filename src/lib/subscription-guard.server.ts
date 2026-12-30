/* eslint-disable @typescript-eslint/no-explicit-any */
import { readServerEnv } from "@/lib/env";
import {
  SubscriptionReadOnlyError,
  isSubscriptionWriteAllowed,
} from "@/lib/subscription-guard-core";

/**
 * Server-side subscription entitlement guard for operational mutations run via service-role.
 * Billing, subscription checkout, and new-business creation intentionally bypass this guard.
 */
export async function assertServerActiveSubscription(
  admin: any,
  businessId: string,
  now: Date = new Date(),
): Promise<void> {
  if (!businessId) {
    throw new SubscriptionReadOnlyError("Select a business first.");
  }

  // Allow local preview mode when server Supabase admin credentials are not configured.
  if (!readServerEnv("SUPABASE_URL") || !readServerEnv("SUPABASE_SERVICE_ROLE_KEY")) {
    return;
  }

  const { data, error } = await admin
    .from("subscriptions")
    .select(
      "status, trial_ends_at, current_period_end, cancel_at_period_end, paymongo_subscription_id",
    )
    .eq("business_id", businessId)
    .maybeSingle();

  if (error) {
    throw new Error("Could not verify business subscription status.");
  }

  if (!isSubscriptionWriteAllowed(data, now)) {
    throw new SubscriptionReadOnlyError();
  }
}
