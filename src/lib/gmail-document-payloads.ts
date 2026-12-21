import { formatCurrency } from "@/lib/format";
import {
  buildEmployeePayslipEmailHtml,
  buildEmployeePayslipPlainText,
  type EnrichedPayslipRow,
} from "@/lib/payroll-statutory";
import { formatDateRangeLabel } from "@/lib/payslip";
import {
  buildPurchaseOrderEmailPayload,
  buildPurchaseOrderPrintHtml,
  type PurchaseOrderPrintable,
} from "@/lib/po-workflow";
import { buildReceiptEmailHtml, buildReceiptEmailSubject } from "@/lib/receipt-email";
import type { ShopInvoice } from "@/lib/shop-store";
import { buildReceiptPlainText, type ThermalReceiptPayload } from "@/lib/thermal-printer";

export type GmailDocumentPayload = {
  to: string;
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  documentLabel: string;
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return ch;
    }
  });
}

export function buildReceiptGmailPayload(
  receipt: ThermalReceiptPayload,
  recipientEmail?: string | null,
): GmailDocumentPayload {
  return {
    to: String(recipientEmail ?? "").trim(),
    subject: buildReceiptEmailSubject(receipt.receiptNo, receipt.shopName),
    bodyText: buildReceiptPlainText(receipt),
    bodyHtml: buildReceiptEmailHtml(receipt),
    documentLabel: `Receipt ${receipt.receiptNo}`,
  };
}

