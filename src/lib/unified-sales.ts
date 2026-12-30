import { csvCell } from "@/lib/csv";

export type SalesDocumentChannel = "POS" | "INVOICING";
export type SalesDocumentStatus = "DRAFT" | "UNPAID" | "PARTIAL" | "PAID" | "VOID";
export type SalesTaxType = "VATABLE" | "VAT_EXEMPT" | "ZERO_RATED";
export type UnifiedPaymentMethod = "CASH" | "CARD" | "EWALLET" | "BANK_TRANSFER" | "CHECK";
export type UnifiedPaymentTerms = "DUE_ON_RECEIPT" | "NET_15" | "NET_30" | "CUSTOM";
export type BirAuditAction = "ISSUE_INVOICE" | "RECORD_PAYMENT" | "VOID_INVOICE" | "REPRINT";

export const BIR_POS_CUSTOMER_REQUIRED_THRESHOLD_PHP = 1000;
export const PH_VAT_RATE = 0.12;
export const PENDING_INVOICE_LABEL = "Pending Invoice No.";

export function isMissingUnifiedBirRpcError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message?: unknown }).message ?? "")
        : String(err ?? "");
  const lower = message.toLowerCase();
  return (
    lower.includes("could not find the function") ||
    (lower.includes("function") && lower.includes("does not exist")) ||
    lower.includes("pgrst202") ||
    lower.includes("42883")
  );
}

/**
 * Detects missing BIR tables, views, RPCs, or stale PostgREST schema-cache errors
 * (e.g. `Could not find the table 'public.document_series' in the schema cache`).
 */
export function isMissingUnifiedBirSchemaError(err: unknown): boolean {
  if (isMissingUnifiedBirRpcError(err)) return true;
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message?: unknown }).message ?? "")
        : String(err ?? "");
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "").toLowerCase()
      : "";
  const lower = message.toLowerCase();
  return (
    code === "pgrst205" ||
    code === "42p01" ||
    lower.includes("could not find the table") ||
    lower.includes("could not find the view") ||
    lower.includes("schema cache") ||
    lower.includes("pgrst205") ||
    lower.includes("42p01") ||
    ((lower.includes("relation") || lower.includes("table") || lower.includes("view")) &&
      lower.includes("does not exist"))
  );
}

/** Exponential backoff for pending BIR invoice-number retries: 5s, 15s, 45s, 135s, capped at 5m. */
export function computeBirRetryBackoffMs(attempts: number): number {
  const safeAttempts = Math.max(0, Math.floor(Number(attempts) || 0));
  return Math.min(300_000, 5_000 * 3 ** safeAttempts);
}

/** Only finalized, numbered BIR Sales Invoices may be emailed or shared externally. */
export function canShareOrEmailBirDocument(
  doc: Pick<UnifiedSalesDocument, "status" | "document_number">,
): boolean {
  const num = doc.document_number?.trim() ?? "";
  if (!num || num === PENDING_INVOICE_LABEL) return false;
  return doc.status !== "DRAFT";
}

export function isAlreadyVoidedBirDocument(doc: Pick<UnifiedSalesDocument, "status">): boolean {
  return doc.status === "VOID";
}

/** Only finalized, numbered, non-voided BIR Sales Invoices may be voided officially. */
export function canVoidBirDocument(
  doc: Pick<UnifiedSalesDocument, "status" | "document_number">,
): boolean {
  const num = doc.document_number?.trim() ?? "";
  if (!num || num === PENDING_INVOICE_LABEL) return false;
  return doc.status === "UNPAID" || doc.status === "PARTIAL" || doc.status === "PAID";
}

