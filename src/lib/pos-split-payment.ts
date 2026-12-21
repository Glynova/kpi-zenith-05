export type SplitPaymentMethod = "Cash" | "GCash" | "Card";

export type SplitPaymentLeg = {
  method: SplitPaymentMethod;
  amount: number;
  reference?: string;
  walletAccountId?: string;
  walletAccountName?: string;
};

export type SalePaymentBreakdownEntry = {
  method: "Cash" | "GCash" | "Card" | "Split" | "Pay later";
  amount: number;
  reference?: string;
  walletAccountId?: string;
  walletAccountName?: string;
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

export function getPaymentMethodDisplayLabel(
  method: string,
  walletAccountName?: string | null,
): string {
  const normalized = method.trim().toLowerCase();
  if (normalized === "gcash" || normalized === "digital_wallet" || normalized === "qrph") {
    const cleanWallet = walletAccountName?.trim();
    return cleanWallet ? `E-wallet (${cleanWallet})` : "E-wallet";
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
  if (method === "Card") return "Card terminal reference (required)";
  return "Reference (optional)";
}

export function getSplitReferencePlaceholder(method: SplitPaymentMethod): string {
  if (method === "GCash") return "e.g., GCash / QR Ph reference";
  if (method === "Card") return "Enter terminal approval / ref no.";
  return "";
}

export function getSinglePaymentReferenceLabel(method: string): string {
  return method.trim().toLowerCase() === "card" ? "Card ref" : "Reference";
}

export function validateSplitPaymentReferences(input: {
  firstMethod: SplitPaymentMethod;
  secondMethod: SplitPaymentMethod;
  firstReference?: string;
  secondReference?: string;
}): {
  isValid: boolean;
  firstError: string | null;
  secondError: string | null;
  error: string | null;
} {
  const firstError =
    input.firstMethod === "Card" && !input.firstReference?.trim()
      ? "Enter the card terminal reference number for Payment 1."
      : null;
  const secondError =
    input.secondMethod === "Card" && !input.secondReference?.trim()
      ? "Enter the card terminal reference number for Payment 2."
      : null;
  return {
    isValid: !firstError && !secondError,
    firstError,
    secondError,
    error: firstError ?? secondError,
  };
}

export function formatSalePaymentReferenceSummary(input: {
  method: string;
  singleRef?: string | null;
  paymentBreakdown?: SalePaymentBreakdownEntry[] | null;
}): string | null {
  if (input.paymentBreakdown && input.paymentBreakdown.length > 1) {
    const parts = input.paymentBreakdown
      .map((entry) => {
        const ref = entry.reference?.trim();
        if (!ref) return null;
        const label = getPaymentMethodDisplayLabel(entry.method, entry.walletAccountName);
        return `${label} ref ${ref}`;
      })
      .filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(" · ") : null;
  }
  const single =
    input.singleRef?.trim() ||
    (input.paymentBreakdown?.length === 1 ? input.paymentBreakdown[0]?.reference?.trim() : "") ||
    "";
  if (!single) return null;
  return `${getSinglePaymentReferenceLabel(input.method)} ${single}`;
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
  firstWalletAccountId?: string;
  firstWalletAccountName?: string;
  secondWalletAccountId?: string;
  secondWalletAccountName?: string;
}): SplitPaymentLeg[] {
  const firstRef =
    isReferenceSupportedMethod(input.firstMethod) && input.firstReference?.trim()
      ? input.firstReference.trim()
      : undefined;
  const secondRef =
    isReferenceSupportedMethod(input.secondMethod) && input.secondReference?.trim()
      ? input.secondReference.trim()
      : undefined;
  const firstWalletId =
    input.firstMethod === "GCash" && input.firstWalletAccountId?.trim()
      ? input.firstWalletAccountId.trim()
      : undefined;
  const firstWalletName =
    input.firstMethod === "GCash" && input.firstWalletAccountName?.trim()
      ? input.firstWalletAccountName.trim()
      : undefined;
  const secondWalletId =
    input.secondMethod === "GCash" && input.secondWalletAccountId?.trim()
      ? input.secondWalletAccountId.trim()
      : undefined;
  const secondWalletName =
    input.secondMethod === "GCash" && input.secondWalletAccountName?.trim()
      ? input.secondWalletAccountName.trim()
      : undefined;

  return [
    {
      method: input.firstMethod,
      amount: roundSplitMoney(input.firstAmount),
      ...(firstRef ? { reference: firstRef } : {}),
      ...(firstWalletId ? { walletAccountId: firstWalletId } : {}),
      ...(firstWalletName ? { walletAccountName: firstWalletName } : {}),
    },
    {
      method: input.secondMethod,
      amount: roundSplitMoney(input.secondAmount),
      ...(secondRef ? { reference: secondRef } : {}),
      ...(secondWalletId ? { walletAccountId: secondWalletId } : {}),
      ...(secondWalletName ? { walletAccountName: secondWalletName } : {}),
    },
  ];
}

export function formatPaymentMethodSummaryLabel(
  method: string,
  paymentBreakdown?: SalePaymentBreakdownEntry[] | null,
  walletAccountName?: string | null,
): string {
  if (paymentBreakdown && paymentBreakdown.length >= 2) {
    const labels = paymentBreakdown.map((p) =>
      getPaymentMethodDisplayLabel(p.method, p.walletAccountName),
    );
    return `Split (${labels.join(" + ")})`;
  }
  return getPaymentMethodDisplayLabel(
    method,
    walletAccountName ?? paymentBreakdown?.[0]?.walletAccountName,
  );
}

function sanitizeSaleNoteTagValue(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/[\r\n\]|]+/g, " ")
    .trim();
}

export function appendWalletAccountToSaleNotes(
  baseNotes: string | null | undefined,
  info: {
    walletAccountId?: string | null;
    walletAccountName?: string | null;
  },
): string | null {
  const cleanName = sanitizeSaleNoteTagValue(info.walletAccountName);
  const cleanId = sanitizeSaleNoteTagValue(info.walletAccountId);
  const base = String(baseNotes ?? "").trim();
  if (!cleanName && !cleanId) return base || null;
  const parts: string[] = [];
  if (cleanName) parts.push(`E-wallet: ${cleanName}`);
  if (cleanId) parts.push(`ID: ${cleanId}`);
  const line = `[${parts.join(" | ")}]`;
  return base ? `${base}\n${line}` : line;
}

export function extractWalletAccountFromSaleNotes(notes: string | null | undefined): {
  walletAccountName?: string;
  walletAccountId?: string;
} {
  if (!notes || !notes.trim()) return {};
  for (const rawLine of notes.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^\[E-wallet:\s*([^\]]+)\]$/i);
    if (!match?.[1]?.trim()) continue;
    const segments = match[1].split("|").map((s) => s.trim());
    const walletAccountName = segments[0] || undefined;
    let walletAccountId: string | undefined;
    for (const seg of segments.slice(1)) {
      const idMatch = seg.match(/^ID:\s*(.+)$/i);
      if (idMatch?.[1]?.trim()) {
        walletAccountId = idMatch[1].trim();
      }
    }
    return {
      ...(walletAccountName ? { walletAccountName } : {}),
      ...(walletAccountId ? { walletAccountId } : {}),
    };
  }
  return {};
}
