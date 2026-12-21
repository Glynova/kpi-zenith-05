import { describe, expect, it } from "vitest";

import {
  appendWalletAccountToSaleNotes,
  buildSplitPaymentLegs,
  computeSplitPaymentAmounts,
  extractWalletAccountFromSaleNotes,
  formatPaymentMethodSummaryLabel,
  formatSalePaymentReferenceSummary,
  getDefaultSplitFirstAmount,
  getPaymentMethodDisplayLabel,
  getSinglePaymentReferenceLabel,
  getSplitReferenceLabel,
  selectDistinctSplitMethodPair,
  validateSplitPaymentReferences,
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

  it("requires card terminal reference on split card legs while keeping e-wallet optional", () => {
    expect(getSplitReferenceLabel("Card")).toBe("Card terminal reference (required)");
    expect(getSinglePaymentReferenceLabel("Card")).toBe("Card ref");
    expect(getSinglePaymentReferenceLabel("GCash")).toBe("Reference");

    expect(
      validateSplitPaymentReferences({
        firstMethod: "Cash",
        secondMethod: "GCash",
        secondReference: "",
      }),
    ).toEqual({ isValid: true, firstError: null, secondError: null, error: null });

    const missingSecond = validateSplitPaymentReferences({
      firstMethod: "Cash",
      secondMethod: "Card",
      secondReference: "   ",
    });
    expect(missingSecond.isValid).toBe(false);
    expect(missingSecond.firstError).toBeNull();
    expect(missingSecond.secondError).toContain("Payment 2");

    const missingFirst = validateSplitPaymentReferences({
      firstMethod: "Card",
      secondMethod: "GCash",
      firstReference: "",
      secondReference: "GC-123",
    });
    expect(missingFirst.isValid).toBe(false);
    expect(missingFirst.firstError).toContain("Payment 1");
    expect(missingFirst.secondError).toBeNull();

    expect(
      validateSplitPaymentReferences({
        firstMethod: "Card",
        secondMethod: "Cash",
        firstReference: "APPR-8821",
      }).isValid,
    ).toBe(true);
  });

  it("formats single and split payment reference summaries for Sales history", () => {
    expect(
      formatSalePaymentReferenceSummary({
        method: "Card",
        singleRef: " 884120 ",
      }),
    ).toBe("Card ref 884120");
    expect(
      formatSalePaymentReferenceSummary({
        method: "GCash",
        paymentBreakdown: [{ method: "GCash", amount: 200, reference: "GC-991" }],
      }),
    ).toBe("Reference GC-991");
    expect(
      formatSalePaymentReferenceSummary({
        method: "Split",
        paymentBreakdown: [
          { method: "GCash", amount: 100, reference: "GC-11" },
          { method: "Card", amount: 150, reference: "AUTH-44" },
        ],
      }),
    ).toBe("E-wallet ref GC-11 · Card ref AUTH-44");
    expect(formatSalePaymentReferenceSummary({ method: "Cash" })).toBeNull();
  });

  it("includes chosen E-wallet account names on labels, split legs, summaries, and sale notes", () => {
    expect(getPaymentMethodDisplayLabel("GCash", "Maya")).toBe("E-wallet (Maya)");
    expect(getPaymentMethodDisplayLabel("GCash", "  ")).toBe("E-wallet");
    expect(getPaymentMethodDisplayLabel("Card", "Maya")).toBe("Card");

    expect(formatPaymentMethodSummaryLabel("GCash", undefined, "Maya")).toBe("E-wallet (Maya)");
    expect(
      formatPaymentMethodSummaryLabel("Split", [
        { method: "GCash", amount: 120, walletAccountName: "Maya" },
        { method: "Card", amount: 80 },
      ]),
    ).toBe("Split (E-wallet (Maya) + Card)");

    expect(
      buildSplitPaymentLegs({
        firstMethod: "GCash",
        secondMethod: "Card",
        firstAmount: 100,
        secondAmount: 150,
        firstWalletAccountId: "wallet-maya",
        firstWalletAccountName: "Maya",
        secondWalletAccountId: "wallet-ignored",
        secondWalletAccountName: "Ignored Wallet",
      }),
    ).toEqual([
      {
        method: "GCash",
        amount: 100,
        walletAccountId: "wallet-maya",
        walletAccountName: "Maya",
      },
      {
        method: "Card",
        amount: 150,
      },
    ]);

    const encoded = appendWalletAccountToSaleNotes("Customer asked for receipt", {
      walletAccountId: "wallet-maya",
      walletAccountName: "Maya Business",
    });
    expect(encoded).toBe("Customer asked for receipt\n[E-wallet: Maya Business | ID: wallet-maya]");
    expect(extractWalletAccountFromSaleNotes(encoded)).toEqual({
      walletAccountName: "Maya Business",
      walletAccountId: "wallet-maya",
    });
    expect(extractWalletAccountFromSaleNotes("Plain note")).toEqual({});
  });
});
