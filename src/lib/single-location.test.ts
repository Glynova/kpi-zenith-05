import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ALL_ACCESS_CAPABILITY_GROUPS, routeFeature } from "./billing";
import { BUSINESS_TYPES, DEFAULT_SETTINGS, FEATURE_GROUPS, TRACK_ITEMS } from "./business-config";
import { routeCapability } from "./capabilities";
import { NAV_GROUPS } from "./nav";

describe("single-location consolidation & cross-business stock transfers", () => {
  it("removes multi-location and intra-location transfer capability toggles from business setup defaults", () => {
    expect(DEFAULT_SETTINGS.track_locations).toBe(false);
    expect(DEFAULT_SETTINGS.enable_stock_transfers).toBe(false);

    const allFeatureKeys = FEATURE_GROUPS.flatMap((group) => group.items.map((item) => item.key));
    expect(allFeatureKeys).not.toContain("track_locations");
    expect(allFeatureKeys).not.toContain("enable_stock_transfers");

    for (const businessType of BUSINESS_TYPES) {
      expect(businessType.defaults.track_locations).toBe(false);
      expect(businessType.defaults.enable_stock_transfers).toBe(false);
    }

    const trackKeys = TRACK_ITEMS.map((item) => item.key);
    expect(trackKeys).not.toContain("locations");

    const billingKeys = ALL_ACCESS_CAPABILITY_GROUPS.flatMap((group) => group.items);
    expect(billingKeys).not.toContain("multi_warehouse");
  });

  it("keeps /transfers accessible across single-location businesses for business-to-business moves", () => {
    expect(routeCapability("/transfers")).toBeUndefined();
    expect(routeFeature("/transfers")).toBeUndefined();

    const inventoryGroup = NAV_GROUPS.find((group) => group.id === "inventory");
    const transferNav = inventoryGroup?.items.find((item) => item.url === "/transfers");
    expect(transferNav?.title).toBe("Move Stock");
    expect(transferNav?.feature).toBeUndefined();
  });

  it("ships an idempotent Supabase migration that merges balances without double counting and soft-retires extra warehouses", () => {
    const sqlPath = path.join(
      process.cwd(),
      "supabase/migrations/20261217000200_single_location_consolidation.sql",
    );
    const sql = readFileSync(sqlPath, "utf8");

    expect(sql).toContain("SUM(ib.quantity)");
    expect(sql).toContain("DELETE FROM public.inventory_balances");
    expect(sql).toContain("SET is_active = false");
    expect(sql).toContain("is_default = false");
    expect(sql).toContain("SET track_locations = false");
    expect(sql).toContain("enable_stock_transfers = false");
    expect(sql).toContain("guard_transfer_capability");
    expect(sql).toContain("create_stock_transfer");
    expect(sql).toContain("receive_stock_transfer");
    expect(sql).not.toContain(
      "require_capability(NEW.source_business_id, 'enable_stock_transfers'",
    );
  });
});
