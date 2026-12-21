import { describe, expect, it } from "vitest";

import { buildPosAvailabilityMap } from "@/lib/pos-availability";
import { evaluatePosOrderTax } from "@/lib/pos-tax";
import {
  applyPreviewSaleRefundStockRestore,
  applyPreviewSaleStockDeduction,
} from "@/lib/preview-sale-stock";
import {
  convertStockToUnit,
  formatSellingQty,
  getBaseQtyPerUnit,
  getSellingUnitOptions,
  scaleUnitCost,
  scaleUnitPrice,
  toBaseStockQty,
} from "@/lib/selling-units";
import type { UnitConversionRule } from "@/lib/units";

describe("selling-units", () => {
  // Dialog stores "1 box = 12 pcs" (base unit = box) as from_unit="pcs", to_unit="box", factor=1/12
  const dialogOrientationRules: UnitConversionRule[] = [
    {
      id: "r1",
      product_id: "item-soda",
      variant_id: null,
      from_unit: "pcs",
      to_unit: "box",
      factor: Number((1 / 12).toPrecision(12)),
    },
  ];

  // Legacy orientation where stock unit = pcs and "1 box = 12 pcs" is stored as from_unit="box", to_unit="pcs", factor=12
  const legacyOrientationRules: UnitConversionRule[] = [
    {
      id: "r2",
      product_id: "item-egg",
      variant_id: null,
      from_unit: "box",
      to_unit: "pcs",
      factor: 12,
    },
  ];

  it("returns only the base unit when no conversion rule matches", () => {
    expect(getSellingUnitOptions("pcs", dialogOrientationRules, "other-item")).toEqual(["pcs"]);
    expect(getSellingUnitOptions("kg", [], "item-flour")).toEqual(["kg"]);
  });

  it("returns base unit first followed by configured conversion units without duplicates", () => {
    expect(getSellingUnitOptions("box", dialogOrientationRules, "item-soda")).toEqual([
      "box",
      "pcs",
    ]);
    expect(getSellingUnitOptions("pcs", legacyOrientationRules, "item-egg")).toEqual([
      "pcs",
      "box",
    ]);
  });

  it("scales unit prices and costs accurately in both stored orientations", () => {
    // 1 box = 12 pcs, base unit = box, base price = 120, base cost = 96
    expect(scaleUnitPrice(120, "pcs", "box", dialogOrientationRules, "item-soda")).toBe(10);
    expect(scaleUnitPrice(120, "box", "box", dialogOrientationRules, "item-soda")).toBe(120);
    expect(scaleUnitCost(96, "pcs", "box", dialogOrientationRules, "item-soda")).toBe(8);

    // 1 box = 12 pcs, base unit = pcs, base price = 10, base cost = 8
    expect(scaleUnitPrice(10, "box", "pcs", legacyOrientationRules, "item-egg")).toBe(120);
    expect(scaleUnitPrice(10, "pcs", "pcs", legacyOrientationRules, "item-egg")).toBe(10);
    expect(scaleUnitCost(8, "box", "pcs", legacyOrientationRules, "item-egg")).toBe(96);
  });

  it("converts available stock and sold quantities accurately with reciprocal factors", () => {
    // 2.5 boxes base stock = 30 pcs
    expect(convertStockToUnit(2.5, "pcs", "box", dialogOrientationRules, "item-soda")).toBe(30);
    expect(toBaseStockQty(12, "pcs", "box", dialogOrientationRules, "item-soda")).toBe(1);
    expect(toBaseStockQty(6, "pcs", "box", dialogOrientationRules, "item-soda")).toBe(0.5);

    // 30 pcs base stock = 2.5 boxes
    expect(convertStockToUnit(30, "box", "pcs", legacyOrientationRules, "item-egg")).toBe(2.5);
    expect(toBaseStockQty(2, "box", "pcs", legacyOrientationRules, "item-egg")).toBe(24);
    expect(getBaseQtyPerUnit("pcs", "box", dialogOrientationRules, "item-soda")).toBeCloseTo(
      1 / 12,
      10,
    );
    expect(formatSellingQty(2.5)).toBe("2.5");
    expect(formatSellingQty(30)).toBe("30");
  });

  it("aggregates POS availability across mixed-unit cart lines in base stock units", () => {
    const items = [{ id: "item-egg", sellBy: "pcs", stock: 30, trackStock: true }];
    const cart = [
      { itemId: "item-egg", qty: 2, unit: "box" }, // 24 pcs
      { itemId: "item-egg", qty: 5, unit: "pcs" }, // 5 pcs
    ];
    const map = buildPosAvailabilityMap(items, [], cart, legacyOrientationRules);
    expect(map.get("item-egg")?.remainingAddable).toBe(1);
    expect(map.get("item-egg")?.cannotAddMore).toBe(false);

    const mapFull = buildPosAvailabilityMap(
      items,
      [],
      [...cart, { itemId: "item-egg", qty: 1, unit: "pcs" }],
      legacyOrientationRules,
    );
    expect(mapFull.get("item-egg")?.remainingAddable).toBe(0);
    expect(mapFull.get("item-egg")?.cannotAddMore).toBe(true);
  });

  it("preserves sold unit and scaled unit_cost in evaluatePosOrderTax db lines", () => {
    const taxEval = evaluatePosOrderTax({
      businessId: "biz-1",
      fallbackShop: { businessId: "biz-1", country: "PH", vatRegistered: true },
      items: [{ id: "item-egg", sellBy: "pcs", cost: 8 }],
      unitConversions: legacyOrientationRules,
      lines: [{ itemId: "item-egg", name: "Egg Tray", qty: 1, price: 120, unit: "box" }],
    });
    expect(taxEval.dbCartLines[0].unit).toBe("box");
    expect(taxEval.dbCartLines[0].unit_cost).toBe(96);
    expect(taxEval.dbSubmissionLines[0].unit).toBe("box");
    expect(taxEval.dbSubmissionLines[0].unit_cost).toBe(96);
  });

  it("deducts converted base stock, scales on_sale recipes, and restores exact valuation on refund", () => {
    const items = [
      { id: "item-egg", name: "Eggs", sellBy: "pcs", cost: 8, stock: 30, trackStock: true },
      { id: "item-flour", name: "Flour", sellBy: "g", cost: 0.1, stock: 1000, trackStock: true },
      {
        id: "item-bread",
        name: "Bread",
        sellBy: "loaf",
        cost: 20,
        stock: 0,
        trackStock: true,
        consumptionMode: "on_sale" as const,
      },
    ];
    const packRules: UnitConversionRule[] = [
      ...legacyOrientationRules,
      { product_id: "item-bread", variant_id: null, from_unit: "pack", to_unit: "loaf", factor: 4 },
    ];
    const recipes = [
      {
        productId: "item-bread",
        consumptionMode: "on_sale" as const,
        ingredients: [
          {
            id: "ing-1",
            componentProductId: "item-flour",
            name: "Flour",
            numericQty: 100,
            unit: "g",
            stockQty: 100,
          },
        ],
      },
    ];

    const deducted = applyPreviewSaleStockDeduction({
      items,
      recipes,
      unitConversions: packRules,
      lines: [
        { itemId: "item-egg", name: "Eggs", qty: 2, unit: "box" }, // 24 pcs -> cost 192
        { itemId: "item-bread", name: "Bread", qty: 1, unit: "pack" }, // 4 loaves -> 400g flour -> cost 40
      ],
    });

    expect(deducted.nextItems.find((i) => i.id === "item-egg")?.stock).toBe(6);
    expect(deducted.nextItems.find((i) => i.id === "item-flour")?.stock).toBe(600);

    const eggMove = deducted.movements.find((m) => m.itemId === "item-egg");
    expect(eggMove?.quantity).toBe(24);
    expect(eggMove?.unit).toBe("pcs");
    expect(eggMove?.enteredQuantity).toBe(2);
    expect(eggMove?.enteredUnit).toBe("box");
    expect(eggMove?.totalCost).toBe(192);

    const flourMove = deducted.movements.find((m) => m.itemId === "item-flour");
    expect(flourMove?.quantity).toBe(400);
    expect(flourMove?.totalCost).toBe(40);

    const restored = applyPreviewSaleRefundStockRestore({
      items: deducted.nextItems,
      saleLines: [
        { itemId: "item-egg", name: "Eggs", qty: 2, unit: "box" },
        { itemId: "item-bread", name: "Bread", qty: 1, unit: "pack" },
      ],
      unitConversions: packRules,
      recordedSaleMovements: deducted.movements,
    });
    expect(restored.nextItems.find((i) => i.id === "item-egg")?.stock).toBe(30);
    expect(restored.nextItems.find((i) => i.id === "item-flour")?.stock).toBe(1000);
  });
});
