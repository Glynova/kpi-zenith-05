import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Mail, Send, X } from "lucide-react";
import { toast } from "sonner";

import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import { buildReceiptMailtoUrl } from "@/lib/receipt-email";
import { sendReceiptEmail } from "@/lib/receipt-email.functions";
import type { ShopCustomer, ShopSale } from "@/lib/shop-store";
import { buildReceiptPlainText, type ThermalReceiptPayload } from "@/lib/thermal-printer";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SendReceiptModal({
  open,
  sale,
  receiptPayload,
  customers,
  businessId,
  formatPhp,
  onSaveCustomerEmail,
  onSentSuccess,
  onClose,
}: {
  open: boolean;
  sale: ShopSale;
  receiptPayload: ThermalReceiptPayload;
  customers: ShopCustomer[];
  businessId: string | null;
  formatPhp: (amount: number) => string;
  onSaveCustomerEmail: (customerId: string, email: string) => Promise<void>;
  onSentSuccess: (email: string) => void;
  onClose: () => void;
}) {
  const matchedInitialCustomerId = useMemo(() => {
    if (sale.customerId && customers.some((c) => c.id === sale.customerId)) {
      return sale.customerId;
    }
    if (sale.customerName && sale.customerName !== "Walk-in") {
      const found = customers.find(
        (c) => c.name.trim().toLowerCase() === sale.customerName.trim().toLowerCase(),
      );
      if (found) return found.id;
    }
    return "";
  }, [customers, sale.customerId, sale.customerName]);

  const [selectedCustomerId, setSelectedCustomerId] = useState(matchedInitialCustomerId);
  const [recipientEmail, setRecipientEmail] = useState(
    sale.customerEmail ?? customers.find((c) => c.id === matchedInitialCustomerId)?.email ?? "",
  );
  const [saveToCustomer, setSaveToCustomer] = useState(true);
  const [sending, setSending] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedCustomerId(matchedInitialCustomerId);
    const initialEmail =
      sale.customerEmail || customers.find((c) => c.id === matchedInitialCustomerId)?.email || "";
    setRecipientEmail(initialEmail);
    setSaveToCustomer(true);
    setFallbackMode(false);
  }, [open, matchedInitialCustomerId, sale.customerEmail, customers]);

  if (!open) return null;

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? null;
  const trimmedEmail = recipientEmail.trim();
  const emailValid = EMAIL_RE.test(trimmedEmail);
  const shouldOfferSave =
    !!selectedCustomer &&
    emailValid &&
    trimmedEmail.toLowerCase() !== (selectedCustomer.email ?? "").trim().toLowerCase();

  const itemCount = sale.items.reduce((sum, item) => sum + item.qty, 0);

  function handleSelectCustomer(nextId: string) {
    setSelectedCustomerId(nextId);
    setFallbackMode(false);
    const cust = customers.find((c) => c.id === nextId);
    if (cust?.email) {
      setRecipientEmail(cust.email);
    } else if (nextId) {
      setRecipientEmail("");
    }
  }

  async function persistCustomerEmailIfWanted() {
    if (!shouldOfferSave || !saveToCustomer || !selectedCustomer) return;
    await onSaveCustomerEmail(selectedCustomer.id, trimmedEmail).catch(() => {});
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!emailValid) {
      toast.error("Please enter a valid customer email address.");
      return;
    }

    setSending(true);
    try {
      await persistCustomerEmailIfWanted();

      if (!businessId) {
        setFallbackMode(true);
        return;
      }

      const result = await sendReceiptEmail({
        data: {
          businessId,
          recipientEmail: trimmedEmail,
          receiptNo: receiptPayload.receiptNo,
          ...(receiptPayload.countryCode ? { countryCode: receiptPayload.countryCode } : {}),
          ...(receiptPayload.invoiceTitle ? { invoiceTitle: receiptPayload.invoiceTitle } : {}),
          shopName: receiptPayload.shopName,
          ...(receiptPayload.legalEntityName
            ? { legalEntityName: receiptPayload.legalEntityName }
            : {}),
          shopAddress: receiptPayload.shopAddress,
          ...(receiptPayload.addressLines?.length
            ? { addressLines: receiptPayload.addressLines }
            : {}),
          shopPhone: receiptPayload.shopPhone,
          tin: receiptPayload.tin,
          ...(receiptPayload.taxIdLines?.length ? { taxIdLines: receiptPayload.taxIdLines } : {}),
          ...(receiptPayload.taxBreakdown?.length
            ? { taxBreakdown: receiptPayload.taxBreakdown }
            : {}),
          createdAt: receiptPayload.createdAt,
          timeLabel: receiptPayload.timeLabel,
          cashierName: receiptPayload.cashierName,
          customerName: selectedCustomer?.name || receiptPayload.customerName,
          paymentMethod: receiptPayload.paymentMethod,
          items: receiptPayload.items.map((it) => ({
            name: it.name,
            qty: it.qty,
            price: it.price,
            ...(it.note ? { note: it.note } : {}),
          })),
          subtotal: receiptPayload.subtotal,
          ...(receiptPayload.discountLabel ? { discountLabel: receiptPayload.discountLabel } : {}),
          discountAmount: receiptPayload.discountAmount,
          total: receiptPayload.total,
          ...(receiptPayload.cashGiven !== undefined
            ? { cashGiven: receiptPayload.cashGiven }
            : {}),
          ...(receiptPayload.changeGiven !== undefined
            ? { changeGiven: receiptPayload.changeGiven }
            : {}),
          ...(receiptPayload.gcashRef ? { gcashRef: receiptPayload.gcashRef } : {}),
          currencyCode: receiptPayload.currencyCode || "PHP",
          showVat: receiptPayload.showVat,
          ...(receiptPayload.footer ? { footer: receiptPayload.footer } : {}),
        },
      });

      if (result.sent) {
        onSentSuccess(trimmedEmail);
        onClose();
        return;
      }

      if (result.reason === "not_configured") {
        setFallbackMode(true);
        return;
      }

      toast.error(result.message || "Could not send email receipt.");
      setFallbackMode(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send receipt email.");
      setFallbackMode(true);
    } finally {
      setSending(false);
    }
  }

  async function handleCopyReceipt() {
    try {
      await navigator.clipboard.writeText(buildReceiptPlainText(receiptPayload));
      toast.success("Receipt text copied to clipboard");
    } catch {
      toast.error("Could not copy receipt text.");
    }
  }

  const mailtoUrl = emailValid ? buildReceiptMailtoUrl(trimmedEmail, receiptPayload) : undefined;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#08122F]/55 p-4 backdrop-blur-xs sm:items-center">
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-foreground">Send receipt</h2>
            <p className="mt-0.5 text-xs font-medium text-muted-foreground">
              Receipt {sale.receiptNo} · {itemCount} {itemCount === 1 ? "item" : "items"} ·{" "}
              <span className="tabular-nums font-bold text-foreground">
                {formatPhp(sale.total)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
          >
            <X className="size-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <GroupCard className="space-y-3 p-4">
            {customers.length > 0 && (
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Saved customer (optional)
                </label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => handleSelectCustomer(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-medium text-foreground"
                >
                  <option value="">Walk-in / enter email manually</option>
                  {customers.map((cust) => (
                    <option key={cust.id} value={cust.id}>
                      {cust.name}
                      {cust.email ? ` (${cust.email})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Customer email</label>
              <input
                type="email"
                autoFocus
                value={recipientEmail}
                onChange={(e) => {
                  setRecipientEmail(e.target.value);
                  setFallbackMode(false);
                }}
                placeholder="customer@email.com"
                className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            {shouldOfferSave && (
              <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={saveToCustomer}
                  onChange={(e) => setSaveToCustomer(e.target.checked)}
                  className="size-4 rounded border-border accent-primary"
                />
                <span>Save email to {selectedCustomer.name}&apos;s profile</span>
              </label>
            )}
          </GroupCard>

          {fallbackMode ? (
            <div className="space-y-3 rounded-2xl bg-muted/80 p-4 text-left ring-1 ring-border">
              <p className="text-xs font-semibold leading-relaxed text-foreground">
                Direct email sending needs a server email key (RESEND_API_KEY). You can send this
                receipt right away using your device&apos;s email app or copy it below.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                {mailtoUrl && (
                  <a
                    href={mailtoUrl}
                    onClick={() => {
                      onSentSuccess(trimmedEmail);
                      onClose();
                    }}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm hover:opacity-95"
                  >
                    <Mail className="size-4 shrink-0" />
                    <span>Open email app</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopyReceipt()}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-card px-4 text-sm font-bold text-foreground ring-1 ring-border hover:bg-muted"
                >
                  <Copy className="size-4 shrink-0" />
                  <span>Copy receipt</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <PrimaryButton type="submit" disabled={sending || !emailValid}>
                {sending ? (
                  <span>Sending...</span>
                ) : (
                  <>
                    <Send className="size-4 shrink-0" />
                    <span>Send receipt</span>
                  </>
                )}
              </PrimaryButton>
            </div>
          )}

          {!fallbackMode && emailValid && (
            <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
              <a
                href={mailtoUrl}
                onClick={() => {
                  void persistCustomerEmailIfWanted();
                  onSentSuccess(trimmedEmail);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline dark:text-blue-300"
              >
                <Mail className="size-3.5" />
                <span>Use device email app instead</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopyReceipt()}
                className="inline-flex items-center gap-1 font-semibold hover:text-foreground"
              >
                <Check className="size-3.5 opacity-0" />
                <Copy className="size-3.5" />
                <span>Copy text</span>
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
