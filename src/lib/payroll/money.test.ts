import { describe, expect, it } from "vitest";

import {
  compareOracleVsDecimal,
  getCurrencyPolicy,
  minorToDecimal,
  minorToDecimalString,
  parseDecimalToMinor,
  roundNumberToMinor,
  roundRationalHalfUpToMinor,
  sumMinor,
} from "./money";

describe("payroll money & rounding policy utilities", () => {
  it("supports per-currency exponents for JPY (0), USD/PHP (2), and KWD (3)", () => {
    expect(getCurrencyPolicy("JPY")).toMatchObject({ exponent: 0, defaultRoundingMode: "HALF_UP" });
    expect(getCurrencyPolicy("USD")).toMatchObject({ exponent: 2, defaultRoundingMode: "HALF_UP" });
    expect(getCurrencyPolicy("PHP")).toMatchObject({ exponent: 2, defaultRoundingMode: "HALF_UP" });
    expect(getCurrencyPolicy("KWD")).toMatchObject({ exponent: 3, defaultRoundingMode: "HALF_UP" });
    expect(getCurrencyPolicy("ZZZ")).toMatchObject({ exponent: 2, defaultRoundingMode: "HALF_UP" });

    expect(parseDecimalToMinor("1234.5", "JPY")).toBe(1235);
    expect(parseDecimalToMinor("1234.4", "JPY")).toBe(1234);
    expect(minorToDecimalString(1235, "JPY")).toBe("1235");

    expect(parseDecimalToMinor("19.99", "USD")).toBe(1999);
    expect(minorToDecimalString(1999, "USD")).toBe("19.99");
    expect(minorToDecimal(1999, "USD")).toBe(19.99);

    expect(parseDecimalToMinor("12.3456", "KWD")).toBe(12346);
    expect(parseDecimalToMinor("12.3454", "KWD")).toBe(12345);
    expect(minorToDecimalString(12346, "KWD")).toBe("12.346");
  });

  it("parses exact decimal strings without x*100 float artifacts", () => {
    expect(parseDecimalToMinor("0.1", "USD")).toBe(10);
    expect(parseDecimalToMinor("0.29", "USD")).toBe(29);
    expect(parseDecimalToMinor("1.005", "USD", "HALF_UP")).toBe(101);
    expect(parseDecimalToMinor("2.675", "USD", "HALF_UP")).toBe(268);
    expect(parseDecimalToMinor("35.855", "USD", "HALF_UP")).toBe(3586);
    expect(parseDecimalToMinor("-1.005", "USD", "HALF_UP")).toBe(-101);
    expect(parseDecimalToMinor("16666.50", "PHP", "HALF_UP")).toBe(1666650);
    expect(parseDecimalToMinor("", "PHP")).toBe(0);
    expect(parseDecimalToMinor(Number.NaN, "PHP")).toBe(0);
    expect(parseDecimalToMinor(Number.POSITIVE_INFINITY, "PHP")).toBe(0);
    expect(() => parseDecimalToMinor("12.34abc", "USD")).toThrow(RangeError);
  });

  it("performs exact BigInt rational HALF_UP rounding", () => {
    expect(roundRationalHalfUpToMinor(1n, 2n)).toBe(1);
    expect(roundRationalHalfUpToMinor(3n, 2n)).toBe(2);
    expect(roundRationalHalfUpToMinor(-3n, 2n)).toBe(-2);
    expect(roundRationalHalfUpToMinor(250005n, 10n)).toBe(25001);
    expect(() => roundRationalHalfUpToMinor(1n, 0n)).toThrow(RangeError);
  });

  it("rounds per component then sums exactly in integer minor units", () => {
    const a = roundNumberToMinor(0.1, "USD");
    const b = roundNumberToMinor(0.2, "USD");
    expect(sumMinor([a, b])).toBe(30);
    expect(minorToDecimal(sumMinor([a, b]), "USD")).toBe(0.3);
  });

  it("produces and locks the HALF_UP_ORACLE vs decimal HALF_UP difference report", () => {
    const probeValues = [
      "1.005",
      "1.015",
      "2.675",
      "35.855",
      "250.005",
      "100.045",
      "0.015",
      "0.075",
    ];
    const report = probeValues.map((v) => compareOracleVsDecimal(v, "PHP"));

    // Verify expected exact-decimal results and highlight binary-float oracle divergences
    expect(report).toEqual([
      { input: "1.005", currencyCode: "PHP", oracleMinor: 101, decimalMinor: 101, differs: false },
      { input: "1.015", currencyCode: "PHP", oracleMinor: 102, decimalMinor: 102, differs: false },
      { input: "2.675", currencyCode: "PHP", oracleMinor: 268, decimalMinor: 268, differs: false },
      {
        input: "35.855",
        currencyCode: "PHP",
        oracleMinor: 3585,
        decimalMinor: 3586,
        differs: true,
      },
      {
        input: "250.005",
        currencyCode: "PHP",
        oracleMinor: 25001,
        decimalMinor: 25001,
        differs: false,
      },
      {
        input: "100.045",
        currencyCode: "PHP",
        oracleMinor: 10005,
        decimalMinor: 10005,
        differs: false,
      },
      { input: "0.015", currencyCode: "PHP", oracleMinor: 2, decimalMinor: 2, differs: false },
      { input: "0.075", currencyCode: "PHP", oracleMinor: 8, decimalMinor: 8, differs: false },
    ]);

    const divergentCount = report.filter((r) => r.differs).length;
    expect(divergentCount).toBe(1);
  });
});
