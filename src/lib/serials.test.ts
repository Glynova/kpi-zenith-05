import { describe, expect, it } from "vitest";
import {
  allocateSaleSerials,
  computeReversibleSerialSyncs,
  computeSerialDeleteStockDelta,
  computeSerializedStockDrift,
  computeSerialStatusStockDelta,
  getSerialStatusInfo,
  getWarrantyStatus,
  matchesSerialSearch,
  normalizeSerialStatus,
  parseBulkSerialInput,
  summarizeSerialCounts,
  type ShopSerialRecord,
} from "@/lib/serials";

describe("serial number helpers", () => {
  it("normalizes DB and UI status variants cleanly", () => {
    expect(normalizeSerialStatus("in_stock")).toBe("in_stock");
    expect(normalizeSerialStatus("In stock")).toBe("in_stock");
    expect(normalizeSerialStatus("sold")).toBe("sold");
    expect(normalizeSerialStatus("returned")).toBe("returned");
    expect(normalizeSerialStatus("Defective")).toBe("defective");
    expect(normalizeSerialStatus(undefined)).toBe("in_stock");

    expect(getSerialStatusInfo("defective")).toEqual({
      status: "defective",
      label: "Defective",
      tone: "red",
    });
  });

  it("parses bulk serial input and filters duplicates and existing entries", () => {
    const parsed = parseBulkSerialInput("SN-1001\nSN-1002, sn-1001; SN-1003\tSN-1004\n\nSN-EXIST", [
      "sn-exist",
    ]);
    expect(parsed.uniqueSerials).toEqual(["SN-1001", "SN-1002", "SN-1003", "SN-1004"]);
    expect(parsed.duplicateInInput).toEqual(["sn-1001"]);
    expect(parsed.alreadyTracked).toEqual(["SN-EXIST"]);
  });

  it("classifies warranty expiry relative to today", () => {
    expect(getWarrantyStatus(null, "2026-12-16").state).toBe("none");
    expect(getWarrantyStatus("2026-12-14", "2026-12-16")).toMatchObject({
      state: "expired",
      tone: "red",
      daysRemaining: -2,
    });
    expect(getWarrantyStatus("2026-12-26", "2026-12-16")).toMatchObject({
      state: "expiring",
      tone: "amber",
      daysRemaining: 10,
    });
    expect(getWarrantyStatus("2027-06-01", "2026-12-16")).toMatchObject({
      state: "active",
      tone: "green",
    });
  });

  it("summarizes counts and matches search queries", () => {
    const list: ShopSerialRecord[] = [
      {
        id: "1",
        productId: "p1",
        itemName: "Thermal Printer",
        serialNumber: "TP-001",
        status: "in_stock",
        statusLabel: "In stock",
        supplierName: "Acme Supply",
      },
      {
        id: "2",
        productId: "p1",
        itemName: "Thermal Printer",
        serialNumber: "TP-002",
        status: "sold",
        statusLabel: "Sold",
      },
      {
        id: "3",
        productId: "p2",
        itemName: "Barcode Scanner",
        serialNumber: "BS-009",
        status: "returned",
        statusLabel: "Returned",
        notes: "USB cable loose",
      },
      {
        id: "4",
        productId: "p2",
        itemName: "Barcode Scanner",
        serialNumber: "BS-010",
        status: "defective",
        statusLabel: "Defective",
      },
    ];

    expect(summarizeSerialCounts(list)).toEqual({
      all: 4,
      inStock: 1,
      sold: 1,
      returned: 1,
      defective: 1,
    });
    expect(matchesSerialSearch(list[0], "acme")).toBe(true);
    expect(matchesSerialSearch(list[2], "usb cable")).toBe(true);
    expect(matchesSerialSearch(list[1], "tp-002")).toBe(true);
    expect(matchesSerialSearch(list[3], "thermal")).toBe(false);
  });

  it("computes inventory deltas only when crossing the in_stock boundary", () => {
    expect(computeSerialStatusStockDelta("in_stock", "sold")).toBe(-1);
    expect(computeSerialStatusStockDelta("in_stock", "defective")).toBe(-1);
    expect(computeSerialStatusStockDelta("in_stock", "returned")).toBe(-1);
    expect(computeSerialStatusStockDelta("sold", "in_stock")).toBe(1);
    expect(computeSerialStatusStockDelta("returned", "in_stock")).toBe(1);
    expect(computeSerialStatusStockDelta("defective", "in_stock")).toBe(1);
    expect(computeSerialStatusStockDelta("sold", "defective")).toBe(0);
    expect(computeSerialStatusStockDelta("returned", "defective")).toBe(0);
    expect(computeSerialStatusStockDelta("in_stock", "in_stock")).toBe(0);

    expect(computeSerialDeleteStockDelta("in_stock")).toBe(-1);
    expect(computeSerialDeleteStockDelta("sold")).toBe(0);
    expect(computeSerialDeleteStockDelta("defective")).toBe(0);
    expect(computeSerialDeleteStockDelta("returned")).toBe(0);
  });

  it("auto-picks oldest in_stock serials FIFO while preserving manual picks", () => {
    const res = allocateSaleSerials({
      items: [
        { id: "p-ser", trackSerials: true },
        { id: "p-non", trackSerials: false },
      ],
      serials: [
        {
          id: "s-new",
          productId: "p-ser",
          serialNumber: "SN-003",
          status: "in_stock",
          warehouseId: "wh-1",
          createdAtIso: "2026-12-10T10:00:00Z",
        },
        {
          id: "s-sold",
          productId: "p-ser",
          serialNumber: "SN-000",
          status: "sold",
          warehouseId: "wh-1",
          createdAtIso: "2026-12-01T10:00:00Z",
        },
        {
          id: "s-old-other-wh",
          productId: "p-ser",
          serialNumber: "SN-001",
          status: "in_stock",
          warehouseId: "wh-2",
          createdAtIso: "2026-12-02T10:00:00Z",
        },
        {
          id: "s-old-wh1",
          productId: "p-ser",
          serialNumber: "SN-002",
          status: "in_stock",
          warehouseId: "wh-1",
          createdAtIso: "2026-12-05T10:00:00Z",
        },
      ],
      lines: [
        { itemId: "p-ser", qty: 1, serialIds: ["s-new"], serialNumbers: ["SN-003"] },
        { itemId: "p-ser", qty: 2 },
        { itemId: "p-non", qty: 3 },
      ],
      preferredWarehouseId: "wh-1",
    });

    expect(res.lines[0].serialIds).toEqual(["s-new"]);
    // Line 2 gets wh-1 oldest first (s-old-wh1), then other warehouse oldest (s-old-other-wh), skipping s-new (already consumed) & s-sold
    expect(res.lines[1].serialIds).toEqual(["s-old-wh1", "s-old-other-wh"]);
    expect(res.lines[1].serialNumbers).toEqual(["SN-002", "SN-001"]);
    expect(res.lines[2].serialIds).toBeUndefined();
    expect(res.allocatedSerialIds).toEqual(["s-new", "s-old-wh1", "s-old-other-wh"]);
    expect(res.autoPickedCount).toBe(2);
  });

  it("detects serialized items with already-sold serials whose stock was not deducted", () => {
    const drifted = computeSerializedStockDrift({
      items: [
        { id: "p1", name: "POS Terminal", sellBy: "pc", cost: 4000, stock: 5, trackSerials: true },
        { id: "p2", name: "Scanner", sellBy: "pc", cost: 1200, stock: 2, trackSerials: true },
      ],
      serials: [
        { productId: "p1", status: "in_stock" },
        { productId: "p1", status: "in_stock" },
        { productId: "p1", status: "in_stock" },
        { productId: "p1", status: "sold" },
        { productId: "p1", status: "sold" },
        { productId: "p2", status: "in_stock" },
        { productId: "p2", status: "in_stock" },
      ],
    });

    expect(drifted).toHaveLength(1);
    expect(drifted[0]).toMatchObject({
      productId: "p1",
      stockQty: 5,
      inStockSerialCount: 3,
      soldSerialCount: 2,
      targetStock: 3,
      delta: -2,
      hasUndeductedSoldSerials: true,
    });
  });

  it("preserves unregistered physical stock instead of dropping items to 0 during serial sync", () => {
    const drifted = computeSerializedStockDrift({
      items: [
        // 10 physical units on hand, 2 sold serials not yet deducted (legacy POS cancel), 0 in-stock serials registered
        { id: "p1", name: "Router", stock: 10, trackSerials: true },
        // 8 physical units on hand, 2 sold serials ALREADY deducted cleanly via sales
        { id: "p2", name: "Modem", stock: 8, trackSerials: true },
        // 6 physical units on hand, 1 in_stock serial registered, 0 sold -> unregistered surplus must NOT be wiped
        { id: "p3", name: "Switch", stock: 6, trackSerials: true },
        // 1 unit on hand, 3 in_stock serials registered -> increase up to 3
        { id: "p4", name: "Hub", stock: 1, trackSerials: true },
      ],
      serials: [
        { productId: "p1", status: "sold" },
        { productId: "p1", status: "sold" },
        { productId: "p2", status: "sold" },
        { productId: "p2", status: "sold" },
        { productId: "p3", status: "in_stock" },
        { productId: "p4", status: "in_stock" },
        { productId: "p4", status: "in_stock" },
        { productId: "p4", status: "in_stock" },
      ],
      movements: [
        { itemId: "p1", rawType: "adjustment_in", quantity: 2, reference: "Serial sync" },
        { itemId: "p1", rawType: "sale", quantity: 2, reference: "POS" },
        { itemId: "p2", rawType: "sale", quantity: 2, reference: "POS" },
      ],
    });

    expect(
      drifted.map((d) => ({ id: d.productId, target: d.targetStock, delta: d.delta })),
    ).toEqual([
      { id: "p1", target: 8, delta: -2 },
      { id: "p4", target: 3, delta: 2 },
    ]);
  });

  it("detects un-reverted Serial sync deductions so zeroed-out items can be restored", () => {
    const rev1 = computeReversibleSerialSyncs({
      items: [{ id: "p1", name: "Router", stock: 0 }],
      serials: [{ productId: "p1", status: "sold" }],
      movements: [
        {
          id: "m1",
          itemId: "p1",
          rawType: "adjustment_out",
          quantity: 10,
          reference: "Serial sync",
          reason: "Synced stock (10 -> 0) to in-stock serial numbers",
          warehouseId: "wh-1",
          createdAt: "2026-12-16T10:00:00Z",
        },
      ],
    });
    expect(rev1).toHaveLength(1);
    expect(rev1[0]).toMatchObject({
      productId: "p1",
      currentStock: 0,
      deductedQty: 10,
      restoredTargetStock: 10,
      warehouseQuantities: [{ warehouseId: "wh-1", quantity: 10 }],
    });

    // Once a Serial sync restore movement occurs afterwards, it is no longer pending recovery.
    const rev2 = computeReversibleSerialSyncs({
      items: [{ id: "p1", name: "Router", stock: 9 }],
      serials: [{ productId: "p1", status: "sold" }],
      movements: [
        {
          id: "m1",
          itemId: "p1",
          rawType: "adjustment_out",
          quantity: 10,
          reference: "Serial sync",
          createdAt: "2026-12-16T10:00:00Z",
        },
        {
          id: "m2",
          itemId: "p1",
          rawType: "adjustment_in",
          quantity: 9,
          reference: "Serial sync restore",
          createdAt: "2026-12-16T11:00:00Z",
        },
      ],
    });
    expect(rev2).toHaveLength(0);
  });
});
