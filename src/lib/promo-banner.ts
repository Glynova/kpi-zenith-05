export type PublicHeaderPromo = {
  code: string;
  description: string | null;
  discountType: "percentage" | "fixed";
  discountValue: number;
  endsAt: string | null;
};

export type PromoBannerCandidate = {
  id?: string | null;
  code: string;
  description?: string | null;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  starts_at?: string | null;
  ends_at?: string | null;
  active: boolean;
  show_in_banner?: boolean | null;
  affiliate_partner_id?: string | null;
  max_redemptions?: number | null;
  redemption_count?: number | null;
  created_at?: string | null;
};

export type PromoBannerEligibilityOptions = {
  pinnedId?: string | null;
  isPinned?: boolean;
  /**
   * When true, `platform_settings.header_promo_banner` exists and is authoritative
   * (even when `pinnedId` is null after an admin explicitly unpins all promos).
   */
  hasExplicitPinSetting?: boolean;
};

function isPinnedCandidate(
  row: PromoBannerCandidate,
  options?: PromoBannerEligibilityOptions,
): boolean {
  if (options?.isPinned) return true;
  if (options?.pinnedId && row.id && row.id === options.pinnedId) return true;
  if (options?.hasExplicitPinSetting) return false;
  return Boolean(row.show_in_banner);
}

/**
 * A promo code is eligible for the public header banner ONLY when explicitly pinned
 * ("Pin to header banner") AND active, within its schedule, and under its cap.
 */
export function isPromoBannerEligible(
  row: PromoBannerCandidate,
  nowMs: number = Date.now(),
  options?: PromoBannerEligibilityOptions,
): boolean {
  if (!isPinnedCandidate(row, options)) return false;
  if (!row.active) return false;
  if (!row.code || !row.code.trim()) return false;
  const val = Number(row.discount_value);
  if (!Number.isFinite(val) || val <= 0) return false;

  if (row.max_redemptions != null) {
    const cap = Number(row.max_redemptions);
    const used = Number(row.redemption_count ?? 0);
    if (Number.isFinite(cap) && cap > 0 && used >= cap) return false;
  }

  if (row.starts_at) {
    const startMs = new Date(row.starts_at).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (row.ends_at) {
    const endMs = new Date(row.ends_at).getTime();
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  return true;
}

function bannerPriorityTier(row: PromoBannerCandidate, pinnedId?: string | null): number {
  if (pinnedId && row.id && row.id === pinnedId) return 0;
  return 1;
}

/**
 * Selects the explicitly pinned public header promo, or returns null so the
 * 14-day free trial banner renders instead. Unpinned promos are never auto-selected.
 */
export function selectPublicHeaderPromo(
  rows: PromoBannerCandidate[],
  nowMs: number = Date.now(),
  options?: { pinnedId?: string | null; hasExplicitPinSetting?: boolean },
): PublicHeaderPromo | null {
  const pinnedId = options?.pinnedId ?? null;
  const hasExplicitPinSetting = options?.hasExplicitPinSetting;
  const eligible = rows.filter((row) =>
    isPromoBannerEligible(row, nowMs, { pinnedId, hasExplicitPinSetting }),
  );
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const tierDiff = bannerPriorityTier(a, pinnedId) - bannerPriorityTier(b, pinnedId);
    if (tierDiff !== 0) return tierDiff;
    const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
    return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
  });

  const picked = eligible[0]!;
  return {
    code: picked.code.trim().toUpperCase(),
    description: picked.description?.trim() || null,
    discountType: picked.discount_type === "fixed" ? "fixed" : "percentage",
    discountValue: Number(picked.discount_value),
    endsAt: picked.ends_at ?? null,
  };
}

export function formatPromoBannerDiscount(promo: {
  discountType: "percentage" | "fixed";
  discountValue: number;
}): string {
  if (promo.discountType === "percentage") {
    return `${promo.discountValue}% off`;
  }
  return `₱${Number(promo.discountValue).toLocaleString("en-PH")} off`;
}