export function buildInvoiceGmailPayload(input: {
  invoice: ShopInvoice;
  customerEmail?: string | null;
  businessName: string;
  businessAddress?: string | null;
  businessPhone?: string | null;
  businessTin?: string | null;
  currencyCode: string;
}): GmailDocumentPayload {
  const { invoice, businessName, businessAddress, businessPhone, businessTin, currencyCode } =
    input;
  const isQuotation = invoice.status === "Quotation";
  const docType = isQuotation ? "Quotation" : "Invoice";
  const money = (amount: number) => formatCurrency(amount, currencyCode);
  const balanceDue = Math.max(0, invoice.amount - (invoice.paid ?? 0));

  const subject = `${docType} ${invoice.invoiceNumber} from ${businessName || "Our Shop"}`;

  const textLines: string[] = [
    `${docType} ${invoice.invoiceNumber}`,
    `From: ${businessName || "Our Shop"}`,
    ...(businessAddress?.trim() ? [`Address: ${businessAddress.trim()}`] : []),
    ...(businessPhone?.trim() ? [`Phone: ${businessPhone.trim()}`] : []),
    ...(businessTin?.trim() ? [`TIN: ${businessTin.trim()}`] : []),
    "",
    `Bill to: ${invoice.customerName}`,
    ...(invoice.customerTin?.trim() ? [`Customer TIN: ${invoice.customerTin.trim()}`] : []),
    `Status: ${invoice.status}`,
    `Issued: ${invoice.issuedDate}`,
    `Due date: ${invoice.dueDate}`,
    "",
    "Items:",
    ...invoice.items.map((item) => {
      const unitPart = item.unit ? ` ${item.unit}` : "";
      const lineTotal = item.qty * item.price;
      return `- ${item.name} (${item.qty}${unitPart} × ${money(item.price)}) = ${money(lineTotal)}`;
    }),
    "",
    `Total: ${money(invoice.amount)}`,
    ...(!isQuotation && (invoice.paid ?? 0) > 0
      ? [`Paid: ${money(invoice.paid ?? 0)}`, `Balance due: ${money(balanceDue)}`]
      : []),
    ...(invoice.note?.trim() ? ["", `Note: ${invoice.note.trim()}`] : []),
    "",
    "Thank you for your business!",
  ];

  const rowsHtml = invoice.items
    .map((item) => {
      const unitPart = item.unit ? ` ${escapeHtml(item.unit)}` : "";
      const lineTotal = item.qty * item.price;
      return `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;">
          <div style="font-weight:600;">${escapeHtml(item.name)}</div>
          <div style="color:#64748b;font-size:12px;">${escapeHtml(item.qty)}${unitPart} &times; ${escapeHtml(money(item.price))}</div>
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;font-weight:700;text-align:right;white-space:nowrap;vertical-align:top;">
          ${escapeHtml(money(lineTotal))}
        </td>
      </tr>`;
    })
    .join("");

  const bodyHtml = `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0b1530;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:16px;border:1px solid #e4e8f2;padding:28px;" cellspacing="0" cellpadding="0">
          <tr>
            <td style="padding-bottom:16px;border-bottom:2px solid #0b1530;">
              <div style="font-size:20px;font-weight:800;color:#0b1530;">${escapeHtml(businessName || "Our Shop")}</div>
              ${businessAddress?.trim() ? `<div style="margin-top:2px;font-size:12px;color:#59627e;">${escapeHtml(businessAddress.trim())}</div>` : ""}
              ${businessPhone?.trim() ? `<div style="margin-top:2px;font-size:12px;color:#59627e;">${escapeHtml(businessPhone.trim())}</div>` : ""}
              ${businessTin?.trim() ? `<div style="margin-top:2px;font-size:12px;color:#59627e;">TIN: ${escapeHtml(businessTin.trim())}</div>` : ""}
              <div style="margin-top:12px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#2a57f5;">
                ${escapeHtml(docType)} &middot; ${escapeHtml(invoice.invoiceNumber)}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 0;font-size:13px;color:#334155;border-bottom:1px dashed #cbd5e1;">
              <table width="100%" cellspacing="0" cellpadding="3">
                <tr><td>Bill to</td><td align="right" style="font-weight:700;color:#0b1530;">${escapeHtml(invoice.customerName)}</td></tr>
                ${invoice.customerTin?.trim() ? `<tr><td>Customer TIN</td><td align="right">${escapeHtml(invoice.customerTin.trim())}</td></tr>` : ""}
                <tr><td>Status</td><td align="right">${escapeHtml(invoice.status)}</td></tr>
                <tr><td>Issued</td><td align="right">${escapeHtml(invoice.issuedDate)}</td></tr>
                <tr><td>Due date</td><td align="right">${escapeHtml(invoice.dueDate)}</td></tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 0;">
              <table width="100%" cellspacing="0" cellpadding="0">${rowsHtml}</table>
            </td>
          </tr>
          <tr>
            <td style="padding-top:14px;font-size:14px;color:#0b1530;">
              <table width="100%" cellspacing="0" cellpadding="3">
                <tr>
                  <td style="font-size:16px;font-weight:800;">Total</td>
                  <td align="right" style="font-size:16px;font-weight:800;color:#2a57f5;">${escapeHtml(money(invoice.amount))}</td>
                </tr>
                ${
                  !isQuotation && (invoice.paid ?? 0) > 0
                    ? `<tr><td style="font-size:13px;color:#047857;">Paid</td><td align="right" style="font-size:13px;color:#047857;">${escapeHtml(money(invoice.paid ?? 0))}</td></tr>
                       <tr><td style="font-size:13px;font-weight:700;">Balance due</td><td align="right" style="font-size:13px;font-weight:700;">${escapeHtml(money(balanceDue))}</td></tr>`
                    : ""
                }
              </table>
            </td>
          </tr>
          ${
            invoice.note?.trim()
              ? `<tr><td style="padding-top:16px;border-top:1px dashed #cbd5e1;font-size:12px;color:#475569;"><strong>Note:</strong> ${escapeHtml(invoice.note.trim())}</td></tr>`
              : ""
          }
          <tr>
            <td style="padding-top:18px;text-align:center;font-size:12px;color:#64748b;">
              Thank you for your business!
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    to: String(input.customerEmail ?? "").trim(),
    subject,
    bodyText: textLines.join("\n"),
    bodyHtml,
    documentLabel: `${docType} ${invoice.invoiceNumber}`,
  };
}

export function buildPurchaseOrderGmailPayload(input: {
  po: PurchaseOrderPrintable;
  businessName: string;
  businessAddress?: string | null;
  businessPhone?: string | null;
  businessEmail?: string | null;
  businessLogoUrl?: string | null;
  currencyCode: string;
}): GmailDocumentPayload {
  const payload = buildPurchaseOrderEmailPayload(input.po, input.businessName, input.currencyCode);
  const bodyHtml = buildPurchaseOrderPrintHtml({
    po: input.po,
    businessName: input.businessName,
    businessAddress: input.businessAddress ?? undefined,
    businessPhone: input.businessPhone ?? undefined,
    businessEmail: input.businessEmail ?? undefined,
    businessLogoUrl: input.businessLogoUrl ?? undefined,
    currencyCode: input.currencyCode,
  });
  return {
    to: payload.to,
    subject: payload.subject,
    bodyText: payload.bodyText,
    bodyHtml,
    documentLabel: `PO ${input.po.poNumber}`,
  };
}

export function buildPayslipGmailPayload(input: {
  row: EnrichedPayslipRow;
  businessName: string;
  businessAddress?: string | null;
  businessTin?: string | null;
  currencyCode: string;
  startDate: string;
  endDate: string;
}): GmailDocumentPayload {
  const periodLabel = formatDateRangeLabel(input.startDate, input.endDate);
  const subject = `Payslip (${periodLabel}) — ${input.businessName || "Payroll"}`;
  const bodyText = buildEmployeePayslipPlainText({
    row: input.row,
    businessName: input.businessName,
    currency: input.currencyCode,
    startDate: input.startDate,
    endDate: input.endDate,
  });
  const bodyHtml = buildEmployeePayslipEmailHtml({
    row: input.row,
    businessName: input.businessName,
    businessAddress: input.businessAddress ?? null,
    businessTin: input.businessTin ?? null,
    currency: input.currencyCode,
    startDate: input.startDate,
    endDate: input.endDate,
  });
  return {
    to: String(input.row.email ?? "").trim(),
    subject,
    bodyText,
    bodyHtml,
    documentLabel: `Payslip · ${input.row.name}`,
  };
}

export type StatementGmailEntry = {
  title: string;
  dateLabel: string;
  amount: number;
  unpaid: boolean;
};

export function buildStatementGmailPayload(input: {
  customerName: string;
  customerEmail?: string | null;
  balanceOwed: number;
  daysOverdue?: number;
  businessName: string;
  currencyCode: string;
  entries: StatementGmailEntry[];
}): GmailDocumentPayload {
  const shopName = input.businessName.trim() || "Our Shop";
  const money = (amount: number) => formatCurrency(amount, input.currencyCode);
  const daysOverdue = Math.max(0, Math.floor(input.daysOverdue ?? 0));
  const statusLine =
    daysOverdue > 0
      ? `${daysOverdue} day${daysOverdue === 1 ? "" : "s"} overdue`
      : input.balanceOwed > 0
        ? "Balance due"
        : "Settled";

  const subject = `Statement for ${input.customerName} — ${shopName}`;

  const entryLines =
    input.entries.length === 0
      ? ["No transactions recorded yet."]
      : input.entries.map((entry) => {
          const tag = entry.unpaid ? " [Unpaid]" : "";
          return `- ${entry.title} (${entry.dateLabel}): ${money(entry.amount)}${tag}`;
        });

  const textLines: string[] = [
    `Hi ${input.customerName},`,
    "",
    `Here is your latest account statement from ${shopName}.`,
    "",
    `Balance owed: ${input.balanceOwed > 0 ? money(input.balanceOwed) : `${money(0)} (Paid up)`}`,
    `Status: ${statusLine}`,
    "",
    "Transactions:",
    ...entryLines,
    "",
    "Please let us know if you have any questions about this statement.",
    "",
    `Thank you,`,
    shopName,
  ];

  return {
    to: String(input.customerEmail ?? "").trim(),
    subject,
    bodyText: textLines.join("\n"),
    bodyHtml: null,
    documentLabel: `Statement · ${input.customerName}`,
  };
}
