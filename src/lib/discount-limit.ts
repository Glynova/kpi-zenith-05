export const DEFAULT_DISCOUNT_LIMIT_PERCENT = 20;

const APPROVER_ROLES = new Set(["owner", "admin", "manager"]);

export function canApplyLargeDiscount(percent: number, role: string | null | undefined): boolean {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return false;
  return percent <= DEFAULT_DISCOUNT_LIMIT_PERCENT || APPROVER_ROLES.has(role ?? "");
}
