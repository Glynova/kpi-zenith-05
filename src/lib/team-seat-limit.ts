export function hasTeamSeatCapacity(
  activeMembers: number,
  pendingInvitations: number,
  limit: number | null,
): boolean {
  if (limit === null) return true;
  return activeMembers + pendingInvitations < limit;
}