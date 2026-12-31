/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";

import {
  computeDiscount,
  computeUsdPromoDiscount,
  isPromoEligibleForPlan,
  MIN_SUBSCRIPTION_PAYABLE_PHP,
  MIN_SUBSCRIPTION_PAYABLE_USD,
  PROMO_ERROR_MESSAGE,
} from "./affiliate";
import {
  recordCommissionForPayment,
  redeemCheckoutPromoSnapshot,
  validatePromoCode,
} from "./affiliate.server";
import { capturePayPalCheckoutOrder, createPayPalCheckoutOrder } from "./paypal.server";
import { processPlanQrPhEvent } from "./plan-qrph.server";

/**
 * Lightweight in-memory Supabase admin double supporting the subset of
 * `.from(table).select/insert/update/upsert` filters exercised by the promo
 * and QR Ph settlement engines.
 */
function createPromoAdminMock(seed: Record<string, any[]>) {
  const tables: Record<string, any[]> = {
    promo_codes: [],
    promo_code_redemptions: [],
    subscription_discounts: [],
    affiliate_referrals: [],
    affiliate_partners: [],
    affiliate_commissions: [],
    billing_checkouts: [],
    subscriptions: [],
    subscription_plans: [],
    subscription_events: [],
    billing_invoices: [],
    ...Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v.map((r) => ({ ...r }))])),
  };

  let idSeq = 1;
  const nextId = () => `00000000-0000-4000-8000-${String(idSeq++).padStart(12, "0")}`;

  function buildChain(tableName: string) {
    const filters: Array<(row: any) => boolean> = [];
    let pendingOp: "select" | "insert" | "update" | "upsert" = "select";
    let payload: any = null;
    let countHead = false;
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitNum: number | null = null;

    const applyFilters = (rows: any[]) => rows.filter((r) => filters.every((fn) => fn(r)));

    const execute = async (): Promise<any> => {
      const rows = (tables[tableName] ??= []);
      if (pendingOp === "insert") {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: any[] = [];
        for (const item of items) {
          // Simulate unique partial index on promo_code_redemptions(checkout_id)
          if (
            tableName === "promo_code_redemptions" &&
            item.checkout_id != null &&
            rows.some((r) => r.checkout_id === item.checkout_id)
          ) {
            return { data: null, error: { code: "23505", message: "duplicate key value" } };
          }
          if (
            tableName === "affiliate_referrals" &&
            item.business_id != null &&
            rows.some((r) => r.business_id === item.business_id)
          ) {
            return { data: null, error: { code: "23505", message: "duplicate key value" } };
          }
          if (
            tableName === "affiliate_commissions" &&
            item.external_reference != null &&
            rows.some(
              (r) =>
                r.external_reference === item.external_reference &&
                r.entry_type === item.entry_type,
            )
          ) {
            return { data: null, error: { code: "23505", message: "duplicate key value" } };
          }
          const row = { id: item.id ?? nextId(), created_at: new Date().toISOString(), ...item };
          rows.push(row);
          inserted.push(row);
        }
        return { data: Array.isArray(payload) ? inserted : inserted[0], error: null };
      }

      if (pendingOp === "upsert") {
        const items = Array.isArray(payload) ? payload : [payload];
        const out: any[] = [];
        for (const item of items) {
          const idx = rows.findIndex(
            (r) =>
              (item.business_id &&
                r.business_id === item.business_id &&
                tableName === "subscriptions") ||
              (item.external_invoice_id && r.external_invoice_id === item.external_invoice_id) ||
              (item.id && r.id === item.id),
          );
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item };
            out.push(rows[idx]);
          } else {
            const row = { id: item.id ?? nextId(), created_at: new Date().toISOString(), ...item };
            rows.push(row);
            out.push(row);
          }
        }
        return { data: out[0] ?? null, error: null };
      }

      if (pendingOp === "update") {
        const matched = applyFilters(rows);
        for (const r of matched) Object.assign(r, payload);
        return { data: matched, error: null };
      }

      let matched = applyFilters(rows);
      if (orderCol) {
        const col = orderCol;
        matched = [...matched].sort(
          (a, b) => String(a[col] ?? "").localeCompare(String(b[col] ?? "")) * (orderAsc ? 1 : -1),
        );
      }
      if (limitNum != null) matched = matched.slice(0, limitNum);
      if (countHead) return { count: matched.length, data: null, error: null };
      return { data: matched, error: null };
    };

    const chain: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) countHead = true;
        return chain;
      },
      insert(data: any) {
        pendingOp = "insert";
        payload = data;
        return chain;
      },
      update(data: any) {
        pendingOp = "update";
        payload = data;
        return chain;
      },
      upsert(data: any) {
        pendingOp = "upsert";
        payload = data;
        return chain;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return chain;
      },
      ilike(col: string, val: string) {
        // Simulate PostgREST/Postgres ILIKE with \% and \_ escapes
        const regexStr =
          "^" +
          val
            .split(/(\\[%_\\])/)
            .map((part) => {
              if (part === "\\%") return "%";
              if (part === "\\_") return "_";
              if (part === "\\\\") return "\\\\";
              return part
                .replace(/[.*+?^${}()|[\]]/g, "\\$&")
                .replace(/%/g, ".*")
                .replace(/_/g, ".");
            })
            .join("") +
          "$";
        const re = new RegExp(regexStr, "i");
        filters.push((r) => re.test(String(r[col] ?? "")));
        return chain;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return chain;
      },
      gt(col: string, val: any) {
        filters.push((r) => r[col] > val);
        return chain;
      },
      is(col: string, val: any) {
        filters.push((r) => (val === null ? r[col] == null : r[col] === val));
        return chain;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return chain;
      },
      limit(n: number) {
        limitNum = n;
        return chain;
      },
      async maybeSingle() {
        const res = await execute();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        return { data: first, error: null };
      },
      async single() {
        const res = await execute();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? res.data[0] : res.data;
        return { data: first, error: first ? null : { message: "Not found" } };
      },
      then(resolve: (val: any) => void, reject?: (err: any) => void) {
        return execute().then(resolve, reject);
      },
    };
    return chain;
  }

  return {
    tables,
    from: (name: string) => buildChain(name),
  };
}

