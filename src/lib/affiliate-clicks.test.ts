import { describe, expect, it } from "vitest";

import { referralVisitorHash } from "./affiliate.server";

describe("referralVisitorHash", () => {
  it("returns the same daily visitor key for repeated clicks from one network address", async () => {
    expect(await referralVisitorHash("partner-1", "2026-12-12", "203.0.113.8")).toBe(
      await referralVisitorHash("partner-1", "2026-12-12", "203.0.113.8"),
    );
  });

  it("separates different partners, dates, and network addresses", async () => {
    const base = await referralVisitorHash("partner-1", "2026-12-12", "203.0.113.8");
    expect(await referralVisitorHash("partner-2", "2026-12-12", "203.0.113.8")).not.toBe(base);
    expect(await referralVisitorHash("partner-1", "2026-12-13", "203.0.113.8")).not.toBe(base);
    expect(await referralVisitorHash("partner-1", "2026-12-12", "203.0.113.9")).not.toBe(base);
  });
});