export interface DocumentSeriesRecord {
  id: string;
  business_id: string;
  channel: SalesDocumentChannel;
  terminal_id: string | null;
  prefix: string;
  current_number: number;
  padding: number;
  ptu_or_cas_permit_no: string | null;
  date_issued: string | null;
  valid_until: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface UnifiedSalesLineInput {
  productId?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  taxType: SalesTaxType;
}

export interface UnifiedSalesLineItem {
  id?: string;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  tax_type: SalesTaxType;
  line_total: number;
}

export interface UnifiedPaymentRecord {
  id: string;
  payment_reference_no: string | null;
  sales_document_id: string;
  payment_date: string;
  payment_method: UnifiedPaymentMethod;
  amount_tendered: number;
  change_amount: number;
  amount_applied: number;
  ewt_withheld_amount: number;
  ewt_certificate_no: string | null;
  notes: string | null;
}

export interface UnifiedSalesDocument {
  id: string;
  business_id: string;
  document_number: string | null;
  channel: SalesDocumentChannel;
  status: SalesDocumentStatus;
  customer_id: string | null;
  customer_registered_name: string | null;
  customer_tin: string | null;
  customer_address: string | null;
  customer_business_style: string | null;
  issue_date: string;
  due_date: string | null;
  payment_terms: string;
  subtotal: number;
  discount: number;
  vatable_sales: number;
  vat_exempt_sales: number;
  zero_rated_sales: number;
  vat_amount: number;
  ewt_rate: number;
  ewt_amount: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  void_reason: string | null;
  voided_at: string | null;
  reprint_count: number;
  notes: string | null;
  created_by?: string | null;
  finalized_at?: string | null;
  created_at?: string;
  items?: UnifiedSalesLineItem[];
  payments?: UnifiedPaymentRecord[];
}

export interface BirAuditLogEntry {
  id: string;
  business_id: string;
  user_id: string | null;
  action: BirAuditAction | string;
  document_number: string | null;
  payload_snapshot: Record<string, unknown> | null;
  created_at: string;
}

export interface BusinessPrintProfile {
  businessName: string;
  registeredAddress?: string | null;
  vatRegTin?: string | null;
  isVatRegistered?: boolean;
  permitNo?: string | null;
  permitDateIssued?: string | null;
  permitValidUntil?: string | null;
  cashierName?: string | null;
  signatoryName?: string | null;
}

export function roundBirMoney(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function formatPhpAmount(value: number): string {
  const amount = roundBirMoney(value);
  return `₱${amount.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDocumentNumber(prefix: string, seq: number, padding = 6): string {
  const safeSeq = Math.max(0, Math.floor(Number(seq) || 0));
  return `${prefix}${String(safeSeq).padStart(padding, "0")}`;
}

export function formatPaymentReference(seq: number, prefix = "PAY-", padding = 6): string {
  return formatDocumentNumber(prefix, seq, padding);
}

export function getTaxTypeIndicator(taxType: SalesTaxType): "V" | "VE" | "Z" {
  if (taxType === "VAT_EXEMPT") return "VE";
  if (taxType === "ZERO_RATED") return "Z";
  return "V";
}

export function computeDueDate(issueDate: string, paymentTerms: UnifiedPaymentTerms): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(issueDate)
    ? new Date(`${issueDate}T00:00:00Z`)
    : new Date();
  const days = paymentTerms === "NET_15" ? 15 : paymentTerms === "NET_30" ? 30 : 0;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function requiresCustomerForPosSale(input: {
  totalAmount: number;
  wantsTinOnInvoice?: boolean;
  customerRegisteredName?: string | null;
  customerId?: string | null;
}): boolean {
  const hasCustomer =
    Boolean(input.customerId?.trim()) || Boolean(input.customerRegisteredName?.trim());
  if (hasCustomer) return false;
  return (
    Boolean(input.wantsTinOnInvoice) ||
    roundBirMoney(input.totalAmount) >= BIR_POS_CUSTOMER_REQUIRED_THRESHOLD_PHP
  );
}

export interface UnifiedDocumentTotals {
  subtotal: number;
  discount: number;
  vatableSales: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  vatAmount: number;
  ewtRate: number;
  ewtAmount: number;
  totalAmount: number;
  netPayable: number;
  items: UnifiedSalesLineItem[];
}

/**
 * Computes BIR Ease of Paying Taxes (EOPT) Sales Invoice totals.
 * Prices are treated as VAT-inclusive when `isVatRegistered` is true (standard PH retail/B2B).
 */
export function computeUnifiedDocumentTotals(input: {
  lines: readonly UnifiedSalesLineInput[];
  isVatRegistered: boolean;
  discountAmount?: number;
  ewtRate?: number; // 0, 0.01, 0.02
}): UnifiedDocumentTotals {
  const normalizedLines: UnifiedSalesLineItem[] = input.lines
    .map((line) => {
      const quantity = Math.max(0, Number(line.quantity) || 0);
      const unitPrice = Math.max(0, roundBirMoney(line.unitPrice));
      const lineTotal = roundBirMoney(quantity * unitPrice);
      const taxType: SalesTaxType = input.isVatRegistered ? line.taxType : "VAT_EXEMPT";
      return {
        product_id: line.productId ?? null,
        description: line.description.trim() || "Item",
        quantity,
        unit_price: unitPrice,
        tax_type: taxType,
        line_total: lineTotal,
      };
    })
    .filter((l) => l.quantity > 0);

  const subtotal = roundBirMoney(normalizedLines.reduce((sum, l) => sum + l.line_total, 0));
  const discount = Math.min(subtotal, Math.max(0, roundBirMoney(input.discountAmount ?? 0)));
  const totalAmount = roundBirMoney(Math.max(0, subtotal - discount));

  const discountRatio = subtotal > 0 ? totalAmount / subtotal : 0;

  let rawVatableGross = 0;
  let vatExemptSales = 0;
  let zeroRatedSales = 0;

  for (const line of normalizedLines) {
    const netLine = line.line_total * discountRatio;
    if (line.tax_type === "VATABLE" && input.isVatRegistered) {
      rawVatableGross += netLine;
    } else if (line.tax_type === "ZERO_RATED") {
      zeroRatedSales += netLine;
    } else {
      vatExemptSales += netLine;
    }
  }

  const vatableGross = roundBirMoney(rawVatableGross);
  const vatableSales = input.isVatRegistered ? roundBirMoney(vatableGross / (1 + PH_VAT_RATE)) : 0;
  const vatAmount = input.isVatRegistered ? roundBirMoney(vatableGross - vatableSales) : 0;
  const roundedExempt = roundBirMoney(vatExemptSales);
  const roundedZeroRated = roundBirMoney(zeroRatedSales);

  // EWT base is net of VAT (vatableSales + vatExemptSales + zeroRatedSales).
  const ewtRate = Math.max(0, Math.min(1, Number(input.ewtRate) || 0));
  const ewtBase = roundBirMoney(vatableSales + roundedExempt + roundedZeroRated);
  const ewtAmount = ewtRate > 0 ? roundBirMoney(ewtBase * ewtRate) : 0;
  const netPayable = roundBirMoney(Math.max(0, totalAmount - ewtAmount));

  return {
    subtotal,
    discount,
    vatableSales,
    vatExemptSales: roundedExempt,
    zeroRatedSales: roundedZeroRated,
    vatAmount,
    ewtRate,
    ewtAmount,
    totalAmount,
    netPayable,
    items: normalizedLines,
  };
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatPaymentTermsLabel(terms: string | null | undefined): string {
  const normalized = typeof terms === "string" ? terms.trim() : "";
  switch (normalized) {
    case "":
    case "DUE_ON_RECEIPT":
      return "Due on Receipt";
    case "NET_15":
      return "Net 15 Days";
    case "NET_30":
      return "Net 30 Days";
    default:
      return normalized.replace(/_/g, " ");
  }
}

export function getUnifiedStatusLabel(
  status: SalesDocumentStatus | string | null | undefined,
): string {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "UNPAID":
      return "Unpaid";
    case "PARTIAL":
      return "Partial";
    case "PAID":
      return "Paid";
    case "VOID":
      return "Void";
    default:
      return typeof status === "string" && status.trim() ? status.trim() : "—";
  }
}

/**
 * Dual Output Template 1: POS Thermal Layout (58mm or 80mm width).
 * Strictly reads from the SalesDocument snapshot; automatically stamps "REPRINT" when reprint_count > 0.
 */
export function buildThermalSalesInvoiceHtml(
  doc: UnifiedSalesDocument,
  profile: BusinessPrintProfile,
  options?: { widthMm?: 58 | 80; tendered?: number; change?: number; isReprint?: boolean },
): string {
  const widthMm = options?.widthMm === 58 ? 58 : 80;
  const bodyWidth = widthMm === 58 ? "48mm" : "72mm";
  const isReprint = Boolean(options?.isReprint || doc.reprint_count > 0);
  const items = doc.items ?? [];
  const lastPayment = doc.payments?.[doc.payments.length - 1];
  const tendered = options?.tendered ?? lastPayment?.amount_tendered ?? doc.amount_paid;
  const change =
    options?.change ?? lastPayment?.change_amount ?? Math.max(0, tendered - doc.total_amount);

  const itemsHtml = items
    .map((item) => {
      const code = getTaxTypeIndicator(item.tax_type);
      return `
        <tr>
          <td style="padding:3px 0;vertical-align:top;">
            <div style="font-weight:600;">${escapeHtml(item.description)}</div>
            <div style="font-size:10px;color:#444;">${item.quantity} x ${escapeHtml(formatPhpAmount(item.unit_price))}</div>
          </td>
          <td style="padding:3px 0;text-align:right;vertical-align:top;white-space:nowrap;">
            ${escapeHtml(formatPhpAmount(item.line_total))} <span style="font-weight:700;">${code}</span>
          </td>
        </tr>`;
    })
    .join("");

  const customerBlock = doc.customer_registered_name
    ? `
      <div>Customer: ${escapeHtml(doc.customer_registered_name)}</div>
      <div>TIN: ${escapeHtml(doc.customer_tin || "_______________________")}</div>
      <div>Address: ${escapeHtml(doc.customer_address || "___________________")}</div>`
    : `
      <div>Customer: ________________________</div>
      <div>TIN: _____________________________</div>
      <div>Address: _________________________</div>`;

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.document_number || "Sales Invoice")}</title>
  <style>
    @page { size: ${widthMm}mm auto; margin: 0; }
    body {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      width: ${bodyWidth};
      margin: 0 auto;
      padding: 8px 4px;
      font-size: ${widthMm === 58 ? "10px" : "11px"};
      color: #111;
      line-height: 1.35;
      position: relative;
    }
    .center { text-align: center; }
    .divider { border-top: 1px dashed #333; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    .reprint {
      border: 2px solid #111;
      padding: 2px 6px;
      font-weight: 800;
      letter-spacing: 0.14em;
      display: inline-block;
      margin: 4px 0;
    }
  </style>
</head>
<body>
  <div class="center">
    <div style="font-size:${widthMm === 58 ? "12px" : "14px"};font-weight:800;">${escapeHtml(profile.businessName)}</div>
    ${profile.registeredAddress ? `<div>${escapeHtml(profile.registeredAddress)}</div>` : ""}
    <div>${profile.isVatRegistered === false ? "NON-VAT Reg TIN" : "VAT Reg TIN"}: ${escapeHtml(profile.vatRegTin || "—")}</div>
    ${profile.permitNo ? `<div>PTU/Permit No.: ${escapeHtml(profile.permitNo)}</div>` : ""}
    <div style="font-size:${widthMm === 58 ? "13px" : "15px"};font-weight:800;margin-top:6px;">SALES INVOICE</div>
    ${isReprint ? `<div class="reprint">REPRINT</div>` : ""}
    ${doc.status === "VOID" ? `<div class="reprint">VOID</div>` : ""}
  </div>

  <div class="divider"></div>
  <div>Invoice No.: <strong>${escapeHtml(doc.document_number || "Pending Invoice No.")}</strong></div>
  <div>Date: ${escapeHtml(doc.issue_date)}</div>
  ${profile.cashierName ? `<div>Cashier: ${escapeHtml(profile.cashierName)}</div>` : ""}

  <div class="divider"></div>
  <table>${itemsHtml}</table>

  <div class="divider"></div>
  <table>
    <tr><td>VATable Sales</td><td style="text-align:right;">${escapeHtml(formatPhpAmount(doc.vatable_sales))}</td></tr>
    <tr><td>VAT-Exempt Sales</td><td style="text-align:right;">${escapeHtml(formatPhpAmount(doc.vat_exempt_sales))}</td></tr>
    <tr><td>Zero-Rated Sales</td><td style="text-align:right;">${escapeHtml(formatPhpAmount(doc.zero_rated_sales))}</td></tr>
    <tr><td>12% VAT</td><td style="text-align:right;">${escapeHtml(formatPhpAmount(doc.vat_amount))}</td></tr>
    ${doc.discount > 0 ? `<tr><td>Discount</td><td style="text-align:right;">-${escapeHtml(formatPhpAmount(doc.discount))}</td></tr>` : ""}
    <tr style="font-size:13px;font-weight:800;">
      <td style="padding-top:4px;">TOTAL</td>
      <td style="text-align:right;padding-top:4px;">${escapeHtml(formatPhpAmount(doc.total_amount))}</td>
    </tr>
    <tr><td>Tendered</td><td style="text-align:right;">${escapeHtml(formatPhpAmount(tendered))}</td></tr>
    <tr><td>Change</td><td style="text-align:right;">${escapeHtml(formatPhpAmount(change))}</td></tr>
  </table>

  <div class="divider"></div>
  <div style="font-size:10px;">
    ${customerBlock}
  </div>

  <div class="divider"></div>
  <div class="center" style="font-size:9px;color:#333;">
    <div>V = VATable · VE = VAT-Exempt · Z = Zero-Rated</div>
    ${profile.permitDateIssued ? `<div>Date Issued: ${escapeHtml(profile.permitDateIssued)}</div>` : ""}
    ${profile.permitValidUntil ? `<div>Valid Until: ${escapeHtml(profile.permitValidUntil)}</div>` : ""}
    <div style="margin-top:4px;">Thank you for your purchase.</div>
  </div>
</body>
</html>`;
}

/**
 * Dual Output Template 2: A4 / PDF B2B Billing Invoice Layout.
 * Reads from the same SalesDocument snapshot including linked Payment History and remaining balance.
 */
export function buildA4SalesInvoiceHtml(
  doc: UnifiedSalesDocument,
  profile: BusinessPrintProfile,
  options?: { isReprint?: boolean },
): string {
  const isReprint = Boolean(options?.isReprint || doc.reprint_count > 0);
  const items = doc.items ?? [];
  const payments = doc.payments ?? [];
  const netPayable = roundBirMoney(Math.max(0, doc.total_amount - doc.ewt_amount));

  const itemRows = items
    .map((item) => {
      const code = getTaxTypeIndicator(item.tax_type);
      return `
        <tr>
          <td>${escapeHtml(item.description)}</td>
          <td style="text-align:center;">${code}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${item.quantity}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(item.unit_price))}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;font-weight:600;">${escapeHtml(formatPhpAmount(item.line_total))}</td>
        </tr>`;
    })
    .join("");

  const paymentRows =
    payments.length > 0
      ? payments
          .map(
            (p) => `
          <tr>
            <td>${escapeHtml(p.payment_reference_no || "—")}</td>
            <td>${escapeHtml(String(p.payment_date ?? "").slice(0, 10))}</td>
            <td>${escapeHtml(String(p.payment_method ?? "").replace(/_/g, " ") || "—")}</td>
            <td>${escapeHtml(p.ewt_certificate_no || "—")}</td>
            <td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(p.amount_applied))}</td>
            <td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(p.ewt_withheld_amount))}</td>
          </tr>`,
          )
          .join("")
      : `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:12px;">No payments recorded yet.</td></tr>`;

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.document_number || "Sales Invoice")}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    body {
      font-family: 'Plus Jakarta Sans', 'Montserrat', sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 12px;
      line-height: 1.45;
    }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px; }
    .title { font-family: 'Montserrat', 'Plus Jakarta Sans', sans-serif; font-size: 26px; font-weight: 700; letter-spacing: 0.02em; margin: 0; }
    .stamp { display: inline-block; border: 2px solid #dc2626; color: #dc2626; font-weight: 700; padding: 2px 10px; font-size: 11px; letter-spacing: 0.14em; margin-top: 6px; }
    .grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 18px; margin-bottom: 18px; }
    .box { border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; }
    .label { font-size: 10px; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { text-align: left; font-size: 11px; color: #475569; border-bottom: 1px solid #cbd5e1; padding: 8px 6px; }
    td { border-bottom: 1px solid #f1f5f9; padding: 8px 6px; }
    .summary-wrap { display: grid; grid-template-columns: 1fr 300px; gap: 20px; margin-top: 16px; }
    .summary td { border: none; padding: 4px 6px; }
    .grand td { border-top: 2px solid #0f172a; font-size: 14px; font-weight: 700; padding-top: 8px; }
    .sig { margin-top: 34px; display: flex; justify-content: space-between; gap: 24px; }
    .sig-line { width: 220px; border-top: 1px solid #0f172a; padding-top: 4px; font-size: 11px; color: #475569; text-align: center; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div style="font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:18px;font-weight:700;">${escapeHtml(profile.businessName)}</div>
      ${profile.registeredAddress ? `<div style="color:#475569;">${escapeHtml(profile.registeredAddress)}</div>` : ""}
      <div>${profile.isVatRegistered === false ? "NON-VAT Reg TIN" : "VAT Reg TIN"}: <strong>${escapeHtml(profile.vatRegTin || "—")}</strong></div>
      ${profile.permitNo ? `<div style="font-size:11px;color:#475569;">CAS / PTU Permit No.: ${escapeHtml(profile.permitNo)}</div>` : ""}
      ${profile.permitDateIssued || profile.permitValidUntil ? `<div style="font-size:10px;color:#64748b;">Issued: ${escapeHtml(profile.permitDateIssued || "—")} · Valid Until: ${escapeHtml(profile.permitValidUntil || "—")}</div>` : ""}
    </div>
    <div style="text-align:right;">
      <h1 class="title">SALES INVOICE</h1>
      <div style="font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;">${escapeHtml(doc.document_number || "DRAFT")}</div>
      <div style="font-size:11px;color:#475569;margin-top:2px;">Status: ${escapeHtml(getUnifiedStatusLabel(doc.status))}</div>
      ${isReprint ? `<div class="stamp">REPRINT</div>` : ""}
      ${doc.status === "VOID" ? `<div class="stamp">VOID</div>` : ""}
    </div>
  </div>

  <div class="grid">
    <div class="box">
      <div class="label">Bill To</div>
      <div style="font-size:14px;font-weight:700;">${escapeHtml(doc.customer_registered_name || "—")}</div>
      <div>TIN: ${escapeHtml(doc.customer_tin || "—")}</div>
      <div>Business Style: ${escapeHtml(doc.customer_business_style || "—")}</div>
      <div>Address: ${escapeHtml(doc.customer_address || "—")}</div>
    </div>
    <div class="box">
      <div class="label">Invoice Details</div>
      <table style="margin-top:0;">
        <tr><td style="border:none;padding:2px 0;color:#64748b;">Issue Date</td><td style="border:none;padding:2px 0;text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(doc.issue_date)}</td></tr>
        <tr><td style="border:none;padding:2px 0;color:#64748b;">Due Date</td><td style="border:none;padding:2px 0;text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(doc.due_date || doc.issue_date)}</td></tr>
        <tr><td style="border:none;padding:2px 0;color:#64748b;">Terms</td><td style="border:none;padding:2px 0;text-align:right;">${escapeHtml(formatPaymentTermsLabel(doc.payment_terms))}</td></tr>
      </table>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Description</th>
        <th style="text-align:center;width:60px;">Tax</th>
        <th style="text-align:right;width:70px;">Qty</th>
        <th style="text-align:right;width:110px;">Unit Price</th>
        <th style="text-align:right;width:120px;">Amount</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>

  <div class="summary-wrap">
    <div class="box" style="align-self:start;">
      <div class="label">Tax Codes & Notes</div>
      <div style="font-size:11px;color:#475569;">V = VATable (12%) · VE = VAT-Exempt · Z = Zero-Rated</div>
      ${doc.notes ? `<div style="margin-top:8px;">${escapeHtml(doc.notes)}</div>` : ""}
      ${doc.void_reason ? `<div style="margin-top:8px;color:#b91c1c;"><strong>Void Reason:</strong> ${escapeHtml(doc.void_reason)}</div>` : ""}
    </div>
    <table class="summary">
      <tr><td>VATable Sales</td><td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(doc.vatable_sales))}</td></tr>
      <tr><td>VAT-Exempt Sales</td><td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(doc.vat_exempt_sales))}</td></tr>
      <tr><td>Zero-Rated Sales</td><td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(doc.zero_rated_sales))}</td></tr>
      <tr><td>12% VAT</td><td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(doc.vat_amount))}</td></tr>
      ${doc.discount > 0 ? `<tr><td>Discount</td><td style="text-align:right;font-variant-numeric:tabular-nums;">-${escapeHtml(formatPhpAmount(doc.discount))}</td></tr>` : ""}
      <tr><td><strong>Total Sales (VAT Inc.)</strong></td><td style="text-align:right;font-variant-numeric:tabular-nums;"><strong>${escapeHtml(formatPhpAmount(doc.total_amount))}</strong></td></tr>
      ${doc.ewt_amount > 0 ? `<tr><td>Less: EWT (${roundBirMoney(doc.ewt_rate * 100)}%)</td><td style="text-align:right;font-variant-numeric:tabular-nums;">-${escapeHtml(formatPhpAmount(doc.ewt_amount))}</td></tr>` : ""}
      <tr class="grand"><td>Net Amount Payable</td><td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(netPayable))}</td></tr>
      <tr><td>Amount Paid / Settled</td><td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(formatPhpAmount(doc.amount_paid))}</td></tr>
      <tr><td><strong>Balance Due</strong></td><td style="text-align:right;font-variant-numeric:tabular-nums;"><strong>${escapeHtml(formatPhpAmount(doc.balance_due))}</strong></td></tr>
    </table>
  </div>

  <div style="margin-top:22px;">
    <div class="label">Payment History (Collection Acknowledgments)</div>
    <table>
      <thead>
        <tr>
          <th>Ref #</th>
          <th>Date</th>
          <th>Method</th>
          <th>Form 2307</th>
          <th style="text-align:right;">Applied</th>
          <th style="text-align:right;">EWT</th>
        </tr>
      </thead>
      <tbody>${paymentRows}</tbody>
    </table>
  </div>

  <div class="sig">
    <div>
      <div style="height:36px;"></div>
      <div class="sig-line">${escapeHtml(profile.signatoryName || "Authorized Representative")}</div>
    </div>
    <div>
      <div style="height:36px;"></div>
      <div class="sig-line">Received By / Signature Over Printed Name</div>
    </div>
  </div>
