import { hasEntitledSubscriptionRow, type SubscriptionStatus } from "@/lib/billing";

export const SUBSCRIPTION_READ_ONLY_ERROR =
  "Subscription expired. Renew in Billing to add, edit, delete, or process transactions.";

export class SubscriptionReadOnlyError extends Error {
  readonly code = "SUBSCRIPTION_READ_ONLY";

  constructor(message = SUBSCRIPTION_READ_ONLY_ERROR) {
    super(message);
    this.name = "SubscriptionReadOnlyError";
  }
}

export function isSubscriptionReadOnlyError(err: unknown): boolean {
  if (err instanceof SubscriptionReadOnlyError) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /subscription_read_only|subscription expired|renew in billing/i.test(msg);
}

export function describeExpiredSubscription(input: {
  status?: SubscriptionStatus | string | null;
  trialExpired?: boolean;
  periodExpired?: boolean;
}): { headline: string; detail: string } {
  if (input.trialExpired) {
    return {
      headline: "Free trial expired · View-only mode",
      detail:
        "You can still view records, print receipts, and export reports. Renew in Billing to resume adding, editing, deleting, or selling.",
    };
  }
  if (input.status === "cancelled") {
    return {
      headline: "Subscription cancelled · View-only mode",
      detail:
        "Your business data remains accessible for viewing, printing, and exporting. Reactivate a plan in Billing to make changes or record transactions.",
    };
  }
  if (input.status === "unpaid" || input.status === "suspended") {
    return {
      headline: "Subscription inactive · View-only mode",
      detail:
        "Existing data, prints, and exports stay available. Settle or renew your plan in Billing to restore editing and POS transactions.",
    };
  }
  return {
    headline: "Subscription expired · View-only mode",
    detail:
      "You can view your records, print receipts, and export data. Renew in Billing to add, edit, delete, or make transactions.",
  };
}

export function isSubscriptionWriteAllowed(
  sub:
    | {
        status?: string | null;
        trial_ends_at?: string | null;
        current_period_end?: string | null;
        cancel_at_period_end?: boolean | null;
        paymongo_subscription_id?: string | null;
      }
    | null
    | undefined,
  now: Date = new Date(),
): boolean {
  return hasEntitledSubscriptionRow(sub, now);
}

export function assertSubscriptionWritable(
  allowed: boolean,
  message = SUBSCRIPTION_READ_ONLY_ERROR,
): void {
  if (!allowed) {
    throw new SubscriptionReadOnlyError(message);
  }
}
