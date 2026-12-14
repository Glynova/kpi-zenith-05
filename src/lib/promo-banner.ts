export type PublicHeaderPromo = {
  code: string;
  description: string | null;
  discountType: "percentage" | "fixed";
  discountValue: number;
  endsAt: string | null;
};

export type PromoBannerCandidate = {
  code: string;
  description?: string | null;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  starts_at?: string | null;
  ends_at?: string | null;
  active: boolean;
  show_in_banner?: boolean | null;
  created_at?: string | null;
};

export function isPromoBannerEligible(
  row: PromoBannerCandidate,
  nowMs: number = Date.now(),
): boolean {
  if (!row.active || !row.show_in_banner) return false;
  if (!row.code || !row.code.trim()) return false;
  const val = Number(row.discount_value);
  if (!Number.isFinite(val) || val <= 0) return false;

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

export function selectPublicHeaderPromo(
  rows: PromoBannerCandidate[],
  nowMs: number = Date.now(),
): PublicHeaderPromo | null {
  const eligible = rows.filter((row) => isPromoBannerEligible(row, nowMs));
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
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
