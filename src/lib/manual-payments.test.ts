/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

import {
  addMonthsClamped,
  computeManualApprovalPeriod,
  computeManualPaymentCounts,
  isPhilippinesBusinessCountry,
  isValidGcashReference,
  isValidReceiptPathForBusiness,
  MANUAL_GCASH_PRICE_PHP,
  MANUAL_GCASH_PROMO_SLUG,
  MANUAL_GCASH_TERM_MONTHS,
  normalizeGcashReference,
  resolveEffectiveBusinessCountry,
} from "./manual-payments";
import {
  getLatestManualGcashPaymentForBusiness,
  listManualPaymentsForAdmin,
  reviewManualGcashPaymentByAdmin,
  submitManualGcashPaymentRequest,
} from "./manual-payments.server";

type RowMap = Record<string, any[]>;

function createMockManualAdmin(
  seed: RowMap = {},
  options: {
    missingManualTable?: boolean;
    missingBusinessStatusColumn?: boolean;
    signedUrl?: string | null;
  } = {},
) {
  const tables: RowMap = {
    businesses: [...(seed.businesses ?? [])],
    business_settings: [...(seed.business_settings ?? [])],
    business_tax_profiles: [...(seed.business_tax_profiles ?? [])],
    business_compliance: [...(seed.business_compliance ?? [])],
    profiles: [...(seed.profiles ?? [])],
    manual_payment_requests: [...(seed.manual_payment_requests ?? [])],
    platform_settings: [...(seed.platform_settings ?? [])],
    subscriptions: [...(seed.subscriptions ?? [])],
    subscription_plans: [
      ...(seed.subscription_plans ?? [
        {
          id: "plan-1y",
          slug: "all_access_1y",
          name: "All-Access · 1 Year",
          price: 216,
          currency: "USD",
          trial_days: 14,
          status: "active",
        },
      ]),
    ],
    billing_invoices: [...(seed.billing_invoices ?? [])],
    subscription_payments: [...(seed.subscription_payments ?? [])],
    subscription_events: [...(seed.subscription_events ?? [])],
    audit_logs: [...(seed.audit_logs ?? [])],
  };

  let idSeq = 1;

  function makeBuilder(table: string) {
    const filters: Array<(r: any) => boolean> = [];
    let pendingOp: "select" | "insert" | "update" | "upsert" = "select";
    let payload: any = null;
    let onConflictCol = "id";
    let selectCountHead = false;
    let limitCount: number | null = null;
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
      upsert(rows: any, opts?: { onConflict?: string }) {
        pendingOp = "upsert";
        payload = rows;
        onConflictCol = opts?.onConflict ?? "id";
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      order() {
        return builder;
      },
      limit(n: number) {
        limitCount = n;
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
      if (table === "manual_payment_requests" && options.missingManualTable) {
        return {
          data: null,
          error: {
            code: "42P01",
            message: 'relation "public.manual_payment_requests" does not exist',
          },
        };
      }

      if (
        table === "businesses" &&
        options.missingBusinessStatusColumn &&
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

      const list = (tables[table] ??= []);

      if (pendingOp === "insert") {
        const items = Array.isArray(payload) ? payload : [payload];
        const created: any[] = [];
        for (const item of items) {
          if (
            table === "manual_payment_requests" &&
            list.some(
              (r) =>
                (r.status === "pending" || r.status === "approved") &&
                String(r.reference_number).toUpperCase() ===
                  String(item.reference_number).toUpperCase(),
            )
          ) {
            return {
              data: null,
              error: { code: "23505", message: "duplicate key value violates unique constraint" },
            };
          }
          const row = { id: item.id ?? `${table}-${idSeq++}`, ...item };
          list.push(row);
          created.push(row);
        }
        return { data: singleRow ? created[0] : created, error: null };
      }

      if (pendingOp === "update") {
        const matched = list.filter((r) => filters.every((fn) => fn(r)));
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
            Object.assign(existing, item);
            out.push(existing);
          } else {
            const row = { id: item.id ?? `${table}-${idSeq++}`, ...item };
            list.push(row);
            out.push(row);
          }
        }
        return { data: singleRow ? out[0] : out, error: null };
      }

      let matched = list.filter((r) => filters.every((fn) => fn(r)));
      if (limitCount !== null) matched = matched.slice(0, limitCount);
      return { data: matched, error: null };
    }

    return builder;
  }

  const createSignedUrl = vi.fn(async (path: string) => {
    if (options.signedUrl === null) {
      return { data: null, error: { message: "not found" } };
    }
    return {
      data: { signedUrl: options.signedUrl ?? `https://cdn.test/signed/${path}` },
      error: null,
    };
  });

  return {
    tables,
    createSignedUrl,
    from(table: string) {
      return makeBuilder(table);
    },
    storage: {
      from: () => ({
        createSignedUrl,
      }),
    },
  };
}

