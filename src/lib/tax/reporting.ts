import { getCurrencySymbol } from "../locale-catalog";
import { round2 } from "./engine";
import {
  COUNTRY_PACKS,
  getCountryPack,
  getTaxIdDisplayForProfile,
  resolveCountryPackVariant,
} from "./packs";
import type {
  BusinessTaxProfile,
  CountryCode,
  DocumentTaxSnapshot,
  SettingsAuditEntry,
  TaxCategory,
  TaxPackVariantConfig,
  TaxStatus,
} from "./types";

export function formatTaxCurrency(amount: number, currencyCode = "PHP"): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const formatted = num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const code = (currencyCode || "PHP").toUpperCase();
  const sym = getCurrencySymbol(code);
  if (/^[A-Z]{2,}$/.test(sym)) return `${sym} ${formatted}`;
  return `${sym}${formatted}`;
}

export function normalizeSalesPrefix(prefix?: string | null, countryCode?: CountryCode): string {
  const fallback = countryCode === "PH" ? "SI-" : "INV-";
  const raw = (prefix ?? "").trim() || fallback;
  return /[-/]$/.test(raw) ? raw : `${raw}-`;
}

export function formatRunningInvoiceNumber(
  prefix: string | null | undefined,
  sequenceNumber: number,
  countryCode?: CountryCode,
): string {
  const cleanPrefix = normalizeSalesPrefix(prefix, countryCode);
  const seq = Math.max(1, Math.floor(Number(sequenceNumber) || 1));
  return `${cleanPrefix}${String(seq).padStart(6, "0")}`;
}

export function isInternalHashInvoiceNumber(raw?: string | null): boolean {
  const val = (raw ?? "").trim();
  if (!val) return true;
  if (val.startsWith("#")) return true;
  if (/^SALE-T[0-9a-f]{12,}/i.test(val)) return true;
  if (/^DOC-[0-9a-f]{6,}$/i.test(val)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)) return true;
  if (/^QUEUED-/i.test(val)) return true;
  if (/^[0-9a-f]{6,}$/i.test(val) && /[a-f]/i.test(val)) return true;
  return false;
}

export function parseInvoiceNumberParts(invoiceNo: string): {
  patternKey: string;
  prefix: string;
  seq: number | null;
  digitsLength: number;
} {
  const trimmed = invoiceNo.trim();
  const match = trimmed.match(/^([A-Za-z]+[0-9]*[-/]?)(?:(\d{4})[-/])?(\d+)$/);
  if (!match) {
    return { patternKey: `raw:${trimmed.slice(0, 4)}`, prefix: "", seq: null, digitsLength: 0 };
  }
  const prefix = match[1] ?? "";
  const yearSeg = match[2] ? `${match[2]}-` : "";
  const digits = match[3] ?? "";
  return {
    patternKey: `${prefix.toUpperCase()}|${yearSeg ? "Y|" : ""}${digits.length}`,
    prefix: prefix.toUpperCase(),
    seq: Number.parseInt(digits, 10),
    digitsLength: digits.length,
  };
}

/**
 * Compute the next strictly monotonic (non-resettable) sequential invoice number.
 */
export function resolveNextSequentialInvoiceNumber(input: {
  existingReceiptNos: string[];
  storedNextSequence?: number | null;
  highWaterMark?: number | null;
  prefix?: string | null;
  countryCode?: CountryCode;
}): { invoiceNo: string; seq: number; nextSequence: number } {
  const maxExistingSeq = input.existingReceiptNos.reduce((maxSeq, raw) => {
    if (!raw || isInternalHashInvoiceNumber(raw)) return maxSeq;
    const parsed = parseInvoiceNumberParts(raw);
    return parsed.seq && parsed.seq > maxSeq ? parsed.seq : maxSeq;
  }, 0);
  const stored = Math.max(1, Math.floor(Number(input.storedNextSequence) || 1));
  const highWater = Math.max(0, Math.floor(Number(input.highWaterMark) || 0));
  const seq = Math.max(stored, highWater + 1, maxExistingSeq + 1);
  return {
    invoiceNo: formatRunningInvoiceNumber(input.prefix, seq, input.countryCode),
    seq,
    nextSequence: seq + 1,
  };
}

/**
 * Ensure every loaded sale has a unique, short sequential invoice number (e.g. SI-000001)
 * while preserving valid unique short sequential numbers already assigned.
 */
export function ensureUniqueSequentialSalesNumbers<
  T extends { id: string; receiptNo: string; createdAt: string; queuedOffline?: boolean },
>(
  sales: T[],
  options?: {
    prefix?: string | null;
    countryCode?: CountryCode;
  },
): { sales: T[]; highestSeq: number } {
  if (sales.length === 0) return { sales, highestSeq: 0 };

  const prefix = options?.prefix;
  const countryCode = options?.countryCode ?? "PH";

  // Sort oldest-first so sequential assignment follows chronological order.
  const chronological = [...sales].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const usedDisplayNos = new Set<string>();
  const resolvedById = new Map<string, string>();
  let highestSeq = 0;

  // First pass: claim valid, short, unique sequential invoice numbers already on sales.
  for (const sale of chronological) {
    if (sale.queuedOffline) continue;
    const raw = sale.receiptNo.trim();
    if (!raw || isInternalHashInvoiceNumber(raw) || raw.length > 16) continue;
    const parsed = parseInvoiceNumberParts(raw);
    if (!parsed.seq || parsed.seq <= 0) continue;
    const normalized = formatRunningInvoiceNumber(parsed.prefix || prefix, parsed.seq, countryCode);
    if (usedDisplayNos.has(normalized.toUpperCase())) continue;
    usedDisplayNos.add(normalized.toUpperCase());
    resolvedById.set(sale.id, normalized);
    if (parsed.seq > highestSeq) highestSeq = parsed.seq;
  }

  // Second pass: assign fresh unique sequential numbers to any remaining collisions or long/hash IDs.
  let nextSeq = highestSeq + 1;
  for (const sale of chronological) {
    if (sale.queuedOffline || resolvedById.has(sale.id)) continue;
    let candidate = formatRunningInvoiceNumber(prefix, nextSeq, countryCode);
    while (usedDisplayNos.has(candidate.toUpperCase())) {
      nextSeq += 1;
      candidate = formatRunningInvoiceNumber(prefix, nextSeq, countryCode);
    }
    usedDisplayNos.add(candidate.toUpperCase());
    resolvedById.set(sale.id, candidate);
    if (nextSeq > highestSeq) highestSeq = nextSeq;
    nextSeq += 1;
  }

  return {
    sales: sales.map((s) =>
      s.queuedOffline ? s : { ...s, receiptNo: resolvedById.get(s.id) ?? s.receiptNo },
    ),
    highestSeq,
  };
}

