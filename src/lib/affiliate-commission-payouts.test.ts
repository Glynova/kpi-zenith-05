import { describe, expect, it } from "vitest";
import {
  computeCommissionSplit,
  computeNextPayoutDate,
  evaluatePayoutEligibility,
  extractPartnerBankDetails,
  formatCurrencyBucket,
  formatPartnerBankSummary,
  formatPayoutScheduleSummary,
  hasCompletePartnerBankDetails,
  parseAffiliateDefaultsConfig,
  sanitizePartnerPayoutDetailsForSave,
  serializeAffiliateDefaultsConfig,
  summariseCommissionsByCurrency,
} from "@/lib/affiliate";
import { recordCommissionForPayment, summariseLedger } from "@/lib/affiliate.server";

type MockRow = Record<string, unknown>;

type MockQueryResult = {
  data: MockRow[];
  count: number | undefined;
  error: null;
};

type MockQueryBuilder = {
  select: (cols: string, opts?: { count?: string; head?: boolean }) => MockQueryBuilder;
  eq: (col: string, val: unknown) => MockQueryBuilder;
  order: (col: string, opts?: { ascending?: boolean }) => MockQueryBuilder;
  limit: (n: number) => MockQueryBuilder;
  maybeSingle: () => Promise<{ data: MockRow | null; error: null }>;
  insert: (payload: MockRow | MockRow[]) => Promise<{ data: MockRow[]; error: null }>;
  update: (patch: MockRow) => {
    eq: (col: string, val: unknown) => Promise<{ data: null; error: null }>;
  };
  then: (resolve: (value: MockQueryResult) => void, reject?: (reason?: unknown) => void) => void;
};

function createCommissionMockAdmin(seed?: {
  referrals?: MockRow[];
  partners?: MockRow[];
  commissions?: MockRow[];
  discounts?: MockRow[];
}) {
  const tables: Record<string, MockRow[]> = {
    affiliate_referrals: [...(seed?.referrals ?? [])],
    affiliate_partners: [...(seed?.partners ?? [])],
    affiliate_commissions: [...(seed?.commissions ?? [])],
    subscription_discounts: [...(seed?.discounts ?? [])],
  };

  function makeQuery(table: string): MockQueryBuilder {
    const filters: Array<(r: MockRow) => boolean> = [];
    let isCount = false;
    let maxRows: number | null = null;
    let sortCol: string | null = null;
    let sortAsc = true;

    function runSelect(): MockQueryResult {
      let rows = tables[table].filter((r) => filters.every((fn) => fn(r)));
      if (sortCol) {
        const key = sortCol;
        rows = [...rows].sort((a, b) =>
          sortAsc
            ? String(a[key] ?? "").localeCompare(String(b[key] ?? ""))
            : String(b[key] ?? "").localeCompare(String(a[key] ?? "")),
        );
      }
      if (maxRows != null) rows = rows.slice(0, maxRows);
      return {
        data: rows,
        count: isCount ? rows.length : undefined,
        error: null,
      };
    }

    const builder: MockQueryBuilder = {
      select(_cols: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.count) isCount = true;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        sortCol = col;
        sortAsc = opts?.ascending !== false;
        return builder;
      },
      limit(n: number) {
        maxRows = n;
        return builder;
      },
      maybeSingle() {
        const res = runSelect();
        return Promise.resolve({ data: res.data[0] ?? null, error: null });
      },
      insert(payload: MockRow | MockRow[]) {
        const rows = Array.isArray(payload) ? payload : [payload];
        for (const r of rows) {
          tables[table].push({ id: `${table}-${tables[table].length + 1}`, ...r });
        }
        return Promise.resolve({ data: rows, error: null });
      },
      update(patch: MockRow) {
        return {
          eq(col: string, val: unknown) {
            for (const row of tables[table]) {
              if (row[col] === val) Object.assign(row, patch);
            }
            return Promise.resolve({ data: null, error: null });
          },
        };
      },
      then(resolve, reject) {
        try {
          resolve(runSelect());
        } catch (e) {
          if (reject) reject(e);
        }
      },
    };

    return builder;
  }

  return {
    tables,
    from(table: string) {
      return makeQuery(table);
    },
  };
}

