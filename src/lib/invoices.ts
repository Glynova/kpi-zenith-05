export type InvoiceLifecycleStatus =
  "Quotation" | "Unpaid" | "Partially Paid" | "Late" | "Paid" | "Void";
export type CreateInvoiceStatus = "Quotation" | "Unpaid" | "Paid";
export type QuotationApprovalStatus =
  "Draft" | "Sent" | "Accepted" | "Declined" | "Expired" | "Invoiced";
export type EditableQuotationStatus = Exclude<QuotationApprovalStatus, "Invoiced">;

export const EDITABLE_QUOTATION_STATUSES: readonly EditableQuotationStatus[] = [
  "Draft",
  "Sent",
  "Accepted",
  "Declined",
  "Expired",
] as const;

export const LEGACY_QUOTATION_ALERT_COPY =
  "Legacy Data Alert: This quotation contains payment or stock deduction records that belong on a Sales Invoice.";

export const LEGACY_QUOTATION_REPAIR_BUTTON_LABEL = "Migrate to Invoice (Safe Repair)";

const QUOTATION_RAW_STATUSES = new Set([
  "quotation",
  "draft",
  "sent",
  "accepted",
  "declined",
  "expired",
  "invoiced",
  "converted",
]);

export type InvoiceLineItem = {
  id?: string;
  productId?: string | null;
  name: string;
  qty: number;
  price: number;
  lineTotal?: number;
  unit?: string;
  sku?: string;
  isCustom?: boolean;
  stockDeducted?: boolean;
};

export type InvoiceMetadataPayload = {
  v: 1;
  documentKind?: "quotation" | "invoice";
  quotationStatus?: QuotationApprovalStatus | "Converted" | null;
  acceptedAt?: string | null;
  sourceQuotationId?: string | null;
  sourceQuotationNumber?: string | null;
  convertedInvoiceId?: string | null;
  convertedInvoiceNumber?: string | null;
  convertedAt?: string | null;
  legacyRepairedAt?: string | null;
  paymentMethod?: string | null;
  paidAt?: string | null;
  note?: string | null;
  stockDeducted?: boolean;
  voidReason?: string | null;
  voidedAt?: string | null;
  items?: Array<{
    productId?: string | null;
    name: string;
    qty: number;
    price: number;
    unit?: string;
    sku?: string;
    isCustom?: boolean;
    stockDeducted?: boolean;
  }>;
  plainTerms?: string | null;
};

const TERMS_META_PREFIX = "__DARAVEN_INV_V1__:";

export const DEFAULT_INVOICE_PAYMENT_METHODS = ["Cash", "Bank", "GCash", "Card"] as const;

