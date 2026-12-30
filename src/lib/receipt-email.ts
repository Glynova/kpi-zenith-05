import { formatCurrency } from "@/lib/format";
import {
  getPaymentMethodDisplayLabel,
  getSinglePaymentReferenceLabel,
} from "@/lib/pos-split-payment";
import {
  buildReceiptPlainText,
  formatReceiptSerialSubline,
  formatReceiptTaxBreakdownLabel,
  resolveReceiptDateTimeLabel,
  resolveReceiptTaxBreakdownLines,
  type ThermalReceiptPayload,
} from "@/lib/thermal-printer";

function escHtml(value: unknown): string {
  return String(value ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
  );
}

export function isReceiptEmailAuthorized(
  role: string | null | undefined,
  savedCustomerEmail: string | null | undefined,
  recipientEmail: string,
): boolean {
  const allowedRoles = ["owner", "admin", "manager", "cashier"];
  const saved = savedCustomerEmail?.trim().toLowerCase();
  return (
    allowedRoles.includes(role ?? "") && !!saved && saved === recipientEmail.trim().toLowerCase()
  );
}

export function buildReceiptEmailSubject(receiptNo: string, shopName?: string): string {
  const store = shopName?.trim() || "My Shop";
  return `Your receipt ${receiptNo} from ${store}`;
}

