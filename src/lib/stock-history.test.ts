import { describe, expect, it } from "vitest";
import {
  buildAccountNameLookup,
  filterStockMovements,
  resolveAccountDisplayName,
  resolveMovementInitiatedBy,
  type StockMovementFilterable,
} from "./stock-history";

describe("stock-history account resolution", () => {
  it("prefers trimmed full name and falls back to email", () => {
    expect(resolveAccountDisplayName({ fullName: "  Ana Reyes  ", email: "ana@shop.ph" })).toBe(
      "Ana Reyes",
    );
    expect(resolveAccountDisplayName({ fullName: "   ", email: "cashier@shop.ph" })).toBe(
      "cashier@shop.ph",
    );
    expect(resolveAccountDisplayName({ fullName: null, email: null })).toBeNull();
  });

  it("merges directory, current user, and employee records while keeping full-name precedence", () => {
    const lookup = buildAccountNameLookup({
      directory: [
        { userId: "user-owner", fullName: "Marco Santos", email: "owner@shop.ph" },
        { userId: "user-email-only", fullName: null, email: "staff@shop.ph" },
        { userId: "user-partial", fullName: null, email: "partial@shop.ph" },
      ],
      employees: [
        { user_id: "user-partial", full_name: "Bea Cruz", email: "partial@shop.ph" },
        { user_id: "user-emp-only", full_name: "Lito Tan", email: "lito@shop.ph" },
      ],
      currentUser: {
        userId: "user-current",
        fullName: "",
        email: "current@shop.ph",
      },
    });

    expect(resolveMovementInitiatedBy("user-owner", lookup)).toBe("Marco Santos");
    expect(resolveMovementInitiatedBy("user-email-only", lookup)).toBe("staff@shop.ph");
    expect(resolveMovementInitiatedBy("user-partial", lookup)).toBe("Bea Cruz");
    expect(resolveMovementInitiatedBy("user-emp-only", lookup)).toBe("Lito Tan");
    expect(resolveMovementInitiatedBy("user-current", lookup)).toBe("current@shop.ph");
  });

  it("falls back to System when createdById is missing or unmapped", () => {
    const lookup = buildAccountNameLookup({
      directory: [{ userId: "user-1", fullName: "Ana Reyes", email: "ana@shop.ph" }],
    });

    expect(resolveMovementInitiatedBy(null, lookup)).toBe("System");
    expect(resolveMovementInitiatedBy(undefined, lookup)).toBe("System");
    expect(resolveMovementInitiatedBy("   ", lookup)).toBe("System");
    expect(resolveMovementInitiatedBy("unknown-id", lookup)).toBe("System");
  });
});

describe("filterStockMovements", () => {
  const sample: StockMovementFilterable[] = [
    {
      direction: "out",
      itemName: "Roaster Gift Set",
      typeLabel: "Sold",
      reason: "",
      reference: "OR-0001",
      initiatedBy: "Ana Reyes",
    },
    {
      direction: "in",
      itemName: "Artisan Loaf",
      typeLabel: "Restocked",
      reason: "Morning delivery",
      reference: "PO-104",
      initiatedBy: "purchasing@shop.ph",
    },
    {
      direction: "adjustment",
      itemName: "Specialty Latte & Pastry",
      typeLabel: "Adjusted (+)",
      reason: "Physical shelf count",
      reference: "",
      initiatedBy: "System",
    },
  ];

  it("filters by direction and case-insensitive search including initiating account", () => {
    expect(filterStockMovements(sample, { direction: "all", query: "ana reyes" })).toHaveLength(1);
    expect(filterStockMovements(sample, { direction: "all", query: "ANA" })[0]?.itemName).toBe(
      "Roaster Gift Set",
    );
    expect(
      filterStockMovements(sample, { direction: "in", query: "purchasing@shop.ph" }),
    ).toHaveLength(1);
    expect(filterStockMovements(sample, { direction: "out", query: "system" })).toHaveLength(0);
    expect(filterStockMovements(sample, { direction: "adjustment", query: "system" })).toHaveLength(
      1,
    );
    expect(filterStockMovements(sample, { direction: "all", query: "PO-104" })).toHaveLength(1);
  });
});
