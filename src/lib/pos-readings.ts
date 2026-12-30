import { csvTextCell } from "@/lib/csv-escape";
import { DEFAULT_BUSINESS_TIMEZONE } from "@/lib/date-range";
import { formatCurrencyExact } from "@/lib/format";
import {
  normalizeReceiptSettings,
  receiptFontPt,
  receiptMarginsMm,
  receiptWidthMm,
} from "@/lib/receipt-settings";
import {
  formatPaymentMethodSummaryLabel,
  type SalePaymentBreakdownEntry,
} from "@/lib/pos-split-payment";
import type { ReceiptPresentationSnapshot } from "@/lib/tax/receipt-template";
import {
  buildReceiptPlainText,
  printThermalLinesDocument,
  type ThermalReceiptItem,
  type ThermalReceiptPayload,
} from "@/lib/thermal-printer";

export const POS_READING_TABLES = {
  xReadings: "x_readings",
  zReadings: "z_readings",
} as const;

export const POS_READING_RPCS = {
  generateXReading: "generate_x_reading",
  xReadingPreview: "x_reading_preview",
} as const;

export type RegisterOption = {
  id: string;
  name: string;
  status: string;
  openedAt?: string | null;
  closedAt?: string | null;
  openingCash: number;
  machineIdNo?: string | null;
  serialNumber?: string | null;
  posPtuNo?: string | null;
};

export type ReadingSaleInput = {
  id: string;
  receiptNo: string;
  createdAt: string;
  timeLabel?: string;
  customerName?: string;
  cashierName?: string;
  method: string;
  paymentBreakdown?: Array<{ method: string; amount: number; reference?: string }>;
  items: ThermalReceiptItem[];
  subtotal: number;
  discountLabel?: string;
  discountAmount: number;
  discountIdNumber?: string;
  buyerTaxId?: string;
  total: number;
  cashGiven?: number;
  changeGiven?: number;
  gcashRef?: string;
  status: "Paid" | "Pay later" | "Refunded";
  queuedOffline?: boolean;
  orderTypeLabel?: string;
  tableLabel?: string;
  fulfillmentNote?: string;
  registerId?: string | null;
  tax?: number;
  vatableAmount?: number;
  vatAmount?: number;
  vatExemptAmount?: number;
  zeroRatedAmount?: number;
  nonVatAmount?: number;
  grandTotalBefore?: number | null;
  grandTotalAfter?: number | null;
  receiptSnapshot?: ReceiptPresentationSnapshot | null;
};

export type ReadingHeaderContext = {
  shopName: string;
  legalEntityName?: string;
  addressLines?: string[];
  shopAddress?: string;
  shopPhone?: string;
  tin?: string;
  tinBranchCode?: string;
  min?: string;
  serialNumber?: string;
  ptuNo?: string;
  countryCode?: string;
  taxStatus?: string;
  taxStatusLabel?: string;
  complianceLines?: string[];
  currencyCode?: string;
  vatRegistered?: boolean;
  showVat?: boolean;
  timeZone?: string;
};

export type ZReadingRecord = {
  id: string;
  zNumber: number;
  resetCounter: number;
  readingDate: string;
  registerId?: string | null;
  registerName?: string;
  beginningInvoice?: string | null;
  endingInvoice?: string | null;
  transactionCount: number;
  beginningGrandTotal: number;
  endingGrandTotal: number;
  grossSales: number;
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  nonVatSales: number;
  discounts: number;
  statutoryDiscounts: Record<string, number>;
  voids: number;
  voidCount: number;
  refunds: number;
  netSales: number;
  paymentTotals: Record<string, number>;
  openingCash: number;
  cashSales?: number;
  cashAdded?: number;
  cashRemoved?: number;
  cashRefunds?: number;
  expectedCash: number;
  countedCash?: number | null;
  cashVariance?: number | null;
  generatedByName?: string;
  createdAt?: string;
};

export type XReadingRecord = {
  id: string;
  xNumber: number;
  readingDate: string;
  registerId?: string | null;
  registerName?: string;
  periodStart: string;
  periodEnd: string;
  beginningInvoice?: string | null;
  endingInvoice?: string | null;
  transactionCount: number;
  beginningGrandTotal: number;
  endingGrandTotal: number;
  grossSales: number;
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  nonVatSales: number;
  discounts: number;
  statutoryDiscounts: Record<string, number>;
  voids: number;
  voidCount: number;
  refunds: number;
  netSales: number;
  paymentTotals: Record<string, number>;
  openingCash: number;
  cashSales?: number;
  cashAdded: number;
  cashRemoved: number;
  cashRefunds?: number;
  expectedCash: number;
  generatedByName: string;
  createdAt: string;
};

export type AccumulatingGrandTotalSummary = {
  currentGrandTotal: number;
  dayOpeningGrandTotal: number;
  dayMovement: number;
  dayEndingGrandTotal: number;
  lastClosedZNumber: number;
  resetCounter: number;
};

export type EJournalEntryType = "sale" | "refund" | "x_reading" | "z_reading";

export type EJournalEntry = {
  id: string;
  entryType: EJournalEntryType;
  timestamp: string;
  dateStr: string;
  referenceNo: string;
  registerId?: string | null;
  registerName: string;
  actorName: string;
  customerName?: string;
  paymentMethod?: string;
  grossAmount: number;
  discountAmount: number;
  vatAmount: number;
  netAmount: number;
  grandTotalBefore?: number;
  grandTotalAfter?: number;
  statusLabel: string;
  tapeText: string;
  sale?: ReadingSaleInput;
  xReading?: XReadingRecord;
  zReading?: ZReadingRecord;
};

export type EJournalFilter = {
  fromDate?: string;
  toDate?: string;
  type?: "all" | EJournalEntryType;
  registerId?: string;
  query?: string;
};

