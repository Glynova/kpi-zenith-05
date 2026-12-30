import { csvTextCell } from "@/lib/csv-escape";
import { formatCurrency } from "@/lib/format";
import { isQuotationDocumentNumber, roundInvoiceMoney } from "@/lib/invoices";
import type { ShopInvoice, ShopSale } from "@/lib/shop-store";
import { formatPhTin } from "@/lib/tax/withholding";

export type SalesLedgerChannel = "Invoice" | "POS";

export type SalesLedgerRow = {
  id: string;
  sourceId: string;
  dateIso: string;
  dateLabel: string;
  sortMs: number;
  docNumber: string;
  channel: SalesLedgerChannel;
  customerName: string;
  customerTin: string;
  sourceReference: string;
  grossAmount: number;
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  paymentMethod: string;
  paymentStatus: string;
  paidAmount: number;
  balanceDue: number;
  isVoidOrRefunded: boolean;
  terminalId?: number | null;
  sourceQuotationId?: string | null;
  sourceQuotationNumber?: string | null;
};

export type SalesLedgerTotals = {
  count: number;
  totalCount: number;
  grossTotal: number;
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  paidTotal: number;
  balanceDueTotal: number;
};

export function isInvoiceFinancialRecord(invoice: {
  invoiceNumber: string;
  status: string;
}): boolean {
  if (invoice.status === "Quotation") return false;
  if (isQuotationDocumentNumber(invoice.invoiceNumber)) return false;
  return true;
}

export function extractTerminalLabel(sale: Pick<ShopSale, "receiptNo" | "registerId">): {
  terminalId: number;
  label: string;
} {
  const match = String(sale.receiptNo ?? "").match(/^POS(\d+)-/i);
  if (match?.[1]) {
    const n = Math.max(1, Number(match[1]) || 1);
    return { terminalId: n, label: `POS Terminal ${n}` };
  }
  const regMatch = String(sale.registerId ?? "").match(/(\d+)/);
  if (regMatch?.[1]) {
    const n = Math.max(1, Number(regMatch[1]) || 1);
    return { terminalId: n, label: `POS Terminal ${n}` };
  }
  return { terminalId: 1, label: "POS Terminal 1" };
}

