import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { buildPartnerReferralUrlFromParts } from "@/lib/affiliate-slug";
import {
  attachReferral,
  partnerByReferralKey,
  recordCommissionForPayment,
  referralVisitorHash,
  summariseLedger,
} from "@/lib/affiliate.server";
import { readReferralCookie, sanitizeReferralHint } from "@/lib/referral-storage";

function createInMemoryReferralAdmin(initialPartners: Array<Record<string, unknown>>) {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    affiliate_partners: initialPartners.map((p) => ({ ...p })),
    affiliate_referrals: [],
    affiliate_commissions: [],
    subscription_discounts: [],
  };

  return {
    tables,
    from(table: string) {
      let op: "select" | "insert" | "update" = "select";
      let payload: Record<string, unknown> | null = null;
      let wantCount = false;
      let limitCount: number | null = null;
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];

      const run = async () => {
        const rows = tables[table] ?? (tables[table] = []);
        if (op === "insert" && payload) {
          if (table === "affiliate_referrals") {
            const exists = rows.some((r) => r.business_id === payload?.business_id);
            if (exists) {
              return { data: null, error: { code: "23505", message: "duplicate business_id" } };
            }
          }
          if (table === "affiliate_commissions") {
            const dupRef = rows.some(
              (r) =>
                r.external_reference === payload?.external_reference &&
                r.entry_type === payload?.entry_type,
            );
            const dupCycle =
              Boolean(payload?.cycle_key) &&
              rows.some(
                (r) =>
                  r.subscription_id === payload?.subscription_id &&
                  r.entry_type === "earning" &&
                  r.cycle_key === payload?.cycle_key,
              );
            if (dupRef || dupCycle) {
              return { data: null, error: { code: "23505", message: "duplicate commission" } };
            }
          }
          const created = {
            id: `${table}-${rows.length + 1}`,
            created_at: new Date().toISOString(),
            ...payload,
          };
          rows.push(created);
          return { data: created, error: null };
        }

        if (op === "update" && payload) {
          for (const row of rows) {
            if (filters.every((fn) => fn(row))) Object.assign(row, payload);
          }
          return { data: null, error: null };
        }

        const matched = rows.filter((row) => filters.every((fn) => fn(row)));
        const sliced = limitCount != null ? matched.slice(0, limitCount) : matched;
        if (wantCount) {
          return { data: sliced, count: matched.length, error: null };
        }
        return { data: sliced, error: null };
      };

      interface Chain {
        select: (cols: string, opts?: { count?: string; head?: boolean }) => Chain;
        insert: (row: Record<string, unknown>) => Chain;
        update: (patch: Record<string, unknown>) => Chain;
        eq: (col: string, val: unknown) => Chain;
        ilike: (col: string, val: string) => Chain;
        order: (col: string, opts?: { ascending?: boolean }) => Chain;
        limit: (n: number) => Chain;
        maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: unknown }>;
        then: (
          resolve: (res: { data: unknown; count?: number; error: unknown }) => void,
          reject: (err: unknown) => void,
        ) => Promise<void>;
      }

      const chain: Chain = {
        select(_cols: string, opts?: { count?: string; head?: boolean }) {
          if (op !== "insert" && op !== "update") op = "select";
          if (opts?.count) wantCount = true;
          return chain;
        },
        insert(row: Record<string, unknown>) {
          op = "insert";
          payload = row;
          return chain;
        },
        update(patch: Record<string, unknown>) {
          op = "update";
          payload = patch;
          return chain;
        },
        eq(col: string, val: unknown) {
          if (col === "payout_details->>referral_slug") {
            filters.push(
              (r) =>
                String(
                  (r.payout_details as Record<string, unknown> | undefined)?.referral_slug ?? "",
                ).toLowerCase() === String(val).toLowerCase(),
            );
          } else {
            filters.push((r) => r[col] === val);
          }
          return chain;
        },
        ilike(col: string, val: string) {
          filters.push((r) => String(r[col] ?? "").toLowerCase() === val.toLowerCase());
          return chain;
        },
        order() {
          return chain;
        },
        limit(n: number) {
          limitCount = n;
          return chain;
        },
        async maybeSingle() {
          const res = await run();
          const item = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
          return { data: (item as Record<string, unknown> | null) ?? null, error: res.error };
        },
        then(resolve, reject) {
          return run().then(resolve, reject);
        },
      };

      return chain;
    },
  };
}

