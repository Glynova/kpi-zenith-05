/* eslint-disable @typescript-eslint/no-explicit-any -- in-memory Supabase admin test double */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ALL_ACCESS_SLUGS,
  ALL_ACCESS_TERMS,
  FEATURE_KEYS,
  LIMIT_DEFAULT_VALUES,
  LIMIT_KEYS,
  RETIRED_FEATURE_KEYS,
} from "./billing";
import { ensureAllAccessPlansSeeded, resolveOrSeedAllAccessPlan } from "./billing.server";
import { startPlanQrPh } from "./plan-qrph.server";

function createPlanCatalogAdminMock(initialPlans: any[] = []) {
  const tables: Record<string, any[]> = {
    subscription_plans: initialPlans.map((p) => ({ ...p })),
    plan_entitlements: [],
    billing_checkouts: [],
  };
  let idSeq = 1;
  const stats = {
    planUpserts: 0,
    planUpdates: 0,
    entitlementUpserts: 0,
  };

  const buildQuery = (tableName: string) => {
    const filters: Array<(row: any) => boolean> = [];
    let pendingOp: "select" | "update" | "upsert" | "insert" = "select";
    let payload: any = null;
    let conflictCols: string[] = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;
    let wantsRows = false;

    const applyFilters = (rows: any[]) => rows.filter((r) => filters.every((fn) => fn(r)));

    const execute = async (): Promise<{ data: any; error: any }> => {
      const list = tables[tableName] ?? [];
      if (pendingOp === "insert") {
        const items = (Array.isArray(payload) ? payload : [payload]).map((item) => ({
          id: item.id ?? `${tableName}-${idSeq++}`,
          created_at: item.created_at ?? new Date().toISOString(),
          ...item,
        }));
        list.push(...items);
        tables[tableName] = list;
        return { data: Array.isArray(payload) ? items : items[0], error: null };
      }

      if (pendingOp === "update") {
        if (tableName === "subscription_plans") stats.planUpdates += 1;
        const matched = applyFilters(list);
        for (const row of matched) {
          Object.assign(row, payload);
        }
        return { data: wantsRows ? matched.map((r) => ({ ...r })) : null, error: null };
      }

      if (pendingOp === "upsert") {
        if (tableName === "subscription_plans") stats.planUpserts += 1;
        if (tableName === "plan_entitlements") stats.entitlementUpserts += 1;
        const rows = Array.isArray(payload) ? payload : [payload];
        const result: any[] = [];
        for (const incoming of rows) {
          const existing =
            conflictCols.length > 0
              ? list.find((r) => conflictCols.every((c) => r[c] === incoming[c]))
              : undefined;
          if (existing) {
            Object.assign(existing, incoming);
            result.push({ ...existing });
          } else {
            const created = {
              id: incoming.id ?? `${tableName}-${idSeq++}`,
              ...incoming,
            };
            list.push(created);
            result.push({ ...created });
          }
        }
        tables[tableName] = list;
        return { data: wantsRows ? result : null, error: null };
      }

      let matched = applyFilters(list).map((r) => ({ ...r }));
      if (orderCol) {
        matched = matched.sort((a, b) => {
          const av = a[orderCol!];
          const bv = b[orderCol!];
          return av === bv ? 0 : av > bv ? (orderAsc ? 1 : -1) : orderAsc ? -1 : 1;
        });
      }
      if (limitCount !== null) matched = matched.slice(0, limitCount);
      return { data: matched, error: null };
    };

    const q: any = {
      select() {
        wantsRows = true;
        return q;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return q;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return q;
      },
      is(col: string, val: any) {
        filters.push((r) => (r[col] ?? null) === val);
        return q;
      },
      gt(col: string, val: any) {
        filters.push((r) => r[col] > val);
        return q;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return q;
      },
      limit(n: number) {
        limitCount = n;
        return q;
      },
      insert(rows: any) {
        pendingOp = "insert";
        payload = rows;
        return q;
      },
      update(patch: any) {
        pendingOp = "update";
        payload = patch;
        return q;
      },
      upsert(rows: any, opts?: { onConflict?: string }) {
        pendingOp = "upsert";
        payload = rows;
        conflictCols = (opts?.onConflict ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        return q;
      },
      async maybeSingle() {
        const res = await execute();
        return {
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : (res.data ?? null),
          error: res.error,
        };
      },
      async single() {
        const res = await execute();
        const row = Array.isArray(res.data) ? (res.data[0] ?? null) : (res.data ?? null);
        return { data: row, error: row ? res.error : new Error("Row not found") };
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      },
    };
    return q;
  };

  return {
    tables,
    stats,
    from(tableName: string) {
      return buildQuery(tableName);
    },
  };
}

describe("All-Access plan runtime auto-seeding", () => {
  const prevFxEnv = process.env["USD_TO_PHP_RATE"];

  afterEach(() => {
    if (prevFxEnv === undefined) delete process.env["USD_TO_PHP_RATE"];
    else process.env["USD_TO_PHP_RATE"] = prevFxEnv;
    vi.unstubAllGlobals();
  });

  it("seeds all 7 All-Access plans, attaches 28 entitlements each, and retires legacy tiers", async () => {
    const admin = createPlanCatalogAdminMock([
      { id: "leg-free", slug: "free", name: "Free", price: 0, currency: "PHP", status: "active" },
      { id: "leg-pro", slug: "pro", name: "Pro", price: 999, currency: "PHP", status: "active" },
      {
        id: "leg-biz",
        slug: "business",
        name: "Business",
        price: 2499,
        currency: "PHP",
        status: "active",
      },
    ]);

    const seeded = await ensureAllAccessPlansSeeded(admin);
    expect(seeded).toHaveLength(ALL_ACCESS_SLUGS.length);
    expect(seeded.map((p) => p.slug)).toEqual([...ALL_ACCESS_SLUGS]);
    expect(seeded.every((p) => p.status === "active" && p.currency === "USD")).toBe(true);

    for (const term of ALL_ACCESS_TERMS) {
      const row = admin.tables.subscription_plans.find((p) => p.slug === term.slug);
      expect(row?.price).toBe(term.totalUsd);
      expect(row?.billing_interval).toBe(term.billingInterval);
    }

    // Legacy rows remain in DB for FK history, marked inactive
    for (const legacySlug of ["free", "pro", "business"]) {
      const legacy = admin.tables.subscription_plans.find((p) => p.slug === legacySlug);
      expect(legacy?.status).toBe("inactive");
    }

    // Every All-Access plan has canonical features (multi_warehouse retired) + 1 business / 1 location quotas
    const keysPerPlan = FEATURE_KEYS.length + LIMIT_KEYS.length;
    expect(admin.tables.plan_entitlements).toHaveLength(ALL_ACCESS_TERMS.length * keysPerPlan);
    const retired = new Set<string>(RETIRED_FEATURE_KEYS);
    for (const row of admin.tables.plan_entitlements) {
      if ((LIMIT_KEYS as readonly string[]).includes(row.feature_key)) {
        expect(row.enabled).toBe(true);
        expect(row.limit_value).toBe(
          LIMIT_DEFAULT_VALUES[row.feature_key as (typeof LIMIT_KEYS)[number]],
        );
      } else {
        expect(row.enabled).toBe(!retired.has(row.feature_key));
        expect(row.limit_value).toBeNull();
      }
    }
  });

  it("is idempotent when active All-Access plans already exist", async () => {
    const admin = createPlanCatalogAdminMock();
    await ensureAllAccessPlansSeeded(admin);
    expect(admin.stats.planUpserts).toBe(1);
    expect(admin.stats.entitlementUpserts).toBe(1);

    const again = await resolveOrSeedAllAccessPlan(admin, "all_access_1y");
    expect(again?.slug).toBe("all_access_1y");
    expect(again?.status).toBe("active");
    // No redundant writes on subsequent lookups
    expect(admin.stats.planUpserts).toBe(1);
    expect(admin.stats.planUpdates).toBe(1);
    expect(admin.stats.entitlementUpserts).toBe(1);
  });

  it("auto-seeds on demand for missing All-Access slugs and returns null for unknown slugs", async () => {
    const admin = createPlanCatalogAdminMock([]);

    const unknown = await resolveOrSeedAllAccessPlan(admin, "unknown_plan");
    expect(unknown).toBeNull();
    expect(admin.stats.planUpserts).toBe(0);

    const resolved = await resolveOrSeedAllAccessPlan(admin, "all_access_3y");
    expect(resolved?.slug).toBe("all_access_3y");
    expect(resolved?.price).toBe(612);
    expect(resolved?.currency).toBe("USD");
    expect(admin.stats.planUpserts).toBe(1);
  });

  it("prevents 'Plan not found' in startPlanQrPh against a legacy-only database", async () => {
    process.env["USD_TO_PHP_RATE"] = "58";
    const admin = createPlanCatalogAdminMock([
      { id: "leg-free", slug: "free", name: "Free", price: 0, currency: "PHP", status: "active" },
      { id: "leg-pro", slug: "pro", name: "Pro", price: 999, currency: "PHP", status: "active" },
    ]);

    vi.stubGlobal("fetch", async (url: string) => {
      if (url.endsWith("/payment_intents")) {
        return new Response(
          JSON.stringify({ data: { id: "pi_qr_1", attributes: { client_key: "ck_1" } } }),
          {
            status: 200,
          },
        );
      }
      if (url.endsWith("/payment_methods")) {
        return new Response(JSON.stringify({ data: { id: "pm_qr_1" } }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          data: {
            attributes: { next_action: { code: { image_url: "data:image/png;base64,QR" } } },
          },
        }),
        { status: 200 },
      );
    });

    const qr = await startPlanQrPh(admin, {
      businessId: "11111111-1111-4111-8111-111111111111",
      planSlug: "all_access_1y",
      userId: "22222222-2222-4222-8222-222222222222",
      mode: "test",
      secret: "sk_test_mock",
      base: "https://api.paymongo.com/v1",
    });

    expect(qr.usdAmount).toBe(216);
    expect(qr.fxRate).toBe(58);
    expect(qr.amountCentavos).toBe(216 * 58 * 100);
    expect(qr.qrImage).toBe("data:image/png;base64,QR");
    expect(admin.tables.billing_checkouts).toHaveLength(1);
    expect(admin.tables.subscription_plans.filter((p) => p.status === "active")).toHaveLength(7);
  });
});
