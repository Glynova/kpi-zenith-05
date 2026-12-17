import { describe, expect, it } from "vitest";
import {
  ACTIVE_NON_ARCHIVED_FILTER,
  ACTIVE_WAREHOUSE_FILTER,
  filterStockCountItems,
  isActiveNonArchivedStatus,
  pickDefaultWarehouseId,
  planWarehouseStockTargets,
  resolveWarehouseStockMaps,
  summarizeStockCountDraft,
} from "@/lib/stock-counts";

describe("stock count query filters", () => {
  it("uses SQL NULL-safe PostgREST filters matching COALESCE defaults", () => {
    expect(ACTIVE_NON_ARCHIVED_FILTER).toBe("status.is.null,status.neq.archived");
    expect(ACTIVE_WAREHOUSE_FILTER).toBe("is_active.is.null,is_active.eq.true");
  });

  it("treats null, undefined, and non-archived statuses as active", () => {
    expect(isActiveNonArchivedStatus(null)).toBe(true);
    expect(isActiveNonArchivedStatus(undefined)).toBe(true);
    expect(isActiveNonArchivedStatus("")).toBe(true);
    expect(isActiveNonArchivedStatus("active")).toBe(true);
    expect(isActiveNonArchivedStatus("ACTIVE")).toBe(true);
    expect(isActiveNonArchivedStatus("archived")).toBe(false);
    expect(isActiveNonArchivedStatus("Archived")).toBe(false);
  });
});

describe("resolveWarehouseStockMaps", () => {
  it("falls back to legacy products.stock / variants.stock when no balance rows exist", () => {
    const resolved = resolveWarehouseStockMaps({
      balances: [],
      warehouses: [{ id: "wh-1" }],
      activeWarehouseId: "wh-1",
    });
    expect(resolved.getProductStock("prod-legacy", 14)).toBe(14);
    expect(resolved.getVariantStock("var-legacy", 6)).toBe(6);
  });

  it("isolates active branches when a specific active warehouse is selected", () => {
    const resolved = resolveWarehouseStockMaps({
      balances: [
        { product_id: "prod-1", warehouse_id: "wh-2", quantity: 12 },
        { product_id: "prod-2", variant_id: "var-2", warehouse_id: "wh-2", quantity: 5 },
      ],
      warehouses: [{ id: "wh-1" }, { id: "wh-2" }],
      activeWarehouseId: "wh-1",
    });
    expect(resolved.getProductStock("prod-1", 12)).toBe(0);
    expect(resolved.getVariantStock("var-2", 5)).toBe(0);
  });

  it("combines balances across all active locations and null-warehouse rows when activeWarehouseId is null", () => {
    const resolved = resolveWarehouseStockMaps({
      balances: [
        { product_id: "prod-1", warehouse_id: "wh-1", quantity: 4 },
        { product_id: "prod-1", warehouse_id: "wh-2", quantity: 9 },
        { product_id: "prod-1", warehouse_id: null, quantity: 2 },
        { product_id: "prod-2", variant_id: "var-2", warehouse_id: "wh-2", quantity: 7 },
      ],
      warehouses: [{ id: "wh-1", is_default: true }, { id: "wh-2" }],
      activeWarehouseId: null,
    });
    expect(resolved.effectiveActiveWarehouseId).toBeNull();
    expect(resolved.getProductStock("prod-1", 0)).toBe(15);
    expect(resolved.getProductStock("prod-2", 0)).toBe(7);
    expect(resolved.getVariantStock("var-2", 0)).toBe(7);
  });

  it("auto-recovers stale cached warehouse IDs into unified single-location stock view", () => {
    const resolved = resolveWarehouseStockMaps({
      balances: [{ product_id: "prod-1", warehouse_id: "wh-2", quantity: 8 }],
      warehouses: [{ id: "wh-1", is_default: true }, { id: "wh-2" }],
      activeWarehouseId: "wh-deleted-or-other-biz",
    });
    expect(resolved.effectiveActiveWarehouseId).toBeNull();
    expect(resolved.getProductStock("prod-1", 0)).toBe(8);
  });

  it("does not allow unverified 0-quantity balance rows to hide positive legacy stock, but honors genuine 0 when reducing/count movements exist", () => {
    const unverified = resolveWarehouseStockMaps({
      balances: [
        { product_id: "prod-zero-unverified", warehouse_id: "wh-1", quantity: 0 },
        {
          product_id: "prod-var-zero",
          variant_id: "var-1",
          warehouse_id: "wh-1",
          quantity: 0,
        },
      ],
      warehouses: [{ id: "wh-1", is_default: true }],
      activeWarehouseId: null,
      movements: [{ product_id: "prod-zero-unverified", type: "opening_balance", quantity: 10 }],
    });
    expect(unverified.getProductStock("prod-zero-unverified", 10)).toBe(10);
    expect(unverified.getVariantStock("var-1", 5)).toBe(5);

    const soldOut = resolveWarehouseStockMaps({
      balances: [{ product_id: "prod-sold-out", warehouse_id: "wh-1", quantity: 0 }],
      warehouses: [{ id: "wh-1", is_default: true }],
      activeWarehouseId: null,
      movements: [
        { product_id: "prod-sold-out", warehouse_id: "wh-1", type: "sale", quantity: 10 },
      ],
    });
    expect(soldOut.getProductStock("prod-sold-out", 10)).toBe(0);
  });

  it("recovers orphaned or null-warehouse legacy balances in single-warehouse shops", () => {
    const resolved = resolveWarehouseStockMaps({
      balances: [
        { product_id: "prod-null-wh", warehouse_id: null, quantity: 9 },
        { product_id: "prod-orphan-wh", warehouse_id: "wh-deleted", quantity: 7 },
        { product_id: "prod-inactive-wh", warehouse_id: "wh-old-inactive", quantity: 4 },
      ],
      warehouses: [{ id: "wh-1" }],
      activeWarehouseId: "wh-1",
    });
    expect(resolved.getProductStock("prod-null-wh", 0)).toBe(9);
    expect(resolved.getProductStock("prod-orphan-wh", 0)).toBe(7);
    expect(resolved.getProductStock("prod-inactive-wh", 0)).toBe(4);
  });

  it("sums all matching rows for active warehouse including null-warehouse legacy balance", () => {
    const resolved = resolveWarehouseStockMaps({
      balances: [
        { product_id: "prod-1", warehouse_id: "wh-1", quantity: 8 },
        { product_id: "prod-1", warehouse_id: null, quantity: 3 },
      ],
      warehouses: [{ id: "wh-1" }],
      activeWarehouseId: "wh-1",
    });
    expect(resolved.getProductStock("prod-1", 0)).toBe(11);
  });
});

