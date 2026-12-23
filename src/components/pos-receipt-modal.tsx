import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Mail, Send, X } from "lucide-react";
import { toast } from "sonner";

import { GmailComposeDialog } from "@/components/gmail/gmail-compose-dialog";
import { GmailWebDraftLink } from "@/components/gmail/gmail-web-draft-link";
import { GroupCard, PrimaryButton } from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { buildReceiptGmailPayload } from "@/lib/gmail-document-payloads";
import { buildReceiptMailtoUrl } from "@/lib/receipt-email";
import { sendReceiptEmail } from "@/lib/receipt-email.functions";
import type { ShopCustomer, ShopSale } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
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
  const { isReadOnly } = useWorkspaceWriteAccess();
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
  const [gmailOpen, setGmailOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedCustomerId(matchedInitialCustomerId);
    const initialEmail =
      sale.customerEmail || customers.find((c) => c.id === matchedInitialCustomerId)?.email || "";
    setRecipientEmail(initialEmail);
    setSaveToCustomer(true);
    setFallbackMode(false);
    setGmailOpen(false);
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
    if (isReadOnly || !shouldOfferSave || !saveToCustomer || !selectedCustomer) return;
    await onSaveCustomerEmail(selectedCustomer.id, trimmedEmail).catch(() => {});
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error("Renew in Billing to send receipt emails from Daraven.");
      return;
    }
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
          saleId: sale.id,
          recipientEmail: trimmedEmail,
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
  const gmailPayload = buildReceiptGmailPayload(receiptPayload, trimmedEmail);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
        />
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold text-foreground">Send receipt</h2>
            <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
              Receipt {sale.receiptNo} · {itemCount} {itemCount === 1 ? "item" : "items"} ·{" "}
              <span className="tabular-nums font-bold text-foreground">
                {formatPhp(sale.total)}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
          >
            <X className="size-5" />
          </button>
        </div>

        <ReadOnlyUpgradeNotice
          actionLabel="send receipt emails or save customer profiles"
          className="mb-3"
        />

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
                  disabled={isReadOnly}
                  checked={isReadOnly ? false : saveToCustomer}
                  onChange={(e) => setSaveToCustomer(e.target.checked)}
                  className="size-4 rounded border-border accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                />
                <span>Save email to {selectedCustomer.name}&apos;s profile</span>
              </label>
            )}
          </GroupCard>

          {fallbackMode ? (
            <div className="space-y-3 rounded-2xl bg-muted/80 p-4 text-left ring-1 ring-border">
              <span className="block text-xs font-semibold leading-snug text-foreground">
                Open a pre-filled draft in Gmail, use your email app, or copy below.
              </span>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void persistCustomerEmailIfWanted();
                    setGmailOpen(true);
                  }}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm hover:opacity-95"
                >
                  <Mail className="size-4 shrink-0" />
                  Send email
                </button>
                <GmailWebDraftLink
                  to={gmailPayload.to}
                  subject={gmailPayload.subject}
                  body={gmailPayload.bodyText}
                  label="Draft in Gmail"
                  variant="secondary"
                  size="lg"
                  className="h-11 w-full"
                  onClick={() => void persistCustomerEmailIfWanted()}
                />
                <div className="flex flex-col gap-2 sm:flex-row">
                  {mailtoUrl && (
                    <a
                      href={mailtoUrl}
                      onClick={() => {
                        onSentSuccess(trimmedEmail);
                        onClose();
                      }}
                      className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-card px-4 text-sm font-bold text-foreground ring-1 ring-border hover:bg-muted"
                    >
                      <Mail className="size-4 shrink-0" />
                      Open email app
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyReceipt()}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-card px-4 text-sm font-bold text-foreground ring-1 ring-border hover:bg-muted"
                  >
                    <Copy className="size-4 shrink-0" />
                    Copy receipt
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  void persistCustomerEmailIfWanted();
                  setGmailOpen(true);
                }}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-display text-sm font-bold text-primary-foreground shadow-xs hover:opacity-95"
              >
                <Mail className="size-4 shrink-0" />
                Send email
              </button>
              <GmailWebDraftLink
                to={gmailPayload.to}
                subject={gmailPayload.subject}
                body={gmailPayload.bodyText}
                label="Draft in Gmail"
                variant="secondary"
                size="lg"
                className="h-11 w-full"
                onClick={() => void persistCustomerEmailIfWanted()}
              />
              <PrimaryButton
                type="submit"
                disabled={sending || !emailValid || isReadOnly}
                title={isReadOnly ? "Renew in Billing to send email receipts" : undefined}
                className="!bg-card !text-foreground ring-1 ring-border hover:!bg-muted"
              >
                {sending ? (
                  "Sending..."
                ) : (
                  <>
                    <Send className="size-4 shrink-0" />
                    Send via Daraven email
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
                Use device email app instead
              </a>
              <button
                type="button"
                onClick={() => void handleCopyReceipt()}
                className="inline-flex items-center gap-1 font-semibold hover:text-foreground"
              >
                <Check className="size-3.5 opacity-0" />
                <Copy className="size-3.5" />
                Copy text
              </button>
            </div>
          )}
        </form>
      </div>

      <GmailComposeDialog
        open={gmailOpen}
        onOpenChange={setGmailOpen}
        title="Send receipt email"
        description="Formatted receipt HTML is copied automatically on open — review below, then click HTML draft to open Gmail and paste (Ctrl+V / Cmd+V)."
        initialTo={gmailPayload.to}
        initialSubject={gmailPayload.subject}
        initialBodyText={gmailPayload.bodyText}
        initialBodyHtml={gmailPayload.bodyHtml}
        documentLabel={gmailPayload.documentLabel}
        autoCopyOnOpen
        onSent={(sentTo) => {
          onSentSuccess(sentTo);
          onClose();
        }}
      />
    </div>
  );
}