function round2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function formatBirTin(tin?: string | null, branchCode?: string | null): string {
  const raw = (tin ?? "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  const branchDigits = (branchCode ?? "").replace(/\D/g, "").slice(0, 3);
  if (digits.length === 12) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 9)}-${digits.slice(9, 12)}`;
  }
  if (digits.length === 9) {
    const branch = branchDigits ? branchDigits.padStart(3, "0") : "000";
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 9)}-${branch}`;
  }
  return raw;
}

const TENDER_DISPLAY_LABELS: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  credit_card: "Card",
  debit_card: "Debit Card",
  digital_wallet: "Digital Wallet",
  e_wallet: "Digital Wallet",
  ewallet: "Digital Wallet",
  "e-wallet": "Digital Wallet",
  gcash: "GCash",
  maya: "Maya",
  paymaya: "Maya",
  qrph: "QR Ph",
  qr_ph: "QR Ph",
  bank: "Bank Transfer",
  bank_transfer: "Bank Transfer",
  transfer: "Bank Transfer",
  cheque: "Check",
  check: "Check",
  credit: "Store Credit",
  store_credit: "Store Credit",
  pay_later: "Pay Later",
};

export function formatTenderLabel(method: string): string {
  const clean = (method || "").trim();
  if (!clean) return "Cash";
  const key = clean.toLowerCase().replace(/\s+/g, "_");
  if (TENDER_DISPLAY_LABELS[key]) return TENDER_DISPLAY_LABELS[key];
  const lower = clean.toLowerCase();
  if (TENDER_DISPLAY_LABELS[lower]) return TENDER_DISPLAY_LABELS[lower];
  return clean.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function isManualCashDrawerTransaction(row: {
  type?: unknown;
  category?: unknown;
  description?: unknown;
}): boolean {
  const category = String(row.category ?? "")
    .trim()
    .toLowerCase();
  if (
    category === "sales" ||
    category === "sale" ||
    category === "sale_refund" ||
    category === "refund"
  ) {
    return false;
  }
  const type = String(row.type ?? "")
    .trim()
    .toLowerCase();
  const description = String(row.description ?? "").trim();
  if (type === "in" && /^cash from\s+/i.test(description)) {
    return false;
  }
  return true;
}

export function computeExpectedDrawerCash({
  openingCash = 0,
  cashSales = 0,
  cashAdded = 0,
  cashRemoved = 0,
  cashRefunds = 0,
}: {
  openingCash?: number;
  cashSales?: number;
  cashAdded?: number;
  cashRemoved?: number;
  cashRefunds?: number;
}): number {
  return round2(
    Math.max(
      0,
      Number(openingCash || 0) +
        Number(cashSales || 0) +
        Number(cashAdded || 0) -
        Number(cashRemoved || 0) -
        Number(cashRefunds || 0),
    ),
  );
}

export function computeCashDrawerTotalsFromSales(sales: ReadingSaleInput[]): {
  cashSales: number;
  cashRefunds: number;
} {
  let cashSales = 0;
  let cashRefunds = 0;
  for (const s of sales) {
    const isRefund = s.status === "Refunded";
    let cashAmount = 0;
    if (s.paymentBreakdown && s.paymentBreakdown.length > 0) {
      cashAmount = s.paymentBreakdown
        .filter((p) => (p.method || "").trim().toLowerCase() === "cash")
        .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
    } else if ((s.method || "").trim().toLowerCase() === "cash") {
      cashAmount = Number(s.total ?? 0);
    }
    if (isRefund) cashRefunds += cashAmount;
    else cashSales += cashAmount;
  }
  return { cashSales: round2(cashSales), cashRefunds: round2(cashRefunds) };
}

export function getCashTotalFromPaymentTotals(
  paymentTotals?: Record<string, number> | null,
): number {
  if (!paymentTotals) return 0;
  let total = 0;
  for (const [key, val] of Object.entries(paymentTotals)) {
    if (key.trim().toLowerCase() === "cash") {
      total += Number(val ?? 0);
    }
  }
  return round2(total);
}

export function getNextZReadingNumber(
  zReadings: Array<Pick<ZReadingRecord, "zNumber" | "registerId">>,
  registerId?: string | null,
): number {
  return (
    zReadings
      .filter((z) => (!registerId ? true : !z.registerId || z.registerId === registerId))
      .reduce((max, z) => Math.max(max, Number(z.zNumber ?? 0)), 0) + 1
  );
}

export function isMissingReadingBackendError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = String((error as { code?: unknown }).code ?? "");
  const message = String((error as { message?: unknown }).message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42883" ||
    code === "PGRST202" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("could not find the function") ||
    message.includes("schema cache")
  );
}

export function toBusinessDateStr(isoOrDate: string | Date, timeZone?: string): string {
  if (typeof isoOrDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate.trim())) {
    return isoOrDate.trim();
  }
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  const tz =
    typeof timeZone === "string" && timeZone.trim() ? timeZone.trim() : DEFAULT_BUSINESS_TIMEZONE;
  if (Number.isNaN(d.getTime())) {
    return typeof isoOrDate === "string"
      ? isoOrDate.slice(0, 10)
      : new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  }
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function parseNumericRecord(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const num = Number(v ?? 0);
    if (k.trim() && Number.isFinite(num) && num !== 0) {
      out[k.trim()] = round2(num);
    }
  }
  return out;
}