export function normalizeSalesInvoiceNumber(
  raw: string | null | undefined,
  prefix: string | null | undefined,
  fallbackSeq: number,
  countryCode?: CountryCode,
): {
  displayNo: string;
  internalId: string;
  wasHashNormalized: boolean;
} {
  const trimmed = (raw ?? "").trim();
  // Handle DB-generated SALE-T<32-hex-terminal>-2026-000001 cleanly
  const terminalMatch = trimmed.match(/^SALE-T[0-9a-f]{12,}-(?:\d{4}-)?(\d+)$/i);
  if (terminalMatch) {
    const seq = Number.parseInt(terminalMatch[1], 10) || fallbackSeq;
    return {
      displayNo: formatRunningInvoiceNumber(prefix, seq, countryCode),
      internalId: trimmed,
      wasHashNormalized: true,
    };
  }
  if (!trimmed || isInternalHashInvoiceNumber(trimmed)) {
    return {
      displayNo: formatRunningInvoiceNumber(prefix, fallbackSeq, countryCode),
      internalId: trimmed || `seq-${fallbackSeq}`,
      wasHashNormalized: true,
    };
  }
  return {
    displayNo: trimmed,
    internalId: trimmed,
    wasHashNormalized: false,
  };
}

export type FrozenInvoiceLineDetail = {
  lineId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxCode: string;
  taxCategory: TaxCategory;
  rate: number;
  taxableBase: number;
  exemptAmount: number;
  zeroRatedAmount: number;
  taxAmount: number;
  stateTaxAmount: number;
  localTaxAmount: number;
  statutoryDiscountAmount: number;
  lineTotal: number;
  resolutionLayer: string;
  resolutionReason: string;
};

export type FrozenSalesInvoice = {
  id: string;
  internalId: string;
  rawDocumentNumber: string;
  wasHashNormalized: boolean;
  invoiceNo: string;
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  customerId: string | null;
  customerName: string;
  customerTaxId: string | null;
  shipToState: string | null;
  method: string;
  status: string;
  isVoided: boolean;
  fromSnapshot: boolean;
  countryCode: CountryCode;
  taxStatus: TaxStatus;
  eightPercentIncomeTaxOption: boolean;
  currencyCode: string;
  invoiceTitle: string;
  vatableSales: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  outputVat: number;
  grossSales: number;
  seniorPwdDiscount: number;
  seniorPwdSales: number;
  percentageTax3: number;
  stateTax: number;
  localTax: number;
  total: number;
  netSales: number;
  primaryRateLabel: string;
  reducedAndZeroRatedSales: number;
  ratesUsed: Array<{
    taxCode: string;
    rate: number;
    taxCategory: TaxCategory;
    netAmount: number;
    taxAmount: number;
  }>;
  lines: FrozenInvoiceLineDetail[];
  computedAt: string;
  receiptPresentation?: Record<string, unknown> | null;
  channel?: "POS" | "Invoice";
  paidAmount?: number;
};

export type FallbackBillingInvoiceInput = {
  id: string;
  invoiceNumber: string;
  customerId?: string | null;
  customerName: string;
  customerTin?: string | null;
  issuedDate?: string | null;
  rawIssuedDate?: string | null;
  amount: number;
  paid?: number;
  status: string;
  paymentMethod?: string | null;
  sourceQuotationNumber?: string | null;
  vatRegisteredSnapshot?: boolean;
  items: Array<{ name: string; qty: number; price: number; lineTotal?: number }>;
};

export type FallbackSaleInput = {
  id: string;
  receiptNo: string;
  createdAt: string;
  customerId?: string;
  customerName: string;
  method: string;
  items: Array<{ itemId: string; name: string; qty: number; price: number; note?: string }>;
  subtotal: number;
  discountLabel?: string;
  discountAmount: number;
  discountIdNumber?: string;
  total: number;
  status: string;
};

export type FallbackCustomerInput = {
  id: string;
  name: string;
  notes?: string;
};

function inferCategoryFromSnapshot(snap: DocumentTaxSnapshot): TaxCategory {
  const fromJson = snap.inputsJson?.taxCategory;
  if (
    fromJson === "output_tax" ||
    fromJson === "input_tax" ||
    fromJson === "exempt" ||
    fromJson === "zero_rated" ||
    fromJson === "statutory_discount" ||
    fromJson === "withholding"
  ) {
    return fromJson;
  }
  const code = (snap.taxCode || "").toUpperCase();
  if (["VAT0", "ZR", "US_NO_TAX", "ZERO"].includes(code)) return "zero_rated";
  if (
    ["VATEX", "SCPWD_EX", "NVEX", "ES", "OS", "US_EXEMPT", "US_RESALE", "EXEMPT"].includes(code) ||
    Number(snap.rate) === 0
  ) {
    return "exempt";
  }
  return "output_tax";
}

