import { describe, expect, it } from "vitest";

import {
  addDaysIso,
  buildTrackedExpiryEntries,
  classifyExpiryStatus,
  computeDaysRemaining,
  matchesExpiryFilter,
  summarizeExpiryCounts,
  toIsoDateString,
  type ShopBatch,
} from "@/lib/expiration";

describe("expiration tracker helpers", () => {
  it("parses ISO and timestamp strings into YYYY-MM-DD", () => {
    expect(toIsoDateString("2026-12-20")).toBe("2026-12-20");
    expect(toIsoDateString("2026-12-20T14:30:00Z")).toBe("2026-12-20");
    expect(toIsoDateString("  ")).toBeNull();
    expect(toIsoDateString(null)).toBeNull();
  });

  it("computes calendar day deltas and countdown alerts cleanly", () => {
    const ref = "2026-12-16";
    expect(computeDaysRemaining("2026-12-14", ref)).toBe(-2);
    expect(computeDaysRemaining("2026-12-16", ref)).toBe(0);
    expect(computeDaysRemaining("2026-12-23", ref)).toBe(7);
    expect(addDaysIso(ref, 7)).toBe("2026-12-23");

    expect(classifyExpiryStatus("2026-12-14", ref)).toEqual({
      bucket: "expired",
      tone: "red",
      daysRemaining: -2,
      label: "2d overdue",
    });
    expect(classifyExpiryStatus("2026-12-16", ref)).toEqual({
      bucket: "soon_7",
      tone: "red",
      daysRemaining: 0,
      label: "Today",
    });
    expect(classifyExpiryStatus("2026-12-21", ref)).toEqual({
      bucket: "soon_7",
      tone: "amber",
      daysRemaining: 5,
      label: "5d left",
    });
    expect(classifyExpiryStatus("2027-01-05", ref)).toEqual({
      bucket: "soon_30",
      tone: "blue",
      daysRemaining: 20,
      label: "20d left",
    });
    expect(classifyExpiryStatus("2027-02-01", ref)).toEqual({
      bucket: "later",
      tone: "slate",
      daysRemaining: 47,
      label: "47d left",
    });
  });

  it("merges active batches and standalone product expiries sorted by urgency", () => {
    const ref = "2026-12-16";
    const items = [
      {
        id: "item-1",
        name: "Whole Milk",
        category: "Dairy",
        sellBy: "L",
        stock: 10,
        ownExpiryDateIso: "2026-12-18",
      },
      {
        id: "item-2",
        name: "Greek Yogurt",
        category: "Dairy",
        sellBy: "tub",
        stock: 12,
        ownExpiryDateIso: null,
      },
    ];
    const batches: ShopBatch[] = [
      {
        id: "b-1",
        productId: "item-2",
        productName: "Greek Yogurt",
        sellBy: "tub",
        category: "Dairy",
        warehouseId: "wh-1",
        batchNumber: "LOT-01",
        expiryDateIso: "2026-12-14",
        quantity: 6,
        remainingQuantity: 4,
        status: "active",
      },
      {
        id: "b-2",
        productId: "item-2",
        productName: "Greek Yogurt",
        sellBy: "tub",
        category: "Dairy",
        warehouseId: "wh-1",
        batchNumber: "LOT-02",
        expiryDateIso: "2027-01-02",
        quantity: 8,
        remainingQuantity: 8,
        status: "active",
      },
      {
        id: "b-cleared",
        productId: "item-2",
        productName: "Greek Yogurt",
        sellBy: "tub",
        category: "Dairy",
        warehouseId: "wh-1",
        batchNumber: "LOT-OLD",
        expiryDateIso: "2026-12-01",
        quantity: 5,
        remainingQuantity: 5,
        status: "cleared",
      },
    ];

    const entries = buildTrackedExpiryEntries({ items, batches, referenceIso: ref });
    expect(entries.map((e) => e.key)).toEqual(["batch:b-1", "item:item-1", "batch:b-2"]);

    expect(entries.filter((e) => matchesExpiryFilter(e, "expired"))).toHaveLength(1);
    expect(entries.filter((e) => matchesExpiryFilter(e, "soon_7"))).toHaveLength(1);
    expect(entries.filter((e) => matchesExpiryFilter(e, "soon_30"))).toHaveLength(2);
    expect(entries.filter((e) => matchesExpiryFilter(e, "all"))).toHaveLength(3);

    expect(summarizeExpiryCounts(entries)).toEqual({
      expired: 1,
      soon7: 1,
      soon30: 2,
      all: 3,
      unitsAtRisk: 14,
    });
  });
});
