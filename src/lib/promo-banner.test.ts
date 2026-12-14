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
    code: "LAUNCH20",
    description: "Save on All-Access",
    discount_type: "percentage",
    discount_value: 20,
    starts_at: "2026-12-01T00:00:00Z",
    ends_at: "2026-12-31T23:59:59Z",
    active: true,
    show_in_banner: true,
    created_at: "2026-12-10T00:00:00Z",
    ...overrides,
  };
}

describe("promo header banner helpers", () => {
  it("allows only active promotions flagged show_in_banner within date range", () => {
    expect(isPromoBannerEligible(makePromo(), NOW)).toBe(true);
    expect(isPromoBannerEligible(makePromo({ show_in_banner: false }), NOW)).toBe(false);
    expect(isPromoBannerEligible(makePromo({ active: false }), NOW)).toBe(false);
    expect(isPromoBannerEligible(makePromo({ starts_at: "2026-12-20T00:00:00Z" }), NOW)).toBe(
      false,
    );
    expect(isPromoBannerEligible(makePromo({ ends_at: "2026-12-10T00:00:00Z" }), NOW)).toBe(false);
  });

  it("selects the newest eligible promo and returns only safe public fields", () => {
    const picked = selectPublicHeaderPromo(
      [
        makePromo({ code: "OLD10", created_at: "2026-12-01T00:00:00Z", discount_value: 10 }),
        makePromo({ code: "new25", created_at: "2026-12-12T00:00:00Z", discount_value: 25 }),
        makePromo({ code: "HIDDEN", show_in_banner: false, created_at: "2026-12-13T00:00:00Z" }),
      ],
      NOW,
    );

    expect(picked).toEqual({
      code: "NEW25",
      description: "Save on All-Access",
      discountType: "percentage",
      discountValue: 25,
      endsAt: "2026-12-31T23:59:59Z",
    });
    expect(Object.keys(picked!).sort()).toEqual([
      "code",
      "description",
      "discountType",
      "discountValue",
      "endsAt",
    ]);
  });

  it("returns null when no promo is eligible", () => {
    expect(
      selectPublicHeaderPromo(
        [
          makePromo({ show_in_banner: false }),
          makePromo({ active: false }),
          makePromo({ ends_at: "2025-01-01T00:00:00Z" }),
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