function parseDateMs(rawDate?: string | null): number {
  if (!rawDate) return 0;
  const parsed = new Date(rawDate).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function computeInvoiceTaxBreakdown(
  invoice: ShopInvoice,
  isVatRegistered: boolean,
): {
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
} {
  const gross = Math.max(0, roundInvoiceMoney(invoice.amount));
  const useVat = invoice.vatRegisteredSnapshot ?? isVatRegistered;
  if (!useVat || gross <= 0) {
    return {
      vatableSales: 0,
      vatAmount: 0,
      vatExemptSales: gross,
      zeroRatedSales: 0,
    };
  }
  const vatableSales = roundInvoiceMoney(gross / 1.12);
  const vatAmount = roundInvoiceMoney(gross - vatableSales);
  return {
    vatableSales,
    vatAmount,
    vatExemptSales: 0,
    zeroRatedSales: 0,
  };
}

function computePosTaxBreakdown(
  sale: ShopSale,
  isVatRegistered: boolean,
): {
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
} {
  const gross = Math.max(0, roundInvoiceMoney(sale.total));
  const hasExplicit =
    sale.vatableAmount != null ||
    sale.vatAmount != null ||
    sale.vatExemptAmount != null ||
    sale.zeroRatedAmount != null;
  if (hasExplicit) {
    return {
      vatableSales: Math.max(0, roundInvoiceMoney(Number(sale.vatableAmount ?? 0))),
      vatAmount: Math.max(0, roundInvoiceMoney(Number(sale.vatAmount ?? sale.tax ?? 0))),
      vatExemptSales: Math.max(0, roundInvoiceMoney(Number(sale.vatExemptAmount ?? 0))),
      zeroRatedSales: Math.max(0, roundInvoiceMoney(Number(sale.zeroRatedAmount ?? 0))),
    };
  }
  if (!isVatRegistered || gross <= 0) {
    return {
      vatableSales: 0,
      vatAmount: 0,
      vatExemptSales: gross,
      zeroRatedSales: 0,
    };
  }
  const vatableSales = roundInvoiceMoney(gross / 1.12);
  const vatAmount = roundInvoiceMoney(gross - vatableSales);
  return {
    vatableSales,
    vatAmount,
    vatExemptSales: 0,
    zeroRatedSales: 0,
  };
}

/**
 * Builds the chronological unified Sales Ledger strictly combining
 * finalized Back-Office Invoices (INV-) and POS Retail Sales (POS{N}-).
 * Quotations (QT- / QUO-) are strictly excluded.
 */
export function buildUnifiedSalesLedgerRows(input: {
  invoices: readonly ShopInvoice[];
  sales: readonly ShopSale[];
  customers?: ReadonlyArray<{ id: string; name?: string; tin?: string }>;
  isVatRegistered: boolean;
}): SalesLedgerRow[] {
  const customerTinById = new Map<string, string>();
  for (const c of input.customers ?? []) {
    if (c.tin?.trim()) customerTinById.set(c.id, formatPhTin(c.tin) || c.tin.trim());
  }

  const rows: SalesLedgerRow[] = [];

  for (const inv of input.invoices) {
    if (!isInvoiceFinancialRecord(inv)) continue;
    const isVoid = inv.status === "Void";
    const dateIso = String(inv.rawIssuedDate ?? inv.issuedDate ?? "").slice(0, 10);
    const sortMs = parseDateMs(inv.rawIssuedDate ?? inv.issuedDate);
    const tax = computeInvoiceTaxBreakdown(inv, input.isVatRegistered);
    const paid = Math.max(0, roundInvoiceMoney(Number(inv.paid ?? 0)));
    const gross = Math.max(0, roundInvoiceMoney(inv.amount));
    const balanceDue = isVoid ? 0 : Math.max(0, roundInvoiceMoney(gross - paid));
    const tin =
      formatPhTin(inv.customerTin) ||
      (inv.customerId ? customerTinById.get(inv.customerId) : "") ||
      "";
    const sourceReference = inv.sourceQuotationNumber?.trim()
      ? `From ${inv.sourceQuotationNumber.trim()}`
      : "Direct Invoice";

    rows.push({
      id: `inv:${inv.id}`,
      sourceId: inv.id,
      dateIso,
      dateLabel: inv.issuedDate || dateIso,
      sortMs,
      docNumber: inv.invoiceNumber,
      channel: "Invoice",
      customerName: inv.customerName || "Customer",
      customerTin: tin,
      sourceReference,
      grossAmount: gross,
      vatableSales: isVoid ? 0 : tax.vatableSales,
      vatAmount: isVoid ? 0 : tax.vatAmount,
      vatExemptSales: isVoid ? 0 : tax.vatExemptSales,
      zeroRatedSales: isVoid ? 0 : tax.zeroRatedSales,
      paymentMethod: inv.paymentMethod?.trim() || (paid > 0 ? "Cash" : "—"),
      paymentStatus: inv.status,
      paidAmount: isVoid ? 0 : paid,
      balanceDue,
      isVoidOrRefunded: isVoid,
      sourceQuotationId: inv.sourceQuotationId ?? null,
      sourceQuotationNumber: inv.sourceQuotationNumber ?? null,
    });
  }

  for (const sale of input.sales) {
    if (isQuotationDocumentNumber(sale.receiptNo)) continue;
    const isRefunded = sale.status === "Refunded";
    const dateIso = String(sale.createdAt ?? "").slice(0, 10);
    const sortMs = parseDateMs(sale.createdAt);
    const terminal = extractTerminalLabel(sale);
    const tax = computePosTaxBreakdown(sale, input.isVatRegistered);
    const gross = Math.max(0, roundInvoiceMoney(sale.total));
    const isUnpaidPos = sale.status === "Pay later";
    const tin =
      formatPhTin(sale.buyerTaxId) ||
      (sale.customerId ? customerTinById.get(sale.customerId) : "") ||
      "";

    rows.push({
      id: `pos:${sale.id}`,
      sourceId: sale.id,
      dateIso,
      dateLabel: sale.timeLabel || dateIso,
      sortMs,
      docNumber: sale.receiptNo,
      channel: "POS",
      customerName: sale.customerName || "Walk-in customer",
      customerTin: tin,
      sourceReference: terminal.label,
      grossAmount: gross,
      vatableSales: isRefunded ? 0 : tax.vatableSales,
      vatAmount: isRefunded ? 0 : tax.vatAmount,
      vatExemptSales: isRefunded ? 0 : tax.vatExemptSales,
      zeroRatedSales: isRefunded ? 0 : tax.zeroRatedSales,
      paymentMethod: sale.method,
      paymentStatus: isRefunded ? "Refunded" : isUnpaidPos ? "Unpaid" : "Paid",
      paidAmount: isRefunded || isUnpaidPos ? 0 : gross,
      balanceDue: isRefunded || !isUnpaidPos ? 0 : gross,
      isVoidOrRefunded: isRefunded,
      terminalId: terminal.terminalId,
    });
  }

  return rows.sort((a, b) => b.sortMs - a.sortMs || b.docNumber.localeCompare(a.docNumber));
}

export function summarizeSalesLedger(rows: readonly SalesLedgerRow[]): SalesLedgerTotals {
  let count = 0;
  let grossTotal = 0;
  let vatableSales = 0;
  let vatAmount = 0;
  let vatExemptSales = 0;
  let zeroRatedSales = 0;
  let paidTotal = 0;
  let balanceDueTotal = 0;

  for (const row of rows) {
    if (row.isVoidOrRefunded) continue;
    count += 1;
    grossTotal += row.grossAmount;
    vatableSales += row.vatableSales;
    vatAmount += row.vatAmount;
    vatExemptSales += row.vatExemptSales;
    zeroRatedSales += row.zeroRatedSales;
    paidTotal += row.paidAmount;
    balanceDueTotal += row.balanceDue;
  }

  return {
    count,
    totalCount: rows.length,
    grossTotal: roundInvoiceMoney(grossTotal),
    vatableSales: roundInvoiceMoney(vatableSales),
    vatAmount: roundInvoiceMoney(vatAmount),
    vatExemptSales: roundInvoiceMoney(vatExemptSales),
    zeroRatedSales: roundInvoiceMoney(zeroRatedSales),
    paidTotal: roundInvoiceMoney(paidTotal),
    balanceDueTotal: roundInvoiceMoney(balanceDueTotal),
  };
}

/**
 * Generates a formula-safe CSV string for the Unified Sales Ledger.
 * All text cells pass through csvTextCell to prevent spreadsheet injection.
 */
export function buildSalesLedgerCsv(rows: readonly SalesLedgerRow[], businessName: string): string {
  const titleLine = [
    csvTextCell("Unified Sales Ledger (INV- & POS Sales — Quotations Excluded)"),
    csvTextCell(businessName || "Business"),
    csvTextCell(new Date().toISOString().slice(0, 10)),
  ].join(",");

  const headers = [
    "Date",
    "Document Number",
    "Channel",
    "Customer Name",
    "Customer TIN",
    "Source / Reference",
    "Gross Amount",
    "VATable Sales",
    "Output VAT",
    "VAT-Exempt Sales",
    "Zero-Rated Sales",
    "Payment Method",
    "Payment Status",
    "Balance Due",
  ]
    .map(csvTextCell)
    .join(",");

  const body = rows.map((row) =>
    [
      csvTextCell(row.dateIso || row.dateLabel),
      csvTextCell(row.docNumber),
      csvTextCell(row.channel),
      csvTextCell(row.customerName),
      csvTextCell(row.customerTin || "—"),
      csvTextCell(row.sourceReference),
      row.grossAmount.toFixed(2),
      row.vatableSales.toFixed(2),
      row.vatAmount.toFixed(2),
      row.vatExemptSales.toFixed(2),
      row.zeroRatedSales.toFixed(2),
      csvTextCell(row.paymentMethod),
      csvTextCell(row.paymentStatus),
      row.balanceDue.toFixed(2),
    ].join(","),
  );

  return `\uFEFF${[titleLine, headers, ...body].join("\n")}`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates a print-ready A4 landscape HTML document suitable for Save-as-PDF
 * from the filtered Unified Sales Ledger rows.
 */
export function buildSalesLedgerPrintHtml(input: {
  rows: readonly SalesLedgerRow[];
  businessName: string;
  businessTin?: string | null;
  currencyCode: string;
  periodLabel?: string;
}): string {
  const totals = summarizeSalesLedger(input.rows);
  const money = (amount: number) => formatCurrency(amount, input.currencyCode);
  const rowsHtml =
    input.rows.length > 0
      ? input.rows
          .map(
            (row) => `<tr${row.isVoidOrRefunded ? ' class="void-row"' : ""}>
              <td class="mono">${escapeHtml(row.dateIso || row.dateLabel)}</td>
              <td class="mono bold">${escapeHtml(row.docNumber)}</td>
              <td>${escapeHtml(row.channel)}</td>
              <td>${escapeHtml(row.customerName)}</td>
              <td class="mono">${escapeHtml(row.customerTin || "—")}</td>
              <td>${escapeHtml(row.sourceReference)}</td>
              <td class="num">${escapeHtml(money(row.grossAmount))}</td>
              <td class="num">${escapeHtml(money(row.vatableSales))}</td>
              <td class="num">${escapeHtml(money(row.vatAmount))}</td>
              <td class="num">${escapeHtml(money(row.vatExemptSales))}</td>
              <td>${escapeHtml(row.paymentMethod)}</td>
              <td>${escapeHtml(row.paymentStatus)}</td>
            </tr>`,
          )
          .join("")
      : `<tr><td colspan="12" style="text-align:center;padding:24px;color:#64748b;">No finalized sales records in this view.</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Unified Sales Ledger — ${escapeHtml(input.businessName || "Business")}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Plus Jakarta Sans', 'Montserrat', sans-serif; color: #0f172a; font-size: 10px; margin: 0; padding: 12px; }
    .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
    .title { font-family: 'Montserrat', 'Plus Jakarta Sans', sans-serif; font-size: 16px; font-weight: 700; }
    .sub { color: #475569; font-size: 10px; margin-top: 2px; }
    .summary { display: flex; gap: 18px; margin-bottom: 10px; font-size: 10px; }
    .summary strong { font-family: monospace; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-size: 9px; text-transform: uppercase; letter-spacing: 0.03em; }
    .num { text-align: right; font-variant-numeric: tabular-nums; font-family: monospace; white-space: nowrap; }
    .mono { font-family: monospace; white-space: nowrap; }
    .bold { font-weight: 700; }
    .void-row { opacity: 0.55; text-decoration: line-through; }
    tfoot td { background: #f8fafc; font-weight: 700; }
    .foot { margin-top: 10px; font-size: 9px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="title">Unified Sales Ledger</div>
      <div class="sub">${escapeHtml(input.businessName || "Business")}${input.businessTin ? ` · TIN: ${escapeHtml(formatPhTin(input.businessTin) || input.businessTin)}` : ""}</div>
    </div>
    <div style="text-align:right;">
      <div class="sub"><strong>Period:</strong> ${escapeHtml(input.periodLabel || "All dates")}</div>
      <div class="sub"><strong>Generated:</strong> ${escapeHtml(new Date().toISOString().slice(0, 10))} · Quotations (QT-) excluded</div>
    </div>
  </div>
  <div class="summary">
    <div>Finalized Docs: <strong>${totals.totalCount}</strong></div>
    <div>Gross Sales: <strong>${escapeHtml(money(totals.grossTotal))}</strong></div>
    <div>VATable Sales: <strong>${escapeHtml(money(totals.vatableSales))}</strong></div>
    <div>Output VAT: <strong>${escapeHtml(money(totals.vatAmount))}</strong></div>
    <div>VAT-Exempt: <strong>${escapeHtml(money(totals.vatExemptSales))}</strong></div>
    <div>Open Balance: <strong>${escapeHtml(money(totals.balanceDueTotal))}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Doc No.</th>
        <th>Channel</th>
        <th>Customer</th>
        <th>TIN</th>
        <th>Source / Ref</th>
        <th class="num">Gross</th>
        <th class="num">VATable</th>
        <th class="num">Output VAT</th>
        <th class="num">Exempt</th>
        <th>Method</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="6">TOTALS (EXCLUDING VOID / REFUNDED)</td>
        <td class="num">${escapeHtml(money(totals.grossTotal))}</td>
        <td class="num">${escapeHtml(money(totals.vatableSales))}</td>
        <td class="num">${escapeHtml(money(totals.vatAmount))}</td>
        <td class="num">${escapeHtml(money(totals.vatExemptSales))}</td>
        <td colspan="2">${totals.count} finalized</td>
      </tr>
    </tfoot>
  </table>
  <div class="foot">
    <span>Covers finalized Back-Office Sales Invoices (INV-) and POS Terminal Sales (POS{N}-).</span>
    <span>Non-financial Quotations (QT-) are strictly excluded from revenue and tax totals.</span>
  </div>
</body>
</html>`;
}