describe("commission split & multi-currency accounting", () => {
  it("computes exact partner vs platform split percentages", () => {
    const split20 = computeCommissionSplit(1160, 20);
    expect(split20).toEqual({
      netAmount: 1160,
      partnerRate: 20,
      platformRate: 80,
      partnerShare: 232,
      platformShare: 928,
    });

    const override25 = computeCommissionSplit(16, 25);
    expect(override25).toEqual({
      netAmount: 16,
      partnerRate: 25,
      platformRate: 75,
      partnerShare: 4,
      platformShare: 12,
    });
  });

  it("keeps USD and PHP commissions separate and computes accurate PHP equivalents", () => {
    const now = new Date("2026-12-15T10:00:00Z");
    const rows = [
      // USD pending ($4 earned on $20 net)
      {
        commission_amount: 4,
        net_amount: 20,
        currency: "USD",
        status: "pending",
        entry_type: "earning",
        payout_id: null,
        created_at: "2026-12-10T00:00:00Z",
      },
      // PHP pending (₱232 earned on ₱1,160 net)
      {
        commission_amount: 232,
        net_amount: 1160,
        currency: "PHP",
        status: "pending",
        entry_type: "earning",
        payout_id: null,
        created_at: "2026-12-12T00:00:00Z",
      },
      // Already batched (approved with payout_id)
      {
        commission_amount: 100,
        net_amount: 500,
        currency: "PHP",
        status: "approved",
        entry_type: "earning",
        payout_id: "payout-1",
        created_at: "2026-11-20T00:00:00Z",
      },
      // Paid PHP entry
      {
        commission_amount: 200,
        net_amount: 1000,
        currency: "PHP",
        status: "paid",
        entry_type: "earning",
        payout_id: "payout-0",
        created_at: "2026-10-05T00:00:00Z",
      },
      // Reversed pair (+150 earning + -150 reversal must net to 0)
      {
        commission_amount: 150,
        net_amount: 750,
        currency: "PHP",
        status: "reversed",
        entry_type: "earning",
        created_at: "2026-12-02T00:00:00Z",
      },
      {
        commission_amount: -150,
        net_amount: -750,
        currency: "PHP",
        status: "reversed",
        entry_type: "reversal",
        created_at: "2026-12-03T00:00:00Z",
      },
      // Cancelled row must be excluded everywhere
      {
        commission_amount: 500,
        net_amount: 2500,
        currency: "PHP",
        status: "cancelled",
        entry_type: "earning",
        created_at: "2026-12-05T00:00:00Z",
      },
    ];

    const summary = summariseCommissionsByCurrency(rows, 58, { now });
    expect(summary.unpaid).toEqual({
      php: 332,
      usd: 4,
      phpEquivalent: 564, // 332 + 4 * 58
    });
    expect(summary.unbatched).toEqual({
      php: 232,
      usd: 4,
      phpEquivalent: 464, // excludes the ₱100 already in payout-1
    });
    expect(summary.paid).toEqual({ php: 200, usd: 0, phpEquivalent: 200 });
    expect(summary.reversed).toEqual({ php: 150, usd: 0, phpEquivalent: 150 });
    expect(summary.lifetime).toEqual({
      php: 532, // 232 + 100 + 200 + (150 - 150)
      usd: 4,
      phpEquivalent: 764,
    });
    expect(summary.thisMonth).toEqual({
      php: 232,
      usd: 4,
      phpEquivalent: 464,
    });

    const formattedMixed = formatCurrencyBucket(summary.unpaid);
    expect(formattedMixed.primary).toBe("₱564");
    expect(formattedMixed.detail).toContain("$4.00");
    expect(formattedMixed.detail).toContain("₱332");

    const ledgerTotals = summariseLedger(rows, 58);
    expect(ledgerTotals.pending).toBe(564);
    expect(ledgerTotals.reversed).toBe(150);
    expect(ledgerTotals.paid).toBe(200);
  });

  it("matches discount currency cleanly on USD checkouts and renewals without adding PHP discounts onto USD amounts", async () => {
    const admin = createCommissionMockAdmin({
      referrals: [{ id: "ref-1", partner_id: "p-1", business_id: "biz-1" }],
      partners: [
        { id: "p-1", status: "active", commission_rate: 20, commission_duration: "lifetime" },
      ],
      discounts: [
        {
          business_id: "biz-1",
          active: true,
          provider_applied: true,
          discount_type: "percentage",
          discount_value: 20,
          original_amount: 1160,
          discount_amount: 232, // PHP discount stored from first checkout
          final_amount: 928,
        },
      ],
    });

    const comm = await recordCommissionForPayment(admin, {
      businessId: "biz-1",
      subscriptionId: "sub-1",
      collectedAmount: 16,
      currency: "USD",
      fxRate: 58,
      externalReference: "paypal:ORD-1",
      cycleKey: "cycle-usd-1",
    });

    expect(comm).toBe(3.2);
    expect(admin.tables.affiliate_commissions[0]).toMatchObject({
      currency: "USD",
      gross_amount: 20,
      discount_amount: 4,
      net_amount: 16,
      commission_rate: 20,
      commission_amount: 3.2,
    });
  });
});