describe("manual GCash early adopter helpers", () => {
  it("recognizes Philippines jurisdiction variants and rejects non-PH countries", () => {
    expect(isPhilippinesBusinessCountry("PH")).toBe(true);
    expect(isPhilippinesBusinessCountry("ph")).toBe(true);
    expect(isPhilippinesBusinessCountry("PHL")).toBe(true);
    expect(isPhilippinesBusinessCountry("Philippines")).toBe(true);
    expect(isPhilippinesBusinessCountry("SG")).toBe(false);
    expect(isPhilippinesBusinessCountry("US")).toBe(false);
    expect(isPhilippinesBusinessCountry("XX")).toBe(false);
    expect(isPhilippinesBusinessCountry("")).toBe(false);
    expect(isPhilippinesBusinessCountry(null)).toBe(false);

    expect(
      resolveEffectiveBusinessCountry({
        businessCountry: "",
        taxProfileCountry: "ph",
        complianceJurisdiction: "US",
      }),
    ).toBe("PH");
    expect(
      resolveEffectiveBusinessCountry({
        businessCountry: null,
        taxProfileCountry: null,
        complianceJurisdiction: "Philippines",
      }),
    ).toBe("PHILIPPINES");
  });

  it("normalizes and validates GCash reference numbers and tenant-scoped receipt paths", () => {
    expect(normalizeGcashReference(" 0012-3456 7890a ")).toBe("001234567890A");
    expect(isValidGcashReference("0012 3456 7890")).toBe(true);
    expect(isValidGcashReference("12345")).toBe(false);
    expect(isValidGcashReference("ABC$123456")).toBe(false);

    const bizId = "11111111-1111-4111-8111-111111111111";
    const otherBizId = "22222222-2222-4222-8222-222222222222";
    expect(isValidReceiptPathForBusiness(`${bizId}/manual-billing-abc.jpg`, bizId)).toBe(true);
    expect(isValidReceiptPathForBusiness(`${bizId}/receipt.PNG`, bizId)).toBe(true);
    expect(isValidReceiptPathForBusiness(`${otherBizId}/receipt.jpg`, bizId)).toBe(false);
    expect(isValidReceiptPathForBusiness(`${bizId}/../${otherBizId}/receipt.jpg`, bizId)).toBe(
      false,
    );
    expect(isValidReceiptPathForBusiness(`https://evil.com/${bizId}/r.jpg`, bizId)).toBe(false);
    expect(isValidReceiptPathForBusiness(`javascript:alert(1)`, bizId)).toBe(false);
    expect(
      isValidReceiptPathForBusiness("data:image/png;base64,AAAA", bizId, {
        allowPreviewDataUrl: false,
      }),
    ).toBe(false);
    expect(
      isValidReceiptPathForBusiness("data:image/png;base64,AAAA", bizId, {
        allowPreviewDataUrl: true,
      }),
    ).toBe(true);
  });

  it("computes 12-month period starts cleanly for new/trialing vs active paid plans", () => {
    const now = new Date("2026-12-15T06:00:00Z");

    const fromNow = computeManualApprovalPeriod(now, {
      status: "trialing",
      current_period_end: "2026-12-25T00:00:00Z",
    });
    expect(fromNow.start.toISOString()).toBe("2026-12-15T06:00:00.000Z");
    expect(fromNow.end.toISOString()).toBe("2027-12-15T06:00:00.000Z");

    const extended = computeManualApprovalPeriod(now, {
      status: "active",
      current_period_end: "2027-02-01T00:00:00Z",
    });
    expect(extended.start.toISOString()).toBe("2027-02-01T00:00:00.000Z");
    expect(extended.end.toISOString()).toBe("2028-02-01T00:00:00.000Z");

    // Leap day clamping check
    expect(addMonthsClamped(new Date("2024-02-29T00:00:00Z"), 12).toISOString()).toBe(
      "2025-02-28T00:00:00.000Z",
    );
  });

  it("computes summary counts accurately", () => {
    const counts = computeManualPaymentCounts([
      { status: "pending" } as any,
      { status: "pending" } as any,
      { status: "approved" } as any,
      { status: "rejected" } as any,
    ]);
    expect(counts).toEqual({ total: 4, pending: 2, approved: 1, rejected: 1 });
  });
});

