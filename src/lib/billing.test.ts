import { describe, expect, it } from "vitest";

import {
  ALL_ACCESS_OTHER_TERMS,
  ALL_ACCESS_TERMS,
  DEFAULT_ALL_ACCESS_SLUG,
  DEFAULT_CHECKOUT_PAYMENT_METHOD,
  FEATURE_KEYS,
  LIMIT_DEFAULT_VALUES,
  LIMIT_KEYS,
  RETIRED_FEATURE_KEYS,
  buildPreviewAllAccessCatalog,
  convertUsdToPhp,
  formatAllAccessDropdownLabel,
  getCheckoutMethodHelperCopy,
  hasEntitledSubscriptionRow,
  isBillingRoutePath,
  isWorkspaceReadOnly,
  resolveAccess,
  resolvePlanPhpAmount,
  resolvePlanUsdAmount,
  shouldLockWorkspaceToBilling,
  termLabelForPlan,
  termMonthsForPlan,
  type BillingSnapshot,
  type Subscription,
  type SubscriptionStatus,
} from "@/lib/billing";
import { nextPeriodEnd } from "@/lib/qrph-core";

const CATALOG = buildPreviewAllAccessCatalog();

const snapshot: BillingSnapshot = {
  plans: CATALOG.plans,
  entitlements: CATALOG.entitlements,
  subscription: null,
};

const NOW = new Date("2026-01-15T00:00:00Z");

function sub(overrides: Partial<Subscription> & { status: SubscriptionStatus }): Subscription {
  return {
    id: "sub-1",
    business_id: "biz-1",
    plan_id: "preview-plan-all_access_1m",
    paymongo_subscription_id: null,
    start_date: null,
    current_period_start: null,
    current_period_end: null,
    trial_ends_at: null,
    cancel_at_period_end: false,
    cancelled_at: null,
    pending_plan_id: null,
    pending_plan_effective_at: null,
    payment_method_brand: null,
    payment_method_last4: null,
    test_mode: true,
    ...overrides,
  };
}

describe("All-Access pricing schedule & FX conversion", () => {
  it("defines the canonical 7 billing terms with 1m ($20/mo) as default and 6 longer plans for the dropdown", () => {
    expect(DEFAULT_ALL_ACCESS_SLUG).toBe("all_access_1m");
    expect(
      ALL_ACCESS_TERMS.map((t) => [t.slug, t.months, t.discountPct, t.totalUsd, t.monthlyUsd]),
    ).toEqual([
      ["all_access_1m", 1, 0, 20, 20],
      ["all_access_3m", 3, 0, 60, 20],
      ["all_access_6m", 6, 0, 120, 20],
      ["all_access_1y", 12, 10, 216, 18],
      ["all_access_2y", 24, 10, 432, 18],
      ["all_access_3y", 36, 15, 612, 17],
      ["all_access_5y", 60, 20, 960, 16],
    ]);

    expect(ALL_ACCESS_OTHER_TERMS.map((t) => t.slug)).toEqual([
      "all_access_3m",
      "all_access_6m",
      "all_access_1y",
      "all_access_2y",
      "all_access_3y",
      "all_access_5y",
    ]);

    expect(ALL_ACCESS_OTHER_TERMS.map((t) => formatAllAccessDropdownLabel(t))).toEqual([
      "3 Months — $60 total · $20/mo · Standard rate",
      "6 Months — $120 total · $20/mo · Standard rate",
      "1 Year — $216 total · $18/mo · Save 10% ($24)",
      "2 Years — $432 total · $18/mo · Save 10% ($48)",
      "3 Years — $612 total · $17/mo · Save 15% ($108)",
      "5 Years — $960 total · $16/mo · Save 20% ($240)",
    ]);
  });

  it("resolves term months and labels for slugs and intervals", () => {
    expect(termMonthsForPlan("all_access_1m")).toBe(1);
    expect(termMonthsForPlan("all_access_1y")).toBe(12);
    expect(termMonthsForPlan("all_access_5y")).toBe(60);
    expect(termMonthsForPlan({ billing_interval: "3_years" })).toBe(36);
    expect(termLabelForPlan("all_access_2y")).toBe("2 Years");
  });

  it("converts USD plan amounts accurately to PHP checkout amounts", () => {
    expect(convertUsdToPhp(20, 58.25)).toBe(1165);
    expect(convertUsdToPhp(216, 58.5)).toBe(12636);
    expect(resolvePlanPhpAmount(960, "USD", 57)).toBe(54720);
    expect(resolvePlanPhpAmount(999, "PHP", 57)).toBe(999);
    expect(resolvePlanUsdAmount(216, "USD", 58)).toBe(216);
    expect(resolvePlanUsdAmount(5800, "PHP", 58)).toBe(100);
  });

  it("grants all active modules, retires legacy multi_warehouse, and enforces 1 business / 1 location across every All-Access term", () => {
    expect(CATALOG.plans).toHaveLength(7);
    const retired = new Set<string>(RETIRED_FEATURE_KEYS);
    for (const p of CATALOG.plans) {
      const ents = CATALOG.entitlements.filter((e) => e.plan_id === p.id);
      for (const f of FEATURE_KEYS) {
        expect(ents.find((e) => e.feature_key === f)?.enabled).toBe(!retired.has(f));
      }
      for (const l of LIMIT_KEYS) {
        const row = ents.find((e) => e.feature_key === l);
        expect(row?.enabled).toBe(true);
        expect(row?.limit_value).toBe(LIMIT_DEFAULT_VALUES[l]);
      }
    }
  });
});

