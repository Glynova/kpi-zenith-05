/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

import {
  deleteUserAccountByAdmin,
  inspectUserDeletion,
  resolveBusinessLifecycleStatus,
  setBusinessLifecycle,
  setUpUserBusinessByAdmin,
  transferBusinessOwnership,
} from "./platform-admin.server";

type RowMap = Record<string, any[]>;

function createMockAdmin(seed: RowMap, options?: { missingLifecycleColumn?: boolean }) {
  const tables: RowMap = {
    profiles: [...(seed.profiles ?? [])],
    platform_admins: [...(seed.platform_admins ?? [])],
    businesses: [...(seed.businesses ?? [])],
    user_businesses: [...(seed.user_businesses ?? [])],
    business_settings: [...(seed.business_settings ?? [])],
    business_compliance: [...(seed.business_compliance ?? [])],
    business_tax_profiles: [...(seed.business_tax_profiles ?? [])],
    business_onboarding: [...(seed.business_onboarding ?? [])],
    warehouses: [...(seed.warehouses ?? [])],
    subscriptions: [...(seed.subscriptions ?? [])],
    subscription_plans: [
      ...(seed.subscription_plans ?? [
        {
          id: "plan-1",
          slug: "all_access_1m",
          name: "All-Access Monthly",
          price: 20,
          currency: "USD",
          trial_days: 14,
          status: "active",
        },
      ]),
    ],
    country_pack_configs: [...(seed.country_pack_configs ?? [])],
    tax_regimes: [...(seed.tax_regimes ?? [])],
    audit_logs: [...(seed.audit_logs ?? [])],
    negative_stock_approvals: [...(seed.negative_stock_approvals ?? [])],
  };

  let idSeq = 1;
  const deletedAuthUsers: string[] = [];

  function matchFilters(row: any, filters: Array<(r: any) => boolean>) {
    return filters.every((fn) => fn(row));
  }

  function makeBuilder(table: string) {
    const filters: Array<(r: any) => boolean> = [];
    let pendingOp: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: any = null;
    let onConflictCol = "id";
    let ignoreDuplicates = false;

    const builder: any = {
      select() {
        return builder;
      },
      insert(rows: any) {
        pendingOp = "insert";
        payload = rows;
        return builder;
      },
      update(patch: any) {
        pendingOp = "update";
        payload = patch;
        return builder;
      },
      upsert(rows: any, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
        pendingOp = "upsert";
        payload = rows;
        onConflictCol = opts?.onConflict ?? "id";
        ignoreDuplicates = Boolean(opts?.ignoreDuplicates);
        return builder;
      },
      delete() {
        pendingOp = "delete";
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: any) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      async maybeSingle() {
        const res = await exec(false);
        return {
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data,
          error: res.error,
        };
      },
      async single() {
        const res = await exec(true);
        const row = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        return { data: row, error: res.error };
      },
      then(resolve: (v: any) => any, reject?: (e: any) => any) {
        return exec(false).then(resolve, reject);
      },
    };

    async function exec(singleRow: boolean) {
      const list = (tables[table] ??= []);

      if (pendingOp === "insert") {
        const items = Array.isArray(payload) ? payload : [payload];
        const created = items.map((item) => ({
          id: item.id ?? `${table}-${idSeq++}`,
          ...item,
        }));
        list.push(...created);
        return { data: singleRow ? created[0] : created, error: null };
      }

      if (pendingOp === "update") {
        if (
          table === "businesses" &&
          options?.missingLifecycleColumn &&
          payload &&
          ("status" in payload || "deactivated_at" in payload || "deactivated_by" in payload)
        ) {
          return {
            data: null,
            error: {
              code: "42703",
              message: 'column "status" of relation "businesses" does not exist',
            },
          };
        }
        const matched = list.filter((r) => matchFilters(r, filters));
        for (const row of matched) {
          Object.assign(row, payload);
        }
        return { data: matched, error: null };
      }

      if (pendingOp === "upsert") {
        const items = Array.isArray(payload) ? payload : [payload];
        const cols = onConflictCol.split(",").map((s) => s.trim());
        const out: any[] = [];
        for (const item of items) {
          const existing = list.find((r) => cols.every((c) => r[c] === item[c]));
          if (existing) {
            if (!ignoreDuplicates) Object.assign(existing, item);
            out.push(existing);
          } else {
            const row = { id: item.id ?? `${table}-${idSeq++}`, ...item };
            list.push(row);
            out.push(row);
          }
        }
        return { data: singleRow ? out[0] : out, error: null };
      }

      if (pendingOp === "delete") {
        const remaining = list.filter((r) => !matchFilters(r, filters));
        tables[table] = remaining;
        return { data: null, error: null };
      }

      const matched = list.filter((r) => matchFilters(r, filters));
      return { data: matched, error: null };
    }

    return builder;
  }

  return {
    tables,
    deletedAuthUsers,
    from(table: string) {
      return makeBuilder(table);
    },
    rpc: vi.fn(async () => ({ data: null, error: null })),
    auth: {
      admin: {
        getUserById: vi.fn(async (uid: string) => {
          const prof = tables.profiles.find((p) => p.id === uid);
          return prof
            ? { data: { user: { id: prof.id, email: prof.email, user_metadata: {} } }, error: null }
            : { data: { user: null }, error: { message: "not found" } };
        }),
        deleteUser: vi.fn(async (uid: string) => {
          deletedAuthUsers.push(uid);
          return { data: {}, error: null };
        }),
      },
    },
  };
}