describe("manual GCash server submission & admin verification", () => {
  const bizPh = "11111111-1111-4111-8111-111111111111";
  const bizPh2 = "33333333-3333-4333-8333-333333333333";
  const bizSg = "22222222-2222-4222-8222-222222222222";
  const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const adminId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  it("enforces Philippines shop eligibility, tenant-owned receipt paths, fixed ₱1,000 promo, and duplicate blocks", async () => {
    const admin = createMockManualAdmin({
      businesses: [
        { id: bizPh, name: "Manila Brew", country: "PH", status: "active" },
        { id: bizPh2, name: "Cebu Eats", country: "PH", status: "active" },
        { id: bizSg, name: "Orchard Roasters", country: "SG", status: "active" },
      ],
      profiles: [{ id: userId, full_name: "Maria Santos", email: "maria@manilabrew.ph" }],
    });

    await expect(
      submitManualGcashPaymentRequest(admin, {
        businessId: bizSg,
        userId,
        referenceNumber: "100234567890",
        receiptPath: `${bizSg}/manual-billing-1.jpg`,
      }),
    ).rejects.toThrow(/Philippines businesses/i);

    await expect(
      submitManualGcashPaymentRequest(admin, {
        businessId: bizPh,
        userId,
        referenceNumber: "100234567890",
        receiptPath: `${bizSg}/manual-billing-1.jpg`,
      }),
    ).rejects.toThrow(/receipt screenshot belonging to your shop/i);

    const created = await submitManualGcashPaymentRequest(admin, {
      businessId: bizPh,
      userId,
      referenceNumber: " 1002-3456 7890 ",
      receiptPath: `${bizPh}/manual-billing-1.jpg`,
    });

    expect(created.amountPhp).toBe(MANUAL_GCASH_PRICE_PHP);
    expect(created.termMonths).toBe(MANUAL_GCASH_TERM_MONTHS);
    expect(created.planSlug).toBe(MANUAL_GCASH_PROMO_SLUG);
    expect(created.referenceNumber).toBe("100234567890");
    expect(created.status).toBe("pending");
    expect(created.receiptPreviewUrl).toBe(`https://cdn.test/signed/${bizPh}/manual-billing-1.jpg`);

    // Duplicate pending request for same shop
    await expect(
      submitManualGcashPaymentRequest(admin, {
        businessId: bizPh,
        userId,
        referenceNumber: "999988887777",
        receiptPath: `${bizPh}/manual-billing-2.jpg`,
      }),
    ).rejects.toThrow(/already have a pending/i);

    // Duplicate GCash reference submitted from another shop
    await expect(
      submitManualGcashPaymentRequest(admin, {
        businessId: bizPh2,
        userId,
        referenceNumber: "100234567890",
        receiptPath: `${bizPh2}/manual-billing-1.jpg`,
      }),
    ).rejects.toThrow(/already been submitted/i);
  });

  it("approves pending requests atomically, activates 1-year All-Access, records ₱1,000 ledger rows, and blocks double approval", async () => {
    const admin = createMockManualAdmin({
      businesses: [{ id: bizPh, name: "Manila Brew", country: "PH", status: "active" }],
      profiles: [{ id: userId, full_name: "Maria Santos", email: "maria@manilabrew.ph" }],
      subscriptions: [
        {
          id: "sub-ph",
          business_id: bizPh,
          plan_id: "plan-1y",
          status: "trialing",
          trial_ends_at: "2026-12-20T00:00:00Z",
        },
      ],
    });

    const req = await submitManualGcashPaymentRequest(admin, {
      businessId: bizPh,
      userId,
      referenceNumber: "700123456789",
      receiptPath: `${bizPh}/manual-billing-99.png`,
    });

    const upsertSubscription = vi.fn(async (_a: any, opts: any) => {
      const sub = admin.tables.subscriptions[0];
      Object.assign(sub, {
        status: opts.status,
        current_period_start: opts.currentPeriodStart,
        current_period_end: opts.currentPeriodEnd,
        test_mode: opts.testMode,
      });
      return sub;
    });

    const now = new Date("2026-12-15T08:00:00Z");
    const approved = await reviewManualGcashPaymentByAdmin(
      admin,
      adminId,
      { requestId: req.id, decision: "approved" },
      {
        now,
        resolvePlan: async () => admin.tables.subscription_plans[0],
        upsertSubscription,
      },
    );

    expect(approved.status).toBe("approved");
    expect(approved.activatedPeriodStart).toBe("2026-12-15T08:00:00.000Z");
    expect(approved.activatedPeriodEnd).toBe("2027-12-15T08:00:00.000Z");
    expect(upsertSubscription).toHaveBeenCalledWith(
      admin,
      expect.objectContaining({
        businessId: bizPh,
        planSlug: MANUAL_GCASH_PROMO_SLUG,
        status: "active",
        provider: "gcash_manual",
        testMode: false,
      }),
    );

    expect(admin.tables.billing_invoices).toHaveLength(1);
    expect(admin.tables.billing_invoices[0]).toMatchObject({
      business_id: bizPh,
      external_invoice_id: `manual_gcash:${req.id}`,
      amount: 1000,
      currency: "PHP",
      status: "paid",
    });
    expect(admin.tables.subscription_payments).toHaveLength(1);
    expect(admin.tables.subscription_payments[0]).toMatchObject({
      business_id: bizPh,
      paymongo_payment_id: `manual_gcash:${req.id}`,
      amount: 1000,
      currency: "PHP",
      method_brand: "gcash_manual",
      method_last4: "6789",
    });

    // Double approval is rejected
    await expect(
      reviewManualGcashPaymentByAdmin(admin, adminId, {
        requestId: req.id,
        decision: "approved",
      }),
    ).rejects.toThrow(/already been approved/i);
  });

  it("requires a rejection reason, allows resubmission after rejection, and supports pre-migration fallback", async () => {
    const admin = createMockManualAdmin(
      {
        businesses: [{ id: bizPh, name: "Manila Brew", country: "PH", status: "active" }],
        profiles: [{ id: userId, full_name: "Maria Santos", email: "maria@manilabrew.ph" }],
      },
      { missingManualTable: true },
    );

    const first = await submitManualGcashPaymentRequest(admin, {
      businessId: bizPh,
      userId,
      referenceNumber: "555511112222",
      receiptPath: `${bizPh}/manual-billing-bad.jpg`,
    });

    await expect(
      reviewManualGcashPaymentByAdmin(admin, adminId, {
        requestId: first.id,
        decision: "rejected",
        rejectionReason: "no",
      }),
    ).rejects.toThrow(/rejection reason/i);

    const rejected = await reviewManualGcashPaymentByAdmin(admin, adminId, {
      requestId: first.id,
      decision: "rejected",
      rejectionReason: "Receipt amount showed ₱500 instead of ₱1,000.",
    });
    expect(rejected.status).toBe("rejected");
    expect(rejected.rejectionReason).toContain("₱500");

    const latest = await getLatestManualGcashPaymentForBusiness(admin, bizPh);
    expect(latest?.status).toBe("rejected");

    const adminList = await listManualPaymentsForAdmin(admin);
    expect(adminList.counts).toEqual({ total: 1, pending: 0, approved: 0, rejected: 1 });

    // Resubmission succeeds after rejection
    const retry = await submitManualGcashPaymentRequest(admin, {
      businessId: bizPh,
      userId,
      referenceNumber: "555511113333",
      receiptPath: `${bizPh}/manual-billing-good.jpg`,
    });
    expect(retry.status).toBe("pending");
  });

  it("succeeds when businesses.status column is not yet migrated and still blocks settings-deactivated shops", async () => {
    const bizDeactivated = "44444444-4444-4444-8444-444444444444";
    const admin = createMockManualAdmin(
      {
        businesses: [
          { id: bizPh, name: "Manila Brew", country: "PH" },
          { id: bizDeactivated, name: "Closed Shop", country: "PH" },
        ],
        business_settings: [
          {
            business_id: bizDeactivated,
            extra: { deactivation_snapshot: { deactivatedAt: "2026-12-10T00:00:00Z" } },
          },
        ],
        profiles: [{ id: userId, full_name: "Maria Santos", email: "maria@manilabrew.ph" }],
      },
      { missingBusinessStatusColumn: true },
    );

    const submitted = await submitManualGcashPaymentRequest(admin, {
      businessId: bizPh,
      userId,
      referenceNumber: "888877776666",
      receiptPath: `${bizPh}/manual-billing-legacy.jpg`,
    });
    expect(submitted.status).toBe("pending");
    expect(submitted.amountPhp).toBe(1000);

    await expect(
      submitManualGcashPaymentRequest(admin, {
        businessId: bizDeactivated,
        userId,
        referenceNumber: "888877775555",
        receiptPath: `${bizDeactivated}/manual-billing-deact.jpg`,
      }),
    ).rejects.toThrow(/deactivated/i);
  });
});