describe("resolveAccess", () => {
  it("grants no paid access when there is no subscription row (no Free plan fallback)", () => {
    const a = resolveAccess(snapshot, NOW);
    expect(a.hasActiveAccess).toBe(false);
    expect(a.effectivePlan).toBeNull();
    expect(a.can("purchase_orders")).toBe(false);
    expect(a.can("products")).toBe(false);
    expect(a.limit("max_users")).toBe(0);
  });

  it("grants full active All-Access entitlements and 1 business / 1 location limits during an active 14-day trial", () => {
    const a = resolveAccess(
      {
        ...snapshot,
        subscription: sub({ status: "trialing", trial_ends_at: "2026-01-22T00:00:00Z" }),
      },
      NOW,
    );
    expect(a.hasActiveAccess).toBe(true);
    expect(a.isTrialing).toBe(true);
    expect(a.trialDaysLeft).toBe(7);
    const retired = new Set<string>(RETIRED_FEATURE_KEYS);
    for (const f of FEATURE_KEYS) {
      expect(a.can(f)).toBe(!retired.has(f));
    }
    expect(a.limit("max_businesses")).toBe(1);
    expect(a.limit("max_warehouses")).toBe(1);
    expect(a.limit("max_users")).toBeNull();
    expect(a.limit("max_products")).toBeNull();
    expect(a.withinLimit("max_businesses", 0)).toBe(true);
    expect(a.withinLimit("max_businesses", 1)).toBe(false);
    expect(a.withinLimit("max_users", 5000)).toBe(true);
  });

  it("drops active access when the trial has expired", () => {
    const a = resolveAccess(
      {
        ...snapshot,
        subscription: sub({ status: "trialing", trial_ends_at: "2026-01-01T00:00:00Z" }),
      },
      NOW,
    );
    expect(a.hasActiveAccess).toBe(false);
    expect(a.trialExpired).toBe(true);
    expect(a.effectivePlan).toBeNull();
    expect(a.can("purchase_orders")).toBe(false);
  });

  it("keeps All-Access entitlements while past_due but flags the warning", () => {
    const a = resolveAccess({ ...snapshot, subscription: sub({ status: "past_due" }) }, NOW);
    expect(a.hasActiveAccess).toBe(true);
    expect(a.pastDue).toBe(true);
    expect(a.readOnly).toBe(false);
    expect(a.can("purchase_orders")).toBe(true);
  });

  it("marks unpaid and suspended workspaces read-only with no active plan", () => {
    for (const status of ["unpaid", "suspended"] as SubscriptionStatus[]) {
      const a = resolveAccess({ ...snapshot, subscription: sub({ status }) }, NOW);
      expect(a.readOnly).toBe(true);
      expect(a.hasActiveAccess).toBe(false);
      expect(a.effectivePlan).toBeNull();
      expect(a.can("products")).toBe(false);
    }
  });

  it("treats cancelled as view-only retained readable data with All-Access paused", () => {
    const a = resolveAccess({ ...snapshot, subscription: sub({ status: "cancelled" }) }, NOW);
    expect(a.readOnly).toBe(true);
    expect(a.hasActiveAccess).toBe(false);
    expect(a.effectivePlan).toBeNull();
    expect(a.can("products")).toBe(false);
  });

  it("restores full All-Access entitlements on any active paid term", () => {
    const a = resolveAccess(
      {
        ...snapshot,
        subscription: sub({ status: "active", plan_id: "preview-plan-all_access_5y" }),
      },
      NOW,
    );
    expect(a.hasActiveAccess).toBe(true);
    expect(a.effectivePlan?.slug).toBe("all_access_5y");
    expect(a.can("purchase_orders")).toBe(true);
    expect(a.can("commerce")).toBe(true);
    expect(a.can("daily_close")).toBe(true);
    expect(a.can("tax_compliance")).toBe(true);
    expect(a.can("time_clock")).toBe(true);
    expect(a.can("gmail_drafts")).toBe(true);
    expect(a.limit("max_businesses")).toBe(1);
    expect(a.limit("max_warehouses")).toBe(1);
  });
});

