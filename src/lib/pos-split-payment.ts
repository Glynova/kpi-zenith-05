export type SplitPaymentMethod = "Cash" | "GCash" | "Card";

export type SplitPaymentLeg = {
  method: SplitPaymentMethod;
  amount: number;
  reference?: string;
};

export type SalePaymentBreakdownEntry = {
  method: "Cash" | "GCash" | "Card" | "Split" | "Pay later";
  amount: number;
  reference?: string;
};

export const SPLIT_PAYMENT_METHOD_OPTIONS: ReadonlyArray<{
  id: SplitPaymentMethod;
  label: string;
}> = [
  { id: "Cash", label: "Cash" },
  { id: "GCash", label: "E-wallet" },
  { id: "Card", label: "Card" },
];

export function roundSplitMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function getPaymentMethodDisplayLabel(method: string): string {
  const normalized = method.trim().toLowerCase();
  if (normalized === "gcash" || normalized === "digital_wallet" || normalized === "qrph") {
    return "E-wallet";
  }
  if (normalized === "card") return "Card";
  if (normalized === "cash") return "Cash";
  if (normalized === "pay later" || normalized === "credit" || normalized === "pay_later") {
    return "Pay later";
  }
  if (normalized === "split") return "Split";
  return method;
}

export function isReferenceSupportedMethod(method: SplitPaymentMethod): boolean {
  return method === "GCash" || method === "Card";
}

export function getSplitReferenceLabel(method: SplitPaymentMethod): string {
  if (method === "GCash") return "E-wallet reference (optional)";
  if (method === "Card") return "Card approval / ref no. (optional)";
  return "Reference (optional)";
}

export function getSplitReferencePlaceholder(method: SplitPaymentMethod): string {
  if (method === "GCash") return "e.g., GCash / QR Ph reference";
  if (method === "Card") return "e.g., Approval code or last 4 digits";
  return "";
}

export function getDefaultSplitFirstAmount(totalDue: number): string {
  const safeTotal = roundSplitMoney(Math.max(0, totalDue));
  if (safeTotal <= 0) return "0";
  const flooredHalf = Math.floor(safeTotal / 2);
  if (flooredHalf > 0 && flooredHalf < safeTotal) {
    return String(flooredHalf);
  }
  return roundSplitMoney(safeTotal / 2).toFixed(2);
}

/**
 * Keeps the two split legs on distinct payment methods.
 * Tapping a method already active on the opposite leg swaps the pair cleanly.
 */
export function selectDistinctSplitMethodPair(input: {
  currentFirst: SplitPaymentMethod;
  currentSecond: SplitPaymentMethod;
  targetLeg: "first" | "second";
  nextMethod: SplitPaymentMethod;
}): { first: SplitPaymentMethod; second: SplitPaymentMethod } {
  if (input.targetLeg === "first") {
    if (input.nextMethod === input.currentSecond) {
      return { first: input.nextMethod, second: input.currentFirst };
    }
    return { first: input.nextMethod, second: input.currentSecond };
  }
  if (input.nextMethod === input.currentFirst) {
    return { first: input.currentSecond, second: input.nextMethod };
  }
  return { first: input.currentFirst, second: input.nextMethod };
}

export function computeSplitPaymentAmounts(input: { totalDue: number; firstAmountInput: string }): {
  totalDue: number;
  firstAmount: number;
  secondAmount: number;
  isValid: boolean;
  error: string | null;
} {
  const totalDue = roundSplitMoney(Math.max(0, Number(input.totalDue) || 0));
  const trimmed = input.firstAmountInput.trim();
  const parsed = trimmed === "" ? NaN : Number(trimmed);

  if (totalDue <= 0) {
    return {
      totalDue: 0,
      firstAmount: 0,
      secondAmount: 0,
      isValid: false,
      error: "Order total must be greater than zero to split payment.",
    };
  }

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      totalDue,
      firstAmount: 0,
      secondAmount: totalDue,
      isValid: false,
      error: "Enter a first payment amount greater than zero.",
    };
  }

  const firstAmount = roundSplitMoney(parsed);
  const secondAmount = roundSplitMoney(totalDue - firstAmount);

  if (firstAmount >= totalDue || secondAmount <= 0) {
    return {
      totalDue,
      firstAmount,
      secondAmount: Math.max(0, secondAmount),
      isValid: false,
      error:
        "First payment must be less than the total so a remaining balance stays for the second method.",
    };
  }

  return {
    totalDue,
    firstAmount,
    secondAmount,
    isValid: true,
    error: null,
  };
}

export function buildSplitPaymentLegs(input: {
  firstMethod: SplitPaymentMethod;
  secondMethod: SplitPaymentMethod;
  firstAmount: number;
  secondAmount: number;
  firstReference?: string;
  secondReference?: string;
}): SplitPaymentLeg[] {
  const firstRef =
    isReferenceSupportedMethod(input.firstMethod) && input.firstReference?.trim()
      ? input.firstReference.trim()
      : undefined;
  const secondRef =
    isReferenceSupportedMethod(input.secondMethod) && input.secondReference?.trim()
      ? input.secondReference.trim()
      : undefined;

  return [
    {
      method: input.firstMethod,
      amount: roundSplitMoney(input.firstAmount),
      ...(firstRef ? { reference: firstRef } : {}),
    },
    {
      method: input.secondMethod,
      amount: roundSplitMoney(input.secondAmount),
      ...(secondRef ? { reference: secondRef } : {}),
    },
  ];
}

export function formatPaymentMethodSummaryLabel(
  method: string,
  paymentBreakdown?: SalePaymentBreakdownEntry[] | null,
): string {
  if (paymentBreakdown && paymentBreakdown.length >= 2) {
    const labels = paymentBreakdown.map((p) => getPaymentMethodDisplayLabel(p.method));
    return `Split (${labels.join(" + ")})`;
  }
  return getPaymentMethodDisplayLabel(method);
}
