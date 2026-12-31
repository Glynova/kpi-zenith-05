import { describe, expect, it } from "vitest";

import { formatCurrencyExact } from "@/lib/format";

describe("formatCurrencyExact", () => {
  it("preserves exact 2-decimal amounts for USD and PHP without rounding to whole units", () => {
    expect(formatCurrencyExact(34.64, "USD")).toBe("$34.64");
    expect(formatCurrencyExact(34.64, "PHP")).toBe("₱34.64");
    expect(formatCurrencyExact(0.36, "USD")).toBe("$0.36");
    expect(formatCurrencyExact(0, "USD")).toBe("$0.00");
    expect(formatCurrencyExact(200, "USD")).toBe("$200.00");
    expect(formatCurrencyExact(1000, "PHP")).toBe("₱1,000.00");
  });

  it("handles currency symbols cleanly", () => {
    expect(formatCurrencyExact(34.64, "$")).toBe("$34.64");
    expect(formatCurrencyExact(34.64, "₱")).toBe("₱34.64");
    expect(formatCurrencyExact(-0.36, "$")).toBe("-$0.36");
  });

  it("guards against invalid or non-finite inputs", () => {
    expect(formatCurrencyExact(Number.NaN, "USD")).toBe("$0.00");
    expect(formatCurrencyExact(null, "PHP")).toBe("₱0.00");
    expect(formatCurrencyExact(undefined, "USD")).toBe("$0.00");
  });
});