function extractTaxComponentsForSale(
  sale: ReadingSaleInput,
  vatRegistered: boolean,
): {
  vatable: number;
  vat: number;
  exempt: number;
  zeroRated: number;
  nonVat: number;
} {
  if (
    sale.vatableAmount != null ||
    sale.vatAmount != null ||
    sale.vatExemptAmount != null ||
    sale.zeroRatedAmount != null ||
    sale.nonVatAmount != null
  ) {
    return {
      vatable: round2(Number(sale.vatableAmount ?? 0)),
      vat: round2(Number(sale.vatAmount ?? 0)),
      exempt: round2(Number(sale.vatExemptAmount ?? 0)),
      zeroRated: round2(Number(sale.zeroRatedAmount ?? 0)),
      nonVat: round2(Number(sale.nonVatAmount ?? 0)),
    };
  }

  const snapBreakdown = sale.receiptSnapshot?.taxBreakdown ?? [];
  if (snapBreakdown.length > 0) {
    let vatable = 0;
    let vat = 0;
    let exempt = 0;
    let zeroRated = 0;
    let nonVat = 0;
    for (const line of snapBreakdown) {
      const label = line.label.toLowerCase();
      const amt = Number(line.amount ?? 0);
      if (!Number.isFinite(amt)) continue;
      if (label.includes("exempt")) exempt += amt;
      else if (label.includes("zero")) zeroRated += amt;
      else if (label.includes("non-vat") || label.includes("non vat")) nonVat += amt;
      else if (label.includes("vatable") || label.includes("taxable sales")) vatable += amt;
      else if (label.includes("vat") || label.includes("gst") || label.includes("tax")) vat += amt;
    }
    if (vatable || vat || exempt || zeroRated || nonVat) {
      return {
        vatable: round2(vatable),
        vat: round2(vat),
        exempt: round2(exempt),
        zeroRated: round2(zeroRated),
        nonVat: round2(nonVat),
      };
    }
  }

  const total = Math.max(0, Number(sale.total ?? 0));
  const snapTaxStatus = sale.receiptSnapshot?.taxStatus?.trim().toLowerCase();
  if (snapTaxStatus === "non_vat") {
    return {
      vatable: 0,
      vat: 0,
      exempt: 0,
      zeroRated: 0,
      nonVat: round2(total),
    };
  }
  if (snapTaxStatus === "exempt") {
    return {
      vatable: 0,
      vat: 0,
      exempt: round2(total),
      zeroRated: 0,
      nonVat: 0,
    };
  }
  if (vatRegistered && !sale.discountLabel) {
    const vatable = round2(total / 1.12);
    return {
      vatable,
      vat: round2(total - vatable),
      exempt: 0,
      zeroRated: 0,
      nonVat: 0,
    };
  }
  if (vatRegistered && sale.discountLabel) {
    return {
      vatable: 0,
      vat: 0,
      exempt: round2(total),
      zeroRated: 0,
      nonVat: 0,
    };
  }
  return {
    vatable: 0,
    vat: 0,
    exempt: 0,
    zeroRated: 0,
    nonVat: round2(total),
  };
}

export function hasZReadingForDayAndRegister(
  zReadings: Array<Pick<ZReadingRecord, "readingDate" | "registerId" | "createdAt">>,
  readingDate: string,
  registerId?: string | null,
  activeRegister?: Pick<RegisterOption, "id" | "status" | "openedAt"> | null,
): boolean {
  const matching = zReadings.filter((z) => {
    if (z.readingDate !== readingDate) return false;
    if (!registerId) return !z.registerId;
    return !z.registerId || z.registerId === registerId;
  });
  if (matching.length === 0) return false;
  if (!registerId || !activeRegister || activeRegister.id !== registerId) return true;
  if (activeRegister.status !== "open" || !activeRegister.openedAt) return true;

  const latestCloseMs = matching.reduce((max, z) => {
    const ms = z.createdAt ? new Date(z.createdAt).getTime() : NaN;
    return Number.isFinite(ms) ? Math.max(max, ms) : max;
  }, -Infinity);
  const openedMs = new Date(activeRegister.openedAt).getTime();
  if (!Number.isFinite(openedMs) || latestCloseMs === -Infinity) return true;
  return openedMs <= latestCloseMs;
}

export function computeAccumulatingGrandTotalSummary({
  lastGrandTotal,
  sales,
  zReadings,
  businessDate,
  registerId,
  timeZone,
}: {
  lastGrandTotal?: number | null;
  sales: ReadingSaleInput[];
  zReadings: ZReadingRecord[];
  businessDate: string;
  registerId?: string | null;
  timeZone?: string;
}): AccumulatingGrandTotalSummary {
  const scopedSales = sales.filter((s) =>
    registerId ? !s.registerId || s.registerId === registerId : true,
  );
  const postedActiveSales = scopedSales.filter((s) => s.status !== "Refunded");

  const dbCurrent = Number(lastGrandTotal ?? 0);
  const maxSaleGrandAfter = postedActiveSales.reduce(
    (max, s) => Math.max(max, Number(s.grandTotalAfter ?? 0)),
    0,
  );
  const sumActiveSales = round2(
    postedActiveSales.reduce((sum, s) => sum + Number(s.total ?? 0), 0),
  );
  const latestZEnd = zReadings.reduce(
    (max, z) => Math.max(max, Number(z.endingGrandTotal ?? 0)),
    0,
  );

  const currentGrandTotal = round2(
    Math.max(dbCurrent, maxSaleGrandAfter, latestZEnd, dbCurrent === 0 ? sumActiveSales : 0),
  );

  const todaysSales = postedActiveSales.filter(
    (s) => toBusinessDateStr(s.createdAt, timeZone) === businessDate,
  );
  const dayMovement = round2(todaysSales.reduce((sum, s) => sum + Number(s.total ?? 0), 0));

  const todayZ = zReadings.find(
    (z) =>
      z.readingDate === businessDate &&
      (!registerId || !z.registerId || z.registerId === registerId),
  );

  const firstTodayWithSnapshot = [...todaysSales]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .find((s) => s.grandTotalBefore != null);

  const dayOpeningGrandTotal = round2(
    todayZ
      ? todayZ.beginningGrandTotal
      : firstTodayWithSnapshot?.grandTotalBefore != null
        ? Number(firstTodayWithSnapshot.grandTotalBefore)
        : Math.max(0, currentGrandTotal - dayMovement),
  );

  const dayEndingGrandTotal = round2(
    todayZ
      ? todayZ.endingGrandTotal
      : Math.max(currentGrandTotal, dayOpeningGrandTotal + dayMovement),
  );

  const lastClosedZNumber = zReadings.reduce((max, z) => Math.max(max, z.zNumber), 0);

  return {
    currentGrandTotal,
    dayOpeningGrandTotal,
    dayMovement,
    dayEndingGrandTotal,
    lastClosedZNumber,
    resetCounter: 0,
  };
}

