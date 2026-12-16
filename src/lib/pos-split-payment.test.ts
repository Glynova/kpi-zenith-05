import { describe, expect, it } from "vitest";

import {
  buildSplitPaymentLegs,
  computeSplitPaymentAmounts,
  formatPaymentMethodSummaryLabel,
  getDefaultSplitFirstAmount,
  getPaymentMethodDisplayLabel,
  selectDistinctSplitMethodPair,
} from "./pos-split-payment";

describe("pos-split-payment helpers", () => {
  it("computes sensible default first payment amount", () => {
    expect(getDefaultSplitFirstAmount(350)).toBe("175");
    expect(getDefaultSplitFirstAmount(351)).toBe("175");
    expect(getDefaultSplitFirstAmount(1.5)).toBe("0.75");
    expect(getDefaultSplitFirstAmount(0)).toBe("0");
  });

  it("swaps methods cleanly when picking a method active on the opposite leg", () => {
    expect(
      selectDistinctSplitMethodPair({
        currentFirst: "Cash",
        currentSecond: "GCash",
        targetLeg: "first",
        nextMethod: "GCash",
      }),
    ).toEqual({ first: "GCash", second: "Cash" });

    expect(
      selectDistinctSplitMethodPair({
        currentFirst: "Cash",
        currentSecond: "GCash",
        targetLeg: "second",
        nextMethod: "Cash",
      }),
    ).toEqual({ first: "GCash", second: "Cash" });

    expect(
      selectDistinctSplitMethodPair({
        currentFirst: "Cash",
        currentSecond: "GCash",
        targetLeg: "second",
        nextMethod: "Card",
      }),
    ).toEqual({ first: "Cash", second: "Card" });
  });

  it("auto-calculates the remaining balance and validates split bounds", () => {
    expect(
      computeSplitPaymentAmounts({
        totalDue: 100.3,
        firstAmountInput: "40.15",
      }),
    ).toEqual({
      totalDue: 100.3,
      firstAmount: 40.15,
      secondAmount: 60.15,
      isValid: true,
      error: null,
    });

    const zeroFirst = computeSplitPaymentAmounts({
      totalDue: 250,
      firstAmountInput: "0",
    });
    expect(zeroFirst.isValid).toBe(false);
    expect(zeroFirst.error).toBeTruthy();

    const fullFirst = computeSplitPaymentAmounts({
      totalDue: 250,
      firstAmountInput: "250",
    });
    expect(fullFirst.isValid).toBe(false);
    expect(fullFirst.secondAmount).toBe(0);
  });

  it("attaches optional trimmed references only to E-wallet and Card legs", () => {
    expect(
      buildSplitPaymentLegs({
        firstMethod: "Cash",
        secondMethod: "GCash",
        firstAmount: 150,
        secondAmount: 100,
        firstReference: "should-be-ignored",
        secondReference: "  GC-90812  ",
      }),
    ).toEqual([
      { method: "Cash", amount: 150 },
      { method: "GCash", amount: 100, reference: "GC-90812" },
    ]);

    expect(
      buildSplitPaymentLegs({
        firstMethod: "GCash",
        secondMethod: "Card",
        firstAmount: 120,
        secondAmount: 80,
        firstReference: "QR-11",
        secondReference: "AUTH-4455",
      }),
    ).toEqual([
      { method: "GCash", amount: 120, reference: "QR-11" },
      { method: "Card", amount: 80, reference: "AUTH-4455" },
    ]);
  });

  it("formats display labels using E-wallet instead of GCash", () => {
    expect(getPaymentMethodDisplayLabel("GCash")).toBe("E-wallet");
    expect(getPaymentMethodDisplayLabel("digital_wallet")).toBe("E-wallet");
    expect(
      formatPaymentMethodSummaryLabel("Split", [
        { method: "GCash", amount: 120 },
        { method: "Card", amount: 80 },
      ]),
    ).toBe("Split (E-wallet + Card)");
  });
});
