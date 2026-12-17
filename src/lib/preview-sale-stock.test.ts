import { describe, expect, it } from "vitest";

import {
  applyPreviewSaleRefundStockRestore,
  applyPreviewSaleStockDeduction,
} from "@/lib/preview-sale-stock";

describe("applyPreviewSaleStockDeduction", () => {
  it("deducts sold quantities from tracked products and preserves untracked items", () => {
    const { nextItems, movements } = applyPreviewSaleStockDeduction({
      items: [
        { id: "p-1", name: "Americano", sellBy: "cup", stock: 24 },
        { id: "p-2", name: "Delivery Fee", sellBy: "svc", stock: 0, trackStock: false },
      ],
      lines: [
        { itemId: "p-1", name: "Americano", qty: 3 },
        { itemId: "p-2", name: "Delivery Fee", qty: 1 },
      ],
    });

    expect(nextItems.find((i) => i.id === "p-1")?.stock).toBe(21);
    expect(nextItems.find((i) => i.id === "p-2")?.stock).toBe(0);
    expect(movements).toHaveLength(2);
    expect(movements[0]).toMatchObject({
      itemId: "p-1",
      rawType: "sale",
      typeLabel: "Sold",
      quantity: 3,
      signedQuantity: -3,
    });
  });

  it("deducts matched variant stock alongside parent stock", () => {
    const { nextItems } = applyPreviewSaleStockDeduction({
      items: [
        {
          id: "shirt-1",
          name: "Cafe Tee",
          sellBy: "pc",
          stock: 10,
          variants: [
            { id: "v-s", name: "Small", cost: 120, stock: 4 },
            { id: "v-l", name: "Large", cost: 120, stock: 6 },
          ],
        },
      ],
      lines: [{ itemId: "shirt-1", name: "Cafe Tee (Small)", qty: 2, variantId: "v-s" }],
    });

    expect(nextItems[0]?.stock).toBe(8);
    expect(nextItems[0]?.variants?.find((v) => v.id === "v-s")?.stock).toBe(2);
    expect(nextItems[0]?.variants?.find((v) => v.id === "v-l")?.stock).toBe(6);
  });

  it("consumes finished-good stock first then remaining on_sale recipe components", () => {
    const { nextItems, movements } = applyPreviewSaleStockDeduction({
      items: [
        { id: "latte", name: "Iced Latte", sellBy: "cup", stock: 1, consumptionMode: "on_sale" },
        { id: "beans", name: "Espresso Beans", sellBy: "g", stock: 200 },
        {
          id: "milk",
          name: "Whole Milk",
          sellBy: "ml",
          stock: 1000,
          variants: [{ id: "milk-1l", name: "1L Carton", cost: 90, stock: 1000 }],
        },
      ],
      recipes: [
        {
          productId: "latte",
          consumptionMode: "on_sale",
          ingredients: [
            {
              id: "ing-1",
              componentProductId: "beans",
              name: "Espresso Beans",
              numericQty: 18,
              stockQty: 18,
              unit: "g",
            },
            {
              id: "ing-2",
              componentProductId: "milk",
              variantId: "milk-1l",
              name: "Whole Milk",
              numericQty: 150,
              stockQty: 150,
              unit: "ml",
            },
          ],
        },
      ],
      lines: [{ itemId: "latte", name: "Iced Latte", qty: 3 }],
    });

    expect(nextItems.find((i) => i.id === "latte")?.stock).toBe(0);
    expect(nextItems.find((i) => i.id === "beans")?.stock).toBe(164);
    expect(nextItems.find((i) => i.id === "milk")?.stock).toBe(700);
    expect(
      nextItems.find((i) => i.id === "milk")?.variants?.find((v) => v.id === "milk-1l")?.stock,
    ).toBe(700);
    expect(movements.map((m) => [m.itemId, m.rawType, m.quantity])).toEqual([
      ["latte", "sale", 1],
      ["beans", "consumption", 36],
      ["milk", "consumption", 300],
    ]);
  });

  it("deducts only finished-good stock for on_production items", () => {
    const { nextItems } = applyPreviewSaleStockDeduction({
      items: [
        {
          id: "loaf",
          name: "Sourdough Loaf",
          sellBy: "pc",
          stock: 10,
          consumptionMode: "on_production",
        },
        { id: "flour", name: "Bread Flour", sellBy: "g", stock: 5000 },
      ],
      recipes: [
        {
          productId: "loaf",
          consumptionMode: "on_production",
          ingredients: [
            {
              id: "ing-f",
              componentProductId: "flour",
              name: "Bread Flour",
              numericQty: 400,
              stockQty: 400,
              unit: "g",
            },
          ],
        },
      ],
      lines: [{ itemId: "loaf", name: "Sourdough Loaf", qty: 2 }],
    });

    expect(nextItems.find((i) => i.id === "loaf")?.stock).toBe(8);
    expect(nextItems.find((i) => i.id === "flour")?.stock).toBe(5000);
  });
});

describe("applyPreviewSaleRefundStockRestore", () => {
  it("restores stock from recorded sale and consumption movements when refunding", () => {
    const initialItems = [
      { id: "p-1", name: "Americano", sellBy: "cup", stock: 10 },
      { id: "beans", name: "Espresso Beans", sellBy: "g", stock: 100 },
    ];
    const afterSale = applyPreviewSaleStockDeduction({
      items: initialItems,
      lines: [{ itemId: "p-1", name: "Americano", qty: 4 }],
    });
    const restored = applyPreviewSaleRefundStockRestore({
      items: afterSale.nextItems,
      saleLines: [{ itemId: "p-1", name: "Americano", qty: 4 }],
      recordedSaleMovements: afterSale.movements,
      reason: "Wrong order",
    });

    expect(restored.nextItems.find((i) => i.id === "p-1")?.stock).toBe(10);
    expect(restored.returnMovements[0]).toMatchObject({
      itemId: "p-1",
      rawType: "return_in",
      typeLabel: "Return",
      quantity: 4,
      signedQuantity: 4,
      reason: "Wrong order",
    });
  });
});