export function buildReadingPreviewFromSales({
  kind,
  readingDate,
  periodStart,
  periodEnd,
  nextCounter,
  beginningGrandTotal,
  registerId,
  registerName,
  generatedBy,
  sales,
  openingCash = 0,
  cashAdded = 0,
  cashRemoved = 0,
  vatRegistered = true,
  countedCash = null,
}: {
  kind: "x" | "z";
  readingDate: string;
  periodStart: string;
  periodEnd: string;
  nextCounter: number;
  beginningGrandTotal: number;
  registerId?: string | null;
  registerName?: string;
  generatedBy: string;
  sales: ReadingSaleInput[];
  openingCash?: number;
  cashAdded?: number;
  cashRemoved?: number;
  vatRegistered?: boolean;
  countedCash?: number | null;
}): {
  kind: "x" | "z";
  counter: number;
  resetCounter: number;
  readingDate: string;
  periodStart: string;
  periodEnd: string;
  registerId: string | null;
  registerName: string;
  generatedBy: string;
  beginningInvoice: string | null;
  endingInvoice: string | null;
  transactionCount: number;
  beginningGrandTotal: number;
  endingGrandTotal: number;
  grossSales: number;
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  nonVatSales: number;
  discounts: number;
  statutoryDiscounts: Record<string, number>;
  voids: number;
  voidCount: number;
  refunds: number;
  netSales: number;
  paymentTotals: Record<string, number>;
  openingCash: number;
  cashSales: number;
  cashAdded: number;
  cashRemoved: number;
  cashRefunds: number;
  expectedCash: number;
  countedCash: number | null;
  cashVariance: number | null;
} {
  const ordered = [...sales]
    .filter((s) => (registerId ? !s.registerId || s.registerId === registerId : true))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const active = ordered.filter((s) => s.status !== "Refunded");
  const refunded = ordered.filter((s) => s.status === "Refunded");

  const beginningInvoice = ordered[0]?.receiptNo ?? null;
  const endingInvoice = ordered[ordered.length - 1]?.receiptNo ?? null;

  let grossSales = 0;
  let discounts = 0;
  let vatableSales = 0;
  let vatAmount = 0;
  let vatExemptSales = 0;
  let zeroRatedSales = 0;
  let nonVatSales = 0;
  let activeTotal = 0;
  const statutoryDiscounts: Record<string, number> = {};
  const paymentTotals: Record<string, number> = {};

  for (const s of active) {
    const subtotal = Number(s.subtotal ?? s.total ?? 0);
    const discount = Number(s.discountAmount ?? 0);
    const total = Number(s.total ?? 0);
    grossSales += subtotal;
    discounts += discount;
    activeTotal += total;

    if (s.discountLabel && discount > 0) {
      const key = s.discountLabel.trim();
      statutoryDiscounts[key] = round2((statutoryDiscounts[key] ?? 0) + discount);
    }

    if (s.paymentBreakdown && s.paymentBreakdown.length > 0) {
      for (const leg of s.paymentBreakdown) {
        const legMethod = formatTenderLabel(leg.method || "cash");
        const legAmount = round2(Number(leg.amount ?? 0));
        if (legAmount <= 0) continue;
        paymentTotals[legMethod] = round2((paymentTotals[legMethod] ?? 0) + legAmount);
      }
    } else {
      const methodKey = formatTenderLabel(s.method || "cash");
      paymentTotals[methodKey] = round2((paymentTotals[methodKey] ?? 0) + total);
    }

    const tax = extractTaxComponentsForSale(s, vatRegistered);
    vatableSales += tax.vatable;
    vatAmount += tax.vat;
    vatExemptSales += tax.exempt;
    zeroRatedSales += tax.zeroRated;
    nonVatSales += tax.nonVat;
  }

  const refunds = round2(refunded.reduce((sum, s) => sum + Number(s.total ?? 0), 0));
  const netSales = round2(activeTotal - refunds);
  const { cashSales, cashRefunds } = computeCashDrawerTotalsFromSales(ordered);
  const expectedCash = computeExpectedDrawerCash({
    openingCash,
    cashSales,
    cashAdded,
    cashRemoved,
    cashRefunds,
  });

  const explicitBefore = active.find((s) => s.grandTotalBefore != null)?.grandTotalBefore;
  const explicitAfter = [...active]
    .reverse()
    .find((s) => s.grandTotalAfter != null)?.grandTotalAfter;
  const resolvedBeginningGrandTotal = round2(
    explicitBefore != null ? Number(explicitBefore) : beginningGrandTotal,
  );
  const resolvedEndingGrandTotal = round2(
    explicitAfter != null ? Number(explicitAfter) : resolvedBeginningGrandTotal + activeTotal,
  );

  const variance = countedCash != null ? round2(countedCash - expectedCash) : null;

  return {
    kind,
    counter: nextCounter,
    resetCounter: 0,
    readingDate,
    periodStart,
    periodEnd,
    registerId: registerId ?? null,
    registerName: registerName || "Main register",
    generatedBy: generatedBy || "Staff",
    beginningInvoice,
    endingInvoice,
    transactionCount: active.length,
    beginningGrandTotal: resolvedBeginningGrandTotal,
    endingGrandTotal: resolvedEndingGrandTotal,
    grossSales: round2(grossSales),
    vatableSales: round2(vatableSales),
    vatAmount: round2(vatAmount),
    vatExemptSales: round2(vatExemptSales),
    zeroRatedSales: round2(zeroRatedSales),
    nonVatSales: round2(nonVatSales),
    discounts: round2(discounts),
    statutoryDiscounts,
    voids: 0,
    voidCount: refunded.length,
    refunds,
    netSales,
    paymentTotals,
    openingCash: round2(openingCash),
    cashSales,
    cashAdded: round2(cashAdded),
    cashRemoved: round2(cashRemoved),
    cashRefunds,
    expectedCash,
    countedCash: countedCash != null ? round2(countedCash) : null,
    cashVariance: variance,
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatStamp(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return d.toLocaleString();
  }
}

export function formatReadingTapeLines({
  kind,
  reading,
  header,
}: {
  kind: "x" | "z";
  reading: XReadingRecord | ZReadingRecord;
  header: ReadingHeaderContext;
}): string[] {
  const currency = header.currencyCode || "PHP";
  const money = (amount: number) => formatCurrencyExact(amount, currency);
  const isZ = kind === "z";
  const z = isZ ? (reading as ZReadingRecord) : null;
  const x = !isZ ? (reading as XReadingRecord) : null;

  const counterLabel = isZ
    ? `Z-Reading No.: Z-${String(z!.zNumber).padStart(4, "0")}`
    : `X-Reading No.: X-${String(x!.xNumber).padStart(4, "0")}`;

  const addressLines =
    header.addressLines && header.addressLines.length > 0
      ? header.addressLines
      : header.shopAddress?.trim()
        ? [header.shopAddress.trim()]
        : [];
  const complianceLines = (header.complianceLines ?? []).map((l) => l.trim()).filter(Boolean);
  const formattedTin = formatBirTin(header.tin, header.tinBranchCode);
  const hasPrefix = (prefix: string) =>
    complianceLines.some((line) => line.toLowerCase().startsWith(prefix.toLowerCase()));
  const terminalHeaderLines: string[] = [];
  if (header.min?.trim() && !hasPrefix("MIN:")) {
    terminalHeaderLines.push(`MIN: ${header.min.trim()}`);
  }
  if (header.serialNumber?.trim() && !hasPrefix("S/N:")) {
    terminalHeaderLines.push(`S/N: ${header.serialNumber.trim()}`);
  }
  if (header.ptuNo?.trim() && !hasPrefix("PTU No.:")) {
    terminalHeaderLines.push(`PTU No.: ${header.ptuNo.trim()}`);
  }

  const legalDistinct =
    header.legalEntityName?.trim() &&
    header.legalEntityName.trim().toLowerCase() !== (header.shopName || "").trim().toLowerCase()
      ? header.legalEntityName.trim()
      : null;

  const normalizedPayments = new Map<string, number>();
  for (const [method, amt] of Object.entries(reading.paymentTotals ?? {})) {
    const label = formatTenderLabel(method);
    normalizedPayments.set(label, round2((normalizedPayments.get(label) ?? 0) + Number(amt ?? 0)));
  }
  const paymentEntries = [...normalizedPayments.entries()];
  const statutoryEntries = Object.entries(reading.statutoryDiscounts ?? {});

  const cashSales =
    reading.cashSales != null
      ? round2(reading.cashSales)
      : getCashTotalFromPaymentTotals(reading.paymentTotals);
  const cashAdded = round2(reading.cashAdded ?? 0);
  const cashRemoved = round2(reading.cashRemoved ?? 0);
  const cashRefunds = round2(reading.cashRefunds ?? 0);

  const lines: string[] = [
    header.shopName || "My Shop",
    ...(legalDistinct ? [legalDistinct] : []),
    ...addressLines,
    ...(header.shopPhone?.trim() ? [header.shopPhone.trim()] : []),
    ...(formattedTin ? [`TIN: ${formattedTin}`] : []),
    ...(header.taxStatusLabel?.trim() ? [`Tax Status: ${header.taxStatusLabel.trim()}`] : []),
    ...complianceLines,
    ...terminalHeaderLines,
    "================================",
    isZ ? "Z-READING (END OF DAY REPORT)" : "X-READING (SHIFT / INTERIM REPORT)",
    counterLabel,
    ...(isZ
      ? [`Reset Counter: ${z!.resetCounter} (Non-Resettable)`]
      : ["Non-Resetting Shift Reading"]),
    `Business Date: ${reading.readingDate}`,
    ...(reading.registerName ? [`Register: ${reading.registerName}`] : []),
    ...(x
      ? [
          `Period Start: ${formatStamp(x.periodStart, header.timeZone)}`,
          `Period End: ${formatStamp(x.periodEnd, header.timeZone)}`,
        ]
      : []),
    ...(z?.createdAt ? [`Closed At: ${formatStamp(z.createdAt, header.timeZone)}`] : []),
    ...(reading.generatedByName ? [`Generated By: ${reading.generatedByName}`] : []),
    "--------------------------------",
    `Beginning Invoice: ${reading.beginningInvoice || "—"}`,
    `Ending Invoice: ${reading.endingInvoice || "—"}`,
    `Transaction Count: ${reading.transactionCount}`,
    "--------------------------------",
    `Beginning Grand Total: ${money(reading.beginningGrandTotal)}`,
    `Ending Grand Total: ${money(reading.endingGrandTotal)}`,
    "--------------------------------",
    `Gross Sales: ${money(reading.grossSales)}`,
    `Less: Discounts: -${money(reading.discounts)}`,
    ...statutoryEntries.map(([label, amt]) => `  ${label}: -${money(amt)}`),
    `Voids (${reading.voidCount}): ${money(reading.voids)}`,
    `Refunds / Returns: ${money(reading.refunds)}`,
    `NET SALES: ${money(reading.netSales)}`,
    "--------------------------------",
    `VATable Sales: ${money(reading.vatableSales)}`,
    `VAT Amount: ${money(reading.vatAmount)}`,
    `VAT-Exempt Sales: ${money(reading.vatExemptSales)}`,
    `Zero-Rated Sales: ${money(reading.zeroRatedSales)}`,
    `Non-VAT Sales: ${money(reading.nonVatSales)}`,
    "--------------------------------",
    "TENDER BREAKDOWN",
    ...(paymentEntries.length > 0
      ? paymentEntries.map(([label, amt]) => `${label}: ${money(amt)}`)
      : ["No payments recorded"]),
    "--------------------------------",
    "CASH DRAWER SUMMARY",
    `Opening Cash: ${money(reading.openingCash ?? 0)}`,
    `Cash Sales: ${money(cashSales)}`,
    `Cash Added (Pay-Ins): ${money(cashAdded)}`,
    `Cash Removed (Pay-Outs): -${money(cashRemoved)}`,
    ...(cashRefunds > 0 ? [`Cash Refunds: -${money(cashRefunds)}`] : []),
    `Expected Cash: ${money(reading.expectedCash ?? 0)}`,
    ...(z && z.countedCash != null
      ? [`Counted Cash: ${money(z.countedCash)}`, `Variance: ${money(z.cashVariance ?? 0)}`]
      : []),
    "================================",
  ];

  return lines;
}

export function buildReadingThermalHtml({
  kind,
  reading,
  header,
  rawSettings,
}: {
  kind: "x" | "z";
  reading: XReadingRecord | ZReadingRecord;
  header: ReadingHeaderContext;
  rawSettings?: unknown;
}): string {
  const settings = normalizeReceiptSettings(rawSettings);
  const widthMm = receiptWidthMm(settings);
  const margins = receiptMarginsMm(settings);
  const fontPt = receiptFontPt(settings.fontSize);
  const lines = formatReadingTapeLines({ kind, reading, header });
  const title =
    kind === "z"
      ? `Z-Reading Z-${String((reading as ZReadingRecord).zNumber).padStart(4, "0")}`
      : `X-Reading X-${String((reading as XReadingRecord).xNumber).padStart(4, "0")}`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: ${widthMm}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: ${widthMm}mm;
      margin: 0 auto;
      padding: ${margins.top}mm ${margins.right}mm ${margins.bottom}mm ${margins.left}mm;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: ${fontPt}pt;
      line-height: 1.45;
      color: #111827;
      background: #ffffff;
    }
    pre {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-family: inherit;
      font-size: inherit;
    }
  </style>
</head>
<body>
  <pre>${escapeHtml(lines.join("\n"))}</pre>
</body>
</html>`;
}

export function buildPlainTapeHtml({
  title,
  lines,
  rawSettings,
}: {
  title: string;
  lines: string[];
  rawSettings?: unknown;
}): string {
  const settings = normalizeReceiptSettings(rawSettings);
  const widthMm = receiptWidthMm(settings);
  const margins = receiptMarginsMm(settings);
  const fontPt = receiptFontPt(settings.fontSize);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: ${widthMm}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      width: ${widthMm}mm;
      margin: 0 auto;
      padding: ${margins.top}mm ${margins.right}mm ${margins.bottom}mm ${margins.left}mm;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: ${fontPt}pt;
      line-height: 1.45;
      color: #111827;
      background: #ffffff;
    }
    pre {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-family: inherit;
      font-size: inherit;
    }
  </style>
</head>
<body>
  <pre>${escapeHtml(lines.join("\n"))}</pre>
</body>
</html>`;
}

