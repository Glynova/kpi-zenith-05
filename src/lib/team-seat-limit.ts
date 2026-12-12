export function hasTeamSeatCapacity(
  activeMembers: number,
  pendingInvitations: number,
  limit: number | null,
): boolean {
  if (limit === null) return true;
  return activeMembers + pendingInvitations < limit;
}

export function hasCurrentSeatSubscription(
  subscription: { status: string; trial_ends_at: string | null } | null,
  now: number,
): boolean {
  if (!subscription || !["trialing", "active", "past_due"].includes(subscription.status))
    return false;
  return !(
    subscription.status === "trialing" &&
    subscription.trial_ends_at !== null &&
    Date.parse(subscription.trial_ends_at) <= now
  );
}