describe("pickDefaultWarehouseId and planWarehouseStockTargets", () => {
  it("picks default active warehouse cleanly or falls back to the first warehouse", () => {
    expect(pickDefaultWarehouseId([{ id: "wh-a" }, { id: "wh-b", is_default: true }])).toBe("wh-b");
    expect(pickDefaultWarehouseId([{ id: "wh-a" }, { id: "wh-b" }])).toBe("wh-a");
    expect(pickDefaultWarehouseId([])).toBeNull();
  });

  it("targets the stocked warehouse when updating total in unified stock mode without double counting", () => {
    const breakdown = new Map([
      ["wh-2", 6],
      ["wh-1", 0],
    ]);
    expect(
      planWarehouseStockTargets({
        desiredTotal: 10,
        currentTotal: 6,
        activeWarehouseId: null,
        defaultWarehouseId: "wh-1",
        warehouseBreakdown: breakdown,
      }),
    ).toEqual([{ warehouseId: "wh-2", targetQuantity: 10, delta: 4 }]);
  });

  it("adjusts across branches when desired total is lower than combined branch quantities", () => {
    const breakdown = new Map([
      ["wh-1", 4],
      ["wh-2", 6],
    ]);
    expect(
      planWarehouseStockTargets({
        desiredTotal: 3,
        currentTotal: 10,
        activeWarehouseId: null,
        defaultWarehouseId: "wh-1",
        warehouseBreakdown: breakdown,
      }),
    ).toEqual([
      { warehouseId: "wh-2", targetQuantity: 3, delta: -3 },
      { warehouseId: "wh-1", targetQuantity: 0, delta: -4 },
    ]);
  });

  it("targets only the active warehouse when branch-filtered", () => {
    expect(
      planWarehouseStockTargets({
        desiredTotal: 12,
        currentTotal: 5,
        activeWarehouseId: "wh-2",
        defaultWarehouseId: "wh-1",
      }),
    ).toEqual([{ warehouseId: "wh-2", targetQuantity: 12, delta: 7 }]);
  });
});

describe("filterStockCountItems and summarizeStockCountDraft", () => {
  const sampleItems = [
    {
      id: "1",
      name: "House Roast Beans",
      category: "Coffee",
      categoryId: "cat-coffee",
      sku: "BEANS-01",
      barcode: "4800001000011",
      stock: 15,
      lowStockAlert: 5,
    },
    {
      id: "2",
      name: "Oat Milk 1L",
      category: "Dairy",
      categoryId: "cat-dairy",
      sku: "MILK-OAT",
      barcode: "4800001000028",
      stock: 3,
      lowStockAlert: 4,
    },
    {
      id: "3",
      name: "Old Sugar Packets",
      category: "General",
      categoryId: null,
      sku: "",
      barcode: "OLD-SUGAR",
      stock: 0,
      lowStockAlert: 2,
    },
  ];

  it("matches across name, category, sku, and barcode", () => {
    expect(filterStockCountItems(sampleItems, { query: "milk-oat" }).map((i) => i.id)).toEqual([
      "2",
    ]);
    expect(filterStockCountItems(sampleItems, { query: "4800001000011" }).map((i) => i.id)).toEqual(
      ["1"],
    );
    expect(filterStockCountItems(sampleItems, { query: "old-sugar" }).map((i) => i.id)).toEqual([
      "3",
    ]);
  });

  it("filters by category including uncategorized items", () => {
    expect(
      filterStockCountItems(sampleItems, { categoryFilter: "uncategorized" }).map((i) => i.id),
    ).toEqual(["3"]);
    expect(
      filterStockCountItems(sampleItems, { categoryFilter: "cat-coffee" }).map((i) => i.id),
    ).toEqual(["1"]);
  });

  it("filters by changed and low scopes and summarizes draft changes", () => {
    const draftCounts = { "1": 18, "2": 1 };
    expect(
      filterStockCountItems(sampleItems, { scope: "changed", draftCounts }).map((i) => i.id),
    ).toEqual(["1", "2"]);
    expect(
      filterStockCountItems(sampleItems, { scope: "low", draftCounts }).map((i) => i.id),
    ).toEqual(["2", "3"]);

    expect(summarizeStockCountDraft(sampleItems, draftCounts)).toEqual({
      totalItems: 3,
      changedCount: 2,
      increaseCount: 1,
      decreaseCount: 1,
      lowCount: 2,
    });
  });
});