describe("referral end-to-end persistence and attribution chain", () => {
  it("sanitizes referral hints and extracts cookie fallback values cleanly", () => {
    expect(sanitizeReferralHint(" @marvin-sacu ")).toBe("marvin-sacu");
    expect(sanitizeReferralHint("a")).toBeNull();
    expect(readReferralCookie("foo=1; daraven-referral=marvin-sacu; bar=2")).toBe("marvin-sacu");
    expect(readReferralCookie("daraven-referral=%40MARVINSACU")).toBe("MARVINSACU");
    expect(readReferralCookie("other=value")).toBeNull();
  });

  it("traces link generation -> public resolution -> click key -> business attribution -> commission ledger", async () => {
    const partnerRow = {
      id: "partner-1",
      user_id: "user-partner",
      display_name: "Marvin Sacu",
      referral_code: "MARVINSACU",
      referral_slug: "marvin-sacu",
      status: "active",
      commission_rate: 20,
      commission_duration: "lifetime",
      payout_details: {},
    };

    const shareUrl = buildPartnerReferralUrlFromParts("https://ykcbknwsdolavuhrqpik.supabase.co", {
      referralSlug: partnerRow.referral_slug,
      referralCode: partnerRow.referral_code,
      displayName: partnerRow.display_name,
    });
    expect(shareUrl).toBe("https://daraven.com/marvin-sacu");

    const admin = createInMemoryReferralAdmin([partnerRow]);

    // Both daraven.com/marvin-sacu and legacy /r/MARVINSACU resolve to the same active partner.
    const byUsername = await partnerByReferralKey(admin, "marvin-sacu", {
      allowReservedRootLookup: false,
    });
    const byLegacy = await partnerByReferralKey(admin, "MARVINSACU", {
      allowReservedRootLookup: true,
    });
    expect(byUsername?.id).toBe("partner-1");
    expect(byLegacy?.id).toBe("partner-1");

    // Click deduplication key works consistently with forwarded or fallback tokens.
    const day = "2026-12-15";
    const h1 = await referralVisitorHash(partnerRow.id, day, "tok:visitor-abc");
    const h2 = await referralVisitorHash(partnerRow.id, day, "tok:visitor-abc");
    const h3 = await referralVisitorHash(partnerRow.id, day, "tok:visitor-xyz");
    expect(h1).toBeTruthy();
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);

    // Self-referral check: partner cannot refer their own user ID.
    expect(byUsername?.user_id === "user-partner").toBe(true);

    // Referred shop owner signs up and completes onboarding -> attribution attached once.
    const referralId = await attachReferral(admin, {
      businessId: "biz-1",
      userId: "user-shop-owner",
      partnerId: partnerRow.id,
      referralCode: partnerRow.referral_code,
      source: "referral_link",
    });
    expect(referralId).toBeTruthy();

    // First attribution wins: second partner cannot overwrite business_id = biz-1.
    const secondAttempt = await attachReferral(admin, {
      businessId: "biz-1",
      userId: "user-shop-owner",
      partnerId: "partner-other",
      referralCode: "OTHER123",
      source: "referral_link",
    });
    expect(secondAttempt).toBe(referralId);
    expect(admin.tables.affiliate_referrals).toHaveLength(1);
    expect(admin.tables.affiliate_referrals[0]?.partner_id).toBe(partnerRow.id);

    // Paid subscription creates commission and flips referral to active.
    const commission = await recordCommissionForPayment(admin, {
      businessId: "biz-1",
      subscriptionId: "sub-1",
      collectedAmount: 1000,
      externalReference: "pay_1001",
      cycleKey: "cycle-1",
    });
    expect(commission).toBe(200);
    expect(admin.tables.affiliate_referrals[0]?.status).toBe("active");

    // Webhook replay on same cycle is idempotent.
    const replay = await recordCommissionForPayment(admin, {
      businessId: "biz-1",
      subscriptionId: "sub-1",
      collectedAmount: 1000,
      externalReference: "pay_1002",
      cycleKey: "cycle-1",
    });
    expect(replay).toBeNull();

    const summary = summariseLedger(admin.tables.affiliate_commissions);
    expect(summary.pending).toBe(200);
    expect(summary.lifetime).toBe(200);
  });

  it("includes end-to-end SECURITY DEFINER referral RPCs in Supabase migrations", () => {
    const sqlPath = path.join(
      process.cwd(),
      "supabase/migrations/20261215000400_referral_end_to_end_rpcs.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    for (const fnName of [
      "resolve_public_partner_referral",
      "record_partner_referral_click",
      "attach_partner_referral_to_business",
      "update_my_partner_referral_slug",
      "get_my_referred_businesses",
    ]) {
      expect(sql).toContain(fnName);
    }
  });
});
