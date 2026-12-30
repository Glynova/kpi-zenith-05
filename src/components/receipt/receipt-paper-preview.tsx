import { useEffect, useState } from "react";

import { useImageSrc } from "@/components/image-upload";
import {
  getPaymentMethodDisplayLabel,
  getSinglePaymentReferenceLabel,
} from "@/lib/pos-split-payment";
import { formatReceiptPaperMoney } from "@/lib/tax/receipt-template";
import {
  formatReceiptSerialSubline,
  formatReceiptTaxBreakdownLabel,
  resolveReceiptDateTimeLabel,
  resolveReceiptTaxBreakdownLines,
  type ThermalReceiptPayload,
} from "@/lib/thermal-printer";
import { cn } from "@/lib/utils";

export function ReceiptPaperPreview({
  payload,
  compact = false,
  paperWidth,
  reprintCount,
  pendingInvoice,
  className,
}: {
  payload: ThermalReceiptPayload;
  compact?: boolean;
  paperWidth?: "58mm" | "80mm";
  reprintCount?: number;
  pendingInvoice?: boolean;
  className?: string;
}) {
  const effectiveReprintCount = reprintCount ?? payload.reprintCount ?? 0;
  const isPendingInvoice = Boolean(pendingInvoice ?? payload.pendingInvoiceNumber);
  const widthClass =
    paperWidth === "58mm"
      ? "max-w-[260px] p-3 text-[10.5px]"
      : paperWidth === "80mm"
        ? compact
          ? "max-w-[320px] p-4 text-[11px]"
          : "max-w-[340px] p-5 text-xs"
        : compact
          ? "max-w-[300px] p-4 text-[11px]"
          : "max-w-[340px] p-5 text-xs";
  const [logoFailed, setLogoFailed] = useState(false);
  const currency = payload.currencyCode || "PHP";
  const money = (amount: number) => formatReceiptPaperMoney(amount, currency);
  const logoSrc = useImageSrc(payload.logoUrl);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoSrc]);

  const displayName = payload.shopName?.trim() || "My Shop";
  const legalName =
    payload.legalEntityName?.trim() &&
    payload.legalEntityName.trim().toLowerCase() !== displayName.toLowerCase()
      ? payload.legalEntityName.trim()
      : null;

  const addressLines =
    Array.isArray(payload.addressLines) && payload.addressLines.length > 0
      ? payload.addressLines.map((l) => l.trim()).filter(Boolean)
      : payload.shopAddress?.trim()
        ? [payload.shopAddress.trim()]
        : [];

  const statusLabelText = payload.taxStatusLabel?.trim() ?? "";
  const titleText = payload.invoiceTitle?.trim() ?? "";
  const hasNonVatTextSignal =
    /non[\s-]*vat|exempt/i.test(statusLabelText) || /non[\s-]*vat|exempt/i.test(titleText);

  const taxIdLines =
    Array.isArray(payload.taxIdLines) && payload.taxIdLines.length > 0
      ? payload.taxIdLines
          .filter((e) => e.value?.trim())
          .map((e) => `${e.label}: ${e.value.trim()}`)
      : payload.tin?.trim()
        ? [
            `${
              payload.taxStatus === "exempt" || /exempt/i.test(statusLabelText)
                ? "VAT-Exempt TIN"
                : payload.taxStatus === "non_vat" ||
                    payload.isVatRegistered === false ||
                    hasNonVatTextSignal
                  ? "Non-VAT TIN"
                  : payload.taxStatus === "vat_registered"
                    ? "VAT Reg TIN"
                    : "TIN"
            }: ${payload.tin.trim()}`,
          ]
        : [];

  const breakdownLines = resolveReceiptTaxBreakdownLines(payload, payload.showVat !== false);

  const dateLabel = resolveReceiptDateTimeLabel(payload);

  const taxStatusLine =
    payload.taxStatusLabel?.trim() ||
    (payload.taxStatus?.trim()
      ? payload.taxStatus
          .trim()
          .replace(/_/g, " ")
          .replace(/\b\w/g, (c) => c.toUpperCase())
      : "");

  return (
    <div
      className={cn(
        "mx-auto w-full rounded-xl border border-slate-200/90 bg-white font-mono text-slate-900 shadow-xs transition-[max-width,padding] duration-150",
        widthClass,
        className,
      )}
    >
      <div className="space-y-1 border-b border-dashed border-slate-300 pb-3 text-center">
        {logoSrc && !logoFailed && (
          <img
            src={logoSrc}
            alt={`${displayName} logo`}
            height={40}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setLogoFailed(true)}
            className="mx-auto mb-1.5 h-10 w-auto max-w-[120px] rounded object-contain"
          />
        )}
        <p className="font-sans text-sm font-extrabold tracking-tight text-slate-950">
          {displayName}
        </p>
        {legalName && <p className="text-[11px] font-medium text-slate-600">{legalName}</p>}
        {addressLines.map((line, idx) => (
          <p key={idx} className="text-[11px] leading-snug text-slate-600">
            {line}
          </p>
        ))}
        {payload.shopPhone && <p className="text-[11px] text-slate-600">{payload.shopPhone}</p>}
        {taxIdLines.map((line, idx) => (
          <p key={idx} className="text-[11px] font-medium text-slate-700">
            {line}
          </p>
        ))}
        {taxStatusLine && (
          <p className="text-[11px] font-medium text-slate-700">Tax status: {taxStatusLine}</p>
        )}
        {payload.invoiceTitle?.trim() && (
          <p className="pt-1 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-900">
            {payload.invoiceTitle.trim()}
          </p>
        )}
        {effectiveReprintCount > 0 && (
          <p className="pt-0.5 text-[10px] font-bold tracking-[0.14em] text-slate-700">
            REPRINT · COPY #{effectiveReprintCount}
          </p>
        )}
        {isPendingInvoice && (
          <p className="pt-0.5 text-[10px] font-semibold text-amber-800">
            Pending Invoice No. · Will assign on sync
          </p>
        )}
      </div>

      <div className="space-y-1 border-b border-dashed border-slate-300 py-2.5 text-[11px] text-slate-700">
        <div className="flex justify-between gap-2">
          <span>{isPendingInvoice ? "Invoice" : "Receipt"}</span>
          <span className="font-bold tabular-nums text-slate-950">{payload.receiptNo}</span>
        </div>
        {dateLabel && (
          <div className="flex justify-between gap-2">
            <span className="shrink-0">Date &amp; time</span>
            <span className="text-right tabular-nums">{dateLabel}</span>
          </div>
        )}
        {payload.cashierName && (
          <div className="flex justify-between gap-2">
            <span>Cashier</span>
            <span>{payload.cashierName}</span>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <span>Customer</span>
          <span>{payload.customerName || "Walk-in"}</span>
        </div>
        {payload.buyerTaxId?.trim() && (
          <div className="flex justify-between gap-2">
            <span>Buyer Tax ID</span>
            <span className="font-semibold tabular-nums">{payload.buyerTaxId.trim()}</span>
          </div>
        )}
        {payload.discountIdNumber?.trim() && (
          <div className="flex justify-between gap-2">
            <span>Buyer ID No.</span>
            <span className="font-semibold tabular-nums">{payload.discountIdNumber.trim()}</span>
          </div>
        )}
        {(payload.orderTypeLabel || payload.tableLabel) && (
          <div className="flex justify-between gap-2">
            <span>Order</span>
            <span>{[payload.orderTypeLabel, payload.tableLabel].filter(Boolean).join(" · ")}</span>
          </div>
        )}
        {payload.fulfillmentNote?.trim() && (
          <div className="flex justify-between gap-2">
            <span>Note</span>
            <span className="max-w-[65%] text-right break-words">
              {payload.fulfillmentNote.trim()}
            </span>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <span>Payment</span>
          <span>{payload.paymentMethod}</span>
        </div>
      </div>

      <div className="space-y-1.5 border-b border-dashed border-slate-300 py-2.5">
        {payload.items.map((item, idx) => {
          const serialLine = formatReceiptSerialSubline(item.serialNumbers);
          return (
            <div key={idx} className="space-y-0.5">
              <div className="flex justify-between gap-2">
                <span className="font-medium text-slate-900">
                  {item.qty}× {item.name}
                  {item.taxCode?.trim() && (
                    <span className="ml-1.5 inline-block rounded bg-slate-100 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">
                      {item.taxCode.trim()}
                    </span>
                  )}
                </span>
                <span className="font-bold tabular-nums text-slate-950">
                  {money(item.qty * item.price)}
                </span>
              </div>
              {item.qty > 1 && (
                <p className="text-[10px] tabular-nums text-slate-500">{money(item.price)} each</p>
              )}
              {item.note && <p className="text-[10px] text-slate-500">Note: {item.note}</p>}
              {serialLine && (
                <p className="text-[10px] break-words tabular-nums text-slate-500">{serialLine}</p>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-1 py-2.5">
        <div className="flex justify-between gap-2 text-slate-700">
          <span>Subtotal</span>
          <span className="tabular-nums">{money(payload.subtotal)}</span>
        </div>
        {payload.discountAmount > 0 && (
          <div className="flex justify-between gap-2 text-emerald-700">
            <span>{payload.discountLabel || "Discount"}</span>
            <span className="tabular-nums">-{money(payload.discountAmount)}</span>
          </div>
        )}
        {breakdownLines.map((line, idx) => (
          <div key={idx} className="flex justify-between gap-2 text-slate-600">
            <span>{formatReceiptTaxBreakdownLabel(line)}</span>
            <span className="tabular-nums">{money(line.amount)}</span>
          </div>
        ))}
        <div className="mt-1.5 flex justify-between gap-2 border-t border-slate-300 pt-1.5 text-sm font-extrabold text-slate-950">
          <span>TOTAL</span>
          <span className="tabular-nums">{money(payload.total)}</span>
        </div>
        {payload.paymentBreakdown &&
          payload.paymentBreakdown.length > 1 &&
          payload.paymentBreakdown.map((part, idx) => {
            const label = getPaymentMethodDisplayLabel(part.method, part.walletAccountName);
            return (
              <div key={`${part.method}-${idx}`} className="space-y-0.5">
                <div className="flex justify-between gap-2 text-slate-700">
                  <span>{label}</span>
                  <span className="tabular-nums">{money(part.amount)}</span>
                </div>
                {part.reference?.trim() && (
                  <div className="flex justify-between gap-2 text-[10px] text-slate-500">
                    <span>{label} ref</span>
                    <span className="tabular-nums">{part.reference.trim()}</span>
                  </div>
                )}
              </div>
            );
          })}
        {payload.cashGiven !== undefined && payload.cashGiven > 0 && (
          <div className="flex justify-between gap-2 text-slate-600">
            <span>Cash given</span>
            <span className="tabular-nums">{money(payload.cashGiven)}</span>
          </div>
        )}
        {payload.changeGiven !== undefined && payload.changeGiven > 0 && (
          <div className="flex justify-between gap-2 text-slate-600">
            <span>Change</span>
            <span className="tabular-nums">{money(payload.changeGiven)}</span>
          </div>
        )}
        {payload.gcashRef && (
          <div className="flex justify-between gap-2 text-slate-600">
            <span>{getSinglePaymentReferenceLabel(payload.paymentMethod)}</span>
            <span className="tabular-nums">{payload.gcashRef}</span>
          </div>
        )}
      </div>

      {Array.isArray(payload.complianceLines) &&
        payload.complianceLines.map((l) => l.trim()).filter(Boolean).length > 0 && (
          <div className="space-y-0.5 border-t border-dashed border-slate-300 py-2.5 text-center text-[10px] leading-relaxed text-slate-600 tabular-nums">
            {payload.complianceLines
              .map((l) => l.trim())
              .filter(Boolean)
              .map((line, idx) => (
                <p key={idx}>{line}</p>
              ))}
          </div>
        )}

      {payload.legalWording?.trim() && (
        <div className="border-t border-dashed border-slate-300 py-2.5 text-center text-[10px] leading-relaxed text-slate-600">
          {payload.legalWording.trim()}
        </div>
      )}

      {payload.footer?.trim() && (
        <div className="border-t border-dashed border-slate-300 pt-2.5 text-center text-[11px] text-slate-600">
          {payload.footer.trim()}
        </div>
      )}
    </div>
  );
}
