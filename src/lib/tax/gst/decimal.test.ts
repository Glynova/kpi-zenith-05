import { describe, expect, it } from "vitest";
import {
  Decimal,
  dec,
  extractInclusiveTax,
  formatExactDecimalMoney,
  percentOf,
  sumDecimals,
} from "./decimal";

describe("BigInt exact Decimal arithmetic", () => {
  it("avoids classic IEEE 754 floating-point errors", () => {
    expect(dec("0.1").add("0.2").toString()).toBe("0.3");
    expect(dec("19.99").mul("100").toString()).toBe("1999");
    expect(dec("1.005").round(2, "HALF_UP").toFixed(2)).toBe("1.01");
    expect(dec("2.5").round(0, "HALF_EVEN").toString()).toBe("2");
    expect(dec("3.5").round(0, "HALF_EVEN").toString()).toBe("4");
  });

  it("extracts exact inclusive GST (AU 10% = 1/11th)", () => {
    const res = extractInclusiveTax("110.00", "10", 2, "HALF_UP");
    expect(res.net.toFixed(2)).toBe("100.00");
    expect(res.tax.toFixed(2)).toBe("10.00");
    expect(res.gross.toFixed(2)).toBe("110.00");

    const odd = extractInclusiveTax("82.50", "10", 2, "HALF_UP");
    expect(odd.tax.toFixed(2)).toBe("7.50");
    expect(odd.net.toFixed(2)).toBe("75.00");
  });

  it("handles high-precision rates like Quebec 9.975% without float drift", () => {
    expect(percentOf("1000.00", "9.975", 2, "HALF_UP").toFixed(2)).toBe("99.75");
    expect(sumDecimals(["0.1", "0.2", "0.3", "0.4"]).toFixed(2)).toBe("1.00");
  });

  it("supports all four rounding modes and division guards", () => {
    expect(dec("1.231").round(2, "UP").toFixed(2)).toBe("1.24");
    expect(dec("1.239").round(2, "DOWN").toFixed(2)).toBe("1.23");
    expect(() => dec("10").div("0")).toThrow(/Division by zero/);
    expect(() => Decimal.parse("abc")).toThrow(/Invalid decimal string/);
  });

  it("formats currency without float conversion", () => {
    expect(formatExactDecimalMoney("1234567.89", "AUD", "A$")).toBe("A$1,234,567.89");
    expect(formatExactDecimalMoney("-50.5", "BDT", "৳")).toBe("-৳50.50");
  });
});