describe("structured partner bank details", () => {
  it("extracts, validates, and merges bank fields while preserving referral_slug", () => {
    const merged = sanitizePartnerPayoutDetailsForSave(
      { referral_slug: "marvin-pos", legacy_note: "keep" },
      {
        method: "Bank transfer",
        bankName: "BPI",
        accountName: "Marvin Sacu",
        accountNumber: "1234-5678-90",
      },
    );
    expect(merged).toEqual({
      referral_slug: "marvin-pos",
      legacy_note: "keep",
      bank_name: "BPI",
      account_name: "Marvin Sacu",
      account_number: "1234-5678-90",
    });

    const extracted = extractPartnerBankDetails({
      payout_method: "Bank transfer",
      payout_details: merged,
    });
    expect(extracted).toEqual({
      method: "Bank transfer",
      bankName: "BPI",
      accountName: "Marvin Sacu",
      accountNumber: "1234-5678-90",
    });
    expect(hasCompletePartnerBankDetails(extracted)).toBe(true);
    expect(formatPartnerBankSummary(extracted)).toBe(
      "Bank transfer (BPI) · Marvin Sacu · 1234-5678-90",
    );

    expect(
      hasCompletePartnerBankDetails({
        method: "GCash",
        bankName: "GCash",
        accountName: "",
        accountNumber: "09171234567",
      }),
    ).toBe(false);
  });
});

