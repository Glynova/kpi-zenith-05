export type InvoiceLifecycleStatus = "Quotation" | "Unpaid" | "Late" | "Paid" | "Void";
export type CreateInvoiceStatus = "Quotation" | "Unpaid" | "Paid";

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
  if (status === "quotation" || input.meta?.documentKind === "quotation") {
    return "Quotation";
  }
  const total = Number(input.total ?? 0);
  const paid = Number(input.paid ?? 0);
  if (status === "paid" || (total > 0 && paid + 0.009 >= total)) {
    return "Paid";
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

export function getInvoiceStatusTone(
  status: InvoiceLifecycleStatus,
): "nominal" | "warning" | "danger" | "accent" | "muted" {
  if (status === "Paid") return "nominal";
  if (status === "Late") return "danger";
  if (status === "Unpaid") return "warning";
  if (status === "Quotation") return "accent";
  return "muted";
}
