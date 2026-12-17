import { describe, expect, it } from "vitest";

import {
  formatPromoBannerDiscount,
  isPromoBannerEligible,
  selectPublicHeaderPromo,
  type PromoBannerCandidate,
} from "./promo-banner";

const NOW = new Date("2026-12-13T12:00:00Z").getTime();

function makePromo(overrides: Partial<PromoBannerCandidate> = {}): PromoBannerCandidate {
  return {
    id: "promo-1",
    code: "LAUNCH20",
    description: "Save on All-Access",
    discount_type: "percentage",
    discount_value: 20,
    starts_at: "2026-12-01T00:00:00Z",
    ends_at: "2026-12-31T23:59:59Z",
    active: true,
    show_in_banner: false,
    affiliate_partner_id: null,
    max_redemptions: null,
    redemption_count: 0,
    created_at: "2026-12-10T00:00:00Z",
    ...overrides,
  };
}

describe("promo header banner helpers", () => {
  it("allows active public promos by default and excludes affiliate codes unless pinned", () => {
    expect(isPromoBannerEligible(makePromo(), NOW)).toBe(true);
    expect(isPromoBannerEligible(makePromo({ active: false }), NOW)).toBe(false);
    expect(isPromoBannerEligible(makePromo({ starts_at: "2026-12-20T00:00:00Z" }), NOW)).toBe(
      false,
    );
    expect(isPromoBannerEligible(makePromo({ ends_at: "2026-12-10T00:00:00Z" }), NOW)).toBe(false);
    expect(
      isPromoBannerEligible(makePromo({ max_redemptions: 50, redemption_count: 50 }), NOW),
    ).toBe(false);
    expect(isPromoBannerEligible(makePromo({ affiliate_partner_id: "partner-1" }), NOW)).toBe(
      false,
    );
    expect(
      isPromoBannerEligible(
        makePromo({ affiliate_partner_id: "partner-1", show_in_banner: true }),
        NOW,
      ),
    ).toBe(true);
    expect(
      isPromoBannerEligible(makePromo({ id: "aff-1", affiliate_partner_id: "partner-1" }), NOW, {
        pinnedId: "aff-1",
      }),
    ).toBe(true);
  });

  it("prioritizes pinned banner promo first, then flagged promos, then newest active public promo", () => {
    const olderPinned = makePromo({
      id: "pinned-id",
      code: "PINNED15",
      created_at: "2026-12-01T00:00:00Z",
      discount_value: 15,
      affiliate_partner_id: "partner-1",
    });
    const flaggedOlder = makePromo({
      id: "flagged-id",
      code: "FLAGGED25",
      show_in_banner: true,
      created_at: "2026-12-05T00:00:00Z",
      discount_value: 25,
    });
    const newestPublic = makePromo({
      id: "public-new",
      code: "new30",
      show_in_banner: false,
      created_at: "2026-12-12T00:00:00Z",
      discount_value: 30,
    });
    const affiliateNew = makePromo({
      id: "aff-new",
      code: "CREATOR50",
      affiliate_partner_id: "partner-2",
      show_in_banner: false,
      created_at: "2026-12-13T00:00:00Z",
      discount_value: 50,
    });

    const pickedPinned = selectPublicHeaderPromo(
      [newestPublic, flaggedOlder, olderPinned, affiliateNew],
      NOW,
      { pinnedId: "pinned-id" },
    );
    expect(pickedPinned?.code).toBe("PINNED15");

    const pickedFlagged = selectPublicHeaderPromo([newestPublic, flaggedOlder, affiliateNew], NOW);
    expect(pickedFlagged?.code).toBe("FLAGGED25");

    const pickedAutoLatest = selectPublicHeaderPromo(
      [
        makePromo({ id: "pub-old", code: "OLD10", created_at: "2026-12-02T00:00:00Z" }),
        newestPublic,
        affiliateNew,
      ],
      NOW,
    );
    expect(pickedAutoLatest).toEqual({
      code: "NEW30",
      description: "Save on All-Access",
      discountType: "percentage",
      discountValue: 30,
      endsAt: "2026-12-31T23:59:59Z",
    });
    expect(Object.keys(pickedAutoLatest!).sort()).toEqual([
      "code",
      "description",
      "discountType",
      "discountValue",
      "endsAt",
    ]);
  });

  it("falls back to newest active public promo when pinned promo is expired or inactive", () => {
    const expiredPinned = makePromo({
      id: "expired-pin",
      code: "OLD99",
      ends_at: "2026-12-05T00:00:00Z",
      show_in_banner: true,
    });
    const activePublic = makePromo({
      id: "live-pub",
      code: "ACTIVE20",
      created_at: "2026-12-11T00:00:00Z",
    });

    const picked = selectPublicHeaderPromo([expiredPinned, activePublic], NOW, {
      pinnedId: "expired-pin",
    });
    expect(picked?.code).toBe("ACTIVE20");
  });

  it("returns null when no promo qualifies so the 14-day trial fallback renders", () => {
    expect(
      selectPublicHeaderPromo(
        [
          makePromo({ active: false }),
          makePromo({ ends_at: "2025-01-01T00:00:00Z" }),
          makePromo({ affiliate_partner_id: "partner-only" }),
          makePromo({ max_redemptions: 10, redemption_count: 10 }),
        ],
        NOW,
      ),
    ).toBeNull();
  });

  it("formats percentage and fixed discount labels cleanly", () => {
    expect(formatPromoBannerDiscount({ discountType: "percentage", discountValue: 20 })).toBe(
      "20% off",
    );
    expect(formatPromoBannerDiscount({ discountType: "fixed", discountValue: 150 })).toBe(
      "₱150 off",
    );
  });
});