export async function printReadingTape({
  kind,
  reading,
  header,
  rawSettings,
}: {
  kind: "x" | "z";
  reading: XReadingRecord | ZReadingRecord;
  header: ReadingHeaderContext;
  rawSettings?: unknown;
}): Promise<{ mode: "bluetooth" | "usb" | "system"; printerLabel?: string }> {
  const lines = formatReadingTapeLines({ kind, reading, header });
  const html = buildReadingThermalHtml({ kind, reading, header, rawSettings });
  return printThermalLinesDocument(lines, html, header.currencyCode || "PHP", rawSettings);
}

export async function printPlainTape({
  title,
  tapeText,
  currencyCode = "PHP",
  rawSettings,
}: {
  title: string;
  tapeText: string;
  currencyCode?: string;
  rawSettings?: unknown;
}): Promise<{ mode: "bluetooth" | "usb" | "system"; printerLabel?: string }> {
  const lines = tapeText.split(/\r?\n/);
  const html = buildPlainTapeHtml({ title, lines, rawSettings });
  return printThermalLinesDocument(lines, html, currencyCode, rawSettings);
}

export function saleToThermalReceiptPayload(
  sale: ReadingSaleInput,
  header: ReadingHeaderContext,
): ThermalReceiptPayload {
  const snap = sale.receiptSnapshot;
  const resolvedCountryCode = snap?.countryCode ?? header.countryCode ?? "PH";
  const resolvedTaxStatus =
    snap?.taxStatus ??
    header.taxStatus ??
    (header.vatRegistered
      ? "vat_registered"
      : resolvedCountryCode === "PH"
        ? "non_vat"
        : undefined);
  const resolvedIsVatRegistered =
    snap?.taxStatus != null
      ? snap.taxStatus === "vat_registered"
      : resolvedTaxStatus === "vat_registered" && Boolean(header.vatRegistered);
  const resolvedShowVat = snap?.showVat ?? header.showVat ?? Boolean(header.vatRegistered);
  const fallbackNonVatBreakdown =
    !snap?.taxBreakdown?.length &&
    resolvedShowVat &&
    !resolvedIsVatRegistered &&
    resolvedCountryCode === "PH"
      ? resolvedTaxStatus === "exempt"
        ? [
            {
              label: "VAT-exempt sales",
              amount: round2(Number(sale.vatExemptAmount ?? sale.total ?? 0)),
            },
          ]
        : Number(sale.tax ?? 0) > 0
          ? [{ label: "Percentage tax (3%)", amount: round2(Number(sale.tax)), taxCode: "PT3" }]
          : [
              {
                label: "Non-VAT sales",
                amount: round2(Number(sale.nonVatAmount ?? sale.total ?? 0)),
              },
            ]
      : undefined;

  return {
    receiptNo: sale.receiptNo,
    countryCode: resolvedCountryCode,
    taxStatus: resolvedTaxStatus,
    taxStatusLabel: snap?.taxStatusLabel ?? header.taxStatusLabel,
    isVatRegistered: resolvedIsVatRegistered,
    invoiceTitle: snap?.invoiceTitle,
    legalWording: snap?.legalWording,
    complianceLines:
      snap?.complianceLines && snap.complianceLines.length > 0
        ? snap.complianceLines
        : header.complianceLines,
    shopName: snap?.displayName || header.shopName,
    legalEntityName: snap?.legalEntityName || header.legalEntityName,
    shopAddress: snap?.storeAddress || header.shopAddress,
    addressLines: snap?.addressLines ?? header.addressLines,
    shopPhone: header.shopPhone,
    tin: header.tin,
    taxIdLines: snap?.taxIdLines,
    taxBreakdown: snap?.taxBreakdown ?? fallbackNonVatBreakdown,
    createdAt: sale.createdAt,
    timeLabel: sale.timeLabel,
    cashierName: sale.cashierName,
    customerName: sale.customerName || "Walk-in",
    buyerTaxId: sale.buyerTaxId || snap?.buyerTaxId,
    orderTypeLabel: sale.orderTypeLabel,
    tableLabel: sale.tableLabel,
    fulfillmentNote: sale.fulfillmentNote,
    paymentMethod: formatPaymentMethodSummaryLabel(
      sale.method,
      sale.paymentBreakdown as SalePaymentBreakdownEntry[] | undefined,
    ),
    ...(sale.paymentBreakdown && sale.paymentBreakdown.length > 0
      ? { paymentBreakdown: sale.paymentBreakdown }
      : {}),
    items: sale.items.map((item, idx) => {
      const serialNumbers =
        item.serialNumbers && item.serialNumbers.length > 0
          ? item.serialNumbers
          : snap?.itemSerialNumbers?.[idx]?.length
            ? snap.itemSerialNumbers[idx]
            : undefined;
      return {
        ...item,
        ...(serialNumbers ? { serialNumbers } : {}),
      };
    }),
    subtotal: sale.subtotal,
    discountLabel: sale.discountLabel,
    discountAmount: sale.discountAmount,
    discountIdNumber: sale.discountIdNumber || snap?.statutoryBuyerId,
    total: sale.total,
    cashGiven: sale.cashGiven,
    changeGiven: sale.changeGiven,
    gcashRef: sale.gcashRef,
    currencyCode: snap?.currencyCode || header.currencyCode || "PHP",
    showVat: resolvedShowVat,
    footer: snap?.footerMessage,
  };
}