function extractTaxIdFromNotes(notes?: string | null): string | null {
  if (!notes) return null;
  const match = notes.match(/(?:TIN|UEN|EIN|VAT|GST|TAX ID)[:\s#]*([A-Z0-9-]{4,})/i);
  return match?.[1]?.trim() ?? null;
}

function extractShipToStateFromNotes(notes?: string | null): string | null {
  if (!notes) return null;
  const match = notes.match(/(?:State|Ship-to|Ship to)[:\s]*([A-Z]{2})\b/i);
  return match?.[1]?.toUpperCase() ?? null;
}

export function aggregateSnapshotsToInvoices(input: {
  snapshots: DocumentTaxSnapshot[];
  sales?: FallbackSaleInput[];
  billingInvoices?: FallbackBillingInvoiceInput[];
  customers?: FallbackCustomerInput[];
  activeProfile: BusinessTaxProfile;
  currencyCodeOverride?: string;
}): FrozenSalesInvoice[] {
  const {
    snapshots,
    sales = [],
    billingInvoices = [],
    customers = [],
    activeProfile,
    currencyCodeOverride,
  } = input;
  const custById = new Map(customers.map((c) => [c.id, c]));
  const saleById = new Map(sales.map((s) => [s.id, s]));

  // Group sales snapshots by documentId
  const snapshotGroups = new Map<string, DocumentTaxSnapshot[]>();
  for (const s of snapshots) {
    if (s.documentType !== "sale" && s.documentType !== "pos_sale") continue;
    const arr = snapshotGroups.get(s.documentId) ?? [];
    arr.push(s);
    snapshotGroups.set(s.documentId, arr);
  }

  type RawPreInvoice = Omit<FrozenSalesInvoice, "invoiceNo" | "wasHashNormalized"> & {
    sortKey: string;
  };

  const preList: RawPreInvoice[] = [];
  const coveredDocIds = new Set<string>();

  for (const [docId, lines] of snapshotGroups.entries()) {
    coveredDocIds.add(docId);
    const first = lines[0];
    const sale = saleById.get(docId);
    const json0 = (first.inputsJson ?? {}) as Record<string, unknown>;

    const countryCode = ((json0.countryCode as string) || activeProfile.countryCode) as CountryCode;
    const pack = getCountryPack(countryCode);
    const taxStatus = ((json0.taxStatus as string) || activeProfile.taxStatus) as TaxStatus;
    const eightPct = Boolean(json0.eightPercentIncomeTaxOption);
    const currencyCode =
      (json0.currencyCode as string) || currencyCodeOverride || pack.currencyCode;
    const invoiceTitle =
      (json0.invoiceTitle as string) ||
      resolveCountryPackVariant(countryCode, taxStatus, activeProfile).statusLabel;

    const customerId = (json0.customerId as string | null) ?? sale?.customerId ?? null;
    const linkedCust = customerId ? custById.get(customerId) : undefined;
    const customerName =
      (json0.customerName as string | null) || sale?.customerName || linkedCust?.name || "Walk-in";
    const customerTaxId =
      (json0.customerTaxId as string | null) || extractTaxIdFromNotes(linkedCust?.notes) || null;
    const shipToState =
      (json0.shipToState as string | null) ||
      extractShipToStateFromNotes(linkedCust?.notes) ||
      (countryCode === "US" ? activeProfile.us?.homeState || null : null);

    const isVoided =
      lines.every((l) => l.isVoided) || sale?.status === "Refunded" || sale?.status === "Voided";
    const status = isVoided ? sale?.status || "Voided" : sale?.status || "Paid";

    let vatableSales = 0;
    let vatExemptSales = 0;
    let zeroRatedSales = 0;
    let outputVat = 0;
    let seniorPwdDiscount = 0;
    let seniorPwdSales = 0;
    let percentageTax3 = 0;
    let stateTax = 0;
    let localTax = 0;
    let total = 0;
    let reducedTaxableNet = 0;

    const rateBuckets = new Map<
      string,
      {
        taxCode: string;
        rate: number;
        taxCategory: TaxCategory;
        netAmount: number;
        taxAmount: number;
      }
    >();

    const lineDetails: FrozenInvoiceLineDetail[] = lines.map((snap, idx) => {
      const ij = (snap.inputsJson ?? {}) as Record<string, unknown>;
      const cat = inferCategoryFromSnapshot(snap);
      const rate = Number(snap.rate ?? 0);
      const baseAmount = Number(snap.baseAmount ?? 0);
      const taxAmount = Number(snap.taxAmount ?? 0);
      const statDisc = Number(snap.statutoryDiscountAmount ?? 0);

      let lineTaxableBase =
        ij.taxableBase !== undefined
          ? Number(ij.taxableBase)
          : cat === "output_tax"
            ? baseAmount
            : 0;
      const lineExempt =
        ij.exemptAmount !== undefined ? Number(ij.exemptAmount) : cat === "exempt" ? baseAmount : 0;
      const lineZero =
        ij.zeroRatedAmount !== undefined
          ? Number(ij.zeroRatedAmount)
          : cat === "zero_rated"
            ? baseAmount
            : 0;

      // For PH non_vat PT3 snapshots, taxableBase tracks the gross receipts subject to PT
      if (
        countryCode === "PH" &&
        taxStatus === "non_vat" &&
        snap.taxCode === "PT3" &&
        lineTaxableBase === 0 &&
        baseAmount > 0
      ) {
        lineTaxableBase = baseAmount;
      }

      const lineTotal =
        ij.lineTotal !== undefined
          ? Number(ij.lineTotal)
          : round2(lineTaxableBase + lineExempt + lineZero + taxAmount);

      let lineStateTax = ij.stateTaxAmount !== undefined ? Number(ij.stateTaxAmount) : 0;
      let lineLocalTax = ij.localTaxAmount !== undefined ? Number(ij.localTaxAmount) : 0;
      if (countryCode === "US" && taxAmount > 0 && lineStateTax === 0 && lineLocalTax === 0) {
        const sRate = pack.statutoryConfig.stateRate ?? 6.25;
        const lRate = pack.statutoryConfig.localRate ?? 2.0;
        const sumRate = sRate + lRate;
        lineStateTax = sumRate > 0 ? round2((taxAmount * sRate) / sumRate) : taxAmount;
        lineLocalTax = round2(Math.max(0, taxAmount - lineStateTax));
      }

      vatableSales = round2(vatableSales + lineTaxableBase);
      vatExemptSales = round2(vatExemptSales + lineExempt);
      zeroRatedSales = round2(zeroRatedSales + lineZero);
      seniorPwdDiscount = round2(seniorPwdDiscount + statDisc);

      if (
        statDisc > 0 ||
        snap.taxCode === "SCPWD_EX" ||
        sale?.discountLabel?.toLowerCase().includes("senior") ||
        sale?.discountLabel?.toLowerCase().includes("pwd")
      ) {
        seniorPwdSales = round2(seniorPwdSales + lineExempt + lineTaxableBase + lineZero);
      }

      if (countryCode === "PH" && taxStatus === "non_vat") {
        if (snap.taxCode === "PT3" || (!eightPct && rate > 0)) {
          percentageTax3 = round2(percentageTax3 + taxAmount);
        }
      } else {
        outputVat = round2(outputVat + taxAmount);
      }

      if (countryCode === "XX" && snap.taxCode === "RED") {
        reducedTaxableNet = round2(reducedTaxableNet + lineTaxableBase);
      }

      stateTax = round2(stateTax + lineStateTax);
      localTax = round2(localTax + lineLocalTax);
      total = round2(total + lineTotal);

      const lineNet = round2(lineTaxableBase + lineExempt + lineZero);
      const bKey = `${snap.taxCode}::${rate}::${cat}`;
      const existingBucket = rateBuckets.get(bKey) ?? {
        taxCode: snap.taxCode,
        rate,
        taxCategory: cat,
        netAmount: 0,
        taxAmount: 0,
      };
      existingBucket.netAmount = round2(existingBucket.netAmount + lineNet);
      existingBucket.taxAmount = round2(existingBucket.taxAmount + taxAmount);
      rateBuckets.set(bKey, existingBucket);

      return {
        lineId: snap.lineId ?? `${docId}-${idx}`,
        description: (ij.description as string) || sale?.items[idx]?.name || `Line ${idx + 1}`,
        quantity: Number(ij.quantity ?? sale?.items[idx]?.qty ?? 1),
        unitPrice: Number(ij.unitPrice ?? sale?.items[idx]?.price ?? lineTotal),
        taxCode: snap.taxCode,
        taxCategory: cat,
        rate,
        taxableBase: lineTaxableBase,
        exemptAmount: lineExempt,
        zeroRatedAmount: lineZero,
        taxAmount,
        stateTaxAmount: lineStateTax,
        localTaxAmount: lineLocalTax,
        statutoryDiscountAmount: statDisc,
        lineTotal,
        resolutionLayer: snap.resolutionLayer,
        resolutionReason: (ij.resolutionReason as string) || "",
      };
    });

    const netSales = round2(vatableSales + vatExemptSales + zeroRatedSales);
    const grossSales =
      countryCode === "PH" && taxStatus === "non_vat"
        ? netSales
        : round2(vatableSales + vatExemptSales + zeroRatedSales);

    const ratesArr = [...rateBuckets.values()];
    const distinctRates = Array.from(new Set(ratesArr.map((r) => `${r.rate}%`)));
    const rawDocNo = (json0.invoiceNumber as string) || first.documentNumber || docId;
    const date = String(first.documentDate || first.computedAt || "").slice(0, 10);

    preList.push({
      id: docId,
      internalId: (json0.internalDocumentId as string) || docId,
      rawDocumentNumber: rawDocNo,
      date,
      month: date.slice(0, 7),
      customerId,
      customerName,
      customerTaxId,
      shipToState,
      method: sale?.method ?? "POS",
      status,
      isVoided,
      fromSnapshot: true,
      countryCode,
      taxStatus,
      eightPercentIncomeTaxOption: eightPct,
      currencyCode,
      invoiceTitle,
      vatableSales,
      vatExemptSales,
      zeroRatedSales,
      outputVat,
      grossSales,
      seniorPwdDiscount,
      seniorPwdSales,
      percentageTax3,
      stateTax,
      localTax,
      total,
      netSales,
      primaryRateLabel: distinctRates.join(" / ") || "0%",
      reducedAndZeroRatedSales: round2(reducedTaxableNet + zeroRatedSales),
      ratesUsed: ratesArr,
      lines: lineDetails,
      computedAt: first.computedAt,
      channel: "POS",
      paidAmount: sale?.status === "Pay later" || isVoided ? 0 : total,
      receiptPresentation:
        json0.receiptPresentation && typeof json0.receiptPresentation === "object"
          ? (json0.receiptPresentation as Record<string, unknown>)
          : null,
      sortKey: `${date}T${first.computedAt || ""}`,
    });
  }

  // Fallback for any sales without snapshot rows (uses active profile rate, never hardcoded 1.12)
  const activePack = getCountryPack(activeProfile.countryCode);
  const stdRate =
    activeProfile.countryCode === "PH"
      ? activeProfile.taxStatus === "vat_registered"
        ? 12
        : 0
      : activeProfile.countryCode === "SG"
        ? activeProfile.taxStatus === "gst_registered"
          ? 9
          : 0
        : activeProfile.countryCode === "US"
          ? activeProfile.taxStatus === "sales_tax_registered"
            ? Number(
                activeProfile.us?.usTaxConfig?.activeGroup?.combinedRate ??
                  activePack.statutoryConfig.standardRate ??
                  0,
              )
            : 0
          : activeProfile.taxStatus === "vat_registered"
            ? Number(activeProfile.other?.rateTable?.standard ?? 10)
            : 0;

  for (const sale of sales) {
    if (coveredDocIds.has(sale.id)) continue;
    const linkedCust = sale.customerId ? custById.get(sale.customerId) : undefined;
    const isVoided = sale.status === "Refunded" || sale.status === "Voided";
    const isScPwd =
      Boolean(sale.discountLabel?.toLowerCase().includes("senior")) ||
      Boolean(sale.discountLabel?.toLowerCase().includes("pwd"));
    const date = (sale.createdAt || new Date().toISOString()).slice(0, 10);

    let vatableSales = 0;
    let vatExemptSales = 0;
    let outputVat = 0;
    let percentageTax3 = 0;
    let stateTax = 0;
    let localTax = 0;
    let total = round2(sale.total);
    const eightPct =
      activeProfile.countryCode === "PH" &&
      activeProfile.taxStatus === "non_vat" &&
      !!activeProfile.eightPercentIncomeTaxOption;

    if (activeProfile.countryCode === "PH" && activeProfile.taxStatus !== "vat_registered") {
      vatableSales = isScPwd ? 0 : total;
      vatExemptSales = isScPwd ? total : 0;
      if (activeProfile.taxStatus === "non_vat" && !eightPct) {
        percentageTax3 = round2(total * 0.03);
      }
    } else if (isScPwd) {
      vatExemptSales = total;
    } else if (stdRate > 0) {
      if (activeProfile.priceIncludesTax) {
        vatableSales = round2(total / (1 + stdRate / 100));
        outputVat = round2(total - vatableSales);
      } else {
        vatableSales = total;
        outputVat = round2(total * (stdRate / 100));
        total = round2(vatableSales + outputVat);
      }
      if (activeProfile.countryCode === "US" && outputVat > 0) {
        const sRate = activePack.statutoryConfig.stateRate ?? 6.25;
        const lRate = activePack.statutoryConfig.localRate ?? 2.0;
        const sumR = sRate + lRate;
        stateTax = sumR > 0 ? round2((outputVat * sRate) / sumR) : outputVat;
        localTax = round2(Math.max(0, outputVat - stateTax));
      }
    } else {
      vatExemptSales = total;
    }

    const netSales = round2(vatableSales + vatExemptSales);
    const shipToState =
      extractShipToStateFromNotes(linkedCust?.notes) ||
      (activeProfile.countryCode === "US" ? activeProfile.us?.homeState || null : null);
    const customerTaxId = extractTaxIdFromNotes(linkedCust?.notes);

    preList.push({
      id: sale.id,
      internalId: sale.id,
      rawDocumentNumber: sale.receiptNo,
      date,
      month: date.slice(0, 7),
      customerId: sale.customerId ?? null,
      customerName: sale.customerName || "Walk-in",
      customerTaxId,
      shipToState,
      method: sale.method,
      status: sale.status,
      isVoided,
      fromSnapshot: false,
      countryCode: activeProfile.countryCode,
      taxStatus: activeProfile.taxStatus,
      eightPercentIncomeTaxOption: eightPct,
      currencyCode: currencyCodeOverride || activePack.currencyCode,
      invoiceTitle: resolveCountryPackVariant(
        activeProfile.countryCode,
        activeProfile.taxStatus,
        activeProfile,
      ).statusLabel,
      vatableSales,
      vatExemptSales,
      zeroRatedSales: 0,
      outputVat,
      grossSales: netSales,
      seniorPwdDiscount: isScPwd ? round2(sale.discountAmount) : 0,
      seniorPwdSales: isScPwd ? total : 0,
      percentageTax3,
      stateTax,
      localTax,
      total,
      netSales,
      primaryRateLabel: `${isScPwd ? 0 : stdRate}%`,
      reducedAndZeroRatedSales: 0,
      ratesUsed: [
        {
          taxCode: isScPwd ? "VATEX" : activePack.preloadedTaxCodes[0]?.code || "STD",
          rate: isScPwd ? 0 : stdRate,
          taxCategory: isScPwd || stdRate === 0 ? "exempt" : "output_tax",
          netAmount: netSales,
          taxAmount: activeProfile.taxStatus === "non_vat" ? percentageTax3 : outputVat,
        },
      ],
      lines: sale.items.map((it, idx) => ({
        lineId: `${sale.id}-${idx}`,
        description: it.name,
        quantity: it.qty,
        unitPrice: it.price,
        taxCode: isScPwd ? "VATEX" : activePack.preloadedTaxCodes[0]?.code || "STD",
        taxCategory: isScPwd || stdRate === 0 ? "exempt" : "output_tax",
        rate: isScPwd ? 0 : stdRate,
        taxableBase: isScPwd
          ? 0
          : round2((it.qty * it.price) / (activeProfile.priceIncludesTax ? 1 + stdRate / 100 : 1)),
        exemptAmount: isScPwd ? round2(it.qty * it.price) : 0,
        zeroRatedAmount: 0,
        taxAmount: isScPwd ? 0 : round2(outputVat / Math.max(1, sale.items.length)),
        stateTaxAmount: 0,
        localTaxAmount: 0,
        statutoryDiscountAmount: 0,
        lineTotal: round2(it.qty * it.price),
        resolutionLayer: "business_default",
        resolutionReason: "Derived from posted sale",
      })),
      computedAt: sale.createdAt,
      channel: "POS",
      paidAmount: sale.status === "Pay later" || isVoided ? 0 : total,
      sortKey: `${date}T${sale.createdAt}`,
    });
  }

  // Track already-covered document numbers so billing invoices never duplicate a snapshot or sale row.
  const coveredDocNos = new Set(
    preList
      .map((p) =>
        String(p.rawDocumentNumber ?? "")
          .trim()
          .toUpperCase(),
      )
      .filter(Boolean),
  );

  // Merge finalized back-office INV- sales invoices (strictly excluding QT-/QUO- quotations).
  for (const inv of billingInvoices) {
    const rawNo = String(inv.invoiceNumber ?? "").trim();
    if (!rawNo) continue;
    if (inv.status === "Quotation" || /^(QT|QUO)-/i.test(rawNo)) continue;
    if (coveredDocIds.has(inv.id) || coveredDocNos.has(rawNo.toUpperCase())) continue;

    coveredDocIds.add(inv.id);
    coveredDocNos.add(rawNo.toUpperCase());

    const linkedCust = inv.customerId ? custById.get(inv.customerId) : undefined;
    const isVoided = inv.status === "Void" || inv.status === "Voided" || inv.status === "Refunded";
    const dateRaw = String(inv.rawIssuedDate || inv.issuedDate || new Date().toISOString());
    const date = /^\d{4}-\d{2}-\d{2}/.test(dateRaw)
      ? dateRaw.slice(0, 10)
      : (() => {
          const parsed = new Date(dateRaw);
          return Number.isNaN(parsed.getTime())
            ? new Date().toISOString().slice(0, 10)
            : parsed.toISOString().slice(0, 10);
        })();
    const total = round2(Math.max(0, Number(inv.amount ?? 0)));
    const paidAmount = isVoided
      ? 0
      : round2(inv.status === "Paid" ? total : Math.min(total, Math.max(0, Number(inv.paid ?? 0))));

    const eightPct =
      activeProfile.countryCode === "PH" &&
      activeProfile.taxStatus === "non_vat" &&
      !!activeProfile.eightPercentIncomeTaxOption;
    const useVat =
      activeProfile.countryCode === "PH"
        ? (inv.vatRegisteredSnapshot ?? activeProfile.taxStatus === "vat_registered")
        : stdRate > 0;
    const effectiveRate = activeProfile.countryCode === "PH" ? (useVat ? 12 : 0) : stdRate;

    let vatableSales = 0;
    let vatExemptSales = 0;
    let outputVat = 0;
    let percentageTax3 = 0;
    let stateTax = 0;
    let localTax = 0;

    if (activeProfile.countryCode === "PH" && !useVat) {
      vatableSales = total;
      if (activeProfile.taxStatus === "non_vat" && !eightPct) {
        percentageTax3 = round2(total * 0.03);
      }
    } else if (effectiveRate > 0 && total > 0) {
      vatableSales = round2(total / (1 + effectiveRate / 100));
      outputVat = round2(total - vatableSales);
      if (activeProfile.countryCode === "US" && outputVat > 0) {
        const sRate = activePack.statutoryConfig.stateRate ?? 6.25;
        const lRate = activePack.statutoryConfig.localRate ?? 2.0;
        const sumR = sRate + lRate;
        stateTax = sumR > 0 ? round2((outputVat * sRate) / sumR) : outputVat;
        localTax = round2(Math.max(0, outputVat - stateTax));
      }
    } else {
      vatExemptSales = total;
    }

    const netSales = round2(vatableSales + vatExemptSales);
    const shipToState =
      extractShipToStateFromNotes(linkedCust?.notes) ||
      (activeProfile.countryCode === "US" ? activeProfile.us?.homeState || null : null);
    const customerTaxId =
      inv.customerTin?.trim() || extractTaxIdFromNotes(linkedCust?.notes) || null;
    const invTaxStatus: TaxStatus =
      activeProfile.countryCode === "PH"
        ? useVat
          ? "vat_registered"
          : "non_vat"
        : activeProfile.taxStatus;
    const method = inv.paymentMethod?.trim() || (paidAmount > 0 ? "Cash" : "Pay later");
    const lineCount = Math.max(1, inv.items.length);

    preList.push({
      id: inv.id,
      internalId: inv.id,
      rawDocumentNumber: rawNo,
      date,
      month: date.slice(0, 7),
      customerId: inv.customerId ?? null,
      customerName: inv.customerName || linkedCust?.name || "Customer",
      customerTaxId,
      shipToState,
      method,
      status: inv.status,
      isVoided,
      fromSnapshot: false,
      countryCode: activeProfile.countryCode,
      taxStatus: invTaxStatus,
      eightPercentIncomeTaxOption: eightPct,
      currencyCode: currencyCodeOverride || activePack.currencyCode,
      invoiceTitle: resolveCountryPackVariant(
        activeProfile.countryCode,
        invTaxStatus,
        activeProfile,
      ).statusLabel,
      vatableSales: isVoided ? 0 : vatableSales,
      vatExemptSales: isVoided ? 0 : vatExemptSales,
      zeroRatedSales: 0,
      outputVat: isVoided ? 0 : outputVat,
      grossSales: isVoided ? 0 : netSales,
      seniorPwdDiscount: 0,
      seniorPwdSales: 0,
      percentageTax3: isVoided ? 0 : percentageTax3,
      stateTax: isVoided ? 0 : stateTax,
      localTax: isVoided ? 0 : localTax,
      total,
      netSales: isVoided ? 0 : netSales,
      primaryRateLabel: `${effectiveRate}%`,
      reducedAndZeroRatedSales: 0,
      ratesUsed: [
        {
          taxCode: effectiveRate === 0 ? "VATEX" : activePack.preloadedTaxCodes[0]?.code || "STD",
          rate: effectiveRate,
          taxCategory: effectiveRate === 0 ? "exempt" : "output_tax",
          netAmount: isVoided ? 0 : netSales,
          taxAmount: isVoided ? 0 : invTaxStatus === "non_vat" ? percentageTax3 : outputVat,
        },
      ],
      lines: inv.items.map((it, idx) => {
        const lineTotal = round2(it.lineTotal ?? it.qty * it.price);
        return {
          lineId: `${inv.id}-${idx}`,
          description: it.name,
          quantity: it.qty,
          unitPrice: it.price,
          taxCode: effectiveRate === 0 ? "VATEX" : activePack.preloadedTaxCodes[0]?.code || "STD",
          taxCategory: effectiveRate === 0 ? "exempt" : "output_tax",
          rate: effectiveRate,
          taxableBase:
            isVoided || effectiveRate === 0 ? 0 : round2(lineTotal / (1 + effectiveRate / 100)),
          exemptAmount: isVoided || effectiveRate > 0 ? 0 : lineTotal,
          zeroRatedAmount: 0,
          taxAmount: isVoided ? 0 : round2(outputVat / lineCount),
          stateTaxAmount: isVoided ? 0 : round2(stateTax / lineCount),
          localTaxAmount: isVoided ? 0 : round2(localTax / lineCount),
          statutoryDiscountAmount: 0,
          lineTotal,
          resolutionLayer: "business_default",
          resolutionReason: inv.sourceQuotationNumber
            ? `Back-office invoice converted from ${inv.sourceQuotationNumber}`
            : "Back-office sales invoice",
        };
      }),
      computedAt: `${date}T00:00:00.000Z`,
      channel: "Invoice",
      paidAmount,
      sortKey: `${date}T00:00:00.000Z`,
    });
  }

  // Sort oldest-first briefly to assign stable sequential fallback numbers when normalizing hashes
  const ascending = [...preList].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  const prefix = activeProfile.numberSeriesConfig?.salesInvoicePrefix;
  let seqCursor = 1;
  const normalizedMap = new Map<
    string,
    { displayNo: string; internalId: string; wasHashNormalized: boolean }
  >();

  for (const inv of ascending) {
    const res = normalizeSalesInvoiceNumber(
      inv.rawDocumentNumber,
      prefix,
      seqCursor,
      inv.countryCode,
    );
    const parsed = parseInvoiceNumberParts(res.displayNo);
    if (parsed.seq && parsed.seq >= seqCursor) {
      seqCursor = parsed.seq + 1;
    } else {
      seqCursor += 1;
    }
    normalizedMap.set(inv.id, res);
  }

  return ascending.reverse().map(({ sortKey: _s, ...inv }) => {
    const norm = normalizedMap.get(inv.id)!;
    return {
      ...inv,
      invoiceNo: norm.displayNo,
      internalId: norm.internalId,
      wasHashNormalized: norm.wasHashNormalized,
    };
  });
}

export type StatusChangeBanner = {
  effectiveDate: string;
  oldStatusValue: string;
  oldStatusLabel: string;
  message: string;
};

export function findStatusLabelAcrossPacks(statusValue: string, countryCode?: CountryCode): string {
  if (countryCode && COUNTRY_PACKS[countryCode]) {
    const hit = COUNTRY_PACKS[countryCode].statuses.find((s) => s.value === statusValue);
    if (hit) return hit.label;
  }
  for (const pack of Object.values(COUNTRY_PACKS)) {
    const hit = pack.statuses.find((s) => s.value === statusValue);
    if (hit) return hit.label;
  }
  return statusValue.replace(/_/g, " ");
}

export function resolveStatusChangeBanner(input: {
  profile: BusinessTaxProfile;
  auditLogs?: SettingsAuditEntry[];
  snapshots?: DocumentTaxSnapshot[];
}): StatusChangeBanner | null {
  const { profile, auditLogs = [], snapshots = [] } = input;
  const sortedLogs = [...auditLogs].sort((a, b) =>
    (b.createdAt || "").localeCompare(a.createdAt || ""),
  );

  const statusEntry = sortedLogs.find(
    (a) =>
      a.fieldName === "taxStatus" &&
      typeof a.oldValue === "string" &&
      a.oldValue.length > 0 &&
      a.oldValue !== profile.taxStatus,
  );

  if (statusEntry) {
    const oldVal = String(statusEntry.oldValue);
    const effDate = statusEntry.effectiveDate || profile.statusEffectiveFrom;
    const oldLabel = findStatusLabelAcrossPacks(oldVal, profile.countryCode);
    return {
      effectiveDate: effDate,
      oldStatusValue: oldVal,
      oldStatusLabel: oldLabel,
      message: `Before ${effDate} these figures use ${oldLabel}.`,
    };
  }

  // Also check snapshots created under an earlier tax status or before statusEffectiveFrom
  const priorSnap = snapshots.find((s) => {
    const snapStatus = s.inputsJson?.taxStatus;
    return (
      typeof snapStatus === "string" && snapStatus.length > 0 && snapStatus !== profile.taxStatus
    );
  });

  if (priorSnap) {
    const oldVal = String(priorSnap.inputsJson.taxStatus);
    const snapCountry = (priorSnap.inputsJson.countryCode as CountryCode) || profile.countryCode;
    const oldLabel = findStatusLabelAcrossPacks(oldVal, snapCountry);
    const effDate = profile.statusEffectiveFrom;
    return {
      effectiveDate: effDate,
      oldStatusValue: oldVal,
      oldStatusLabel: oldLabel,
      message: `Before ${effDate} these figures use ${oldLabel}.`,
    };
  }

  return null;
}

export type MonthlyTaxSummaryRow = {
  key: string;
  label: string;
  amount: number;
  emphasis?: boolean;
};

export type MonthlyTaxSummary = {
  month: string;
  countryCode: CountryCode;
  taxStatus: TaxStatus;
  eightPercentIncomeTaxOption: boolean;
  currencyCode: string;
  subtitle: string;
  statusLabel: string;
  taxIdLabel: string;
  taxIdValue: string;
  totalSales: number;
  invoiceCount: number;
  rows: MonthlyTaxSummaryRow[];
};

export function computeMonthlyTaxSummary(input: {
  invoices: FrozenSalesInvoice[];
  month: string; // YYYY-MM
  activeProfile: BusinessTaxProfile;
  statusChangeBanner?: StatusChangeBanner | null;
  currencyCodeOverride?: string;
}): MonthlyTaxSummary {
  const { invoices, month, activeProfile, statusChangeBanner, currencyCodeOverride } = input;
  const activeInMonth = invoices.filter((inv) => inv.month === month && !inv.isVoided);

  // Use frozen pack/status if this historical month has frozen snapshots from a prior regime,
  // or if month strictly precedes a recorded effective-date status switch.
  const firstFrozen = activeInMonth.find((i) => i.fromSnapshot) ?? activeInMonth[0];
  let effectiveCountry = activeProfile.countryCode;
  let effectiveStatus = activeProfile.taxStatus;
  let effectiveEightPct =
    activeProfile.countryCode === "PH" &&
    activeProfile.taxStatus === "non_vat" &&
    !!activeProfile.eightPercentIncomeTaxOption;

  if (firstFrozen) {
    effectiveCountry = firstFrozen.countryCode;
    effectiveStatus = firstFrozen.taxStatus;
    effectiveEightPct =
      effectiveCountry === "PH" && effectiveStatus === "non_vat"
        ? firstFrozen.eightPercentIncomeTaxOption
        : false;
  } else if (statusChangeBanner && `${month}-31` < statusChangeBanner.effectiveDate) {
    effectiveStatus = statusChangeBanner.oldStatusValue as TaxStatus;
    effectiveEightPct = false;
  }

  const evalProfile: BusinessTaxProfile = {
    ...activeProfile,
    countryCode: effectiveCountry,
    taxStatus: effectiveStatus,
    eightPercentIncomeTaxOption: effectiveEightPct,
  };
  const variant = resolveCountryPackVariant(effectiveCountry, effectiveStatus, evalProfile);
  const taxId = getTaxIdDisplayForProfile(evalProfile);
  const currencyCode =
    firstFrozen?.currencyCode ??
    currencyCodeOverride ??
    getCountryPack(effectiveCountry).currencyCode;

  const totalSales = round2(activeInMonth.reduce((s, i) => s + i.total, 0));
  const vatableSales = round2(activeInMonth.reduce((s, i) => s + i.vatableSales, 0));
  const outputVat = round2(activeInMonth.reduce((s, i) => s + i.outputVat, 0));
  const zeroRatedSales = round2(activeInMonth.reduce((s, i) => s + i.zeroRatedSales, 0));
  const vatExemptSales = round2(activeInMonth.reduce((s, i) => s + i.vatExemptSales, 0));
  const grossSales = round2(activeInMonth.reduce((s, i) => s + i.grossSales, 0));
  const percentageTax3 = round2(activeInMonth.reduce((s, i) => s + i.percentageTax3, 0));
  const seniorPwdSales = round2(activeInMonth.reduce((s, i) => s + i.seniorPwdSales, 0));
  const stateTax = round2(activeInMonth.reduce((s, i) => s + i.stateTax, 0));
  const localTax = round2(activeInMonth.reduce((s, i) => s + i.localTax, 0));
  const netSales = round2(activeInMonth.reduce((s, i) => s + i.netSales, 0));
  const reducedAndZeroRated = round2(
    activeInMonth.reduce((s, i) => s + i.reducedAndZeroRatedSales, 0),
  );

  // Build rows strictly from variant.summary.rows
  const rows: MonthlyTaxSummaryRow[] = [];
  for (const rowDef of variant.summary.rows) {
    if (
      rowDef.key === "vatableSales" ||
      rowDef.key === "srExclGst" ||
      rowDef.key === "taxableSales"
    ) {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: vatableSales,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "outputTax" || rowDef.key === "gstCollected") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: outputVat,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "zeroRatedSales" || rowDef.key === "zr") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: zeroRatedSales,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "exemptSales" || rowDef.key === "es") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: vatExemptSales,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "grossSales") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: grossSales,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "percentageTax3") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: percentageTax3,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "seniorPwdIncluded") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: seniorPwdSales,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "exemptResaleSales") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: round2(vatExemptSales + zeroRatedSales),
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "stateTaxCollected") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: stateTax,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "localTaxCollected") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: localTax,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "netSales") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: netSales,
        emphasis: rowDef.emphasis,
      });
    } else if (rowDef.key === "perRateCollected") {
      const byRate = new Map<number, number>();
      for (const inv of activeInMonth) {
        for (const r of inv.ratesUsed) {
          if (r.rate > 0 || r.taxAmount > 0) {
            byRate.set(r.rate, round2((byRate.get(r.rate) ?? 0) + r.taxAmount));
          }
        }
      }
      if (byRate.size === 0) {
        const stdRate =
          evalProfile.taxStatus === "vat_registered"
            ? Number(evalProfile.other?.rateTable?.standard ?? 10)
            : 0;
        rows.push({
          key: `rate_${stdRate}`,
          label: `Tax collected (${stdRate}%)`,
          amount: 0,
          emphasis: true,
        });
      } else {
        const sortedRates = [...byRate.entries()].sort((a, b) => b[0] - a[0]);
        for (const [rateVal, amt] of sortedRates) {
          rows.push({
            key: `rate_${rateVal}`,
            label: `Tax collected (${rateVal}%)`,
            amount: amt,
            emphasis: true,
          });
        }
      }
    } else if (rowDef.key === "reducedAndZeroRated") {
      rows.push({
        key: rowDef.key,
        label: rowDef.label,
        amount: reducedAndZeroRated,
        emphasis: rowDef.emphasis,
      });
    }
  }

  return {
    month,
    countryCode: effectiveCountry,
    taxStatus: effectiveStatus,
    eightPercentIncomeTaxOption: effectiveEightPct,
    currencyCode,
    subtitle: variant.summary.subtitle,
    statusLabel:
      effectiveEightPct && effectiveCountry === "PH"
        ? `${variant.statusLabel} · 8% income tax option`
        : variant.statusLabel,
    taxIdLabel: taxId.label,
    taxIdValue: taxId.value || "Not set",
    totalSales,
    invoiceCount: activeInMonth.length,
    rows,
  };
}