</body>
</html>`;
}

export function buildBirSalesSummaryCsv(docs: readonly UnifiedSalesDocument[]): string {
  const headers = [
    "Document Number",
    "Channel",
    "Status",
    "Issue Date",
    "Due Date",
    "Customer Registered Name",
    "Customer TIN",
    "VATable Sales",
    "VAT-Exempt Sales",
    "Zero-Rated Sales",
    "VAT Amount",
    "EWT Amount",
    "Total Amount",
    "Amount Paid",
    "Balance Due",
    "Void Reason",
  ];
  const rows = [headers.map((h) => csvCell(h)).join(",")];
  for (const doc of docs) {
    rows.push(
      [
        doc.document_number ?? "DRAFT",
        doc.channel,
        doc.status,
        doc.issue_date,
        doc.due_date ?? "",
        doc.customer_registered_name ?? "",
        doc.customer_tin ?? "",
        doc.vatable_sales,
        doc.vat_exempt_sales,
        doc.zero_rated_sales,
        doc.vat_amount,
        doc.ewt_amount,
        doc.total_amount,
        doc.amount_paid,
        doc.balance_due,
        doc.void_reason ?? "",
      ]
        .map((c) => csvCell(c))
        .join(","),
    );
  }
  return rows.join("\n");
}

export function buildBirEJournalCsv(logs: readonly BirAuditLogEntry[]): string {
  const headers = ["Timestamp", "Action", "Document Number", "User ID", "Snapshot"];
  const rows = [headers.map((h) => csvCell(h)).join(",")];
  for (const log of logs) {
    rows.push(
      [
        log.created_at,
        log.action,
        log.document_number ?? "",
        log.user_id ?? "",
        log.payload_snapshot ? JSON.stringify(log.payload_snapshot) : "",
      ]
        .map((c) => csvCell(c))
        .join(","),
    );
  }
  return rows.join("\n");
}

export interface BirInvoiceEmailPayload {
  to: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  documentLabel: string;
}

/**
 * Builds an email/share payload strictly for finalized, numbered BIR Sales Invoices.
 * Refuses DRAFT or provisional "Pending Invoice No." documents.
 */
export function buildBirSalesInvoiceGmailPayload(input: {
  doc: UnifiedSalesDocument;
  printProfile: BusinessPrintProfile;
  recipientEmail?: string | null;
}): BirInvoiceEmailPayload {
  const { doc, printProfile } = input;
  if (!canShareOrEmailBirDocument(doc)) {
    throw new Error(
      "Only finalized, numbered BIR Sales Invoices can be emailed or shared. Issue the invoice or wait for sync first.",
    );
  }
  const docNo = doc.document_number!;
  const statusTag = doc.status === "VOID" ? " [VOID]" : "";
  const subject = `Sales Invoice ${docNo}${statusTag} from ${printProfile.businessName || "Our Shop"}`;

  const lines: string[] = [
    `Sales Invoice ${docNo}${statusTag}`,
    `From: ${printProfile.businessName || "Our Shop"}`,
    ...(printProfile.registeredAddress?.trim()
      ? [`Address: ${printProfile.registeredAddress.trim()}`]
      : []),
    ...(printProfile.vatRegTin?.trim() ? [`TIN: ${printProfile.vatRegTin.trim()}`] : []),
    ...(printProfile.permitNo?.trim() ? [`Permit No.: ${printProfile.permitNo.trim()}`] : []),
    "",
    `Bill to: ${doc.customer_registered_name || "Walk-in Customer"}`,
    ...(doc.customer_tin?.trim() ? [`Customer TIN: ${doc.customer_tin.trim()}`] : []),
    ...(doc.customer_address?.trim() ? [`Address: ${doc.customer_address.trim()}`] : []),
    `Status: ${doc.status}`,
    `Issue date: ${doc.issue_date}`,
    ...(doc.due_date ? [`Due date: ${doc.due_date}`] : []),
    ...(doc.status === "VOID" && doc.void_reason?.trim()
      ? [`Void reason: ${doc.void_reason.trim()}`]
      : []),
    "",
    "Items:",
    ...(doc.items ?? []).map(
      (item) =>
        `- ${item.description} (${item.quantity} x ${formatPhpAmount(item.unit_price)}) = ${formatPhpAmount(item.line_total)}`,
    ),
    "",
    `VATable Sales: ${formatPhpAmount(doc.vatable_sales)}`,
    `VAT-Exempt Sales: ${formatPhpAmount(doc.vat_exempt_sales)}`,
    `Zero-Rated Sales: ${formatPhpAmount(doc.zero_rated_sales)}`,
    `VAT (12%): ${formatPhpAmount(doc.vat_amount)}`,
    `Total Amount: ${formatPhpAmount(doc.total_amount)}`,
    ...(doc.ewt_amount > 0 ? [`Less EWT (Form 2307): ${formatPhpAmount(doc.ewt_amount)}`] : []),
    ...(doc.amount_paid > 0 ? [`Amount Paid: ${formatPhpAmount(doc.amount_paid)}`] : []),
    ...(doc.status !== "VOID" && doc.balance_due > 0
      ? [`Balance Due: ${formatPhpAmount(doc.balance_due)}`]
      : []),
    "",
    "Thank you for your business!",
  ];

  return {
    to: String(input.recipientEmail ?? "").trim(),
    subject,
    bodyText: lines.join("\n"),
    bodyHtml: buildA4SalesInvoiceHtml(doc, printProfile, { isReprint: doc.reprint_count > 1 }),
    documentLabel: `Sales Invoice ${docNo}${statusTag}`,
  };
}
