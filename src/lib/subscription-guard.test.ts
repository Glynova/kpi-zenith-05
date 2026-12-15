import { describe, expect, it } from "vitest";

import {
  SUBSCRIPTION_READ_ONLY_ERROR,
  SubscriptionReadOnlyError,
  assertSubscriptionWritable,
  describeExpiredSubscription,
  isSubscriptionReadOnlyError,
  isSubscriptionWriteAllowed,
} from "@/lib/subscription-guard-core";

const NOW = new Date("2026-12-15T00:00:00Z");

describe("subscription read-only write guard", () => {
  it("allows writes during valid trialing, active, and past_due subscriptions", () => {
    expect(
      isSubscriptionWriteAllowed(
        { status: "trialing", trial_ends_at: "2026-12-20T00:00:00Z" },
        NOW,
      ),
    ).toBe(true);
    expect(
      isSubscriptionWriteAllowed(
        { status: "active", current_period_end: "2027-01-15T00:00:00Z" },
        NOW,
      ),
    ).toBe(true);
    expect(isSubscriptionWriteAllowed({ status: "past_due" }, NOW)).toBe(true);
  });

  it("blocks writes when trial ended, fixed term ended, missing, cancelled, unpaid, or suspended", () => {
    expect(isSubscriptionWriteAllowed(null, NOW)).toBe(false);
    expect(
      isSubscriptionWriteAllowed(
        { status: "trialing", trial_ends_at: "2026-12-10T00:00:00Z" },
        NOW,
      ),
    ).toBe(false);
    expect(
      isSubscriptionWriteAllowed(
        { status: "active", current_period_end: "2026-12-14T23:59:59Z" },
        NOW,
      ),
    ).toBe(false);
    expect(
      isSubscriptionWriteAllowed(
        {
          status: "active",
          current_period_end: "2026-12-14T23:59:59Z",
          cancel_at_period_end: true,
          paymongo_subscription_id: "sub_pm_123",
        },
        NOW,
      ),
    ).toBe(false);
    expect(isSubscriptionWriteAllowed({ status: "cancelled" }, NOW)).toBe(false);
    expect(isSubscriptionWriteAllowed({ status: "unpaid" }, NOW)).toBe(false);
    expect(isSubscriptionWriteAllowed({ status: "suspended" }, NOW)).toBe(false);
    expect(isSubscriptionWriteAllowed({ status: "incomplete" }, NOW)).toBe(false);
  });

  it("throws SubscriptionReadOnlyError and matches serialized DB/server error messages", () => {
    expect(() => assertSubscriptionWritable(true)).not.toThrow();
    expect(() => assertSubscriptionWritable(false)).toThrowError(SubscriptionReadOnlyError);
    expect(() => assertSubscriptionWritable(false)).toThrow(SUBSCRIPTION_READ_ONLY_ERROR);

    expect(isSubscriptionReadOnlyError(new SubscriptionReadOnlyError())).toBe(true);
    expect(
      isSubscriptionReadOnlyError(
        new Error("SUBSCRIPTION_READ_ONLY: Subscription expired. Renew in Billing to proceed."),
      ),
    ).toBe(true);
    expect(isSubscriptionReadOnlyError(new Error("Network timeout"))).toBe(false);
  });

  it("formats clear view-only headlines across trial expired, cancelled, and inactive states", () => {
    expect(describeExpiredSubscription({ trialExpired: true }).headline).toContain(
      "Free trial expired",
    );
    expect(describeExpiredSubscription({ status: "cancelled" }).headline).toContain("cancelled");
    expect(describeExpiredSubscription({ status: "unpaid" }).headline).toContain("inactive");
    expect(describeExpiredSubscription({ periodExpired: true }).headline).toContain(
      "Subscription expired",
    );
  });
});
