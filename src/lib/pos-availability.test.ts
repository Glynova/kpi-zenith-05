import { describe, expect, it } from "vitest";
import { buildPosAvailabilityMap } from "@/lib/pos-availability";

describe("buildPosAvailabilityMap", () => {
  it("calculates servings for on_sale recipes with 0 finished stock", () => {
    const items = [
      { id: "patty", stock: 20 },
      { id: "bun", stock: 15 },
      { id: "burger", stock: 0, consumptionMode: "on_sale" as const },
    ];
    const recipes = [
      {
        productId: "burger",
        consumptionMode: "on_sale" as const,
        ingredients: [
          { componentProductId: "patty", stockQty: 1 },
          { componentProductId: "bun", stockQty: 1 },
        ],
      },
    ];
    const map = buildPosAvailabilityMap(items, recipes, []);
    const burger = map.get("burger")!;
    expect(burger.isMadeToOrder).toBe(true);
    expect(burger.totalAvailable).toBe(15);
    expect(burger.remainingAddable).toBe(15);
    expect(burger.outOfStock).toBe(false);
    expect(burger.cannotAddMore).toBe(false);
    expect(burger.badgeLabel).toBe("15 Servings");
  });

  it("shows singular '1 Serving' and 'Out of stock' when any ingredient runs out", () => {
    const items = [
      { id: "patty", stock: 1 },
      { id: "bun", stock: 10 },
      { id: "burger", stock: 0, consumptionMode: "on_sale" as const },
      { id: "sauce", stock: 0 },
      { id: "deluxe", stock: 0, consumptionMode: "on_sale" as const },
    ];
    const recipes = [
      {
        productId: "burger",
        consumptionMode: "on_sale" as const,
        ingredients: [
          { componentProductId: "patty", stockQty: 1 },
          { componentProductId: "bun", stockQty: 1 },
        ],
      },
      {
        productId: "deluxe",
        consumptionMode: "on_sale" as const,
        ingredients: [
          { componentProductId: "patty", stockQty: 1 },
          { componentProductId: "sauce", stockQty: 0.5 },
        ],
      },
    ];
    const map = buildPosAvailabilityMap(items, recipes, []);
    expect(map.get("burger")!.badgeLabel).toBe("1 Serving");
    expect(map.get("deluxe")!.outOfStock).toBe(true);
    expect(map.get("deluxe")!.badgeLabel).toBe("Out of stock");
  });

  it("adds pre-made finished stock to ingredient servings and consumes finished stock first", () => {
    const items = [
      { id: "bun", stock: 5 },
      { id: "burgerA", stock: 2, consumptionMode: "on_sale" as const },
      { id: "burgerB", stock: 0, consumptionMode: "on_sale" as const },
    ];
    const recipes = [
      {
        productId: "burgerA",
        consumptionMode: "on_sale" as const,
        ingredients: [{ componentProductId: "bun", stockQty: 1 }],
      },
      {
        productId: "burgerB",
        consumptionMode: "on_sale" as const,
        ingredients: [{ componentProductId: "bun", stockQty: 1 }],
      },
    ];

    // Adding 2 of burgerA consumes only its 2 pre-made finished units, leaving all 5 buns for burgerB
    const mapAfter2 = buildPosAvailabilityMap(items, recipes, [{ itemId: "burgerA", qty: 2 }]);
    expect(mapAfter2.get("burgerA")!.totalAvailable).toBe(7);
    expect(mapAfter2.get("burgerA")!.remainingAddable).toBe(5);
    expect(mapAfter2.get("burgerB")!.totalAvailable).toBe(5);

    // Adding 4 of burgerA consumes 2 pre-made + 2 buns, leaving 3 buns for burgerB
    const mapAfter4 = buildPosAvailabilityMap(items, recipes, [{ itemId: "burgerA", qty: 4 }]);
    expect(mapAfter4.get("burgerA")!.totalAvailable).toBe(7);
    expect(mapAfter4.get("burgerA")!.remainingAddable).toBe(3);
    expect(mapAfter4.get("burgerB")!.totalAvailable).toBe(3);
    expect(mapAfter4.get("burgerB")!.remainingAddable).toBe(3);

    // Exhausting all buns disables adding more to both burgers
    const mapExhausted = buildPosAvailabilityMap(items, recipes, [
      { itemId: "burgerA", qty: 5 },
      { itemId: "burgerB", qty: 2 },
    ]);
    expect(mapExhausted.get("burgerA")!.cannotAddMore).toBe(true);
    expect(mapExhausted.get("burgerB")!.cannotAddMore).toBe(true);
  });

  it("handles fractional ingredient stock quantities without float precision bugs", () => {
    const items = [
      { id: "milk", stock: 0.3 },
      { id: "latte", stock: 0, consumptionMode: "on_sale" as const },
    ];
    const recipes = [
      {
        productId: "latte",
        consumptionMode: "on_sale" as const,
        ingredients: [{ componentProductId: "milk", stockQty: 0.1 }],
      },
    ];
    const map = buildPosAvailabilityMap(items, recipes, []);
    expect(map.get("latte")!.totalAvailable).toBe(3);
    expect(map.get("latte")!.badgeLabel).toBe("3 Servings");
  });

  it("supports variant-level ingredient stock balances", () => {
    const items = [
      {
        id: "cups",
        stock: 100,
        variants: [
          { id: "small", name: "Small", stock: 4, sku: "S", costPrice: 1, sellingPrice: 2 },
          { id: "large", name: "Large", stock: 0, sku: "L", costPrice: 2, sellingPrice: 3 },
        ],
      },
      { id: "icedCoffeeSmall", stock: 0, consumptionMode: "on_sale" as const },
      { id: "icedCoffeeLarge", stock: 0, consumptionMode: "on_sale" as const },
    ];
    const recipes = [
      {
        productId: "icedCoffeeSmall",
        consumptionMode: "on_sale" as const,
        ingredients: [{ componentProductId: "cups", variantId: "small", stockQty: 1 }],
      },
      {
        productId: "icedCoffeeLarge",
        consumptionMode: "on_sale" as const,
        ingredients: [{ componentProductId: "cups", variantId: "large", stockQty: 1 }],
      },
    ];
    const map = buildPosAvailabilityMap(items, recipes, []);
    expect(map.get("icedCoffeeSmall")!.totalAvailable).toBe(4);
    expect(map.get("icedCoffeeLarge")!.outOfStock).toBe(true);
  });

  it("keeps on_production recipes strictly tied to finished goods stock", () => {
    const items = [
      { id: "flour", stock: 50 },
      { id: "cake", stock: 0, consumptionMode: "on_production" as const },
    ];
    const recipes = [
      {
        productId: "cake",
        consumptionMode: "on_production" as const,
        ingredients: [{ componentProductId: "flour", stockQty: 1 }],
      },
    ];
    const map = buildPosAvailabilityMap(items, recipes, []);
    const cake = map.get("cake")!;
    expect(cake.isMadeToOrder).toBe(false);
    expect(cake.outOfStock).toBe(true);
    expect(cake.badgeLabel).toBe("Out of stock");
  });

  it("exempts items with trackStock === false from stock blocking", () => {
    const items = [{ id: "service", stock: 0, trackStock: false }];
    const map = buildPosAvailabilityMap(items, [], [{ itemId: "service", qty: 99 }]);
    const service = map.get("service")!;
    expect(service.untracked).toBe(true);
    expect(service.outOfStock).toBe(false);
    expect(service.cannotAddMore).toBe(false);
    expect(service.badgeLabel).toBe("Available");
  });
});
