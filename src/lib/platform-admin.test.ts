/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

import {
  deleteUserAccountByAdmin,
  inspectUserDeletion,
  resolveAdminBusinessesList,
  resolveAdminOverview,
  resolveAdminSubscriptions,
  resolveAdminUsersList,
  resolveBusinessLifecycleStatus,
  setBusinessLifecycle,
  setUpUserBusinessByAdmin,
  transferBusinessOwnership,
} from "./platform-admin.server";
import { resolveAdminDateBounds } from "./admin-revenue";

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
    billing_checkouts: [...(seed.billing_checkouts ?? [])],
    billing_invoices: [...(seed.billing_invoices ?? [])],
    subscription_payments: [...(seed.subscription_payments ?? [])],
    promo_code_redemptions: [...(seed.promo_code_redemptions ?? [])],
    promo_codes: [...(seed.promo_codes ?? [])],
    affiliate_commissions: [...(seed.affiliate_commissions ?? [])],
    affiliate_referrals: [...(seed.affiliate_referrals ?? [])],
    affiliate_partners: [...(seed.affiliate_partners ?? [])],
    affiliate_applications: [...(seed.affiliate_applications ?? [])],
    manual_payment_requests: [...(seed.manual_payment_requests ?? [])],
    platform_settings: [...(seed.platform_settings ?? [])],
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

    let selectCountHead = false;
    let selectedCols: string | undefined;
    const builder: any = {
      select(cols?: string, opts?: { count?: string; head?: boolean }) {
        selectedCols = cols;
        selectCountHead = Boolean(opts?.head);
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
        return exec(false).then((res) => {
          if (selectCountHead) {
            return resolve({ count: res.data?.length ?? 0, data: null, error: res.error });
          }
          return resolve(res);
        }, reject);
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

      if (
        table === "businesses" &&
        options?.missingLifecycleColumn &&
        selectedCols &&
        selectedCols !== "*" &&
        selectedCols
          .split(",")
          .map((s) => s.trim())
          .includes("status")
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

describe("admin paid subscribers, Today-default date range, and promo revenue", () => {
  it("defaults date bounds to Today in Manila time and handles custom ranges cleanly", () => {
    // 2026-12-12T06:00:00Z = 2026-12-12 14:00 in Asia/Manila
    const now = new Date("2026-12-12T06:00:00Z");
    const todayBounds = resolveAdminDateBounds({}, { now });
    expect(todayBounds.preset).toBe("today");
    expect(todayBounds.startDate).toBe("2026-12-12");
    expect(todayBounds.endDate).toBe("2026-12-12");
    expect(todayBounds.label).toBe("Today");

    const customSwapped = resolveAdminDateBounds(
      { preset: "custom", startDate: "2026-12-12", endDate: "2026-12-10" },
      { now },
    );
    expect(customSwapped.startDate).toBe("2026-12-10");
    expect(customSwapped.endDate).toBe("2026-12-12");
  });

  it("filters real paid shops, deduplicates payments, separates USD/PHP totals, and shows promo code + value", async () => {
    const now = new Date("2026-12-12T06:00:00Z"); // Today = 2026-12-12 Asia/Manila
    const admin = createMockAdmin({
      profiles: [
        { id: "owner-1", email: "cafe@shop.test", full_name: "Cafe Owner" },
        { id: "owner-2", email: "mart@shop.test", full_name: "Mart Owner" },
        { id: "owner-3", email: "trial@shop.test", full_name: "Trial User" },
        { id: "owner-4", email: "deact@shop.test", full_name: "Old Shop" },
      ],
      businesses: [
        { id: "biz-paypal", name: "Harbor Cafe", created_by: "owner-1", status: "active" },
        { id: "biz-qrph", name: "Bayan Mart", created_by: "owner-2", status: "active" },
        { id: "biz-trial", name: "Free Trial Shop", created_by: "owner-3", status: "active" },
        { id: "biz-manual", name: "Manual Unpaid Shop", created_by: "owner-3", status: "active" },
        { id: "biz-dead", name: "Closed Test Shop", created_by: "owner-4", status: "deactivated" },
      ],
      user_businesses: [
        { business_id: "biz-paypal", user_id: "owner-1", role: "owner", status: "active" },
        { business_id: "biz-qrph", user_id: "owner-2", role: "owner", status: "active" },
        { business_id: "biz-trial", user_id: "owner-3", role: "owner", status: "active" },
      ],
      subscription_plans: [
        {
          id: "plan-1m",
          slug: "all_access_1m",
          name: "All-Access · 1 Month",
          price: 20,
          currency: "USD",
        },
      ],
      subscriptions: [
        {
          id: "sub-paypal",
          business_id: "biz-paypal",
          plan_id: "plan-1m",
          status: "active",
          current_period_end: "2027-01-12T00:00:00Z",
        },
        {
          id: "sub-qrph",
          business_id: "biz-qrph",
          plan_id: "plan-1m",
          status: "active",
          current_period_end: "2027-01-11T00:00:00Z",
        },
        {
          id: "sub-trial",
          business_id: "biz-trial",
          plan_id: "plan-1m",
          status: "trialing",
          trial_ends_at: "2026-12-26T00:00:00Z",
        },
        {
          id: "sub-manual",
          business_id: "biz-manual",
          plan_id: "plan-1m",
          status: "active",
        },
        {
          id: "sub-dead",
          business_id: "biz-dead",
          plan_id: "plan-1m",
          status: "active",
        },
      ],
      promo_codes: [
        { id: "promo-999", code: "NINETY99", discount_type: "percentage", discount_value: 99.9 },
        { id: "promo-500", code: "SAVE500", discount_type: "fixed", discount_value: 500 },
      ],
      billing_checkouts: [
        // Today PayPal checkout with 99.9% off ($0.02 paid)
        {
          id: "chk-1",
          business_id: "biz-paypal",
          plan_id: "plan-1m",
          status: "succeeded",
          amount: 0.02,
          currency: "USD",
          paymongo_payment_intent_id: "paypal:ORD_999",
          promo_code: "NINETY99",
          promo_snapshot: {
            gateway: "paypal",
            code: "NINETY99",
            promoId: "promo-999",
            discountType: "percentage",
            discountValue: 99.9,
            originalAmount: 20,
            discountAmount: 19.98,
            finalAmount: 0.02,
          },
          completed_at: "2026-12-12T04:00:00Z",
        },
        // Yesterday QR Ph checkout with ₱500 off (₱665 paid)
        {
          id: "chk-2",
          business_id: "biz-qrph",
          plan_id: "plan-1m",
          status: "succeeded",
          amount: 665,
          amount_centavos: 66500,
          currency: "PHP",
          payment_method_type: "qrph",
          paymongo_payment_intent_id: "pi_qr_500",
          promo_code: "SAVE500",
          promo_snapshot: {
            code: "SAVE500",
            promoId: "promo-500",
            discountType: "fixed",
            discountValue: 500,
            originalAmount: 1165,
            discountAmount: 500,
            finalAmount: 665,
          },
          completed_at: "2026-12-11T08:00:00Z",
        },
        // Deactivated shop checkout must be excluded from active revenue
        {
          id: "chk-dead",
          business_id: "biz-dead",
          plan_id: "plan-1m",
          status: "succeeded",
          amount: 20,
          currency: "USD",
          paymongo_payment_intent_id: "paypal:ORD_DEAD",
          completed_at: "2026-12-12T05:00:00Z",
        },
        // Sandbox/test checkout (test_mode: true) must be excluded from live revenue & paid subscribers
        {
          id: "chk-sandbox",
          business_id: "biz-manual",
          plan_id: "plan-1m",
          status: "succeeded",
          test_mode: true,
          amount: 0.02,
          currency: "USD",
          paymongo_payment_intent_id: "paypal:ORD_TEST3",
          promo_code: "TEST3",
          promo_snapshot: {
            gateway: "paypal",
            code: "TEST3",
            discountType: "percentage",
            discountValue: 99.9,
            originalAmount: 20,
            discountAmount: 19.98,
            finalAmount: 0.02,
          },
          completed_at: "2026-12-12T05:54:00Z",
        },
      ],
      // Duplicate billing_invoices matching the checkouts above — must NOT double count!
      billing_invoices: [
        {
          id: "inv-1",
          business_id: "biz-paypal",
          subscription_id: "sub-paypal",
          external_invoice_id: "paypal:ORD_999",
          amount: 0.02,
          currency: "USD",
          status: "paid",
          paid_at: "2026-12-12T04:00:00Z",
        },
        {
          id: "inv-2",
          business_id: "biz-qrph",
          subscription_id: "sub-qrph",
          external_invoice_id: "qrph:pi_qr_500",
          amount: 665,
          currency: "PHP",
          status: "paid",
          paid_at: "2026-12-11T08:00:00Z",
        },
        {
          id: "inv-sandbox",
          business_id: "biz-manual",
          subscription_id: "sub-manual",
          external_invoice_id: "paypal:ORD_TEST3",
          amount: 0.02,
          currency: "USD",
          status: "paid",
          paid_at: "2026-12-12T05:54:00Z",
        },
      ],
    });

    // Default Today overview
    const todayOverview = await resolveAdminOverview(
      admin,
      {},
      { now, getFxRate: async () => ({ rate: 58.25 }) },
    );
    expect(todayOverview.paidSubscribersCount).toBe(2); // Harbor Cafe + Bayan Mart only (excludes TEST3)
    expect(todayOverview.trials).toBe(1);
    expect(todayOverview.revenueSummary).toMatchObject({
      preset: "today",
      usdTotal: 0.02,
      phpTotal: 0,
      combinedPhpEquivalent: 1.17,
      paidPaymentsCount: 1,
      promoRedemptionCount: 1,
      totalDiscountUsd: 19.98,
    });
    expect(todayOverview.paidPayments).toHaveLength(1);
    expect(todayOverview.paidPayments[0]).toMatchObject({
      businessName: "Harbor Cafe",
      ownerEmail: "cafe@shop.test",
      gateway: "PayPal",
      currency: "USD",
      exactPaidAmount: 0.02,
      originalAmount: 20,
      promoCode: "NINETY99",
      promoDiscountAmount: 19.98,
      promoRuleLabel: "99.9% off",
    });

    // Custom date range covering Yesterday + Today includes both PayPal ($0.02) and QR Ph (₱665) without duplicates
    const subsRes = await resolveAdminSubscriptions(
      admin,
      { preset: "custom", startDate: "2026-12-11", endDate: "2026-12-12" },
      { now, getFxRate: async () => ({ rate: 58.25 }) },
    );
    expect(subsRes.revenueSummary).toMatchObject({
      usdTotal: 0.02,
      phpTotal: 665,
      combinedPhpEquivalent: 666.17,
      paidPaymentsCount: 2,
      payingShopsCount: 2,
      promoRedemptionCount: 2,
      totalDiscountUsd: 19.98,
      totalDiscountPhp: 500,
    });
    expect(subsRes.paidPayments).toHaveLength(2);

    const paidOnly = subsRes.subscriptions.filter((s) => s.is_paid_subscriber);
    expect(paidOnly.map((s) => s.business_name)).toEqual(["Harbor Cafe", "Bayan Mart"]);
    const qrRow = paidOnly.find((s) => s.business_name === "Bayan Mart")!;
    expect(qrRow).toMatchObject({
      last_paid_amount: 665,
      last_paid_currency: "PHP",
      last_original_amount: 1165,
      last_gateway: "QR Ph",
      last_promo_code: "SAVE500",
      last_promo_discount_amount: 500,
      last_promo_rule_label: "₱500 off",
    });
  });

  it("resolves real shop names and paid counts when businesses.status column is not yet migrated", async () => {
    const now = new Date("2026-12-12T06:00:00Z");
    const admin = createMockAdmin(
      {
        profiles: [{ id: "owner-1", email: "cafe@shop.test", full_name: "Cafe Owner" }],
        businesses: [{ id: "biz-1", name: "Harbor Cafe", created_by: "owner-1" }],
        user_businesses: [
          { business_id: "biz-1", user_id: "owner-1", role: "owner", status: "active" },
        ],
        subscription_plans: [
          { id: "plan-1m", slug: "all_access_1m", name: "All-Access · 1 Month", price: 20 },
        ],
        subscriptions: [
          { id: "sub-1", business_id: "biz-1", plan_id: "plan-1m", status: "active" },
        ],
        billing_checkouts: [
          {
            id: "chk-live",
            business_id: "biz-1",
            plan_id: "plan-1m",
            status: "succeeded",
            test_mode: false,
            amount: 20,
            currency: "USD",
            paymongo_payment_intent_id: "paypal:ORD_LIVE_1",
            completed_at: "2026-12-12T05:00:00Z",
          },
        ],
      },
      { missingLifecycleColumn: true },
    );

    const overview = await resolveAdminOverview(
      admin,
      {},
      { now, getFxRate: async () => ({ rate: 58.25 }) },
    );
    expect(overview.businesses).toBe(1);
    expect(overview.paidSubscribersCount).toBe(1);
    expect(overview.revenueSummary.usdTotal).toBe(20);
    expect(overview.paidPayments).toHaveLength(1);
    expect(overview.paidPayments[0].businessName).toBe("Harbor Cafe");

    const subs = await resolveAdminSubscriptions(
      admin,
      {},
      { now, getFxRate: async () => ({ rate: 58.25 }) },
    );
    expect(subs.subscriptions[0]).toMatchObject({
      business_name: "Harbor Cafe",
      is_paid_subscriber: true,
    });
  });

  it("includes approved Manual GCash ₱1,000 payments once in revenue ledger and surfaces pending queue counts", async () => {
    const now = new Date("2026-12-15T06:00:00Z"); // Today = 2026-12-15 Asia/Manila
    const admin = createMockAdmin({
      profiles: [{ id: "owner-ph", email: "ph@shop.test", full_name: "Juan Dela Cruz" }],
      businesses: [
        { id: "biz-ph", name: "Manila Roasters", created_by: "owner-ph", status: "active" },
      ],
      user_businesses: [
        { business_id: "biz-ph", user_id: "owner-ph", role: "owner", status: "active" },
      ],
      subscription_plans: [
        {
          id: "plan-1y",
          slug: "all_access_1y",
          name: "All-Access · 1 Year",
          price: 216,
          currency: "USD",
        },
      ],
      subscriptions: [
        {
          id: "sub-ph",
          business_id: "biz-ph",
          plan_id: "plan-1y",
          status: "active",
          current_period_end: "2027-12-15T06:00:00Z",
        },
      ],
      billing_invoices: [
        {
          id: "inv-mgc",
          business_id: "biz-ph",
          subscription_id: "sub-ph",
          external_invoice_id: "manual_gcash:mgc-1",
          invoice_number: "MGC-34567890",
          amount: 1000,
          currency: "PHP",
          status: "paid",
          paid_at: "2026-12-15T05:30:00Z",
          description:
            "Philippines Early Adopter Promo (1 Year Full Access) · GCash Ref 100234567890",
        },
      ],
      subscription_payments: [
        {
          id: "pay-mgc",
          business_id: "biz-ph",
          subscription_id: "sub-ph",
          invoice_id: "inv-mgc",
          paymongo_payment_id: "manual_gcash:mgc-1",
          amount: 1000,
          currency: "PHP",
          status: "paid",
          paid_at: "2026-12-15T05:30:00Z",
          method_brand: "gcash_manual",
          method_last4: "7890",
        },
      ],
      manual_payment_requests: [
        {
          id: "mgc-1",
          business_id: "biz-ph",
          submitted_by_user_id: "owner-ph",
          plan_slug: "all_access_1y",
          amount_php: 1000,
          currency: "PHP",
          term_months: 12,
          reference_number: "100234567890",
          receipt_path: "biz-ph/manual-1.jpg",
          status: "approved",
          created_at: "2026-12-15T05:00:00Z",
        },
        {
          id: "mgc-2",
          business_id: "biz-ph",
          submitted_by_user_id: "owner-ph",
          plan_slug: "all_access_1y",
          amount_php: 1000,
          currency: "PHP",
          term_months: 12,
          reference_number: "900112233445",
          receipt_path: "biz-ph/manual-2.jpg",
          status: "pending",
          created_at: "2026-12-15T05:45:00Z",
        },
      ],
    });

    const overview = await resolveAdminOverview(
      admin,
      {},
      { now, getFxRate: async () => ({ rate: 58.25 }) },
    );
    expect(overview.pendingManualPayments).toBe(1);
    expect(overview.paidSubscribersCount).toBe(1);
    expect(overview.revenueSummary).toMatchObject({
      phpTotal: 1000,
      usdTotal: 0,
      paidPaymentsCount: 1,
    });
    expect(overview.paidPayments[0]).toMatchObject({
      gateway: "Manual GCash",
      currency: "PHP",
      exactPaidAmount: 1000,
      businessName: "Manila Roasters",
    });

    const subs = await resolveAdminSubscriptions(
      admin,
      {},
      { now, getFxRate: async () => ({ rate: 58.25 }) },
    );
    expect(subs.manualPayments.counts).toEqual({
      total: 2,
      pending: 1,
      approved: 1,
      rejected: 0,
    });
    expect(subs.subscriptions[0]).toMatchObject({
      business_name: "Manila Roasters",
      is_paid_subscriber: true,
      last_gateway: "Manual GCash",
      last_paid_amount: 1000,
      last_paid_currency: "PHP",
    });
  });

  it("handles missing secondary tables gracefully in overview, businesses, and users lists", async () => {
    const missingTables = new Set([
      "affiliate_partners",
      "affiliate_applications",
      "affiliate_commissions",
      "affiliate_referrals",
      "business_onboarding",
      "business_settings",
      "platform_admins",
    ]);
    const base = createMockAdmin({
      businesses: [{ id: "biz-1", name: "Sample Shop", created_at: "2026-12-01T00:00:00Z" }],
      profiles: [
        {
          id: "user-1",
          email: "joseabad514@gmail.com",
          full_name: "Jose",
          created_at: "2026-12-01T00:00:00Z",
        },
      ],
    });
    const proxyAdmin = {
      ...base,
      from(table: string) {
        if (!missingTables.has(table)) return base.from(table);
        const error = {
          code: "PGRST205",
          message: `Could not find the table 'public.${table}' in the schema cache`,
        };
        const failing: any = {
          select: () => failing,
          eq: () => failing,
          neq: () => failing,
          in: () => failing,
          order: () => failing,
          limit: () => failing,
          maybeSingle: async () => ({ data: null, error }),
          single: async () => ({ data: null, error }),
          then: (resolve: (v: any) => any) => resolve({ data: null, count: null, error }),
        };
        return failing;
      },
    };

    const overview = await resolveAdminOverview(
      proxyAdmin,
      {},
      { getFxRate: async () => ({ rate: 58 }) },
    );
    expect(overview.businesses).toBe(1);
    expect(overview.users).toBe(1);
    expect(overview.partners).toBe(0);
    expect(overview.pendingApplications).toBe(0);

    const bizRes = await resolveAdminBusinessesList(proxyAdmin);
    expect(bizRes.businesses).toHaveLength(1);
    expect(bizRes.businesses[0]).toMatchObject({
      id: "biz-1",
      name: "Sample Shop",
      onboarding_completed: false,
    });

    const usersRes = await resolveAdminUsersList(proxyAdmin);
    expect(usersRes.users).toHaveLength(1);
    expect(usersRes.users[0]).toMatchObject({
      id: "user-1",
      email: "joseabad514@gmail.com",
    });
  });

  it("still throws non-missing-table errors on admin overview count queries", async () => {
    const base = createMockAdmin({});
    const proxyAdmin = {
      ...base,
      from(table: string) {
        if (table !== "profiles") return base.from(table);
        const error = { code: "42501", message: "permission denied for table profiles" };
        const failing: any = {
          select: () => failing,
          eq: () => failing,
          limit: () => failing,
          then: (resolve: (v: any) => any) => resolve({ data: null, count: null, error }),
        };
        return failing;
      },
    };

    await expect(
      resolveAdminOverview(proxyAdmin, {}, { getFxRate: async () => ({ rate: 58 }) }),
    ).rejects.toThrow("permission denied for table profiles");
  });
});
