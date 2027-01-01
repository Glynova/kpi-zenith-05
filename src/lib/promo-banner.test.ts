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

describe("promo header banner helpers (strict opt-in pinning)", () => {
  it("excludes unpinned promos even when active and public", () => {
    expect(isPromoBannerEligible(makePromo(), NOW)).toBe(false);
    expect(isPromoBannerEligible(makePromo({ affiliate_partner_id: "partner-1" }), NOW)).toBe(
      false,
    );
    expect(
      isPromoBannerEligible(makePromo({ show_in_banner: false }), NOW, {
        hasExplicitPinSetting: true,
        pinnedId: null,
      }),
    ).toBe(false);
  });

  it("allows promos explicitly pinned via show_in_banner or pinnedId when valid", () => {
    expect(isPromoBannerEligible(makePromo({ show_in_banner: true }), NOW)).toBe(true);
    expect(
      isPromoBannerEligible(
        makePromo({ affiliate_partner_id: "partner-1", show_in_banner: true }),
        NOW,
      ),
    ).toBe(true);
    expect(
      isPromoBannerEligible(makePromo({ id: "aff-1", affiliate_partner_id: "partner-1" }), NOW, {
        pinnedId: "aff-1",
        hasExplicitPinSetting: true,
      }),
    ).toBe(true);
    expect(isPromoBannerEligible(makePromo({ active: false, show_in_banner: true }), NOW)).toBe(
      false,
    );
    expect(
      isPromoBannerEligible(
        makePromo({ starts_at: "2026-12-20T00:00:00Z", show_in_banner: true }),
        NOW,
      ),
    ).toBe(false);
    expect(
      isPromoBannerEligible(
        makePromo({ ends_at: "2026-12-10T00:00:00Z", show_in_banner: true }),
        NOW,
      ),
    ).toBe(false);
    expect(
      isPromoBannerEligible(
        makePromo({ max_redemptions: 50, redemption_count: 50, show_in_banner: true }),
        NOW,
      ),
    ).toBe(false);
  });

  it("returns null when header_promo_banner explicitly unpins all promos, overriding stale show_in_banner rows", () => {
    const staleFlagged = makePromo({
      id: "stale-flagged",
      code: "STALE25",
      show_in_banner: true,
    });
    expect(
      selectPublicHeaderPromo([staleFlagged], NOW, {
        pinnedId: null,
        hasExplicitPinSetting: true,
      }),
    ).toBeNull();
  });

  it("prioritizes pinnedId first and falls back to show_in_banner only when no explicit setting exists", () => {
    const olderPinned = makePromo({
      id: "pinned-id",
      code: "pinned15",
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
    const unpinnedPublic = makePromo({
      id: "public-new",
      code: "NEW30",
      show_in_banner: false,
      created_at: "2026-12-12T00:00:00Z",
      discount_value: 30,
    });

    const pickedPinned = selectPublicHeaderPromo([unpinnedPublic, flaggedOlder, olderPinned], NOW, {
      pinnedId: "pinned-id",
      hasExplicitPinSetting: true,
    });
    expect(pickedPinned).toEqual({
      code: "PINNED15",
      description: "Save on All-Access",
      discountType: "percentage",
      discountValue: 15,
      endsAt: "2026-12-31T23:59:59Z",
    });
    expect(Object.keys(pickedPinned!).sort()).toEqual([
      "code",
      "description",
      "discountType",
      "discountValue",
      "endsAt",
    ]);

    const pickedFlagged = selectPublicHeaderPromo([unpinnedPublic, flaggedOlder], NOW, {
      hasExplicitPinSetting: false,
    });
    expect(pickedFlagged?.code).toBe("FLAGGED25");
  });

  it("returns null instead of auto-selecting an unpinned promo when the pinned promo is paused, future, expired, or maxed out", () => {
    const activeUnpinned = makePromo({
      id: "live-pub",
      code: "ACTIVE20",
      show_in_banner: false,
    });

    const cases: Array<Partial<PromoBannerCandidate>> = [
      { id: "bad-pin", active: false, show_in_banner: true },
      { id: "bad-pin", starts_at: "2026-12-20T00:00:00Z", show_in_banner: true },
      { id: "bad-pin", ends_at: "2026-12-05T00:00:00Z", show_in_banner: true },
      { id: "bad-pin", max_redemptions: 10, redemption_count: 10, show_in_banner: true },
    ];

    for (const override of cases) {
      const result = selectPublicHeaderPromo([makePromo(override), activeUnpinned], NOW, {
        pinnedId: "bad-pin",
        hasExplicitPinSetting: true,
      });
      expect(result).toBeNull();
    }
  });

  it("returns null when only unpinned promos exist so the 14-day trial banner renders", () => {
    expect(
      selectPublicHeaderPromo(
        [
          makePromo({ id: "pub-1", show_in_banner: false }),
          makePromo({ id: "aff-1", affiliate_partner_id: "partner-only", show_in_banner: false }),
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
