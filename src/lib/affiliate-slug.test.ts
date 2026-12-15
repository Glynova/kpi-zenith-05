import { describe, expect, it } from "vitest";
import {
  buildCandidateReferralSlugs,
  buildPartnerReferralUrlFromParts,
  deriveBaseReferralSlug,
  RESERVED_REFERRAL_SLUGS,
  resolveDaravenReferralOrigin,
  sanitizeReferralSlugDraft,
  validateReferralSlug,
} from "@/lib/affiliate-slug";
import {
  generateReferralSlug,
  partnerByReferralKey,
  savePartnerReferralSlug,
} from "@/lib/affiliate.server";

describe("affiliate referral username slugs", () => {
  it("sanitizes drafts into lowercase URL-safe characters", () => {
    expect(sanitizeReferralSlugDraft(" @Maria Santos Café")).toBe("maria-santos-cafe");
    expect(sanitizeReferralSlugDraft("Juan__Dela--Cruz!")).toBe("juan-dela-cruz");
    expect(sanitizeReferralSlugDraft("A".repeat(45))).toHaveLength(30);
  });

  it("validates format, length, and reserved app/system paths", () => {
    expect(validateReferralSlug("maria-santos")).toEqual({ ok: true, slug: "maria-santos" });
    expect(validateReferralSlug("@Ana99")).toEqual({ ok: true, slug: "ana99" });

    expect(validateReferralSlug("ab").ok).toBe(false);
    expect(validateReferralSlug("-maria").ok).toBe(false);
    expect(validateReferralSlug("maria-").ok).toBe(false);
    expect(validateReferralSlug("maria--santos").ok).toBe(false);
    expect(validateReferralSlug("maria_santos").ok).toBe(false);

    for (const reserved of [
      "dashboard",
      "pos",
      "billing",
      "pricing",
      "auth",
      "admin",
      "affiliate",
      "invite",
      "r",
      "api",
      "settings",
      "stock",
    ]) {
      expect(RESERVED_REFERRAL_SLUGS.has(reserved)).toBe(true);
      expect(validateReferralSlug(reserved).ok).toBe(false);
    }
  });

  it("derives non-reserved candidate slugs from partner names", () => {
    expect(deriveBaseReferralSlug("Maria Santos Café")).toBe("maria-santos-cafe");
    expect(deriveBaseReferralSlug("Jo", "AB12")).toBe("jo-ab12");
    expect(deriveBaseReferralSlug("Dashboard")).toBe("dashboard-partner");

    const candidates = buildCandidateReferralSlugs("Maria Santos", undefined, 4);
    expect(candidates).toEqual([
      "maria-santos",
      "maria-santos-2",
      "maria-santos-3",
      "maria-santos-4",
    ]);
  });

  it("enforces daraven.com origin and derives username path when displayName is available", () => {
    expect(resolveDaravenReferralOrigin("https://ykcbknwsdolavuhrqpik.supabase.co")).toBe(
      "https://daraven.com",
    );
    expect(resolveDaravenReferralOrigin("http://localhost:3000")).toBe("https://daraven.com");
    expect(resolveDaravenReferralOrigin("https://app.daraven.com")).toBe("https://app.daraven.com");

    expect(
      buildPartnerReferralUrlFromParts("https://daraven.com/", {
        referralSlug: "maria-santos",
        referralCode: "MARIA1234",
      }),
    ).toBe("https://daraven.com/maria-santos");

    expect(
      buildPartnerReferralUrlFromParts("https://ykcbknwsdolavuhrqpik.supabase.co", {
        referralSlug: null,
        referralCode: "MARVINSACU",
        displayName: "Marvin Sacu",
      }),
    ).toBe("https://daraven.com/marvin-sacu");

    expect(
      buildPartnerReferralUrlFromParts("https://daraven.com", {
        referralSlug: null,
        referralCode: "MARIA1234",
      }),
    ).toBe("https://daraven.com/r/MARIA1234");
  });
});