describe("admin payout schedule configuration & eligibility", () => {
  it("parses and serializes defaults + schedule cleanly with 20% recurring default", () => {
    const parsed = parseAffiliateDefaultsConfig({});
    expect(parsed.defaultCommissionRate).toBe(20);
    expect(parsed.defaultCommissionDuration).toBe("lifetime");
    expect(parsed.payoutSchedule).toMatchObject({
      cadence: "monthly",
      payoutDay: 15,
      secondPayoutDay: 30,
      weekday: 5,
      minPayoutPhp: 500,
    });

    const serialized = serializeAffiliateDefaultsConfig({
      defaultCommissionRate: 25,
      defaultCommissionDuration: "12_months",
      payoutSchedule: {
        cadence: "semi_monthly",
        payoutDay: 15,
        secondPayoutDay: 30,
        weekday: 5,
        minPayoutPhp: 1000,
        nextPayoutOverrideDate: "2026-12-20",
        scheduleNote: "Batch cuts off at 5 PM PHT",
      },
    });
    const roundTripped = parseAffiliateDefaultsConfig(serialized);
    expect(roundTripped.defaultCommissionRate).toBe(25);
    expect(roundTripped.defaultCommissionDuration).toBe("12_months");
    expect(roundTripped.payoutSchedule.minPayoutPhp).toBe(1000);
    expect(roundTripped.payoutSchedule.cadence).toBe("semi_monthly");
  });

  it("computes next payout dates accurately across cadences, month-end clamping, and overrides", () => {
    // Monthly day 15 from Dec 15 -> Dec 15; from Dec 16 -> Jan 15
    expect(
      computeNextPayoutDate(
        {
          cadence: "monthly",
          payoutDay: 15,
          secondPayoutDay: 30,
          weekday: 5,
          minPayoutPhp: 500,
          nextPayoutOverrideDate: null,
          scheduleNote: null,
        },
        "2026-12-15",
      ),
    ).toBe("2026-12-15");

    expect(
      computeNextPayoutDate(
        {
          cadence: "monthly",
          payoutDay: 15,
          secondPayoutDay: 30,
          weekday: 5,
          minPayoutPhp: 500,
          nextPayoutOverrideDate: null,
          scheduleNote: null,
        },
        "2026-12-16",
      ),
    ).toBe("2027-01-15");

    // Month-end clamp in non-leap Feb
    expect(
      computeNextPayoutDate(
        {
          cadence: "monthly",
          payoutDay: 31,
          secondPayoutDay: 30,
          weekday: 5,
          minPayoutPhp: 500,
          nextPayoutOverrideDate: null,
          scheduleNote: null,
        },
        "2026-02-01",
      ),
    ).toBe("2026-02-28");

    // Semi-monthly 15th & 30th from Dec 16 -> Dec 30
    expect(
      computeNextPayoutDate(
        {
          cadence: "semi_monthly",
          payoutDay: 15,
          secondPayoutDay: 30,
          weekday: 5,
          minPayoutPhp: 500,
          nextPayoutOverrideDate: null,
          scheduleNote: null,
        },
        "2026-12-16",
      ),
    ).toBe("2026-12-30");

    // Weekly Friday (5) from Tuesday 2026-12-15 -> Friday 2026-12-18
    expect(
      computeNextPayoutDate(
        {
          cadence: "weekly",
          payoutDay: 15,
          secondPayoutDay: 30,
          weekday: 5,
          minPayoutPhp: 500,
          nextPayoutOverrideDate: null,
          scheduleNote: null,
        },
        "2026-12-15",
      ),
    ).toBe("2026-12-18");

    // Manual with no override -> null, with future override -> override date
    expect(
      computeNextPayoutDate(
        {
          cadence: "manual",
          payoutDay: 15,
          secondPayoutDay: 30,
          weekday: 5,
          minPayoutPhp: 500,
          nextPayoutOverrideDate: null,
          scheduleNote: null,
        },
        "2026-12-15",
      ),
    ).toBeNull();

    expect(
      computeNextPayoutDate(
        {
          cadence: "monthly",
          payoutDay: 15,
          secondPayoutDay: 30,
          weekday: 5,
          minPayoutPhp: 500,
          nextPayoutOverrideDate: "2026-12-22",
          scheduleNote: null,
        },
        "2026-12-15",
      ),
    ).toBe("2026-12-22");
  });

  it("evaluates partner payout eligibility and formats schedule labels cleanly", () => {
    expect(
      evaluatePayoutEligibility({
        unpaidPhpEquivalent: 464,
        minPayoutPhp: 500,
        bankComplete: true,
        partnerStatus: "active",
      }),
    ).toEqual({ eligible: false, reason: "below_minimum", shortfallPhp: 36 });

    expect(
      evaluatePayoutEligibility({
        unpaidPhpEquivalent: 800,
        minPayoutPhp: 500,
        bankComplete: false,
        partnerStatus: "active",
      }),
    ).toEqual({ eligible: false, reason: "missing_bank", shortfallPhp: 0 });

    expect(
      evaluatePayoutEligibility({
        unpaidPhpEquivalent: 800,
        minPayoutPhp: 500,
        bankComplete: true,
        partnerStatus: "active",
      }),
    ).toEqual({ eligible: true, reason: "ok", shortfallPhp: 0 });

    expect(
      formatPayoutScheduleSummary({
        cadence: "semi_monthly",
        payoutDay: 15,
        secondPayoutDay: 30,
        weekday: 5,
        minPayoutPhp: 1000,
        nextPayoutOverrideDate: null,
        scheduleNote: null,
      }),
    ).toBe("Twice monthly (15th & 30th) · Min ₱1,000");
  });
});