export type SalesJournalProblemCode =
  | "ZERO_NET_AMOUNT"
  | "SEQUENCE_GAP"
  | "SEQUENCE_DUPLICATE"
  | "MIXED_NUMBER_FORMATS"
  | "MISSING_TAX_ID";

export type SalesJournalProblem = {
  code: SalesJournalProblemCode;
  severity: "warning" | "error";
  title: string;
  detail: string;
  invoiceNumbers: string[];
};

export function analyzeSalesJournalProblems(input: {
  invoices: FrozenSalesInvoice[];
  profile: BusinessTaxProfile;
  variant?: TaxPackVariantConfig;
}): SalesJournalProblem[] {
  const { invoices, profile } = input;
  const variant =
    input.variant ?? resolveCountryPackVariant(profile.countryCode, profile.taxStatus, profile);
  const problems: SalesJournalProblem[] = [];

  const activeInvoices = invoices.filter((inv) => !inv.isVoided);

  // 1. Invoices with zero net amount
  const zeroNet = activeInvoices.filter((inv) => inv.netSales <= 0);
  if (zeroNet.length > 0) {
    problems.push({
      code: "ZERO_NET_AMOUNT",
      severity: "warning",
      title: `${zeroNet.length} invoice(s) have zero net amount`,
      detail: `Review zero-value entries before filing (${zeroNet.map((i) => i.invoiceNo).join(", ")}).`,
      invoiceNumbers: zeroNet.map((i) => i.invoiceNo),
    });
  }

  // 2. Duplicate invoice numbers & 3. Gaps in sequence
  const countByNo = new Map<string, number>();
  const seqByPrefix = new Map<string, Set<number>>();
  const formatPatternsByFamily = new Map<string, Set<string>>();
  const hashNormalizedInvoices: string[] = [];

  for (const inv of invoices) {
    countByNo.set(inv.invoiceNo, (countByNo.get(inv.invoiceNo) ?? 0) + 1);

    const family = inv.channel === "Invoice" || /^INV-/i.test(inv.invoiceNo) ? "Invoice" : "POS";
    const famPatterns = formatPatternsByFamily.get(family) ?? new Set<string>();

    if (inv.wasHashNormalized || isInternalHashInvoiceNumber(inv.rawDocumentNumber)) {
      hashNormalizedInvoices.push(`${inv.rawDocumentNumber || "(blank)"} → ${inv.invoiceNo}`);
      famPatterns.add(`hash:${inv.rawDocumentNumber.slice(0, 6)}`);
    } else {
      const parts = parseInvoiceNumberParts(inv.rawDocumentNumber);
      famPatterns.add(parts.patternKey);
    }
    formatPatternsByFamily.set(family, famPatterns);

    const parts = parseInvoiceNumberParts(inv.invoiceNo);
    if (parts.seq !== null) {
      const yearMatch = inv.invoiceNo.trim().match(/^[A-Za-z]+[0-9]*[-/](\d{4})[-/]\d+$/);
      const basePrefix = parts.prefix || "DEFAULT";
      const prefixKey = yearMatch?.[1] ? `${basePrefix}${yearMatch[1]}-` : basePrefix;
      const set = seqByPrefix.get(prefixKey) ?? new Set<number>();
      set.add(parts.seq);
      seqByPrefix.set(prefixKey, set);
    }
  }

  const duplicates = [...countByNo.entries()].filter(([, count]) => count > 1).map(([no]) => no);
  if (duplicates.length > 0) {
    problems.push({
      code: "SEQUENCE_DUPLICATE",
      severity: "error",
      title: `Duplicate invoice number(s) found`,
      detail: `Each running number must be unique: ${duplicates.join(", ")}.`,
      invoiceNumbers: duplicates,
    });
  }

  const missingNos: string[] = [];
  for (const [pfx, seqSet] of seqByPrefix.entries()) {
    const sorted = [...seqSet].sort((a, b) => a - b);
    if (sorted.length < 2) continue;
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const cur = sorted[i];
      if (cur - prev > 1) {
        const cleanPfx =
          pfx === "DEFAULT"
            ? normalizeSalesPrefix(
                profile.numberSeriesConfig?.salesInvoicePrefix,
                profile.countryCode,
              )
            : pfx;
        for (let missing = prev + 1; missing < cur && missingNos.length < 20; missing++) {
          missingNos.push(`${cleanPfx}${String(missing).padStart(6, "0")}`);
        }
      }
    }
  }
  if (missingNos.length > 0) {
    problems.push({
      code: "SEQUENCE_GAP",
      severity: "warning",
      title: `Gap(s) detected in running number sequence`,
      detail: `Missing sequence number(s): ${missingNos.join(", ")}. Verify voided or unposted documents.`,
      invoiceNumbers: missingNos,
    });
  }

  // 4. Mixed number formats (checked per independent series family: POS vs back-office INV-)
  const mixedFamilyDescriptions: string[] = [];
  for (const [family, patterns] of formatPatternsByFamily.entries()) {
    if (patterns.size > 1) {
      mixedFamilyDescriptions.push(`${family}: ${[...patterns].join(" vs ")}`);
    }
  }
  if (mixedFamilyDescriptions.length > 0 || hashNormalizedInvoices.length > 0) {
    problems.push({
      code: "MIXED_NUMBER_FORMATS",
      severity: "warning",
      title: `Mixed or unformatted invoice numbers detected`,
      detail:
        hashNormalizedInvoices.length > 0
          ? `Legacy hash/ID numbers (${hashNormalizedInvoices.slice(0, 5).join(", ")}) were mixed with running invoice series.`
          : `Multiple numbering patterns within the same series (${mixedFamilyDescriptions.join("; ")}).`,
      invoiceNumbers: hashNormalizedInvoices,
    });
  }

  // 5. Missing required tax IDs (seller ID, US ship-to state, or buyer ID above threshold / named B2B)
  const missingTaxDetails: string[] = [];
  const sellerTaxId = getTaxIdDisplayForProfile(profile);
  const sellerNeedsId =
    profile.countryCode === "PH" ||
    profile.countryCode === "SG" ||
    profile.countryCode === "US" ||
    (profile.countryCode === "XX" && profile.taxStatus === "vat_registered");

  if (sellerNeedsId && !sellerTaxId.value) {
    missingTaxDetails.push(`Seller ${sellerTaxId.label} is not set in Tax settings`);
  }
  if (
    profile.countryCode === "SG" &&
    profile.taxStatus === "gst_registered" &&
    !profile.sg?.gstRegistrationNumber?.trim()
  ) {
    missingTaxDetails.push("Seller GST registration number is missing");
  }

  const missingTaxInvoices: string[] = [];
  const threshold = getCountryPack(profile.countryCode).invoiceRequirements
    .requiresBuyerDetailsThreshold;
  for (const inv of activeInvoices) {
    if (variant.salesJournal.requiresShipToState && inv.vatableSales > 0 && !inv.shipToState) {
      missingTaxInvoices.push(inv.invoiceNo);
      continue;
    }
    const isNamedCustomer =
      inv.customerId !== null ||
      (inv.customerName.trim().toLowerCase() !== "walk-in" &&
        inv.customerName.trim().toLowerCase() !== "walk-in customer");
    const overThreshold = threshold !== undefined && inv.total >= threshold;
    if (
      variant.salesJournal.requiresBuyerTaxIdForB2BOrThreshold &&
      (isNamedCustomer || overThreshold) &&
      !inv.customerTaxId
    ) {
      missingTaxInvoices.push(inv.invoiceNo);
    }
  }

  if (missingTaxDetails.length > 0 || missingTaxInvoices.length > 0) {
    problems.push({
      code: "MISSING_TAX_ID",
      severity: "error",
      title: `Missing required tax ID or jurisdiction info`,
      detail: [
        ...missingTaxDetails,
        ...(missingTaxInvoices.length > 0
          ? [
              variant.salesJournal.requiresShipToState
                ? `Missing Ship-to state on taxable invoice(s): ${missingTaxInvoices.join(", ")}`
                : `Missing customer ${variant.taxIdLabel} on invoice(s): ${missingTaxInvoices.join(", ")}`,
            ]
          : []),
      ].join(" · "),
      invoiceNumbers: missingTaxInvoices,
    });
  }

  return problems;
}

