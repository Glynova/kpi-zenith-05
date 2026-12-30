import { describe, expect, it } from "vitest";

import {
  computeDiscountAmount,
  computeInclusiveVat,
  reconcileActiveDiscount,
  type ActiveDiscount,
} from "@/lib/pos-discount";
import { evaluatePromoDeal, type ShopPromoRecord } from "@/lib/retail-modules";
import { orderTotals } from "@/lib/sales";
import type { SaleItemLine, ShopItem } from "@/lib/shop-store";

const CALAMANSI: ShopItem = {
  id: "item-calamansi",
  name: "Fresh Calamansi Juice",
  categoryId: "cat-drinks",
  category: "Drinks",
  sellBy: "cup",
  price: 65,
  cost: 20,
  stock: 50,
  lowStockAlert: 5,
  barcode: "",
  tone: "amber",
};

const BXGY_PROMO: ShopPromoRecord = {
  id: "promo-bxgy-calamansi",
  name: "Buy 2 Get 1 Calamansi",
  promoType: "bxgy",
  value: 1,
  scope: "all",
  scopeLabel: "All items",
  schedule: "every_day",
  timeWindow: "All day",
  active: true,
  createdAt: "2026-12-09T00:00:00.000Z",
};

function line(qty: number, price = 65): SaleItemLine {
  return {
    itemId: CALAMANSI.id,
    name: CALAMANSI.name,
    qty,
    price,
  };
}