describe("platform admin user & business lifecycle", () => {
  it("blocks deleting a user who is the sole active owner of an active shop until ownership is transferred", async () => {
    const admin = createMockAdmin({
      profiles: [
        { id: "admin-1", email: "admin@daraven.com", full_name: "Platform Admin" },
        { id: "owner-1", email: "owner@shop.test", full_name: "Shop Owner" },
        { id: "staff-2", email: "manager@shop.test", full_name: "Store Manager" },
      ],
      platform_admins: [{ user_id: "admin-1", status: "active" }],
      businesses: [{ id: "biz-1", name: "Harbor Coffee", created_by: "owner-1", status: "active" }],
      user_businesses: [
        { id: "ub-1", business_id: "biz-1", user_id: "owner-1", role: "owner", status: "active" },
        { id: "ub-2", business_id: "biz-1", user_id: "staff-2", role: "manager", status: "active" },
      ],
    });

    const selfCheck = await inspectUserDeletion(admin, "admin-1", "admin-1");
    expect(selfCheck.isSelf).toBe(true);
    expect(selfCheck.canDelete).toBe(false);

    const blockedCheck = await inspectUserDeletion(admin, "admin-1", "owner-1");
    expect(blockedCheck.canDelete).toBe(false);
    expect(blockedCheck.blockingBusinesses.map((b) => b.name)).toEqual(["Harbor Coffee"]);

    await expect(deleteUserAccountByAdmin(admin, "admin-1", "owner-1")).rejects.toThrow(
      /Transfer ownership or deactivate/i,
    );

    await transferBusinessOwnership(admin, "admin-1", {
      businessId: "biz-1",
      newOwnerUserId: "staff-2",
      previousOwnerAction: "remove",
      previousOwnerUserId: "owner-1",
    });

    const unblocked = await inspectUserDeletion(admin, "admin-1", "owner-1");
    expect(unblocked.canDelete).toBe(true);
    expect(unblocked.blockingBusinesses).toEqual([]);

    const delRes = await deleteUserAccountByAdmin(admin, "admin-1", "owner-1");
    expect(delRes.ok).toBe(true);
    expect(admin.deletedAuthUsers).toEqual(["owner-1"]);
    expect(admin.tables.profiles.some((p) => p.id === "owner-1")).toBe(false);
    expect(admin.tables.businesses[0].created_by).toBe("staff-2");
  });

  it("soft-deactivates and restores businesses while preserving records even before SQL migration runs", async () => {
    const admin = createMockAdmin(
      {
        profiles: [{ id: "owner-1", email: "owner@shop.test", full_name: "Shop Owner" }],
        businesses: [{ id: "biz-1", name: "Harbor Coffee", created_by: "owner-1", type: "retail" }],
        user_businesses: [
          { id: "ub-1", business_id: "biz-1", user_id: "owner-1", role: "owner", status: "active" },
        ],
      },
      { missingLifecycleColumn: true },
    );

    const deact = await setBusinessLifecycle(admin, "admin-1", {
      businessId: "biz-1",
      action: "deactivate",
      reason: "Test shop cleanup",
    });
    expect(deact.lifecycleStatus).toBe("deactivated");
    expect(admin.tables.user_businesses[0].status).toBe("suspended");
    expect(
      resolveBusinessLifecycleStatus(
        admin.tables.businesses[0],
        admin.tables.business_settings[0]?.extra,
      ),
    ).toBe("deactivated");

    // Soft-deactivated shop no longer blocks owner deletion
    const inspectAfterDeactivate = await inspectUserDeletion(admin, "admin-1", "owner-1");
    expect(inspectAfterDeactivate.canDelete).toBe(true);

    const restored = await setBusinessLifecycle(admin, "admin-1", {
      businessId: "biz-1",
      action: "restore",
    });
    expect(restored.lifecycleStatus).toBe("active");
    expect(admin.tables.user_businesses[0].status).toBe("active");
    expect(admin.tables.business_settings[0].extra.deactivation_snapshot).toBeUndefined();
  });

  it("provisions both Starter Shell and Full Setup businesses for a selected user", async () => {
    const admin = createMockAdmin({
      profiles: [{ id: "user-1", email: "merchant@shop.test", full_name: "Merchant" }],
    });

    const starter = await setUpUserBusinessByAdmin(admin, "admin-1", {
      mode: "starter",
      targetUserId: "user-1",
      shopName: "Starter Mart",
      dbType: "retail",
      country: "PH",
      currencyCode: "PHP",
      timezone: "Asia/Manila",
      city: "Manila",
    });
    expect(starter.mode).toBe("starter");
    expect(starter.createdNew).toBe(true);
    expect(starter.onboardingUrl).toMatch(/\/setup$/);
    expect(admin.tables.business_onboarding[0].completed).toBe(false);
    expect(admin.tables.user_businesses[0]).toMatchObject({
      business_id: starter.businessId,
      user_id: "user-1",
      role: "owner",
      status: "active",
    });

    const completed = await setUpUserBusinessByAdmin(admin, "admin-1", {
      mode: "full",
      targetUserId: "user-1",
      existingBusinessId: starter.businessId,
      shopName: "Starter Mart Flagship",
      dbType: "retail",
      country: "SG",
      countryName: "Singapore",
      packCountryCode: "SG",
      taxStatus: "gst_registered",
      currencyCode: "SGD",
      timezone: "Asia/Singapore",
      city: "Orchard",
      multiShop: true,
    });
    expect(completed.mode).toBe("full");
    expect(completed.businessId).toBe(starter.businessId);
    expect(admin.tables.business_onboarding[0].completed).toBe(true);
    expect(admin.tables.business_tax_profiles[0].country_code).toBe("SG");
  });
});