export function buildEJournalEntries({
  sales,
  xReadings,
  zReadings,
  registerNamesById,
  header,
}: {
  sales: ReadingSaleInput[];
  xReadings: XReadingRecord[];
  zReadings: ZReadingRecord[];
  registerNamesById?: Map<string, string>;
  header: ReadingHeaderContext;
}): EJournalEntry[] {
  const entries: EJournalEntry[] = [];

  for (const s of sales) {
    const isRefund = s.status === "Refunded";
    const entryType: EJournalEntryType = isRefund ? "refund" : "sale";
    const tax = extractTaxComponentsForSale(s, Boolean(header.vatRegistered));
    const regName =
      (s.registerId ? registerNamesById?.get(s.registerId) : undefined) || "Main register";
    const payload = saleToThermalReceiptPayload(s, header);
    const grandLines =
      s.grandTotalBefore != null || s.grandTotalAfter != null
        ? `\nGrand Total Before: ${formatCurrencyExact(s.grandTotalBefore ?? 0, header.currencyCode || "PHP")}\nGrand Total After: ${formatCurrencyExact(s.grandTotalAfter ?? 0, header.currencyCode || "PHP")}`
        : "";
    const statusLine = isRefund ? "\nStatus: REFUNDED / VOIDED" : "";

    entries.push({
      id: `ej-sale-${s.id}`,
      entryType,
      timestamp: s.createdAt,
      dateStr: toBusinessDateStr(s.createdAt, header.timeZone),
      referenceNo: s.receiptNo,
      registerId: s.registerId ?? null,
      registerName: regName,
      actorName: s.cashierName || "Staff",
      customerName: s.customerName || "Walk-in",
      paymentMethod: s.method,
      grossAmount: round2(s.subtotal),
      discountAmount: round2(s.discountAmount),
      vatAmount: round2(tax.vat),
      netAmount: round2(isRefund ? -Math.abs(s.total) : s.total),
      grandTotalBefore: s.grandTotalBefore ?? undefined,
      grandTotalAfter: s.grandTotalAfter ?? undefined,
      statusLabel: s.status,
      tapeText: `${buildReceiptPlainText(payload)}${grandLines}${statusLine}`,
      sale: s,
    });
  }

  for (const x of xReadings) {
    const regName =
      x.registerName ||
      (x.registerId ? registerNamesById?.get(x.registerId) : undefined) ||
      "All registers";
    entries.push({
      id: `ej-x-${x.id}`,
      entryType: "x_reading",
      timestamp: x.createdAt || x.periodEnd,
      dateStr: x.readingDate,
      referenceNo: `X-${String(x.xNumber).padStart(4, "0")}`,
      registerId: x.registerId ?? null,
      registerName: regName,
      actorName: x.generatedByName || "Staff",
      paymentMethod: "Shift reading",
      grossAmount: round2(x.grossSales),
      discountAmount: round2(x.discounts),
      vatAmount: round2(x.vatAmount),
      netAmount: round2(x.netSales),
      grandTotalBefore: round2(x.beginningGrandTotal),
      grandTotalAfter: round2(x.endingGrandTotal),
      statusLabel: "Non-resetting",
      tapeText: formatReadingTapeLines({ kind: "x", reading: x, header }).join("\n"),
      xReading: x,
    });
  }

  for (const z of zReadings) {
    const regName =
      z.registerName ||
      (z.registerId ? registerNamesById?.get(z.registerId) : undefined) ||
      "All registers";
    entries.push({
      id: `ej-z-${z.id}`,
      entryType: "z_reading",
      timestamp: z.createdAt || `${z.readingDate}T23:59:59.000Z`,
      dateStr: z.readingDate,
      referenceNo: `Z-${String(z.zNumber).padStart(4, "0")}`,
      registerId: z.registerId ?? null,
      registerName: regName,
      actorName: z.generatedByName || "Manager",
      paymentMethod: "End-of-day lock",
      grossAmount: round2(z.grossSales),
      discountAmount: round2(z.discounts),
      vatAmount: round2(z.vatAmount),
      netAmount: round2(z.netSales),
      grandTotalBefore: round2(z.beginningGrandTotal),
      grandTotalAfter: round2(z.endingGrandTotal),
      statusLabel: `Locked · Reset ${z.resetCounter}`,
      tapeText: formatReadingTapeLines({ kind: "z", reading: z, header }).join("\n"),
      zReading: z,
    });
  }

  return entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function filterEJournalEntries(
  entries: EJournalEntry[],
  filter: EJournalFilter,
): EJournalEntry[] {
  const q = (filter.query ?? "").trim().toLowerCase();
  return entries.filter((entry) => {
    if (filter.fromDate && entry.dateStr < filter.fromDate) return false;
    if (filter.toDate && entry.dateStr > filter.toDate) return false;
    if (filter.type && filter.type !== "all" && entry.entryType !== filter.type) return false;
    if (filter.registerId && filter.registerId !== "all") {
      if (entry.registerId && entry.registerId !== filter.registerId) return false;
    }
    if (q) {
      const haystack = [
        entry.referenceNo,
        entry.actorName,
        entry.customerName ?? "",
        entry.paymentMethod ?? "",
        entry.statusLabel,
        entry.registerName,
        entry.tapeText,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function buildEJournalTxtExport(
  entries: EJournalEntry[],
  opts: {
    shopName: string;
    tin?: string;
    fromDate?: string;
    toDate?: string;
    currentGrandTotal: number;
    currencyCode?: string;
  },
): string {
  const currency = opts.currencyCode || "PHP";
  const chronological = [...entries].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const rangeLabel =
    opts.fromDate || opts.toDate
      ? `${opts.fromDate || "Start"} to ${opts.toDate || "Today"}`
      : "All recorded dates";

  const lines: string[] = [
    "================================================================",
    "ELECTRONIC JOURNAL (E-JOURNAL) AUDIT TAPE",
    `Business: ${opts.shopName || "My Shop"}`,
    ...(opts.tin?.trim() ? [`TIN: ${opts.tin.trim()}`] : []),
    `Period: ${rangeLabel}`,
    `Entries Included: ${chronological.length}`,
    `Accumulating Grand Total: ${formatCurrencyExact(opts.currentGrandTotal, currency)}`,
    `Exported At: ${new Date().toISOString()}`,
    "================================================================",
    "",
  ];

  if (chronological.length === 0) {
    lines.push("No journal entries found for the selected filter.");
  } else {
    for (const entry of chronological) {
      lines.push(
        `[${entry.timestamp}] ${entry.entryType.toUpperCase()} · ${entry.referenceNo} · ${entry.registerName}`,
      );
      lines.push(entry.tapeText);
      lines.push("----------------------------------------------------------------");
      lines.push("");
    }
  }

  return lines.join("\n");
}

export function buildEJournalCsvExport(entries: EJournalEntry[]): string {
  const header = [
    "Timestamp",
    "Date",
    "Type",
    "Reference No.",
    "Register",
    "Staff",
    "Customer",
    "Method",
    "Gross",
    "Discounts",
    "VAT",
    "Net Amount",
    "Grand Total Before",
    "Grand Total After",
    "Status",
  ].map(csvTextCell);

  const rows = [...entries]
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .map((entry) =>
      [
        entry.timestamp,
        entry.dateStr,
        entry.entryType.toUpperCase(),
        entry.referenceNo,
        entry.registerName,
        entry.actorName,
        entry.customerName ?? "",
        entry.paymentMethod ?? "",
        entry.grossAmount.toFixed(2),
        entry.discountAmount.toFixed(2),
        entry.vatAmount.toFixed(2),
        entry.netAmount.toFixed(2),
        entry.grandTotalBefore != null ? entry.grandTotalBefore.toFixed(2) : "",
        entry.grandTotalAfter != null ? entry.grandTotalAfter.toFixed(2) : "",
        entry.statusLabel,
      ]
        .map(csvTextCell)
        .join(","),
    );

  return [header.join(","), ...rows].join("\n");
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
