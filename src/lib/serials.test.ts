import { describe, expect, it } from "vitest";
import {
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
});