describe("server slug lookup, generation, and update resilience", () => {
  function mockPartnersAdmin(opts: {
    rows: Array<Record<string, unknown>>;
    missingColumn?: boolean;
  }) {
    return {
      from(table: string) {
        expect(table).toBe("affiliate_partners");
        let selectedCols = "*";
        let op: "select" | "update" = "select";
        let updatePatch: Record<string, unknown> | null = null;
        const filters: Array<(row: Record<string, unknown>) => boolean> = [];

        const execute = async () => {
          if (opts.missingColumn && selectedCols.includes("referral_slug")) {
            return {
              data: null,
              error: { code: "42703", message: 'column "referral_slug" does not exist' },
            };
          }
          if (op === "update" && updatePatch) {
            if (opts.missingColumn && "referral_slug" in updatePatch) {
              return {
                data: null,
                error: { code: "42703", message: 'column "referral_slug" does not exist' },
              };
            }
            const target = opts.rows.find((row) => filters.every((fn) => fn(row)));
            if (target) Object.assign(target, updatePatch);
            return { data: target ?? null, error: null };
          }
          const matched = opts.rows.find((row) => filters.every((fn) => fn(row))) ?? null;
          return { data: matched, error: null };
        };

        type MockResult = {
          data: Record<string, unknown> | null;
          error: { code: string; message: string } | null;
        };
        interface MockQueryChain {
          select: (cols: string) => MockQueryChain;
          update: (patch: Record<string, unknown>) => MockQueryChain;
          eq: (col: string, val: unknown) => MockQueryChain;
          ilike: (col: string, val: string) => MockQueryChain;
          maybeSingle: () => Promise<MockResult>;
          then: (resolve: (v: MockResult) => void, reject: (e: unknown) => void) => Promise<void>;
        }

        const chain: MockQueryChain = {
          select(cols: string) {
            op = "select";
            selectedCols = cols;
            return chain;
          },
          update(patch: Record<string, unknown>) {
            op = "update";
            updatePatch = patch;
            return chain;
          },
          eq(col: string, val: unknown) {
            if (col === "payout_details->>referral_slug") {
              filters.push(
                (row) =>
                  String(
                    (row.payout_details as Record<string, unknown> | undefined)?.referral_slug ??
                      "",
                  ).toLowerCase() === String(val).toLowerCase(),
              );
            } else {
              filters.push((row) => row[col] === val);
            }
            return chain;
          },
          ilike(col: string, val: string) {
            if (opts.missingColumn && col === "referral_slug") {
              selectedCols = `${selectedCols},referral_slug`;
            }
            filters.push((row) => String(row[col] ?? "").toLowerCase() === val.toLowerCase());
            return chain;
          },
          maybeSingle: execute,
          then: (resolve, reject) => execute().then(resolve, reject),
        };
        return chain;
      },
    };
  }

  it("resolves active partners by referral_slug and legacy referral_code, rejecting reserved root segments", async () => {
    const admin = mockPartnersAdmin({
      rows: [
        {
          id: "p-1",
          display_name: "Maria Santos",
          referral_code: "MARIA1234",
          referral_slug: "maria-santos",
          user_id: "u-1",
          status: "active",
          payout_details: {},
        },
      ],
    });

    const bySlug = await partnerByReferralKey(admin, "maria-santos", {
      allowReservedRootLookup: false,
    });
    expect(bySlug?.id).toBe("p-1");
    expect(bySlug?.referral_code).toBe("MARIA1234");

    const byLegacyCode = await partnerByReferralKey(admin, "MARIA1234", {
      allowReservedRootLookup: true,
    });
    expect(byLegacyCode?.id).toBe("p-1");
    expect(byLegacyCode?.referral_slug).toBe("maria-santos");

    const reserved = await partnerByReferralKey(admin, "dashboard", {
      allowReservedRootLookup: false,
    });
    expect(reserved).toBeNull();
  });

  it("generates unique collision-safe slugs and rejects duplicate partner edits", async () => {
    const rows = [
      {
        id: "p-1",
        display_name: "Maria Santos",
        referral_code: "MARIA1234",
        referral_slug: "maria-santos",
        payout_details: {},
      },
      {
        id: "p-2",
        display_name: "Jose Reyes",
        referral_code: "JOSE9999",
        referral_slug: "jose-reyes",
        payout_details: {},
      },
    ];
    const admin = mockPartnersAdmin({ rows });

    const generated = await generateReferralSlug(admin, "Maria Santos");
    expect(generated).toBe("maria-santos-2");

    await expect(savePartnerReferralSlug(admin, rows[1], "maria-santos")).rejects.toThrow(
      /already taken/i,
    );
    await expect(savePartnerReferralSlug(admin, rows[1], "billing")).rejects.toThrow(/reserved/i);

    const saved = await savePartnerReferralSlug(admin, rows[1], "jose-shop");
    expect(saved.referralSlug).toBe("jose-shop");
    expect(rows[1].referral_slug).toBe("jose-shop");
  });

  it("falls back cleanly to payout_details when referral_slug column is not yet migrated", async () => {
    const rows = [
      {
        id: "p-1",
        display_name: "Maria Santos",
        referral_code: "MARIA1234",
        user_id: "u-1",
        status: "active",
        payout_details: { account_number: "09171234567" },
      },
    ];
    const admin = mockPartnersAdmin({ rows, missingColumn: true });

    const saved = await savePartnerReferralSlug(admin, rows[0], "maria-pos");
    expect(saved.referralSlug).toBe("maria-pos");
    expect((rows[0].payout_details as Record<string, unknown>).referral_slug).toBe("maria-pos");
    expect((rows[0].payout_details as Record<string, unknown>).account_number).toBe("09171234567");

    const resolved = await partnerByReferralKey(admin, "maria-pos", {
      allowReservedRootLookup: false,
    });
    expect(resolved?.id).toBe("p-1");
    expect(resolved?.referral_slug).toBe("maria-pos");
  });

  it("resolves unmigrated active partners by derived display_name slug before backfill", async () => {
    const rows = [
      {
        id: "p-99",
        display_name: "Marvin Sacu",
        referral_code: "MARVINSACU",
        referral_slug: null,
        user_id: "u-99",
        status: "active",
        payout_details: {},
      },
    ];
    const admin = mockPartnersAdmin({ rows });
    const resolved = await partnerByReferralKey(admin, "marvin-sacu", {
      allowReservedRootLookup: false,
    });
    expect(resolved?.id).toBe("p-99");
    expect(resolved?.referral_code).toBe("MARVINSACU");
    expect(resolved?.referral_slug).toBe("marvin-sacu");
  });
});
