import { evaluatePromoDeal, type ShopPromoRecord } from "@/lib/retail-modules";
import type { SaleItemLine, ShopItem } from "@/lib/shop-store";

export type ActiveDiscountSource = "promo" | "loyalty" | "gift";

export type ActiveDiscount = {
  pct: number;
  amount?: number;
  label: string;
  idNumber?: string;
  promoId?: string;
  source?: ActiveDiscountSource;
  sourceMaxAmount?: number;
};

/**
 * Computes the whole-peso order discount for a POS cart or sale.
 * Fixed peso `amount` (used by promos, loyalty points, and gift cards) is the
 * source of truth when present; legacy or percentage discounts (e.g. SC/PWD)
 * fall back to `pct`. Never exceeds `subtotal` and never produces negatives.
 */
export function computeDiscountAmount(
  subtotal: number,
  activeDiscount: ActiveDiscount | Pick<ActiveDiscount, "pct" | "amount"> | null | undefined,
): number {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  if (!activeDiscount || safeSubtotal <= 0) return 0;

  if (activeDiscount.amount != null && Number.isFinite(activeDiscount.amount)) {
    return Math.min(safeSubtotal, Math.max(0, Math.round(activeDiscount.amount)));
  }

  const pct = Math.min(100, Math.max(0, Number(activeDiscount.pct) || 0));
  return Math.round((safeSubtotal * pct) / 100);
}

/**
 * Derives 12% VAT-inclusive tax from the payable total after discounts.
 */
export function computeInclusiveVat(total: number, vatRate = 12): number {
  const safeTotal = Math.max(0, Number(total) || 0);
  if (safeTotal <= 0) return 0;
  return safeTotal - Math.round(safeTotal / (1 + vatRate / 100));
}

export type ReconcileDiscountResult = {
  nextDiscount: ActiveDiscount | null;
  action: "unchanged" | "updated" | "cleared";
  message?: string;
};

/**
 * Re-evaluates active promo deals and clamps loyalty/gift card peso amounts
 * whenever cart lines change so fixed-peso discounts never go stale.
 */
export function reconcileActiveDiscount(input: {
  activeDiscount: ActiveDiscount | null;
  lines: SaleItemLine[];
  items: ShopItem[];
  promotions: ShopPromoRecord[];
  promotionsLoaded?: boolean;
}): ReconcileDiscountResult {
  const { activeDiscount, lines, items, promotions, promotionsLoaded = true } = input;
  if (!activeDiscount) {
    return { nextDiscount: null, action: "unchanged" };
  }

  const subtotal = lines.reduce((sum, l) => sum + l.qty * l.price, 0);
  if (lines.length === 0 || subtotal <= 0) {
    return {
      nextDiscount: null,
      action: "cleared",
      message: `${activeDiscount.label} cleared because the order is empty.`,
    };
  }

  if (activeDiscount.source === "promo" || activeDiscount.promoId) {
    if (!promotionsLoaded) {
      return { nextDiscount: activeDiscount, action: "unchanged" };
    }
    const promo = promotions.find((p) =>
      activeDiscount.promoId ? p.id === activeDiscount.promoId : p.name === activeDiscount.label,
    );
    if (!promo) {
      return {
        nextDiscount: null,
        action: "cleared",
        message: `${activeDiscount.label} was removed because the promo is unavailable.`,
      };
    }
    const evalRes = evaluatePromoDeal(promo, lines, items);
    if (!evalRes.eligible) {
      return {
        nextDiscount: null,
        action: "cleared",
        message: `${promo.name} removed (${evalRes.reason ?? "order no longer qualifies"}).`,
      };
    }
    if (
      evalRes.discountAmount !== activeDiscount.amount ||
      evalRes.pctEquivalent !== activeDiscount.pct ||
      promo.id !== activeDiscount.promoId
    ) {
      return {
        nextDiscount: {
          ...activeDiscount,
          promoId: promo.id,
          source: "promo",
          pct: evalRes.pctEquivalent,
          amount: evalRes.discountAmount,
        },
        action: "updated",
        message: `${promo.name} updated for the new cart (-${evalRes.discountAmount}).`,
      };
    }
    return { nextDiscount: activeDiscount, action: "unchanged" };
  }

  if (activeDiscount.source === "loyalty" || activeDiscount.source === "gift") {
    const cap = Math.round(activeDiscount.sourceMaxAmount ?? activeDiscount.amount ?? 0);
    const nextAmount = Math.min(subtotal, Math.max(0, cap));
    const nextPct =
      nextAmount > 0 ? Math.min(100, Math.max(1, Math.round((nextAmount / subtotal) * 100))) : 0;
    if (nextAmount <= 0) {
      return {
        nextDiscount: null,
        action: "cleared",
        message: `${activeDiscount.label} cleared.`,
      };
    }
    if (nextAmount !== activeDiscount.amount || nextPct !== activeDiscount.pct) {
      return {
        nextDiscount: {
          ...activeDiscount,
          amount: nextAmount,
          pct: nextPct,
        },
        action: "updated",
      };
    }
    return { nextDiscount: activeDiscount, action: "unchanged" };
  }

  if (activeDiscount.amount != null && Number.isFinite(activeDiscount.amount)) {
    const nextAmount = Math.min(subtotal, Math.max(0, Math.round(activeDiscount.amount)));
    const nextPct =
      nextAmount > 0 ? Math.min(100, Math.max(1, Math.round((nextAmount / subtotal) * 100))) : 0;
    if (nextAmount !== activeDiscount.amount || nextPct !== activeDiscount.pct) {
      return {
        nextDiscount: { ...activeDiscount, amount: nextAmount, pct: nextPct },
        action: "updated",
      };
    }
  }

  return { nextDiscount: activeDiscount, action: "unchanged" };
}