export function buildSgIafExport(input: {
  profile: BusinessTaxProfile;
  invoices: FrozenSalesInvoice[];
  periodStart: string;
  periodEnd: string;
}): { filename: string; content: string; rowCount: number } {
  const { profile, invoices, periodStart, periodEnd } = input;
  const filtered = invoices.filter(
    (inv) => !inv.isVoided && inv.date >= periodStart && inv.date <= periodEnd,
  );
  const lines: string[] = [
    `CompInfoStart|${profile.legalEntityName}|${profile.sg?.uen || ""}|${profile.sg?.gstRegistrationNumber || ""}|${periodStart}|${periodEnd}|SGD|IAFv2.0`,
    `SupplyStart|InvoiceDate|InvoiceNo|CustomerName|CustomerUEN|TaxCode|SupplyAmtSGD|GSTAmtSGD|TotalSGD`,
  ];
  for (const inv of filtered) {
    const code = inv.vatableSales > 0 ? "SR" : inv.zeroRatedSales > 0 ? "ZR" : "ES";
    const supplyAmt = round2(inv.vatableSales + inv.zeroRatedSales + inv.vatExemptSales);
    lines.push(
      `Supply|${inv.date}|${inv.invoiceNo}|${inv.customerName}|${inv.customerTaxId || ""}|${code}|${supplyAmt.toFixed(2)}|${inv.outputVat.toFixed(2)}|${inv.total.toFixed(2)}`,
    );
  }
  lines.push(`SupplyEnd|${filtered.length}`);
  return {
    filename: `IRAS-IAF-${periodStart}-to-${periodEnd}.txt`,
    content: lines.join("\r\n") + "\r\n",
    rowCount: filtered.length,
  };
}
