import { describe, expect, it } from "vitest";

import {
  buildBatchProductionRequirements,
  evaluateBomDraft,
  type BomCatalogItem,
} from "./recipes-bom";

function makeItemsMap(): Map<string, BomCatalogItem> {
  const items: BomCatalogItem[] = [
    {
      id: "latte",
      name: "Iced Latte",
      sellBy: "cup",
      price: 160,
      cost: 0,
      stock: 10,
      consumptionMode: "on_sale",
    },
    {
      id: "beans",
      name: "Espresso Beans",
      sellBy: "kg",
      price: 0,
      cost: 800,
      stock: 2,
    },
    {
      id: "milk",
      name: "Fresh Milk",
      sellBy: "L",
      price: 0,
      cost: 95,
      stock: 5,
      hasVariants: true,
      variants: [
        { id: "milk-whole", name: "Whole 1L", cost: 95, stock: 5 },
        { id: "milk-oat", name: "Oat 1L", cost: 180, stock: 3 },
      ],
    },
    {
      id: "bottle",
      name: "Glass Bottle",
      sellBy: "pc",
      price: 0,
      cost: 12,
      stock: 20,
    },
  ];
  return new Map(items.map((it) => [it.id, it]));
}

describe("BOM draft evaluation and batch production math", () => {
  it("converts grams and milliliters to stock units and computes cost & margin", () => {
    const items = makeItemsMap();
    const res = evaluateBomDraft(
      "latte",
      160,
      [
        {
          id: "r1",
          componentProductId: "beans",
          variantId: null,
          qty: 20,
          unit: "g", // 0.02 kg * 800 = 16
        },
        {
          id: "r2",
          componentProductId: "milk",
          variantId: "milk-oat",
          qty: 250,
          unit: "ml", // 0.25 L * 180 = 45
        },
      ],
      items,
    );

    expect(res.hasErrors).toBe(false);
    expect(res.lines[0].convertedStockQty).toBe(0.02);
    expect(res.lines[0].effectiveStockQty).toBe(0.02);
    expect(res.lines[0].lineCost).toBe(16);
    expect(res.lines[1].lineCost).toBe(45);
    expect(res.totalCost).toBe(61);
    expect(res.grossProfit).toBe(99);
    expect(res.marginPercent).toBe(61.9);
  });

  it("blocks saving when a component with variants has no variant selected or uses an incompatible unit", () => {
    const items = makeItemsMap();
    const missingVariant = evaluateBomDraft(
      "latte",
      160,
      [
        {
          id: "r1",
          componentProductId: "milk",
          variantId: null,
          qty: 200,
          unit: "ml",
        },
      ],
      items,
    );
    expect(missingVariant.hasErrors).toBe(true);
    expect(missingVariant.firstError).toContain("Select a variant for Fresh Milk");

    const badUnit = evaluateBomDraft(
      "latte",
      160,
      [
        {
          id: "r2",
          componentProductId: "bottle",
          variantId: null,
          qty: 1,
          unit: "kg",
        },
      ],
      items,
    );
    expect(badUnit.hasErrors).toBe(true);
    expect(badUnit.firstError).toContain('Cannot convert "kg" to "pc"');
  });

  it("prevents self-reference cycles and flags stock shortages in batch production previews", () => {
    const items = makeItemsMap();
    const selfRef = evaluateBomDraft(
      "latte",
      160,
      [
        {
          id: "r1",
          componentProductId: "latte",
          variantId: null,
          qty: 1,
          unit: "cup",
        },
      ],
      items,
    );
    expect(selfRef.hasErrors).toBe(true);
    expect(selfRef.firstError).toContain("cannot use itself");

    const valid = evaluateBomDraft(
      "latte",
      160,
      [
        {
          id: "r2",
          componentProductId: "milk",
          variantId: "milk-oat",
          qty: 500,
          unit: "ml",
        },
      ],
      items,
    );
    const preview = buildBatchProductionRequirements(valid.lines, 10, items);
    expect(preview.rows[0].requiredQty).toBe(5);
    expect(preview.rows[0].availableQty).toBe(3);
    expect(preview.rows[0].shortageQty).toBe(2);
    expect(preview.hasShortage).toBe(true);
    expect(preview.totalBatchCost).toBe(900);
  });
});