export function buildReceiptEmailHtml(receipt: ThermalReceiptPayload): string {
  const currency = receipt.currencyCode || "PHP";
  const money = (amount: number) => escHtml(formatCurrency(amount, currency));
  const dateLabel = resolveReceiptDateTimeLabel(receipt);

  const legalName =
    receipt.legalEntityName?.trim() &&
    receipt.legalEntityName.trim().toLowerCase() !== (receipt.shopName || "").trim().toLowerCase()
      ? receipt.legalEntityName.trim()
      : null;

  const addressLines =
    Array.isArray(receipt.addressLines) && receipt.addressLines.length > 0
      ? receipt.addressLines.map((l) => l.trim()).filter(Boolean)
      : receipt.shopAddress?.trim()
        ? [receipt.shopAddress.trim()]
        : [];

  const statusLabelText = receipt.taxStatusLabel?.trim() ?? "";
  const titleText = receipt.invoiceTitle?.trim() ?? "";
  const hasNonVatTextSignal =
    /non[\s-]*vat|exempt/i.test(statusLabelText) || /non[\s-]*vat|exempt/i.test(titleText);

  const taxIdLines =
    Array.isArray(receipt.taxIdLines) && receipt.taxIdLines.length > 0
      ? receipt.taxIdLines
          .filter((e) => e.value?.trim())
          .map((e) => `${e.label}: ${e.value.trim()}`)
      : receipt.tin?.trim()
        ? [
            `${
              receipt.taxStatus === "exempt" || /exempt/i.test(statusLabelText)
                ? "VAT-Exempt TIN"
                : receipt.taxStatus === "non_vat" ||
                    receipt.isVatRegistered === false ||
                    hasNonVatTextSignal
                  ? "Non-VAT TIN"
                  : receipt.taxStatus === "vat_registered"
                    ? "VAT Reg TIN"
                    : "TIN"
            }: ${receipt.tin.trim()}`,
          ]
        : [];

  const breakdownLines = resolveReceiptTaxBreakdownLines(receipt, receipt.showVat !== false);

  const taxStatusLine =
    receipt.taxStatusLabel?.trim() ||
    (receipt.taxStatus?.trim()
      ? receipt.taxStatus
          .trim()
          .replace(/_/g, " ")
          .replace(/\b\w/g, (c) => c.toUpperCase())
      : "");

  const itemRows = receipt.items
    .map((item) => {
      const serialLine = formatReceiptSerialSubline(item.serialNumbers);
      return `<tr>
        <td style="padding:10px 0;border-bottom:1px dashed #e2e8f0;color:#0f172a;font-size:14px;">
          <div style="font-weight:600;">${escHtml(item.qty)} &times; ${escHtml(item.name)}${
            item.taxCode?.trim()
              ? ` <span style="display:inline-block;margin-left:4px;padding:1px 5px;border-radius:4px;background:#f1f5f9;color:#475569;font-size:10px;font-weight:700;vertical-align:middle;">${escHtml(item.taxCode.trim())}</span>`
              : ""
          }</div>
          ${item.qty > 1 ? `<div style="color:#64748b;font-size:12px;">${money(item.price)} each</div>` : ""}
          ${item.note ? `<div style="color:#64748b;font-size:12px;">Note: ${escHtml(item.note)}</div>` : ""}
          ${serialLine ? `<div style="color:#64748b;font-size:12px;word-break:break-word;">${escHtml(serialLine)}</div>` : ""}
        </td>
        <td style="padding:10px 0;border-bottom:1px dashed #e2e8f0;color:#0f172a;font-size:14px;font-weight:700;text-align:right;white-space:nowrap;vertical-align:top;">
          ${money(item.qty * item.price)}
        </td>
      </tr>`;
    })
    .join("");

  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#f4f6fb;font-family:'Plus Jakarta Sans','Montserrat',sans-serif;color:#0b1530;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border-radius:20px;border:1px solid #e4e8f2;padding:28px;" cellspacing="0" cellpadding="0">
          <tr>
            <td style="text-align:center;padding-bottom:16px;border-bottom:1px dashed #cbd5e1;">
              <div style="font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:20px;font-weight:700;color:#0b1530;">${escHtml(receipt.shopName || "My Shop")}</div>
              ${legalName ? `<div style="margin-top:2px;font-size:12px;color:#59627e;">${escHtml(legalName)}</div>` : ""}
              ${addressLines.map((line) => `<div style="margin-top:3px;font-size:12px;color:#59627e;">${escHtml(line)}</div>`).join("")}
              ${receipt.shopPhone ? `<div style="margin-top:2px;font-size:12px;color:#59627e;">${escHtml(receipt.shopPhone)}</div>` : ""}
              ${taxIdLines.map((line) => `<div style="margin-top:2px;font-size:12px;color:#59627e;">${escHtml(line)}</div>`).join("")}
              ${taxStatusLine ? `<div style="margin-top:2px;font-size:12px;color:#59627e;">Tax status: ${escHtml(taxStatusLine)}</div>` : ""}
              ${receipt.invoiceTitle?.trim() ? `<div style="margin-top:8px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0b1530;">${escHtml(receipt.invoiceTitle.trim())}</div>` : ""}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 0;border-bottom:1px dashed #cbd5e1;font-size:13px;color:#334155;">
              <table width="100%" cellspacing="0" cellpadding="2">
                <tr><td>Receipt</td><td align="right" style="font-weight:700;color:#0b1530;">${escHtml(receipt.receiptNo)}</td></tr>
                <tr><td>Date &amp; time</td><td align="right" style="font-variant-numeric:tabular-nums;">${escHtml(dateLabel)}</td></tr>
                ${receipt.cashierName ? `<tr><td>Cashier</td><td align="right">${escHtml(receipt.cashierName)}</td></tr>` : ""}
                <tr><td>Customer</td><td align="right">${escHtml(receipt.customerName || "Walk-in")}</td></tr>
                ${
                  receipt.buyerTaxId?.trim()
                    ? `<tr><td>Buyer Tax ID</td><td align="right" style="font-weight:600;">${escHtml(receipt.buyerTaxId.trim())}</td></tr>`
                    : ""
                }
                ${
                  receipt.discountIdNumber?.trim()
                    ? `<tr><td>Buyer ID No.</td><td align="right" style="font-weight:600;">${escHtml(receipt.discountIdNumber.trim())}</td></tr>`
                    : ""
                }
                ${
                  receipt.orderTypeLabel || receipt.tableLabel
                    ? `<tr><td>Order</td><td align="right">${escHtml(
                        [receipt.orderTypeLabel, receipt.tableLabel].filter(Boolean).join(" · "),
                      )}</td></tr>`
                    : ""
                }
                ${
                  receipt.fulfillmentNote?.trim()
                    ? `<tr><td>Note</td><td align="right">${escHtml(receipt.fulfillmentNote.trim())}</td></tr>`
                    : ""
                }
                <tr><td>Payment</td><td align="right">${escHtml(receipt.paymentMethod)}</td></tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 0;">
              <table width="100%" cellspacing="0" cellpadding="0">${itemRows}</table>
            </td>
          </tr>
          <tr>
            <td style="padding-top:14px;font-size:13px;color:#334155;">
              <table width="100%" cellspacing="0" cellpadding="3">
                <tr><td>Subtotal</td><td align="right">${money(receipt.subtotal)}</td></tr>
                ${
                  receipt.discountAmount > 0
                    ? `<tr><td style="color:#047857;">${escHtml(receipt.discountLabel || "Discount")}</td><td align="right" style="color:#047857;">-${money(receipt.discountAmount)}</td></tr>`
                    : ""
                }
                ${breakdownLines
                  .map(
                    (line) =>
                      `<tr style="color:#64748b;"><td>${escHtml(formatReceiptTaxBreakdownLabel(line))}</td><td align="right">${money(line.amount)}</td></tr>`,
                  )
                  .join("")}
                <tr>
                  <td style="padding-top:10px;border-top:2px solid #0b1530;font-size:16px;font-weight:700;color:#0b1530;">TOTAL</td>
                  <td align="right" style="padding-top:10px;border-top:2px solid #0b1530;font-size:16px;font-weight:700;color:#2a57f5;">${money(receipt.total)}</td>
                </tr>
                ${
                  receipt.paymentBreakdown && receipt.paymentBreakdown.length > 1
                    ? receipt.paymentBreakdown
                        .map((part) => {
                          const label = getPaymentMethodDisplayLabel(
                            part.method,
                            part.walletAccountName,
                          );
                          const refRow = part.reference?.trim()
                            ? `<tr style="color:#64748b;"><td>${escHtml(label)} ref</td><td align="right">${escHtml(part.reference.trim())}</td></tr>`
                            : "";
                          return `<tr><td>${escHtml(label)}</td><td align="right">${money(part.amount)}</td></tr>${refRow}`;
                        })
                        .join("")
                    : ""
                }
                ${
                  receipt.cashGiven !== undefined && receipt.cashGiven > 0
                    ? `<tr><td>Cash given</td><td align="right">${money(receipt.cashGiven)}</td></tr>`
                    : ""
                }
                ${
                  receipt.changeGiven !== undefined && receipt.changeGiven > 0
                    ? `<tr><td>Change</td><td align="right">${money(receipt.changeGiven)}</td></tr>`
                    : ""
                }
                ${
                  receipt.gcashRef
                    ? `<tr style="color:#64748b;"><td>${escHtml(getSinglePaymentReferenceLabel(receipt.paymentMethod))}</td><td align="right">${escHtml(receipt.gcashRef)}</td></tr>`
                    : ""
                }
              </table>
            </td>
          </tr>
          ${
            (receipt.complianceLines ?? []).map((l) => l.trim()).filter(Boolean).length > 0
              ? `<tr><td style="padding-top:14px;border-top:1px dashed #cbd5e1;text-align:center;font-size:11px;line-height:1.5;color:#59627e;">${(
                  receipt.complianceLines ?? []
                )
                  .map((l) => l.trim())
                  .filter(Boolean)
                  .map((l) => escHtml(l))
                  .join("<br />")}</td></tr>`
              : ""
          }
          ${
            receipt.legalWording?.trim()
              ? `<tr><td style="padding-top:14px;border-top:1px dashed #cbd5e1;text-align:center;font-size:11px;color:#59627e;">${escHtml(receipt.legalWording.trim())}</td></tr>`
              : ""
          }
          ${
            receipt.footer?.trim()
              ? `<tr><td style="padding-top:14px;border-top:1px dashed #cbd5e1;text-align:center;font-size:12px;color:#59627e;">${escHtml(receipt.footer.trim())}</td></tr>`
              : ""
          }
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildReceiptMailtoUrl(
  recipientEmail: string,
  receipt: ThermalReceiptPayload,
): string {
  const subject = buildReceiptEmailSubject(receipt.receiptNo, receipt.shopName);
  const fullText = buildReceiptPlainText(receipt);
  const body =
    fullText.length > 1750 ? `${fullText.slice(0, 1720)}\n...(receipt truncated)` : fullText;
  return `mailto:${encodeURIComponent(recipientEmail.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