describe("promo discount math & 1 PHP PayMongo floor", () => {
  it("computes standard percentage and fixed PHP discounts cleanly", () => {
    expect(
      computeDiscount(1160, "percentage", 20, { minFinalAmount: MIN_SUBSCRIPTION_PAYABLE_PHP }),
    ).toEqual({
      discount: 232,
      final: 928,
      minimumApplied: false,
    });
    expect(
      computeDiscount(1160, "fixed", 500, { minFinalAmount: MIN_SUBSCRIPTION_PAYABLE_PHP }),
    ).toEqual({
      discount: 500,
      final: 660,
      minimumApplied: false,
    });
  });

  it("allows ₱0.00 for 100% or full-value promos and keeps the ₱1.00 floor for partial sub-₱1 remainders", () => {
    expect(
      computeDiscount(1160, "percentage", 100, { minFinalAmount: MIN_SUBSCRIPTION_PAYABLE_PHP }),
    ).toEqual({
      discount: 1160,
      final: 0,
      minimumApplied: false,
    });
    expect(
      computeDiscount(1160, "fixed", 2500, { minFinalAmount: MIN_SUBSCRIPTION_PAYABLE_PHP }),
    ).toEqual({
      discount: 1160,
      final: 0,
      minimumApplied: false,
    });
    expect(
      computeDiscount(1160, "fixed", 1159.5, { minFinalAmount: MIN_SUBSCRIPTION_PAYABLE_PHP }),
    ).toEqual({
      discount: 1159,
      final: 1,
      minimumApplied: true,
    });
  });
});

describe("All-Access term & legacy eligibility", () => {
  it("allows empty applicable_plans, matches exact terms, and stays backwards-compatible with legacy pro/business rows", () => {
    expect(isPromoEligibleForPlan([], "all_access_1m")).toBe(true);
    expect(isPromoEligibleForPlan(["all_access_1y", "all_access_2y"], "all_access_1y")).toBe(true);
    expect(isPromoEligibleForPlan(["all_access_1y", "all_access_2y"], "all_access_1m")).toBe(false);
    expect(isPromoEligibleForPlan(["pro", "business"], "all_access_1y")).toBe(true);
    expect(isPromoEligibleForPlan(["pro", "business", "all_access_1y"], "all_access_1m")).toBe(
      false,
    );
  });
});

