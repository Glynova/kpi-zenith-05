import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FileText, Printer, Scale, Users, Wallet, X } from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerRow, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import {
  BackHeader,
  InlineAddButton,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  ShopLogoBadge,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { PhCwtCollectionModal } from "@/components/tax/cwt-collection-modal";
import { usePhTaxConfig } from "@/components/tax/ewt-calculator-card";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore, type ShopInvoice } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import {
  formatTaxIdEntriesForReceipt,
  resolveReceiptAddressLines,
} from "@/lib/tax/receipt-template";
import {
  calculatePhWithholdingBreakdown,
  formatPhTin,
  renderPhSalesInvoiceHtml,
  round2,
} from "@/lib/tax/withholding";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/invoices")({
  component: InvoicesPage,
});

function InvoicesPage() {
  const navigate = useNavigate();
  const { state, loading, createInvoice, markInvoicePaid, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { taxWorkspace, profile, isPhilippines, isCompanyVatRegistered, atcs } = usePhTaxConfig(
    state.businessId,
    state.country,
  );

  const [filter, setFilter] = useState<"all" | "Unpaid" | "Late" | "Paid">("all");
  const [openNew, setOpenNew] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<ShopInvoice | null>(null);
  const [collectingInvoice, setCollectingInvoice] = useState<ShopInvoice | null>(null);

  const [customerId, setCustomerId] = useState("");
  const [itemTitle, setItemTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [showEstimatedCwt, setShowEstimatedCwt] = useState(false);
  const [estimatedCwtAtc, setEstimatedCwtAtc] = useState("WC160");
  const [busy, setBusy] = useState(false);

  const activeAtcs = useMemo(
    () => atcs.filter((a) => a.isActive !== false && !a.isArchived),
    [atcs],
  );

  const effectiveCustomerId = customerId || state.customers[0]?.id || "";
  const selectedCustomer = state.customers.find((c) => c.id === effectiveCustomerId);

  const estimatedCwtPreview = useMemo(() => {
    const gross = Number(amount) || 0;
    const atc = activeAtcs.find((a) => a.atcCode === estimatedCwtAtc) ?? activeAtcs[0];
    return calculatePhWithholdingBreakdown({
      grossAmount: gross,
      isVatRegistered: isCompanyVatRegistered,
      subjectToWithholding: isPhilippines && showEstimatedCwt && Boolean(atc),
      atcCode: atc?.atcCode ?? null,
      atcName: atc?.name ?? null,
      atcRate: atc?.rate ?? 0,
    });
  }, [
    amount,
    activeAtcs,
    estimatedCwtAtc,
    isCompanyVatRegistered,
    isPhilippines,
    showEstimatedCwt,
  ]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Invoices" backTo="/money" />
        <ShopLoadingState label="Loading invoices..." />
      </PageStage>
    );
  }

  const filtered = state.invoices.filter((inv) =>
    filter === "all" ? true : inv.status === filter,
  );

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const cust = state.customers.find((c) => c.id === effectiveCustomerId);
    if (!cust) {
      toast.error("Please add a customer first.");
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid invoice amount.");
      return;
    }
    if (!itemTitle.trim()) {
      toast.error("Enter what this invoice is for.");
      return;
    }
    setBusy(true);
    try {
      await createInvoice({
        customerId: cust.id,
        title: itemTitle.trim(),
        amount: amt,
        dueDate: dueDate || undefined,
        ...(isPhilippines
          ? {
              showEstimatedCwt,
              estimatedCwtAtc: showEstimatedCwt ? estimatedCwtPreview.atcCode : null,
              estimatedCwtRate: showEstimatedCwt ? estimatedCwtPreview.withholdingRate : 0,
              estimatedCwtAmount: showEstimatedCwt ? estimatedCwtPreview.withholdingAmount : 0,
              vatRegisteredSnapshot: isCompanyVatRegistered,
            }
          : {}),
      });
      toast.success(`Created invoice for ${cust.name}`);
      setItemTitle("");
      setAmount("");
      setDueDate("");
      setShowEstimatedCwt(false);
      setOpenNew(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save invoice.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePrintInvoice(inv: ShopInvoice) {
    const cust = state.customers.find((c) => c.id === inv.customerId);
    const isVatSeller = isPhilippines
      ? (inv.vatRegisteredSnapshot ?? isCompanyVatRegistered)
      : false;
    const taxBase = isVatSeller ? round2(inv.amount / 1.12) : inv.amount;
    const vatAmt = isVatSeller ? round2(inv.amount - taxBase) : 0;

    const html = renderPhSalesInvoiceHtml({
      invoiceNumber: inv.invoiceNumber,
      issueDate: inv.rawIssuedDate || inv.issuedDate,
      dueDate: inv.dueDate,
      sellerName: profile?.legalEntityName || state.shopName || "Company",
      sellerTin: formatPhTin(profile?.tin || state.tin, profile?.tinBranchCode || "000"),
      sellerAddress: profile?.registeredAddress || state.address || "Philippines",
      isSellerVatRegistered: isVatSeller,
      buyerName: inv.customerName,
      buyerTin: inv.customerTin || cust?.tin,
      buyerAddress: inv.customerAddress || cust?.address,
      itemsDescription: inv.items.map((i) => `${i.name} (x${i.qty})`).join(", "),
      grossTotal: inv.amount,
      vatableSales: isVatSeller ? taxBase : inv.amount,
      vatAmount: vatAmt,
      showEstimatedCwt: Boolean(isPhilippines && inv.showEstimatedCwt),
      estimatedCwtAtc: inv.estimatedCwtAtc,
      estimatedCwtRate: inv.estimatedCwtRate,
      estimatedCwtAmount: inv.estimatedCwtAmount,
      paidAmount: inv.paid,
    });
    await printHtmlDocument(html);
  }

  const collectingCustomer = collectingInvoice
    ? state.customers.find((c) => c.id === collectingInvoice.customerId)
    : undefined;

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Invoices"
        backTo="/money"
        right={
          <InlineAddButton
            label="New invoice"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => {
              const firstCust = state.customers.find((c) => c.id === effectiveCustomerId);
              if (isPhilippines && firstCust?.isWithholdingAgent) {
                setShowEstimatedCwt(true);
                if (firstCust.defaultCwtAtc) setEstimatedCwtAtc(firstCust.defaultCwtAtc);
              }
              setOpenNew(true);
            }}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="create invoices or record payments" />

      <LedgerSurface className="flex items-center gap-3 px-4 py-3">
        <ShopLogoBadge
          logoUrl={state.businessLogoUrl}
          name={state.shopName || "My Shop"}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-sm font-semibold text-foreground">
            {state.shopName || "My Shop"}
          </h2>
          <span className="block truncate text-xs text-muted-foreground">
            {(() => {
              const prof = taxWorkspace?.profile;
              if (prof) {
                const addrLines = resolveReceiptAddressLines({
                  useRegisteredAddress: state.useRegisteredAddress,
                  storeAddress: state.customAddress,
                  registeredAddress: prof.registeredAddress || state.address,
                  countryCode: prof.countryCode,
                });
                const taxIds = formatTaxIdEntriesForReceipt(prof).map(
                  (e) => `${e.label} ${e.value}`,
                );
                const parts = [...addrLines, ...taxIds];
                if (parts.length > 0) return parts.join(" · ");
              }
              return [state.address, state.tin ? `TIN ${state.tin}` : null]
                .filter(Boolean)
                .join(" · ");
            })()}
          </span>
        </div>
      </LedgerSurface>

      <SegmentedBar
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.invoices.length}` },
          { id: "Unpaid", label: "Unpaid" },
          { id: "Late", label: "Late" },
          { id: "Paid", label: "Paid" },
        ]}
      />

      {filtered.length === 0 ? (
        <LedgerSurface className="space-y-4 p-8 text-center">
          <div className="mx-auto grid size-10 place-items-center text-muted-foreground">
            {state.customers.length === 0 ? (
              <Users className="size-6" />
            ) : (
              <FileText className="size-6" />
            )}
          </div>
          <h2 className="font-display text-base font-semibold text-foreground">
            {state.invoices.length === 0
              ? state.customers.length === 0
                ? "Add a customer first"
                : "No invoices sent yet"
              : `No ${filter.toLowerCase()} invoices`}
          </h2>
          <div className="flex justify-center gap-2">
            {state.customers.length === 0 ? (
              <PrimaryButton inline onClick={() => navigate({ to: "/customers" })}>
                Go to customers
              </PrimaryButton>
            ) : (
              <PrimaryButton
                inline
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => setOpenNew(true)}
              >
                Create first invoice
              </PrimaryButton>
            )}
          </div>
        </LedgerSurface>
      ) : (
        <LedgerSurface divided>
          {filtered.map((inv) => {
            const estCwt =
              isPhilippines && inv.showEstimatedCwt ? Number(inv.estimatedCwtAmount ?? 0) : 0;
            const subtitleParts = [
              inv.invoiceNumber,
              `Due ${inv.dueDate}`,
              estCwt > 0 ? `Est. CWT ${inv.estimatedCwtAtc} (-${formatPhp(estCwt)})` : null,
            ].filter(Boolean);

            return (
              <LedgerRow
                key={inv.id}
                onClick={() => setSelectedInvoice(inv)}
                leading={<FileText className="size-4" />}
                title={inv.customerName}
                subtitle={subtitleParts.join(" · ")}
                trailing={
                  <div className="text-right">
                    <span className="block text-sm font-semibold tabular-nums text-foreground">
                      {formatPhp(inv.amount)}
                    </span>
                    <InlineStatus
                      tone={
                        inv.status === "Paid"
                          ? "nominal"
                          : inv.status === "Late"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {inv.status}
                    </InlineStatus>
                  </div>
                }
                showChevron
              />
            );
          })}
        </LedgerSurface>
      )}

      {/* Invoice Detail & Print / Record Collection Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-lg border border-border bg-background p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-foreground">
                  {selectedInvoice.invoiceNumber}
                </h2>
                <span className="block text-xs text-muted-foreground">
                  {selectedInvoice.customerName} · Issued {selectedInvoice.issuedDate}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="grid size-9 place-items-center rounded-lg border border-border bg-card text-foreground hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-4">
              <LedgerSurface className="space-y-2.5 p-4 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Description</span>
                  <span className="text-right font-medium text-foreground">
                    {selectedInvoice.items.map((i) => i.name).join(", ")}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Gross Invoice Total</span>
                  <span className="font-mono font-semibold tabular-nums text-foreground">
                    {formatPhp(selectedInvoice.amount)}
                  </span>
                </div>
                {isPhilippines &&
                  selectedInvoice.showEstimatedCwt &&
                  Number(selectedInvoice.estimatedCwtAmount ?? 0) > 0 && (
                    <>
                      <div className="flex justify-between font-medium text-amber-700 dark:text-amber-400">
                        <span>
                          Estimated Less: CWT ({selectedInvoice.estimatedCwtAtc} -{" "}
                          {selectedInvoice.estimatedCwtRate}%)
                        </span>
                        <span className="font-mono tabular-nums">
                          -{formatPhp(Number(selectedInvoice.estimatedCwtAmount ?? 0))}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                        <span>Net Collectible After CWT</span>
                        <span className="font-mono tabular-nums text-primary">
                          {formatPhp(
                            round2(
                              Math.max(
                                0,
                                selectedInvoice.amount -
                                  Number(selectedInvoice.estimatedCwtAmount ?? 0),
                              ),
                            ),
                          )}
                        </span>
                      </div>
                    </>
                  )}
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="text-muted-foreground">Status</span>
                  <InlineStatus
                    tone={
                      selectedInvoice.status === "Paid"
                        ? "nominal"
                        : selectedInvoice.status === "Late"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {selectedInvoice.status}
                  </InlineStatus>
                </div>
              </LedgerSurface>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void handlePrintInvoice(selectedInvoice)}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  <Printer className="size-4" />
                  Print / PDF Invoice
                </button>
                {selectedInvoice.status !== "Paid" && (
                  <button
                    type="button"
                    disabled={isReadOnly}
                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                    onClick={() => {
                      const inv = selectedInvoice;
                      setSelectedInvoice(null);
                      setCollectingInvoice(inv);
                    }}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Wallet className="size-4" />
                    Record Collection
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New invoice modal */}
      {openNew && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-lg border border-border bg-background p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-foreground">New invoice</h2>
              <button
                type="button"
                onClick={() => setOpenNew(false)}
                className="grid size-9 place-items-center rounded-lg border border-border bg-card text-foreground hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </div>
            {state.customers.length === 0 ? (
              <div className="space-y-4 py-4 text-center">
                <PrimaryButton
                  onClick={() => {
                    setOpenNew(false);
                    navigate({ to: "/customers" });
                  }}
                >
                  Add a customer
                </PrimaryButton>
              </div>
            ) : (
              <form onSubmit={handleCreateInvoice} className="space-y-4">
                <LedgerSurface className="space-y-3 p-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Customer</label>
                    <select
                      value={effectiveCustomerId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setCustomerId(cid);
                        const match = state.customers.find((c) => c.id === cid);
                        if (isPhilippines && match) {
                          setShowEstimatedCwt(Boolean(match.isWithholdingAgent));
                          if (match.defaultCwtAtc) setEstimatedCwtAtc(match.defaultCwtAtc);
                        }
                      }}
                      className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {state.customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {isPhilippines && c.isWithholdingAgent ? " (WHT Agent)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      What is it for?
                    </label>
                    <input
                      value={itemTitle}
                      onChange={(e) => setItemTitle(e.target.value)}
                      placeholder="Order or service details"
                      className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Gross Amount ({state.currency})
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0.00"
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Due date
                      </label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3.5 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </div>
                  </div>

                  {isPhilippines && (
                    <div className="space-y-3 border-t border-border pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Scale className="size-4 text-primary" />
                          <div>
                            <span className="block text-xs font-semibold text-foreground">
                              Show Estimated Less: Withholding Tax (CWT)
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              {isCompanyVatRegistered
                                ? "VAT-Registered: Net-of-VAT base (÷ 1.12)"
                                : "Non-VAT: gross invoice amount"}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={showEstimatedCwt}
                          onClick={() => setShowEstimatedCwt(!showEstimatedCwt)}
                          className={cn(
                            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
                            showEstimatedCwt ? "bg-primary" : "bg-muted-foreground/30",
                          )}
                        >
                          <span
                            className={cn(
                              "inline-block size-5 rounded-full bg-white transition-transform",
                              showEstimatedCwt ? "translate-x-5" : "translate-x-0.5",
                            )}
                          />
                        </button>
                      </div>

                      {showEstimatedCwt && (
                        <div className="space-y-2.5 border-t border-border pt-2.5">
                          <div>
                            <label className="text-[11px] font-semibold text-muted-foreground">
                              Estimated CWT ATC
                              {selectedCustomer?.defaultCwtAtc
                                ? ` · Customer default ${selectedCustomer.defaultCwtAtc}`
                                : ""}
                            </label>
                            <select
                              value={estimatedCwtAtc}
                              onChange={(e) => setEstimatedCwtAtc(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              {activeAtcs.map((atc) => (
                                <option key={atc.atcCode} value={atc.atcCode}>
                                  {atc.atcCode} ({atc.rate}%) — {atc.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1 border-t border-border pt-2 text-xs">
                            <div className="flex justify-between text-muted-foreground">
                              <span>Net-of-VAT Tax Base</span>
                              <span className="font-mono tabular-nums text-foreground">
                                {formatPhp(estimatedCwtPreview.taxBase)}
                              </span>
                            </div>
                            <div className="flex justify-between font-medium text-amber-700 dark:text-amber-400">
                              <span>
                                Estimated Less: CWT ({estimatedCwtPreview.atcCode} -{" "}
                                {estimatedCwtPreview.withholdingRate}%)
                              </span>
                              <span className="font-mono tabular-nums">
                                -{formatPhp(estimatedCwtPreview.withholdingAmount)}
                              </span>
                            </div>
                            <div className="flex justify-between border-t border-border pt-1 font-semibold text-foreground">
                              <span>Estimated Net Collectible</span>
                              <span className="font-mono tabular-nums text-primary">
                                {formatPhp(estimatedCwtPreview.netCashAmount)}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </LedgerSurface>
                <PrimaryButton
                  type="submit"
                  disabled={isReadOnly || busy}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                >
                  {busy ? "Saving..." : "Save & send invoice"}
                </PrimaryButton>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Invoice Payment & CWT Collection Modal */}
      {collectingInvoice && state.businessId && (
        <PhCwtCollectionModal
          open={Boolean(collectingInvoice)}
          onClose={() => setCollectingInvoice(null)}
          sourceType="invoice"
          invoiceId={collectingInvoice.id}
          customerId={collectingInvoice.customerId}
          customerName={collectingInvoice.customerName}
          customerTin={collectingInvoice.customerTin || collectingCustomer?.tin}
          documentNumber={collectingInvoice.invoiceNumber}
          grossAmountDue={collectingInvoice.amount}
          defaultAtcCode={collectingInvoice.estimatedCwtAtc || collectingCustomer?.defaultCwtAtc}
          defaultSubjectToCwt={Boolean(
            collectingInvoice.showEstimatedCwt || collectingCustomer?.isWithholdingAgent,
          )}
          isPhilippines={isPhilippines}
          isCompanyVatRegistered={isCompanyVatRegistered}
          atcs={atcs}
          businessId={state.businessId}
          actorEmail={state.userEmail}
          currencyLabel={state.currency}
          formatMoney={formatPhp}
          onComplete={async (res) => {
            await markInvoicePaid(collectingInvoice.id, res.grossSettled);
          }}
        />
      )}
    </PageStage>
  );
}