describe("checkout payment selector defaults & copy", () => {
  it("defaults billing checkout to PayPal and updates helper description per active method", () => {
    expect(DEFAULT_CHECKOUT_PAYMENT_METHOD).toBe("paypal");

    const paypalCopy = getCheckoutMethodHelperCopy("paypal");
    expect(paypalCopy).toContain("PayPal");
    expect(paypalCopy).toContain("USD");
    expect(paypalCopy).not.toMatch(/PayMongo/i);

    const qrphCopy = getCheckoutMethodHelperCopy("qrph");
    expect(qrphCopy).toContain("QR Ph");
    expect(qrphCopy).toContain("GCash");
    expect(qrphCopy).not.toMatch(/PayMongo/i);
  });
});

describe("signup -> setup -> trial/payment -> workspace lock", () => {
  it("evaluates entitled vs expired/unpaid raw subscription rows accurately", () => {
    expect(hasEntitledSubscriptionRow(null, NOW)).toBe(false);
    expect(hasEntitledSubscriptionRow({ status: "incomplete" }, NOW)).toBe(false);
    expect(hasEntitledSubscriptionRow({ status: "cancelled" }, NOW)).toBe(false);
    expect(
      hasEntitledSubscriptionRow(
        { status: "trialing", trial_ends_at: "2026-01-10T00:00:00Z" },
        NOW,
      ),
    ).toBe(false);
    expect(
      hasEntitledSubscriptionRow(
        { status: "trialing", trial_ends_at: "2026-01-22T00:00:00Z" },
        NOW,
      ),
    ).toBe(true);
    expect(hasEntitledSubscriptionRow({ status: "active" }, NOW)).toBe(true);
  });

  it("keeps expired workspaces browsable in read-only mode instead of locking routes to Billing", () => {
    expect(isBillingRoutePath("/billing")).toBe(true);
    expect(isBillingRoutePath("/upgrade")).toBe(true);
    expect(isBillingRoutePath("/platform-billing")).toBe(true);
    expect(isBillingRoutePath("/dashboard")).toBe(false);

    expect(
      shouldLockWorkspaceToBilling({
        businessId: "biz-1",
        loading: false,
        hasActiveAccess: false,
        pathname: "/dashboard",
      }),
    ).toBe(false);

    expect(
      isWorkspaceReadOnly({
        businessId: "biz-1",
        loading: false,
        hasActiveAccess: false,
      }),
    ).toBe(true);

    expect(
      isWorkspaceReadOnly({
        businessId: "biz-1",
        loading: true,
        hasActiveAccess: false,
      }),
    ).toBe(false);

    expect(
      isWorkspaceReadOnly({
        businessId: "biz-1",
        loading: false,
        hasActiveAccess: true,
      }),
    ).toBe(false);

    expect(
      isWorkspaceReadOnly({
        businessId: "biz-1",
        loading: false,
        hasActiveAccess: false,
        error: new Error("Transient fetch error"),
      }),
    ).toBe(false);
  });

  it("computes multi-term PayPal / QR Ph activation periods accurately across terms", () => {
    const m1 = nextPeriodEnd(NOW, null, "p-1m", termMonthsForPlan("all_access_1m"));
    expect(m1.end.toISOString()).toBe("2026-02-15T00:00:00.000Z");

    const m3 = nextPeriodEnd(NOW, null, "p-3m", termMonthsForPlan("all_access_3m"));
    expect(m3.end.toISOString()).toBe("2026-04-15T00:00:00.000Z");

    const y1 = nextPeriodEnd(NOW, null, "p-1y", termMonthsForPlan("all_access_1y"));
    expect(y1.end.toISOString()).toBe("2027-01-15T00:00:00.000Z");

    const y5 = nextPeriodEnd(NOW, null, "p-5y", termMonthsForPlan("all_access_5y"));
    expect(y5.end.toISOString()).toBe("2031-01-15T00:00:00.000Z");

    // Renewal extends from existing active period_end for matching plan
    const extended = nextPeriodEnd(
      NOW,
      { plan_id: "p-1y", current_period_end: "2026-06-01T00:00:00.000Z" },
      "p-1y",
      termMonthsForPlan("all_access_1y"),
    );
    expect(extended.end.toISOString()).toBe("2027-06-01T00:00:00.000Z");
  });
});
