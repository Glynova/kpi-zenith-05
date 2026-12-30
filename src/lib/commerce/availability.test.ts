import { describe, expect, it } from "vitest";
import {
  ONLINE_SELLING_ENABLED,
  ONLINE_SELLING_STATUS_LABEL,
  getOnlineSellingItemMeta,
} from "./availability";
import { packMoreGroupColumns, type MoreGroupId } from "../more-layout";
import { canAccessRoute } from "../permissions";

describe("online selling availability", () => {
  it("disables Online selling in the More directory with a Coming soon status label", () => {
    expect(ONLINE_SELLING_ENABLED).toBe(false);
    expect(getOnlineSellingItemMeta()).toEqual({
      disabled: true,
      statusLabel: ONLINE_SELLING_STATUS_LABEL,
      to: "/commerce/sales-channels",
    });
  });

  it("allows re-enabling Online selling via a single boolean toggle", () => {
    expect(getOnlineSellingItemMeta(true)).toEqual({
      disabled: false,
      to: "/commerce/sales-channels",
    });
  });

  it("preserves existing route RBAC and balanced More column packing", () => {
    expect(canAccessRoute("owner", "/commerce/sales-channels")).toBe(true);
    expect(canAccessRoute("admin", "/commerce/sales-channels")).toBe(true);
    expect(canAccessRoute("manager", "/commerce/sales-channels")).toBe(true);
    expect(canAccessRoute("cashier", "/commerce/sales-channels")).toBe(false);

    const groups: { id: MoreGroupId; items: string[] }[] = [
      {
        id: "customers",
        items: ["Customers", "Loyalty", "Gift cards", "Online selling", "Cashier"],
      },
      { id: "operations", items: ["Returns", "Insights", "Activity", "Backup"] },
      { id: "team", items: ["Staff", "Time", "Website", "Partner"] },
      { id: "settings", items: ["Settings", "Text size", "Help"] },
    ];
    const packed = packMoreGroupColumns(groups, 2);
    expect(packed).toHaveLength(2);
    const counts = packed.map((col) => col.reduce((sum, g) => sum + g.items.length, 0));
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });
});