export function roundInvoiceMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function normalizePaymentMethodName(raw: string): string {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function mergeShopPaymentMethods(
  rawSettingsMethods?: unknown,
  rawExtraMethods?: unknown,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (candidate: unknown) => {
    const clean = normalizePaymentMethodName(typeof candidate === "string" ? candidate : "");
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  for (const preset of DEFAULT_INVOICE_PAYMENT_METHODS) {
    pushUnique(preset);
  }
  if (Array.isArray(rawSettingsMethods)) {
    for (const entry of rawSettingsMethods) pushUnique(entry);
  }
  if (Array.isArray(rawExtraMethods)) {
    for (const entry of rawExtraMethods) pushUnique(entry);
  }

  return result;
}

export function computeInvoiceLineTotal(qty: number, unitPrice: number): number {
  const q = Number.isFinite(qty) ? Math.max(0, qty) : 0;
  const p = Number.isFinite(unitPrice) ? Math.max(0, unitPrice) : 0;
  return roundInvoiceMoney(q * p);
}

export function computeInvoiceSubtotal(lines: Array<{ qty: number; price: number }>): number {
  return roundInvoiceMoney(
    lines.reduce((sum, line) => sum + computeInvoiceLineTotal(line.qty, line.price), 0),
  );
}

export function summarizeInvoiceItems(
  items: Array<{ name: string; qty: number }>,
  fallbackTitle = "Invoice items",
): string {
  const cleaned = items
    .map((item) => {
      const title = String(item.name ?? "").trim();
      if (!title) return "";
      return item.qty > 1 ? `${title} (x${item.qty})` : title;
    })
    .filter(Boolean);
  if (cleaned.length === 0) return fallbackTitle;
  return cleaned.join(", ");
}

export function isQuotationDocumentNumber(docNumber?: string | null): boolean {
  return /^(QT|QUO)-/i.test(String(docNumber ?? "").trim());
}

export function formatSequentialDocNumber(
  prefix: "QT" | "INV",
  seq: number,
  year = new Date().getUTCFullYear(),
): string {
  const safeSeq = Math.max(1, Math.floor(Number(seq) || 1));
  return `${prefix}-${year}-${String(safeSeq).padStart(6, "0")}`;
}

export function computeNextSequentialDocNumber(
  prefix: "QT" | "INV",
  existingNumbers: readonly string[],
  year = new Date().getUTCFullYear(),
): string {
  const matchPrefixes = prefix === "QT" ? ["QT", "QUO"] : ["INV"];
  let maxSeq = 0;
  for (const raw of existingNumbers) {
    const clean = String(raw ?? "")
      .trim()
      .toUpperCase();
    for (const p of matchPrefixes) {
      if (!clean.startsWith(`${p}-`)) continue;
      const yearMatch = clean.match(new RegExp(`^${p}-${year}-(\\d+)$`));
      if (yearMatch?.[1]) {
        maxSeq = Math.max(maxSeq, Number(yearMatch[1]) || 0);
        continue;
      }
      const simpleMatch = clean.match(new RegExp(`^${p}-(\\d+)$`));
      if (simpleMatch?.[1]) {
        maxSeq = Math.max(maxSeq, Number(simpleMatch[1]) || 0);
      }
    }
  }
  return formatSequentialDocNumber(prefix, maxSeq + 1, year);
}

export function isPosReceiptNumber(docNumber?: string | null): boolean {
  return /^POS\d+-\d+$/i.test(String(docNumber ?? "").trim());
}

export function extractPosTerminalId(docNumber?: string | null): number | null {
  const match = String(docNumber ?? "")
    .trim()
    .match(/^POS(\d+)-\d+$/i);
  if (!match?.[1]) return null;
  return Math.max(1, Number(match[1]) || 1);
}

export function formatPosReceiptNumber(terminalId: number | string, seq: number): string {
  const rawId = Number(String(terminalId ?? "1").replace(/\D/g, "")) || 1;
  const safeTerminal = Math.max(1, Math.floor(rawId));
  const safeSeq = Math.max(1, Math.floor(Number(seq) || 1));
  return `POS${safeTerminal}-${String(safeSeq).padStart(6, "0")}`;
}

export function computeNextPosReceiptNumber(
  terminalId: number | string,
  existingNumbers: readonly string[],
): string {
  const rawId = Number(String(terminalId ?? "1").replace(/\D/g, "")) || 1;
  const safeTerminal = Math.max(1, Math.floor(rawId));
  const re = new RegExp(`^POS${safeTerminal}-(\\d+)$`, "i");
  let maxSeq = 0;
  for (const raw of existingNumbers) {
    const match = String(raw ?? "")
      .trim()
      .match(re);
    if (match?.[1]) {
      maxSeq = Math.max(maxSeq, Number(match[1]) || 0);
    }
  }
  return formatPosReceiptNumber(safeTerminal, maxSeq + 1);
}

export function isQuotationRecord(input: {
  invoiceNumber?: string | null;
  rawStatus?: string | null;
  meta?: InvoiceMetadataPayload | null;
}): boolean {
  if (isQuotationDocumentNumber(input.invoiceNumber)) return true;
  if (input.meta?.documentKind === "quotation") return true;
  const raw = String(input.rawStatus ?? "")
    .trim()
    .toLowerCase();
  return QUOTATION_RAW_STATUSES.has(raw);
}

export function resolveQuotationApprovalStatus(input: {
  rawStatus?: string | null;
  meta?: InvoiceMetadataPayload | null;
}): QuotationApprovalStatus {
  const raw = String(input.rawStatus ?? "")
    .trim()
    .toLowerCase();
  if (
    input.meta?.convertedInvoiceId ||
    input.meta?.convertedInvoiceNumber ||
    input.meta?.quotationStatus === "Invoiced" ||
    input.meta?.quotationStatus === "Converted" ||
    raw === "invoiced" ||
    raw === "converted"
  ) {
    return "Invoiced";
  }
  const metaStatus = input.meta?.quotationStatus;
  if (
    metaStatus === "Draft" ||
    metaStatus === "Sent" ||
    metaStatus === "Accepted" ||
    metaStatus === "Declined" ||
    metaStatus === "Expired"
  ) {
    return metaStatus;
  }
  switch (raw) {
    case "sent":
      return "Sent";
    case "accepted":
      return "Accepted";
    case "declined":
      return "Declined";
    case "expired":
      return "Expired";
    default:
      return "Draft";
  }
}

export type QuotationActionState = {
  canMarkSent: boolean;
  canMarkAccepted: boolean;
  canAcceptAndConvert: boolean;
  canConvert: boolean;
  showConvertedLink: boolean;
  isTerminal: boolean;
};

/**
 * Enforces the strict Quotation -> Invoice state machine:
 * - Draft: Mark as Sent only (hide conversion)
 * - Sent: Mark Accepted + quick Accept & Convert
 * - Accepted: Convert to Invoice primary action
 * - Declined / Expired / Invoiced: hide all conversion buttons
 */
export function getQuotationActionState(status: QuotationApprovalStatus): QuotationActionState {
  switch (status) {
    case "Draft":
      return {
        canMarkSent: true,
        canMarkAccepted: false,
        canAcceptAndConvert: false,
        canConvert: false,
        showConvertedLink: false,
        isTerminal: false,
      };
    case "Sent":
      return {
        canMarkSent: false,
        canMarkAccepted: true,
        canAcceptAndConvert: true,
        canConvert: false,
        showConvertedLink: false,
        isTerminal: false,
      };
    case "Accepted":
      return {
        canMarkSent: false,
        canMarkAccepted: false,
        canAcceptAndConvert: false,
        canConvert: true,
        showConvertedLink: false,
        isTerminal: false,
      };
    case "Invoiced":
      return {
        canMarkSent: false,
        canMarkAccepted: false,
        canAcceptAndConvert: false,
        canConvert: false,
        showConvertedLink: true,
        isTerminal: true,
      };
    default:
      return {
        canMarkSent: false,
        canMarkAccepted: false,
        canAcceptAndConvert: false,
        canConvert: false,
        showConvertedLink: false,
        isTerminal: true,
      };
  }
}

export function detectLegacyQuotationContamination(input: {
  invoiceNumber?: string | null;
  rawStatus?: string | null;
  paid?: number | null;
  paymentMethod?: string | null;
  meta?: InvoiceMetadataPayload | null;
  items?: ReadonlyArray<{ stockDeducted?: boolean }>;
}): {
  isContaminated: boolean;
  hasPayment: boolean;
  hasStockDeduction: boolean;
  legacyPaidAmount: number;
  legacyPaymentMethod: string | null;
} {
  if (!isQuotationRecord(input)) {
    return {
      isContaminated: false,
      hasPayment: false,
      hasStockDeduction: false,
      legacyPaidAmount: 0,
      legacyPaymentMethod: null,
    };
  }
  const approval = resolveQuotationApprovalStatus(input);
  if (approval === "Invoiced") {
    return {
      isContaminated: false,
      hasPayment: false,
      hasStockDeduction: false,
      legacyPaidAmount: 0,
      legacyPaymentMethod: null,
    };
  }
  const rawStatus = String(input.rawStatus ?? "")
    .trim()
    .toLowerCase();
  const paidNum = Math.max(0, roundInvoiceMoney(Number(input.paid ?? 0)));
  const method =
    normalizePaymentMethodName(String(input.paymentMethod ?? input.meta?.paymentMethod ?? "")) ||
    null;
  const hasPayment = rawStatus === "paid" || paidNum > 0 || Boolean(method);
  const hasStockDeduction =
    Boolean(input.meta?.stockDeducted) ||
    (input.items ?? []).some((item) => item.stockDeducted === true);
  return {
    isContaminated: hasPayment || hasStockDeduction,
    hasPayment,
    hasStockDeduction,
    legacyPaidAmount: paidNum,
    legacyPaymentMethod: method,
  };
}

export function getQuotationStatusTone(
  status: QuotationApprovalStatus,
): "nominal" | "warning" | "danger" | "accent" | "muted" {
  if (status === "Accepted" || status === "Invoiced") return "nominal";
  if (status === "Sent") return "accent";
  if (status === "Expired") return "warning";
  if (status === "Declined") return "danger";
  return "muted";
}

export function encodeInvoiceTermsMeta(meta: InvoiceMetadataPayload): string {
  return `${TERMS_META_PREFIX}${JSON.stringify(meta)}`;
}

export function decodeInvoiceTermsMeta(rawTerms?: string | null): InvoiceMetadataPayload | null {
  const raw = String(rawTerms ?? "").trim();
  if (!raw) return null;
  if (raw.startsWith(TERMS_META_PREFIX)) {
    try {
      const parsed = JSON.parse(raw.slice(TERMS_META_PREFIX.length)) as InvoiceMetadataPayload;
      if (parsed && typeof parsed === "object") {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  return {
    v: 1,
    plainTerms: raw,
  };
}

export function resolveInvoiceLifecycleStatus(input: {
  invoiceNumber?: string | null;
  rawStatus?: string | null;
  documentStatus?: string | null;
  paid?: number | null;
  total?: number | null;
  dueDate?: string | null;
  meta?: InvoiceMetadataPayload | null;
  nowMs?: number;
}): InvoiceLifecycleStatus {
  const docStatus = String(input.documentStatus ?? "").toLowerCase();
  const status = String(input.rawStatus ?? "").toLowerCase();
  if (docStatus === "void" || status === "void" || Boolean(input.meta?.voidedAt)) {
    return "Void";
  }
  if (isQuotationRecord(input)) {
    return "Quotation";
  }
  const total = Number(input.total ?? 0);
  const paid = Number(input.paid ?? 0);
  if (status === "paid" || (total > 0 && paid + 0.009 >= total)) {
    return "Paid";
  }
  if (paid > 0.009 && paid + 0.009 < total) {
    return "Partially Paid";
  }
  const nowMs = input.nowMs ?? Date.now();
  const todayMidnight = new Date(nowMs);
  todayMidnight.setHours(0, 0, 0, 0);
  if (input.dueDate) {
    const dueMs = new Date(`${String(input.dueDate).slice(0, 10)}T23:59:59`).getTime();
    if (Number.isFinite(dueMs) && dueMs < todayMidnight.getTime()) {
      return "Late";
    }
  }
  return "Unpaid";
}

export function isInvoiceOverdue(
  invoice: {
    status: InvoiceLifecycleStatus;
    dueDate?: string | null;
    amount?: number;
    paid?: number;
  },
  nowMs = Date.now(),
): boolean {
  if (invoice.status === "Quotation" || invoice.status === "Void" || invoice.status === "Paid") {
    return false;
  }
  if (invoice.status === "Late") return true;
  if (!invoice.dueDate) return false;
  const todayMidnight = new Date(nowMs);
  todayMidnight.setHours(0, 0, 0, 0);
  const dueMs = new Date(`${String(invoice.dueDate).slice(0, 10)}T23:59:59`).getTime();
  return Number.isFinite(dueMs) && dueMs < todayMidnight.getTime();
}

export function getInvoiceStatusTone(
  status: InvoiceLifecycleStatus,
): "nominal" | "warning" | "danger" | "accent" | "muted" {
  if (status === "Paid") return "nominal";
  if (status === "Late") return "danger";
  if (status === "Partially Paid") return "accent";
  if (status === "Unpaid") return "warning";
  if (status === "Quotation") return "accent";
  return "muted";
}

export type ResolvedInvoiceCustomerDetails = {
  name: string;
  tin?: string;
  address?: string;
  email?: string;
  phone?: string;
};

export function resolveInvoiceCustomerDetails(
  invoice: {
    customerName?: string | null;
    customerTin?: string | null;
    customerAddress?: string | null;
  },
  customer?: {
    name?: string | null;
    tin?: string | null;
    address?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null,
): ResolvedInvoiceCustomerDetails {
  const clean = (value?: string | null) => {
    const trimmed = String(value ?? "").trim();
    return trimmed.length > 0 ? trimmed : undefined;
  };

  return {
    name: clean(invoice.customerName) ?? clean(customer?.name) ?? "Customer",
    tin: clean(invoice.customerTin) ?? clean(customer?.tin),
    address: clean(customer?.address) ?? clean(invoice.customerAddress),
    email: clean(customer?.email),
    phone: clean(customer?.phone),
  };
}

export const OPTIONAL_INVOICE_COLUMNS = new Set<string>([
  "customer_name_snapshot",
  "customer_tin_snapshot",
  "payment_method",
  "paid_at",
  "invoice_lines",
  "show_estimated_cwt",
  "estimated_cwt_atc",
  "estimated_cwt_rate",
  "estimated_cwt_amount",
  "vat_registered_snapshot",
  "document_status",
  "void_reason",
  "voided_at",
]);

export function parseMissingColumnName(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const rec = err as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof rec.code === "string" ? rec.code.trim().toUpperCase() : "";
  const message = typeof rec.message === "string" ? rec.message : "";
  const details = typeof rec.details === "string" ? rec.details : "";
  const text = `${message} ${details}`.trim();

  if (code !== "42703" && code !== "PGRST204" && !/column/i.test(text)) {
    return null;
  }

  // PostgREST PGRST204: "Could not find the 'foo' column of 'invoices' in the schema cache"
  const pgrstMatch = text.match(/could not find the ['"]?([a-z_][a-z0-9_]*)['"]? column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1].toLowerCase();

  // PostgreSQL 42703: column "foo" of relation "invoices" does not exist
  const pgQuotedMatch = text.match(
    /column\s+"([a-z_][a-z0-9_]*)"(?:\s+of relation|\s+does not exist)/i,
  );
  if (pgQuotedMatch?.[1]) return pgQuotedMatch[1].toLowerCase();

  // PostgreSQL 42703: column invoices.foo does not exist
  const pgQualifiedMatch = text.match(
    /column\s+[a-z_][a-z0-9_]*\.([a-z_][a-z0-9_]*)\s+does not exist/i,
  );
  if (pgQualifiedMatch?.[1]) return pgQualifiedMatch[1].toLowerCase();

  return null;
}

export async function runInvoiceWriteWithColumnRetry<T extends Record<string, unknown>, E>(
  payload: T,
  execute: (candidate: Record<string, unknown>) => Promise<{ error: E | null }>,
  optionalColumns: ReadonlySet<string> = OPTIONAL_INVOICE_COLUMNS,
): Promise<{ error: E | null; strippedColumns: string[] }> {
  const candidate: Record<string, unknown> = { ...payload };
  const strippedColumns: string[] = [];
  const maxAttempts = optionalColumns.size + 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const result = await execute(candidate);
    if (!result.error) {
      return { error: null, strippedColumns };
    }
    const missingColumn = parseMissingColumnName(result.error);
    if (!missingColumn || !optionalColumns.has(missingColumn) || !(missingColumn in candidate)) {
      return { error: result.error, strippedColumns };
    }
    delete candidate[missingColumn];
    strippedColumns.push(missingColumn);
  }

  const finalResult = await execute(candidate);
  return { error: finalResult.error, strippedColumns };
}

export type LinkableInvoiceRecord = {
  id: string;
  invoiceNumber: string;
  status: string;
  quotationStatus?: QuotationApprovalStatus | null;
  sourceQuotationId?: string | null;
  sourceQuotationNumber?: string | null;
  convertedInvoiceId?: string | null;
  convertedInvoiceNumber?: string | null;
};

/**
 * Ensures every quotation's displayed conversion target matches the authoritative
 * linked financial invoice record (looked up by ID first, then source quotation link).
 * Prevents stale QT- references like "Converted to INV-2026-000017" when the real row is INV-2026-000018.
 */
export function reconcileQuotationInvoiceLinks<T extends LinkableInvoiceRecord>(records: T[]): T[] {
  const financialById = new Map<string, T>();
  const financialBySourceQuoteId = new Map<string, T>();
  const financialBySourceQuoteNo = new Map<string, T>();

  for (const rec of records) {
    if (rec.status === "Quotation" || isQuotationDocumentNumber(rec.invoiceNumber)) continue;
    financialById.set(rec.id, rec);
    if (rec.sourceQuotationId?.trim()) {
      financialBySourceQuoteId.set(rec.sourceQuotationId.trim(), rec);
    }
    if (rec.sourceQuotationNumber?.trim()) {
      financialBySourceQuoteNo.set(rec.sourceQuotationNumber.trim().toUpperCase(), rec);
    }
  }

  return records.map((rec) => {
    if (rec.status !== "Quotation" && !isQuotationDocumentNumber(rec.invoiceNumber)) {
      return rec;
    }
    const target =
      (rec.convertedInvoiceId ? financialById.get(rec.convertedInvoiceId) : undefined) ??
      financialBySourceQuoteId.get(rec.id) ??
      financialBySourceQuoteNo.get(rec.invoiceNumber.trim().toUpperCase());

    if (!target) return rec;
    if (
      rec.convertedInvoiceId === target.id &&
      rec.convertedInvoiceNumber === target.invoiceNumber &&
      rec.quotationStatus === "Invoiced"
    ) {
      return rec;
    }
    return {
      ...rec,
      quotationStatus: "Invoiced" as const,
      convertedInvoiceId: target.id,
      convertedInvoiceNumber: target.invoiceNumber,
    };
  });
}

/**
 * Returns true only when PostgREST / PostgreSQL indicates an RPC function is not yet deployed.
 * Real execution/constraint/permission errors must surface instead of triggering a fallback INV- insert.
 */
export function isMissingConversionRpcError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = String(rec.code ?? "").toUpperCase();
  if (code === "PGRST202" || code === "42883") return true;
  const text =
    `${String(rec.message ?? "")} ${String(rec.details ?? "")} ${String(rec.hint ?? "")}`.toLowerCase();
  return (
    text.includes("could not find the function") ||
    (text.includes("function") && text.includes("does not exist"))
  );
}