describe("validatePromoCode server rules", () => {
  const basePromo = {
    id: "promo-1",
    code: "LAUNCH20",
    discount_type: "percentage",
    discount_value: 20,
    duration: "first_payment",
    applicable_plans: ["all_access_1y"],
    min_amount: 5000,
    starts_at: new Date(Date.now() - 3600_000).toISOString(),
    ends_at: new Date(Date.now() + 3600_000).toISOString(),
    max_redemptions: 5,
    max_per_business: 1,
    redemption_count: 0,
    active: true,
    affiliate_partner_id: null,
  };

  it("validates matching active promo codes case-insensitively", async () => {
    const admin = createPromoAdminMock({ promo_codes: [basePromo] });
    const res = await validatePromoCode(admin, {
      code: " launch20 ",
      businessId: "biz-1",
      planSlug: "all_access_1y",
      amount: 12528,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.discountAmount).toBe(2505.6);
      expect(res.finalAmount).toBe(10022.4);
      expect(res.minimumApplied).toBe(false);
    }
  });

  it("rejects paused, future, expired, ineligible term, below-minimum, global-capped, and business-capped promos", async () => {
    const admin = createPromoAdminMock({
      promo_codes: [
        { ...basePromo, id: "p-inactive", code: "PAUSED", active: false },
        {
          ...basePromo,
          id: "p-future",
          code: "FUTURE",
          starts_at: new Date(Date.now() + 3600_000).toISOString(),
        },
        {
          ...basePromo,
          id: "p-expired",
          code: "EXPIRED",
          ends_at: new Date(Date.now() - 60_000).toISOString(),
        },
        basePromo,
        { ...basePromo, id: "p-capped", code: "CAPPED", max_redemptions: 2, redemption_count: 2 },
        { ...basePromo, id: "p-used", code: "ONCEBIZ", max_per_business: 1 },
      ],
      promo_code_redemptions: [{ id: "r-1", promo_code_id: "p-used", business_id: "biz-1" }],
    });

    expect(
      await validatePromoCode(admin, {
        code: "MISSING",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "not_found" });

    expect(
      await validatePromoCode(admin, {
        code: "PAUSED",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "inactive" });

    expect(
      await validatePromoCode(admin, {
        code: "FUTURE",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "not_started" });

    expect(
      await validatePromoCode(admin, {
        code: "EXPIRED",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "expired" });

    expect(
      await validatePromoCode(admin, {
        code: "LAUNCH20",
        businessId: "biz-1",
        planSlug: "all_access_1m",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "plan_not_eligible" });

    expect(
      await validatePromoCode(admin, {
        code: "LAUNCH20",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 1160,
      }),
    ).toEqual({ ok: false, error: "below_minimum" });

    expect(
      await validatePromoCode(admin, {
        code: "CAPPED",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "limit_reached" });

    expect(
      await validatePromoCode(admin, {
        code: "ONCEBIZ",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "business_limit_reached" });

    expect(PROMO_ERROR_MESSAGE.business_limit_reached).toBeTruthy();
  });

  it("allows unlimited per-business uses when max_per_business is null", async () => {
    const admin = createPromoAdminMock({
      promo_codes: [{ ...basePromo, id: "p-unlim", code: "UNLIM", max_per_business: null }],
      promo_code_redemptions: [
        { id: "r-1", promo_code_id: "p-unlim", business_id: "biz-1" },
        { id: "r-2", promo_code_id: "p-unlim", business_id: "biz-1" },
      ],
    });
    const res = await validatePromoCode(admin, {
      code: "UNLIM",
      businessId: "biz-1",
      planSlug: "all_access_1y",
      amount: 12528,
    });
    expect(res.ok).toBe(true);
  });

  it("rejects SQL wildcard promo inputs and matches underscore codes literally", async () => {
    const admin = createPromoAdminMock({
      promo_codes: [{ ...basePromo, id: "p-under", code: "LAUNCH_20" }],
    });

    expect(
      await validatePromoCode(admin, {
        code: "%",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "not_found" });

    expect(
      await validatePromoCode(admin, {
        code: "LAUNCHA20",
        businessId: "biz-1",
        planSlug: "all_access_1y",
        amount: 12528,
      }),
    ).toEqual({ ok: false, error: "not_found" });

    const exact = await validatePromoCode(admin, {
      code: "launch_20",
      businessId: "biz-1",
      planSlug: "all_access_1y",
      amount: 12528,
    });
    expect(exact.ok).toBe(true);
  });
});

describe("snapshot redemption, idempotency & QR Ph end-to-end", () => {
  it("redeems from frozen checkout snapshot even if promo expired post-checkout, and deduplicates webhook replays", async () => {
    const admin = createPromoAdminMock({
      promo_codes: [
        {
          id: "promo-snap",
          code: "FLASH100",
          discount_type: "percentage",
          discount_value: 100,
          duration: "first_payment",
          ends_at: new Date(Date.now() - 10_000).toISOString(),
          redemption_count: 0,
          active: true,
          affiliate_partner_id: "partner-1",
        },
      ],
      affiliate_partners: [
        {
          id: "partner-1",
          status: "active",
          commission_rate: 20,
          commission_duration: "lifetime",
        },
      ],
    });

    const first = await redeemCheckoutPromoSnapshot(admin, {
      checkoutId: "chk-1",
      promoCode: "FLASH100",
      promoSnapshot: {
        promoId: "promo-snap",
        code: "FLASH100",
        originalAmount: 1160,
        discountAmount: 1159,
        finalAmount: 1,
        minimumApplied: true,
      },
      businessId: "biz-1",
      subscriptionId: "sub-1",
      planId: "plan-1m",
      planSlug: "all_access_1m",
      fallbackAmount: 1,
      userId: "user-1",
      providerApplied: true,
    });
    expect(first).toEqual({ redeemed: true, duplicate: false });
    expect(admin.tables.promo_codes[0].redemption_count).toBe(1);
    expect(admin.tables.promo_code_redemptions).toHaveLength(1);
    expect(admin.tables.promo_code_redemptions[0].final_amount).toBe(1);
    expect(admin.tables.affiliate_referrals).toHaveLength(1);

    // Replay must not insert another redemption or increment redemption_count again.
    const replay = await redeemCheckoutPromoSnapshot(admin, {
      checkoutId: "chk-1",
      promoCode: "FLASH100",
      promoSnapshot: {
        promoId: "promo-snap",
        code: "FLASH100",
        originalAmount: 1160,
        discountAmount: 1159,
        finalAmount: 1,
      },
      businessId: "biz-1",
      subscriptionId: "sub-1",
      planId: "plan-1m",
      planSlug: "all_access_1m",
      fallbackAmount: 1,
      userId: "user-1",
      providerApplied: true,
    });
    expect(replay).toEqual({ redeemed: false, duplicate: true });
    expect(admin.tables.promo_codes[0].redemption_count).toBe(1);
    expect(admin.tables.promo_code_redemptions).toHaveLength(1);

    const commission = await recordCommissionForPayment(admin, {
      businessId: "biz-1",
      subscriptionId: "sub-1",
      collectedAmount: 1,
      currency: "PHP",
      externalReference: "checkout:cs_1",
      cycleKey: "checkout:chk-1",
    });
    expect(commission).toBe(0.2);
    expect(admin.tables.affiliate_commissions[0]).toMatchObject({
      gross_amount: 1160,
      discount_amount: 1159,
      net_amount: 1,
      commission_amount: 0.2,
    });
  });

  it("redeems promo codes and attributes partner commissions inside QR Ph payment.paid webhook events", async () => {
    const admin = createPromoAdminMock({
      subscription_plans: [{ id: "plan-1y", slug: "all_access_1y", billing_interval: "1_year" }],
      promo_codes: [
        {
          id: "promo-qr",
          code: "QRPARTNER20",
          discount_type: "percentage",
          discount_value: 20,
          duration: "first_payment",
          redemption_count: 0,
          active: true,
          affiliate_partner_id: "partner-qr",
        },
      ],
      affiliate_partners: [
        {
          id: "partner-qr",
          status: "active",
          commission_rate: 25,
          commission_duration: "lifetime",
        },
      ],
      billing_checkouts: [
        {
          id: "chk-qr-1",
          business_id: "biz-qr",
          plan_id: "plan-1y",
          created_by: "user-qr",
          status: "awaiting_action",
          currency: "PHP",
          amount: 10022.4,
          amount_centavos: 1002240,
          test_mode: true,
          payment_method_type: "qrph",
          paymongo_payment_intent_id: "pi_qr_1",
          promo_code: "QRPARTNER20",
          promo_snapshot: {
            promoId: "promo-qr",
            code: "QRPARTNER20",
            originalAmount: 12528,
            discountAmount: 2505.6,
            finalAmount: 10022.4,
            minimumApplied: false,
          },
        },
      ],
    });

    const res = await processPlanQrPhEvent(admin, {
      signatureMode: "test",
      eventId: "evt_qr_1",
      type: "payment.paid",
      resourceId: "pay_qr_1",
      livemode: false,
      attrs: {
        payment_intent_id: "pi_qr_1",
        amount: 1002240,
        currency: "PHP",
        status: "paid",
        livemode: false,
        metadata: { checkout_id: "chk-qr-1", business_id: "biz-qr" },
      },
    });

    expect(res).toEqual({ handled: true, outcome: "activated" });
    expect(admin.tables.subscriptions[0]).toMatchObject({
      business_id: "biz-qr",
      plan_id: "plan-1y",
      status: "active",
    });
    expect(admin.tables.promo_code_redemptions).toHaveLength(1);
    expect(admin.tables.promo_code_redemptions[0].checkout_id).toBe("chk-qr-1");
    expect(admin.tables.promo_codes[0].redemption_count).toBe(1);
    expect(admin.tables.affiliate_referrals[0]).toMatchObject({
      business_id: "biz-qr",
      partner_id: "partner-qr",
      promo_code_id: "promo-qr",
    });
    expect(admin.tables.affiliate_commissions[0]).toMatchObject({
      net_amount: 10022.4,
      discount_amount: 2505.6,
      commission_amount: 2505.6,
    });
  });
});

describe("PayPal USD promo discount math & end-to-end checkout/capture", () => {
  it("computes USD percentage, FX-converted fixed PHP discounts, and the $0.01 floor", () => {
    expect(MIN_SUBSCRIPTION_PAYABLE_USD).toBe(0.01);
    expect(
      computeUsdPromoDiscount({
        usdAmount: 20,
        discountType: "percentage",
        discountValue: 50,
        fxRate: 58,
      }),
    ).toEqual({
      originalUsd: 20,
      discountUsd: 10,
      finalUsd: 10,
      minimumApplied: false,
    });

    expect(
      computeUsdPromoDiscount({
        usdAmount: 20,
        discountType: "fixed",
        discountValue: 580,
        fxRate: 58,
      }),
    ).toEqual({
      originalUsd: 20,
      discountUsd: 10,
      finalUsd: 10,
      minimumApplied: false,
    });

    // 99.9% off $20 = $0.02, above the $0.01 PayPal floor (no clamping)
    expect(
      computeUsdPromoDiscount({
        usdAmount: 20,
        discountType: "percentage",
        discountValue: 99.9,
        fxRate: 58.25,
      }),
    ).toEqual({
      originalUsd: 20,
      discountUsd: 19.98,
      finalUsd: 0.02,
      minimumApplied: false,
    });

    // 100% off yields $0.00 for free checkout (no gateway floor)
    expect(
      computeUsdPromoDiscount({
        usdAmount: 20,
        discountType: "percentage",
        discountValue: 100,
        fxRate: 58,
      }),
    ).toEqual({
      originalUsd: 20,
      discountUsd: 20,
      finalUsd: 0,
      minimumApplied: false,
    });
  });

  it("creates a discounted PayPal order, persists frozen checkout snapshot, and redeems + attributes commission on capture", async () => {
    const admin = createPromoAdminMock({
      subscription_plans: [
        {
          id: "plan-1m",
          slug: "all_access_1m",
          name: "All-Access · 1 Month",
          price: 20,
          currency: "USD",
          billing_interval: "1_month",
        },
      ],
      promo_codes: [
        {
          id: "promo-pp-50",
          code: "HALF50",
          description: "50% off first month",
          discount_type: "percentage",
          discount_value: 50,
          duration: "first_payment",
          applicable_plans: ["all_access_1m"],
          min_amount: 1000, // PHP minimum (₱1,160 >= ₱1,000)
          max_redemptions: 10,
          max_per_business: 1,
          redemption_count: 0,
          active: true,
          affiliate_partner_id: "partner-pp",
        },
      ],
      affiliate_partners: [
        {
          id: "partner-pp",
          status: "active",
          commission_rate: 20,
          commission_duration: "lifetime",
        },
      ],
    });

    const gatewayCalls: Array<{ amountUsd: number; customId?: string }> = [];
    const created = await createPayPalCheckoutOrder(
      admin,
      {
        businessId: "biz-pp",
        userId: "user-pp",
        planSlug: "all_access_1m",
        promoCode: " half50 ",
        returnUrl: "https://daraven.com/billing?paypal_success=true",
        cancelUrl: "https://daraven.com/billing?paypal_cancel=true",
      },
      {
        resolvePlan: async () => admin.tables.subscription_plans[0],
        getFxRate: async () => ({
          rate: 58,
          source: "fallback",
          fetchedAt: "2026-12-12T00:00:00Z",
        }),
        createOrder: async (input) => {
          gatewayCalls.push({ amountUsd: input.amountUsd, customId: input.customId });
          return {
            orderId: "ORDER_HALF50",
            approvalUrl: "https://www.paypal.com/checkoutnow?token=ORDER_HALF50",
          };
        },
      },
    );

    expect(gatewayCalls).toHaveLength(1);
    expect(gatewayCalls[0]?.amountUsd).toBe(10);
    expect(created).toMatchObject({
      orderId: "ORDER_HALF50",
      amountUsd: 10,
      originalUsd: 20,
      discountUsd: 10,
      promoCode: "HALF50",
    });
    expect(admin.tables.billing_checkouts[0]).toMatchObject({
      business_id: "biz-pp",
      amount: 10,
      currency: "USD",
      payment_method_type: null,
      paymongo_payment_intent_id: "paypal:ORDER_HALF50",
      promo_code: "HALF50",
      status: "awaiting_action",
    });

    const captured = await capturePayPalCheckoutOrder(
      admin,
      {
        businessId: "biz-pp",
        userId: "user-pp",
        orderId: "ORDER_HALF50",
        planSlug: "all_access_5y", // tampered query param must not override checkout.plan_id
      },
      {
        getFxRate: async () => ({
          rate: 58,
          source: "fallback",
          fetchedAt: "2026-12-12T00:00:00Z",
        }),
        captureOrder: async () => ({
          status: "COMPLETED",
          id: "ORDER_HALF50",
          captureId: "CAP_HALF50",
          capturedAmountUsd: 10,
          capturedCurrency: "USD",
        }),
        upsertSubscription: async (a, opts) => {
          const row = {
            id: "sub-pp-1",
            business_id: opts.businessId,
            plan_id: "plan-1m",
            status: opts.status,
            current_period_start: opts.currentPeriodStart,
            current_period_end: opts.currentPeriodEnd,
          };
          a.tables.subscriptions.push(row);
          return row;
        },
      },
    );

    expect(captured).toMatchObject({
      success: true,
      captureId: "CAP_HALF50",
      duplicate: false,
      amountUsd: 10,
      promoCode: "HALF50",
    });
    expect(admin.tables.billing_checkouts[0].status).toBe("succeeded");
    expect(admin.tables.billing_invoices[0]).toMatchObject({
      external_invoice_id: "paypal:ORDER_HALF50",
      amount: 10,
      currency: "USD",
      status: "paid",
    });
    expect(admin.tables.promo_codes[0].redemption_count).toBe(1);
    expect(admin.tables.promo_code_redemptions[0]).toMatchObject({
      code: "HALF50",
      checkout_id: admin.tables.billing_checkouts[0].id,
      original_amount: 20,
      discount_amount: 10,
      final_amount: 10,
    });
    expect(admin.tables.subscription_discounts[0]).toMatchObject({
      code: "HALF50",
      provider_applied: true,
      discount_amount: 10,
      final_amount: 10,
    });
    expect(admin.tables.affiliate_commissions[0]).toMatchObject({
      gross_amount: 20,
      discount_amount: 10,
      net_amount: 10,
      commission_amount: 2,
      currency: "USD",
    });

    // Replaying capture is idempotent and must not re-redeem or double-commission.
    const replay = await capturePayPalCheckoutOrder(admin, {
      businessId: "biz-pp",
      userId: "user-pp",
      orderId: "ORDER_HALF50",
      planSlug: "all_access_1m",
    });
    expect(replay.duplicate).toBe(true);
    expect(admin.tables.promo_codes[0].redemption_count).toBe(1);
    expect(admin.tables.promo_code_redemptions).toHaveLength(1);
    expect(admin.tables.affiliate_commissions).toHaveLength(1);
  });

  it("rejects invalid promo codes during PayPal checkout without calling PayPal", async () => {
    const admin = createPromoAdminMock({
      subscription_plans: [
        {
          id: "plan-1m",
          slug: "all_access_1m",
          name: "All-Access · 1 Month",
          price: 20,
          currency: "USD",
        },
      ],
      promo_codes: [
        {
          id: "promo-expired",
          code: "OLD20",
          discount_type: "percentage",
          discount_value: 20,
          duration: "first_payment",
          ends_at: new Date(Date.now() - 60_000).toISOString(),
          active: true,
        },
      ],
    });

    let gatewayCalled = false;
    await expect(
      createPayPalCheckoutOrder(
        admin,
        {
          businessId: "biz-pp",
          userId: "user-pp",
          planSlug: "all_access_1m",
          promoCode: "OLD20",
          returnUrl: "https://daraven.com/billing?paypal_success=true",
          cancelUrl: "https://daraven.com/billing?paypal_cancel=true",
        },
        {
          resolvePlan: async () => admin.tables.subscription_plans[0],
          getFxRate: async () => ({
            rate: 58,
            source: "fallback",
            fetchedAt: "2026-12-12T00:00:00Z",
          }),
          createOrder: async () => {
            gatewayCalled = true;
            return { orderId: "NEVER", approvalUrl: "https://example.com" };
          },
        },
      ),
    ).rejects.toThrow(PROMO_ERROR_MESSAGE.expired);
    expect(gatewayCalled).toBe(false);
    expect(admin.tables.billing_checkouts).toHaveLength(0);
  });

  it("charges exact fractional-cent discounted USD ($0.02) on PayPal for 99.9% off", async () => {
    const admin = createPromoAdminMock({
      subscription_plans: [
        {
          id: "plan-1m",
          slug: "all_access_1m",
          name: "All-Access · 1 Month",
          price: 20,
          currency: "USD",
          billing_interval: "1_month",
        },
      ],
      promo_codes: [
        {
          id: "promo-999",
          code: "NINETY99",
          description: "99.9% off launch test",
          discount_type: "percentage",
          discount_value: 99.9,
          duration: "first_payment",
          applicable_plans: ["all_access_1m"],
          min_amount: 0,
          max_redemptions: 10,
          max_per_business: 1,
          redemption_count: 0,
          active: true,
        },
      ],
    });

    const gatewayAmounts: number[] = [];
    const created = await createPayPalCheckoutOrder(
      admin,
      {
        businessId: "biz-999",
        userId: "user-999",
        planSlug: "all_access_1m",
        promoCode: "NINETY99",
        returnUrl: "https://daraven.com/billing?paypal_success=true",
        cancelUrl: "https://daraven.com/billing?paypal_cancel=true",
      },
      {
        resolvePlan: async () => admin.tables.subscription_plans[0],
        getFxRate: async () => ({
          rate: 58.25,
          source: "fallback",
          fetchedAt: "2026-12-12T00:00:00Z",
        }),
        createOrder: async (input) => {
          gatewayAmounts.push(input.amountUsd);
          return {
            orderId: "ORDER_999",
            approvalUrl: "https://www.paypal.com/checkoutnow?token=ORDER_999",
          };
        },
      },
    );

    expect(gatewayAmounts).toEqual([0.02]);
    expect(created).toMatchObject({
      orderId: "ORDER_999",
      amountUsd: 0.02,
      originalUsd: 20,
      discountUsd: 19.98,
      promoCode: "NINETY99",
    });

    const captured = await capturePayPalCheckoutOrder(
      admin,
      {
        businessId: "biz-999",
        userId: "user-999",
        orderId: "ORDER_999",
        planSlug: "all_access_1m",
      },
      {
        getFxRate: async () => ({
          rate: 58.25,
          source: "fallback",
          fetchedAt: "2026-12-12T00:00:00Z",
        }),
        captureOrder: async () => ({
          status: "COMPLETED",
          id: "ORDER_999",
          captureId: "CAP_999",
          capturedAmountUsd: 0.02,
          capturedCurrency: "USD",
        }),
        upsertSubscription: async (a, opts) => {
          const row = {
            id: "sub-999",
            business_id: opts.businessId,
            plan_id: "plan-1m",
            status: opts.status,
            current_period_start: opts.currentPeriodStart,
            current_period_end: opts.currentPeriodEnd,
          };
          a.tables.subscriptions.push(row);
          return row;
        },
      },
    );

    expect(captured).toMatchObject({
      success: true,
      amountUsd: 0.02,
      promoCode: "NINETY99",
    });
    expect(admin.tables.promo_code_redemptions[0]).toMatchObject({
      code: "NINETY99",
      original_amount: 20,
      discount_amount: 19.98,
      final_amount: 0.02,
    });
  });
});