describe("POS discount precision & reconciliation", () => {
  it("applies Buy 2 Get 1 on qty 3 @ ₱65 as exact ₱65 discount and ₱130 total with ₱14 inclusive VAT", () => {
    const lines = [line(3, 65)];
    const subtotal = lines.reduce((s, l) => s + l.qty * l.price, 0);
    const evalRes = evaluatePromoDeal(BXGY_PROMO, lines, [CALAMANSI]);

    expect(evalRes.eligible).toBe(true);
    expect(evalRes.discountAmount).toBe(65);
    expect(evalRes.pctEquivalent).toBe(33);

    const activeDiscount: ActiveDiscount = {
      pct: evalRes.pctEquivalent,
      amount: evalRes.discountAmount,
      label: BXGY_PROMO.name,
      promoId: BXGY_PROMO.id,
      source: "promo",
    };

    const discountAmount = computeDiscountAmount(subtotal, activeDiscount);
    const total = Math.max(0, subtotal - discountAmount);
    const vat = computeInclusiveVat(total);

    expect(discountAmount).toBe(65);
    expect(total).toBe(130);
    expect(vat).toBe(14);
  });

  it("applies Buy 2 Get 1 on qty 6 @ ₱65 as exact ₱130 discount and ₱260 total", () => {
    const lines = [line(6, 65)];
    const subtotal = 390;
    const evalRes = evaluatePromoDeal(BXGY_PROMO, lines, [CALAMANSI]);

    expect(evalRes.eligible).toBe(true);
    expect(evalRes.discountAmount).toBe(130);

    const discountAmount = computeDiscountAmount(subtotal, {
      pct: evalRes.pctEquivalent,
      amount: evalRes.discountAmount,
      label: BXGY_PROMO.name,
    });
    expect(discountAmount).toBe(130);
    expect(subtotal - discountAmount).toBe(260);
  });

  it("keeps percentage-based and legacy discounts without amount using the rounding path", () => {
    expect(computeDiscountAmount(195, { pct: 33, label: "Legacy 33%" })).toBe(64);
    expect(
      computeDiscountAmount(195, { pct: 20, label: "Senior / PWD 20%", idNumber: "SC-1001" }),
    ).toBe(39);
    expect(computeDiscountAmount(195, null)).toBe(0);
  });

  it("applies ₱100 gift card on ₱195 cart as exact ₱100 discount and ₱95 total", () => {
    const subtotal = 195;
    const cardBalance = 100;
    const usable = Math.min(subtotal, cardBalance);
    const pct = Math.min(100, Math.max(1, Math.round((usable / subtotal) * 100)));
    expect(pct).toBe(51);

    const activeDiscount: ActiveDiscount = {
      pct,
      amount: usable,
      label: "Gift card GC-100",
      source: "gift",
      sourceMaxAmount: cardBalance,
    };

    const discountAmount = computeDiscountAmount(subtotal, activeDiscount);
    expect(discountAmount).toBe(100);
    expect(subtotal - discountAmount).toBe(95);
    expect(cardBalance - discountAmount).toBe(0);
  });

  it("caps loyalty redemption and discount at subtotal so total never goes negative", () => {
    const subtotal = 195;
    const loyaltyWorth = 250;
    const usablePeso = Math.min(subtotal, loyaltyWorth);
    const activeDiscount: ActiveDiscount = {
      pct: 100,
      amount: usablePeso,
      label: "195 loyalty pts",
      source: "loyalty",
      sourceMaxAmount: loyaltyWorth,
    };

    expect(computeDiscountAmount(subtotal, activeDiscount)).toBe(195);
    expect(Math.max(0, subtotal - computeDiscountAmount(subtotal, activeDiscount))).toBe(0);
    expect(computeDiscountAmount(50, { pct: 51, amount: 100, label: "Gift card" })).toBe(50);
    expect(computeDiscountAmount(0, { pct: 50, amount: 50, label: "Gift card" })).toBe(0);
    expect(computeDiscountAmount(100, { pct: 20, amount: -15, label: "Negative" })).toBe(0);
  });

  it("re-evaluates active promo when cart quantity increases or drops below qualification", () => {
    const initialDiscount: ActiveDiscount = {
      pct: 33,
      amount: 65,
      label: BXGY_PROMO.name,
      promoId: BXGY_PROMO.id,
      source: "promo",
    };

    const scaled = reconcileActiveDiscount({
      activeDiscount: initialDiscount,
      lines: [line(6, 65)],
      items: [CALAMANSI],
      promotions: [BXGY_PROMO],
    });
    expect(scaled.action).toBe("updated");
    expect(scaled.nextDiscount?.amount).toBe(130);

    const disqualified = reconcileActiveDiscount({
      activeDiscount: scaled.nextDiscount,
      lines: [line(2, 65)],
      items: [CALAMANSI],
      promotions: [BXGY_PROMO],
    });
    expect(disqualified.action).toBe("cleared");
    expect(disqualified.nextDiscount).toBeNull();
  });

  it("clamps gift card and loyalty discounts to the new subtotal when cart lines change", () => {
    const giftDiscount: ActiveDiscount = {
      pct: 51,
      amount: 100,
      label: "Gift card GC-100",
      source: "gift",
      sourceMaxAmount: 100,
    };

    const shrunk = reconcileActiveDiscount({
      activeDiscount: giftDiscount,
      lines: [line(1, 65)],
      items: [CALAMANSI],
      promotions: [],
    });
    expect(shrunk.action).toBe("updated");
    expect(shrunk.nextDiscount?.amount).toBe(65);
    expect(shrunk.nextDiscount?.pct).toBe(100);

    const restored = reconcileActiveDiscount({
      activeDiscount: shrunk.nextDiscount,
      lines: [line(2, 65)],
      items: [CALAMANSI],
      promotions: [],
    });
    expect(restored.action).toBe("updated");
    expect(restored.nextDiscount?.amount).toBe(100);

    const emptied = reconcileActiveDiscount({
      activeDiscount: restored.nextDiscount,
      lines: [],
      items: [CALAMANSI],
      promotions: [],
    });
    expect(emptied.action).toBe("cleared");
    expect(emptied.nextDiscount).toBeNull();
  });

  it("aligns completeSale DB orderTotals with ₱130 total for 3x ₱65 VAT-inclusive items", () => {
    const cartLines = [
      {
        key: "item-calamansi-0",
        product_id: CALAMANSI.id,
        product_name: CALAMANSI.name,
        unit: "cup",
        quantity: 3,
        unit_price: 65,
        unit_cost: 20,
        discount: 0,
        tax_rate: 12,
        tax_type: "VAT" as const,
        notes: null,
      },
    ];
    const subtotal = 195;
    const discountAmount = 65;
    const netSub = orderTotals(cartLines, { taxInclusive: true }).subtotal;
    const netOrderDiscount = Math.round(((discountAmount * netSub) / subtotal) * 100) / 100;

    const dbTotals = orderTotals(cartLines, {
      taxInclusive: true,
      orderDiscount: netOrderDiscount,
      orderDiscountType: "amount",
    });

    expect(dbTotals.total).toBe(130);
  });
});
