import { useCallback, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Printer, Receipt, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
import {
  ActionBar,
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  ManagerPinModal,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  formatBusinessRelativeDateLabel,
  getDateRange,
  isoDateKey,
  useBusinessDateKey,
} from "@/lib/date-range";
import { formatCurrencyExact, formatExactReceiptDateTime } from "@/lib/format";
import { getInvoiceStatusTone, getQuotationStatusTone, isInvoiceOverdue } from "@/lib/invoices";
import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { formatOrderFulfillmentSummary, getOrderFulfillmentLabel } from "@/lib/pos-order-details";
import {
  formatPaymentMethodSummaryLabel,
  formatSalePaymentReferenceSummary,
} from "@/lib/pos-split-payment";
import { printHtmlDocument } from "@/lib/print-frame";
import {
  buildSalesLedgerCsv,
  buildSalesLedgerPrintHtml,
  buildUnifiedSalesLedgerRows,
  isInvoiceFinancialRecord,
  summarizeSalesLedger,
} from "@/lib/sales-ledger";
import { useShopStore, type ShopSale } from "@/lib/shop-store";
import { isManagerOrOwnerStaffRole } from "@/lib/staff-pins";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { buildThermalReceiptPayloadFromSaleAndSnapshots } from "@/lib/tax/receipt-template";
import {
  getCompliancePack,
  getEffectiveTaxIdLabel,
  normalizeComplianceCountryCode,
} from "@/lib/tax/compliance-packs";
import { loadBusinessTaxWorkspace } from "@/lib/tax/service";
import { printThermalReceipt } from "@/lib/thermal-printer";
import { cn } from "@/lib/utils";

type SalesHistoryTab = "ledger" | "pos" | "invoices" | "quotations";

export const Route = createFileRoute("/_authenticated/_shell/sales")({
  component: SalesHistoryPage,
});

function downloadCsvFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function SalesHistoryPage() {
  const navigate = useNavigate();
  const { state, loading, refundSale, discardOfflineSaleItem, verifyStaffPin } = useShopStore();
  const formatPhp = useCallback(
    (amount: number) => formatCurrencyExact(amount, state.currencyCode || state.currency || "PHP"),
    [state.currencyCode, state.currency],
  );
  const { isReadOnly } = useWorkspaceWriteAccess();
  const readOnlyTitle = isReadOnly ? "Renew in Billing to refund sales" : undefined;
  const [activeTab, setActiveTab] = useState<SalesHistoryTab>("ledger");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "Paid" | "Pay later" | "Refunded">("all");
  const [dateWindow, setDateWindow] = useState<"all" | "today" | "last7" | "last30">("all");
  const [selected, setSelected] = useState<ShopSale | null>(null);
  const [refundMode, setRefundMode] = useState(false);
  const [refundMethod, setRefundMethod] = useState<"Cash" | "GCash">("Cash");
  const [refundReason, setRefundReason] = useState("Customer changed mind");
  const [refunding, setRefunding] = useState(false);
  const [refundPinOpen, setRefundPinOpen] = useState(false);
  const [cancelPendingOpen, setCancelPendingOpen] = useState(false);
  const [cancelPendingReason, setCancelPendingReason] = useState("Canceled before sync");
  const [cancelingPending, setCancelingPending] = useState(false);
  const [printingReceipt, setPrintingReceipt] = useState(false);

  const tz = state.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const todayKey = useBusinessDateKey(tz);

  const { data: taxWorkspace } = useQuery({
    queryKey: ["tax-workspace", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => loadBusinessTaxWorkspace(state.businessId!),
  });

  const activeComplianceCode = normalizeComplianceCountryCode(
    ((taxWorkspace?.profile?.invoiceTemplateConfig as Record<string, unknown> | undefined)
      ?.compliancePackCode as string | undefined) ?? taxWorkspace?.profile?.countryCode,
    taxWorkspace?.profile,
  );
  const activeCompliancePack = getCompliancePack(activeComplianceCode, taxWorkspace?.profile);
  const activeTaxIdLabel = getEffectiveTaxIdLabel(activeCompliancePack, taxWorkspace?.profile);
  const isVatRegistered = Boolean(
    taxWorkspace?.profile?.taxStatus === "vat_registered" ||
    taxWorkspace?.profile?.taxStatus === "gst_registered" ||
    taxWorkspace?.profile?.taxStatus === "sales_tax_registered" ||
    state.vatRegistered,
  );

  const financialInvoices = useMemo(
    () => state.invoices.filter((inv) => isInvoiceFinancialRecord(inv)),
    [state.invoices],
  );
  const quotationPipeline = useMemo(
    () => state.invoices.filter((inv) => !isInvoiceFinancialRecord(inv)),
    [state.invoices],
  );

  const allLedgerRows = useMemo(
    () =>
      buildUnifiedSalesLedgerRows({
        invoices: state.invoices,
        sales: state.sales,
        customers: state.customers,
        isVatRegistered,
      }),
    [state.invoices, state.sales, state.customers, isVatRegistered],
  );

  if (loading) {
    return <ShopLoadingState label="Loading sales history..." />;
  }

  const activeRange =
    dateWindow === "all" || dateWindow === "today"
      ? null
      : getDateRange({ preset: dateWindow }, { timezone: tz });

  const matchesDateWindow = (dateStr: string | null | undefined) => {
    if (dateWindow === "all") return true;
    const key = dateStr ? (dateStr.length === 10 ? dateStr : isoDateKey(dateStr, tz)) : "";
    if (!key) return true;
    if (dateWindow === "today") return key === todayKey;
    if (activeRange) return key >= activeRange.fromDate && key <= activeRange.toDate;
    return true;
  };

  const qLower = search.trim().toLowerCase();

  const filteredLedger = allLedgerRows.filter((row) => {
    if (!matchesDateWindow(row.dateIso)) return false;
    if (!qLower) return true;
    return (
      row.docNumber.toLowerCase().includes(qLower) ||
      row.customerName.toLowerCase().includes(qLower) ||
      row.customerTin.toLowerCase().includes(qLower) ||
      row.sourceReference.toLowerCase().includes(qLower) ||
      row.channel.toLowerCase().includes(qLower) ||
      row.paymentMethod.toLowerCase().includes(qLower) ||
      row.paymentStatus.toLowerCase().includes(qLower)
    );
  });

  const ledgerTotals = summarizeSalesLedger(filteredLedger);

  const filtered = state.sales.filter((s) => {
    if (filter !== "all" && s.status !== filter) return false;
    if (!matchesDateWindow(s.createdAt)) return false;
    if (!qLower) return true;
    return (
      s.receiptNo.toLowerCase().includes(qLower) ||
      s.customerName.toLowerCase().includes(qLower) ||
      (getOrderFulfillmentLabel(s.orderType) ?? "").toLowerCase().includes(qLower) ||
      (s.tableLabel ?? "").toLowerCase().includes(qLower) ||
      (s.fulfillmentNote ?? "").toLowerCase().includes(qLower) ||
      (s.gcashRef ?? "").toLowerCase().includes(qLower) ||
      (s.walletAccountName ?? "").toLowerCase().includes(qLower) ||
      (s.paymentBreakdown ?? []).some(
        (p) =>
          (p.reference ?? "").toLowerCase().includes(qLower) ||
          (p.walletAccountName ?? "").toLowerCase().includes(qLower),
      ) ||
      s.items.some((i) => i.name.toLowerCase().includes(qLower))
    );
  });

  const posShiftTotal = filtered.reduce(
    (sum, s) => (s.status === "Refunded" ? sum : sum + s.total),
    0,
  );
  const filteredInvoices = financialInvoices.filter((inv) => {
    if (!matchesDateWindow(inv.rawIssuedDate ?? inv.issuedDate)) return false;
    if (!qLower) return true;
    return (
      inv.invoiceNumber.toLowerCase().includes(qLower) ||
      inv.customerName.toLowerCase().includes(qLower) ||
      (inv.customerTin ?? "").toLowerCase().includes(qLower) ||
      (inv.sourceQuotationNumber ?? "").toLowerCase().includes(qLower) ||
      inv.status.toLowerCase().includes(qLower)
    );
  });
  const invoiceBalanceDueTotal = filteredInvoices.reduce(
    (sum, inv) => (inv.status === "Void" ? sum : sum + Math.max(0, inv.amount - (inv.paid ?? 0))),
    0,
  );
  const filteredQuotations = quotationPipeline.filter((qt) => {
    if (!matchesDateWindow(qt.rawIssuedDate ?? qt.issuedDate)) return false;
    if (!qLower) return true;
    return (
      qt.invoiceNumber.toLowerCase().includes(qLower) ||
      qt.customerName.toLowerCase().includes(qLower) ||
      (qt.quotationStatus ?? "Draft").toLowerCase().includes(qLower) ||
      (qt.convertedInvoiceNumber ?? "").toLowerCase().includes(qLower)
    );
  });

  const periodLabel =
    dateWindow === "today"
      ? `Today (${todayKey})`
      : dateWindow === "last7"
        ? "Last 7 days"
        : dateWindow === "last30"
          ? "Last 30 days"
          : "All dates";

  const handleExportLedgerCsv = () => {
    const csv = buildSalesLedgerCsv(filteredLedger, state.shopName || "Business");
    downloadCsvFile(`sales-ledger-${todayKey}.csv`, csv);
    toast.success(`Exported ${filteredLedger.length} rows to CSV`);
  };

  const handlePrintLedgerPdf = () => {
    const html = buildSalesLedgerPrintHtml({
      rows: filteredLedger,
      businessName: state.shopName || "Business",
      businessTin: taxWorkspace?.profile?.tin ?? state.tin,
      currencyCode: state.currencyCode || "PHP",
      periodLabel,
    });
    printHtmlDocument(html, { title: `Unified Sales Ledger (${periodLabel})` });
  };

  if (selected && refundMode) {
    return (
      <PageStage size="narrow">
        <BackHeader
          title="Refund"
          subtitle={`Receipt ${selected.receiptNo} · ${selected.customerName}`}
          onBack={() => setRefundMode(false)}
        />

        <ReadOnlyUpgradeNotice actionLabel="process refunds" />

        <GroupCard className="space-y-4 p-5">
          <div>
            <span className="block text-xs font-semibold text-muted-foreground">
              Give money back via
            </span>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              {(["Cash", "GCash"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setRefundMethod(m)}
                  className={cn(
                    "h-12 rounded-2xl text-sm font-semibold",
                    refundMethod === m
                      ? "bg-pill-active text-pill-active-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground">Reason</label>
            <input
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
            />
          </div>
        </GroupCard>

        <ActionBar>
          <PrimaryButton
            inline
            variant="danger"
            disabled={refunding || isReadOnly}
            title={readOnlyTitle}
            onClick={async () => {
              if (isReadOnly) return;
              const effectiveRole = state.activePosCashier?.role ?? state.businessRole;
              if (!isManagerOrOwnerStaffRole(effectiveRole)) {
                const hasManagerPin = state.staff.some(
                  (s) => s.hasPin && isManagerOrOwnerStaffRole(s.role),
                );
                if (!hasManagerPin) {
                  toast.error(
                    "Manager or owner approval is required for refunds. Set a Manager PIN in Staff first.",
                  );
                  return;
                }
                setRefundPinOpen(true);
                return;
              }
              setRefunding(true);
              try {
                await refundSale(selected.id, `${refundMethod}: ${refundReason}`);
                toast.success(`Refunded ${formatPhp(selected.total)}`);
                setRefundMode(false);
                setSelected(null);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not refund sale.");
              } finally {
                setRefunding(false);
              }
            }}
          >
            {refunding ? "Refunding..." : `Give ${formatPhp(selected.total)} back`}
          </PrimaryButton>
        </ActionBar>

        <ManagerPinModal
          open={refundPinOpen}
          title="Approve refund"
          reason="Enter an Owner or Manager 4–6 digit PIN to process this refund."
          confirmLabel="Approve refund"
          onClose={() => setRefundPinOpen(false)}
          onVerifyPin={async (enteredPin) => {
            const res = await verifyStaffPin({
              pin: enteredPin,
              requiredRoles: ["Owner", "Manager"],
            });
            if (!res.verified) {
              return res.message || "A Manager or Owner PIN is required.";
            }
            setRefunding(true);
            try {
              const approverNote = res.fullName ? ` (Approved by ${res.fullName})` : "";
              await refundSale(selected.id, `${refundMethod}: ${refundReason}${approverNote}`);
              toast.success(`Refunded ${formatPhp(selected.total)}`);
              setRefundMode(false);
              setSelected(null);
            } finally {
              setRefunding(false);
            }
            return true;
          }}
          onApproved={() => setRefundPinOpen(false)}
        />
      </PageStage>
    );
  }

  if (selected) {
    const serialLookupById = new Map(
      state.serials.filter((s) => s.id && s.serialNumber).map((s) => [s.id, s.serialNumber]),
    );
    const receiptPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: selected,
      activeProfile: taxWorkspace?.profile ?? null,
      shopFallback: {
        shopName: state.shopName || "My Shop",
        logoUrl: state.businessLogoUrl,
        address: state.address,
        useRegisteredAddress: state.useRegisteredAddress,
        customAddress: state.customAddress,
        tin: state.tin,
        phone: state.userPhone,
        email: state.userEmail,
        footer: state.receiptFooter || state.receiptSettings.footer,
        currencyCode: state.currencyCode || "PHP",
        timezone: state.timezone,
        showVat: state.showVatOnReceipt,
        countryCode: resolvePackCountryCode(state.country || "PH"),
        taxStatus: state.taxStatus || undefined,
        vatRegistered: state.vatRegistered,
        eightPercentIncomeTaxOption: taxWorkspace?.profile.eightPercentIncomeTaxOption,
      },
      serialLookupById,
    });

    return (
      <PageStage size="balanced">
        <BackHeader
          title={`Sale ${selected.receiptNo}`}
          subtitle={`${formatExactReceiptDateTime(selected.createdAt, state.timezone) || selected.timeLabel} · ${selected.cashierName}`}
          onBack={() => setSelected(null)}
          right={
            <StatusPill
              tone={
                selected.status === "Paid"
                  ? "green"
                  : selected.status === "Refunded"
                    ? "red"
                    : "amber"
              }
            >
              {selected.status}
            </StatusPill>
          }
        />

        <div className="grid gap-5 md:grid-cols-[0.82fr_1.18fr] md:items-start">
          <div className="space-y-4">
            <dl className="shop-navy-card p-6 text-center">
              <dt className="text-xs text-white/70">
                {[
                  formatPaymentMethodSummaryLabel(
                    selected.method,
                    selected.paymentBreakdown,
                    selected.walletAccountName,
                  ),
                  getOrderFulfillmentLabel(selected.orderType),
                  selected.tableLabel,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </dt>
              <dd className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums">
                {formatPhp(selected.total)}
              </dd>
              <dd className="mt-1 text-xs text-white/75">{selected.customerName}</dd>
              {(() => {
                const refSummary = formatSalePaymentReferenceSummary({
                  method: selected.method,
                  singleRef: selected.gcashRef,
                  paymentBreakdown: selected.paymentBreakdown,
                });
                return refSummary ? (
                  <dd className="mt-1.5 font-mono text-xs tabular-nums text-white/80">
                    {refSummary}
                  </dd>
                ) : null;
              })()}
              {selected.fulfillmentNote && (
                <dd className="mt-1 text-xs text-white/70">Note: {selected.fulfillmentNote}</dd>
              )}
            </dl>

            <ActionBar align="start">
              <PrimaryButton
                inline
                variant="white"
                disabled={printingReceipt}
                onClick={async () => {
                  setPrintingReceipt(true);
                  try {
                    const res = await printThermalReceipt(receiptPayload, state.receiptSettings);
                    toast.success(
                      res.mode === "system"
                        ? "Receipt opened for printing"
                        : `Printed on ${res.printerLabel ?? "thermal printer"}`,
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not print receipt.");
                  } finally {
                    setPrintingReceipt(false);
                  }
                }}
              >
                <Printer className="size-4" />
                {printingReceipt ? "Printing..." : "Print receipt"}
              </PrimaryButton>
              {selected.status !== "Refunded" &&
                !selected.queuedOffline &&
                !selected.pendingInvoiceNumber && (
                  <PrimaryButton
                    inline
                    variant="white"
                    disabled={isReadOnly}
                    title={readOnlyTitle}
                    onClick={() => setRefundMode(true)}
                  >
                    <RotateCcw className="size-4 text-destructive" />
                    Refund this sale
                  </PrimaryButton>
                )}
              {selected.status !== "Refunded" &&
                (selected.queuedOffline || selected.pendingInvoiceNumber) && (
                  <PrimaryButton
                    inline
                    variant="white"
                    disabled={isReadOnly || cancelingPending}
                    title="Cancels this offline order locally without using an official BIR Sales Invoice number"
                    onClick={() => {
                      setCancelPendingReason("Canceled before sync");
                      setCancelPendingOpen(true);
                    }}
                  >
                    <RotateCcw className="size-4 text-amber-700 dark:text-amber-300" />
                    Cancel local order
                  </PrimaryButton>
                )}
            </ActionBar>
            {selected.queuedOffline || selected.pendingInvoiceNumber ? (
              <p className="text-xs text-muted-foreground">
                Pending Sync · Official BIR void is blocked until synced. Cancel locally to avoid
                consuming an invoice number.
              </p>
            ) : selected.status === "Refunded" ? (
              <p className="text-xs text-muted-foreground">
                This record is already refunded/voided and locked for audit compliance.
              </p>
            ) : null}
            {cancelPendingOpen && (
              <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
                <div className="text-sm font-semibold text-foreground">
                  Cancel unsynced order locally?
                </div>
                <p className="text-xs text-muted-foreground">
                  Removes this pending order from the sync queue so no official BIR Sales Invoice
                  number is wasted.
                </p>
                <input
                  value={cancelPendingReason}
                  onChange={(e) => setCancelPendingReason(e.target.value)}
                  placeholder="Reason (e.g. Duplicate ring-up)"
                  className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <PrimaryButton inline variant="white" onClick={() => setCancelPendingOpen(false)}>
                    Keep order
                  </PrimaryButton>
                  <PrimaryButton
                    inline
                    disabled={cancelingPending || !cancelPendingReason.trim()}
                    onClick={async () => {
                      setCancelingPending(true);
                      try {
                        await discardOfflineSaleItem(selected.id);
                        toast.success(
                          `Canceled local order (${cancelPendingReason.trim()}). No invoice number used.`,
                        );
                        setCancelPendingOpen(false);
                        setSelected(null);
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Could not cancel local order.",
                        );
                      } finally {
                        setCancelingPending(false);
                      }
                    }}
                  >
                    {cancelingPending ? "Canceling..." : "Confirm local cancel"}
                  </PrimaryButton>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <GroupCard>
              {selected.items.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  No line items recorded on this receipt.
                </div>
              ) : (
                selected.items.map((line, i) => (
                  <ListRow
                    key={i}
                    title={line.name}
                    subtitle={`${line.qty} × ${formatPhp(line.price)}`}
                    trailing={
                      <span className="font-display text-sm font-bold tabular-nums">
                        {formatPhp(line.qty * line.price)}
                      </span>
                    }
                  />
                ))
              )}
            </GroupCard>

            <ReceiptPaperPreview payload={receiptPayload} compact />
          </div>
        </div>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Sales history"
        backTo="/dashboard"
        right={
          activeTab === "ledger" ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportLedgerCsv}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
              >
                <Download className="size-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={handlePrintLedgerPdf}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <Printer className="size-3.5" />
                PDF
              </button>
            </div>
          ) : undefined
        }
      />

      <SegmentedBar
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { id: "ledger", label: `All Sales (${allLedgerRows.length})` },
          { id: "pos", label: `POS Receipts (${state.sales.length})` },
          { id: "invoices", label: `Invoices (${financialInvoices.length})` },
          { id: "quotations", label: `Quotations (${quotationPipeline.length})` },
        ]}
      />

      <SearchField
        value={search}
        onChange={setSearch}
        placeholder={
          activeTab === "ledger"
            ? "Search INV-, POS-, customer, TIN, or ref"
            : activeTab === "pos"
              ? "Search POS receipt or item"
              : activeTab === "invoices"
                ? "Search INV-, customer, TIN, or QT-"
                : "Search QT-, customer, or status"
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {activeTab === "pos" ? (
          <FilterPills
            value={filter}
            onChange={setFilter}
            options={[
              { id: "all", label: `All ${state.sales.length}` },
              { id: "Paid", label: "Paid" },
              { id: "Pay later", label: "Pay later" },
              { id: "Refunded", label: "Refunded" },
            ]}
          />
        ) : (
          <span className="text-xs font-medium text-muted-foreground">
            {activeTab === "ledger"
              ? "Chronological INV- & POS journal · Quotations (QT-) excluded"
              : activeTab === "invoices"
                ? `Open balance due: ${formatPhp(invoiceBalanceDueTotal)}`
                : "Non-financial pipeline · Excluded from revenue, tax & AR totals"}
          </span>
        )}
        <FilterPills
          value={dateWindow}
          onChange={setDateWindow}
          options={[
            { id: "today", label: "Today" },
            { id: "last7", label: "7 days" },
            { id: "last30", label: "30 days" },
            { id: "all", label: "All dates" },
          ]}
        />
      </div>

      {activeTab === "ledger" && (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <LedgerSurface className="p-3">
              <span className="block text-xs font-medium text-muted-foreground">
                Finalized Docs
              </span>
              <span className="mt-0.5 block font-display text-lg font-bold tabular-nums text-foreground">
                {ledgerTotals.totalCount}
              </span>
              {ledgerTotals.totalCount > ledgerTotals.count && (
                <span className="block text-xs text-muted-foreground">
                  {ledgerTotals.count} active · {ledgerTotals.totalCount - ledgerTotals.count}{" "}
                  void/refunded
                </span>
              )}
            </LedgerSurface>
            <LedgerSurface className="p-3">
              <span className="block text-xs font-medium text-muted-foreground">Gross Sales</span>
              <span className="mt-0.5 block font-display text-lg font-bold tabular-nums text-foreground">
                {formatPhp(ledgerTotals.grossTotal)}
              </span>
            </LedgerSurface>
            <LedgerSurface className="p-3">
              <span className="block text-xs font-medium text-muted-foreground">Output VAT</span>
              <span className="mt-0.5 block font-display text-lg font-bold tabular-nums text-foreground">
                {formatPhp(ledgerTotals.vatAmount)}
              </span>
            </LedgerSurface>
            <LedgerSurface className="p-3">
              <span className="block text-xs font-medium text-muted-foreground">Open Balance</span>
              <span className="mt-0.5 block font-display text-lg font-bold tabular-nums text-foreground">
                {formatPhp(ledgerTotals.balanceDueTotal)}
              </span>
            </LedgerSurface>
          </div>

          <LedgerSurface className="overflow-hidden">
            {filteredLedger.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-7 text-center">
                <h2 className="font-display text-base font-bold text-foreground">
                  No finalized sales in this view
                </h2>
                <span className="text-xs text-muted-foreground">
                  Quotations (QT-) are excluded until converted into an INV- Sales Invoice.
                </span>
              </div>
            ) : (
              <>
                {/* Mobile (< 768px): Thumb-friendly stacked cards, zero horizontal scrolling */}
                <div className="divide-y divide-border md:hidden">
                  {filteredLedger.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => {
                        if (row.channel === "POS") {
                          const matched = state.sales.find((s) => s.id === row.sourceId);
                          if (matched) setSelected(matched);
                        } else {
                          void navigate({ to: "/invoices" });
                        }
                      }}
                      className={cn(
                        "block w-full space-y-2 p-4 text-left transition-colors active:bg-muted/40",
                        row.isVoidOrRefunded && "opacity-60",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-mono text-sm font-semibold text-foreground">
                              {row.docNumber}
                            </span>
                            <span
                              className={cn(
                                "inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide",
                                row.channel === "Invoice"
                                  ? "bg-primary/15 text-primary"
                                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                              )}
                            >
                              {row.channel}
                            </span>
                          </div>
                          <span className="mt-0.5 block truncate text-xs font-medium text-foreground">
                            {row.customerName}
                            {row.customerTin ? (
                              <span className="ml-1.5 font-mono text-xs font-normal text-muted-foreground">
                                {activeTaxIdLabel} {row.customerTin}
                              </span>
                            ) : null}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 font-mono text-sm font-bold tabular-nums text-foreground",
                            row.isVoidOrRefunded && "line-through",
                          )}
                        >
                          {formatPhp(row.grossAmount)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono">{row.dateIso || row.dateLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{row.paymentMethod}</span>
                        </div>
                        <InlineStatus
                          tone={
                            row.paymentStatus === "Paid"
                              ? "nominal"
                              : row.paymentStatus === "Partially Paid"
                                ? "accent"
                                : row.paymentStatus === "Late" || row.paymentStatus === "Refunded"
                                  ? "danger"
                                  : row.paymentStatus === "Void"
                                    ? "muted"
                                    : "warning"
                          }
                        >
                          {row.paymentStatus}
                        </InlineStatus>
                      </div>
                    </button>
                  ))}
                </div>

                {/* Desktop (>= 768px): Compact full-width table, zero horizontal scrollbars */}
                <div className="hidden md:block">
                  <table className="w-full table-fixed border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        <th className="w-[12%] px-3 py-2.5">Date</th>
                        <th className="w-[16%] px-3 py-2.5">Doc No.</th>
                        <th className="w-[10%] px-2 py-2.5">Channel</th>
                        <th className="w-[22%] px-3 py-2.5">Customer</th>
                        <th className="w-[12%] px-3 py-2.5 text-right">Total</th>
                        <th className="w-[10%] px-2 py-2.5 text-right">
                          {activeCompliancePack.taxLabelShort}
                        </th>
                        <th className="w-[9%] px-2 py-2.5">Method</th>
                        <th className="w-[9%] px-2 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredLedger.map((row) => (
                        <tr
                          key={row.id}
                          onClick={() => {
                            if (row.channel === "POS") {
                              const matched = state.sales.find((s) => s.id === row.sourceId);
                              if (matched) setSelected(matched);
                            } else {
                              void navigate({ to: "/invoices" });
                            }
                          }}
                          className={cn(
                            "cursor-pointer transition-colors hover:bg-muted/40",
                            row.isVoidOrRefunded && "opacity-60",
                          )}
                        >
                          <td className="truncate px-3 py-2.5 font-mono text-muted-foreground">
                            {row.dateIso || row.dateLabel}
                          </td>
                          <td
                            className="truncate px-3 py-2.5 font-mono font-semibold text-foreground"
                            title={row.docNumber}
                          >
                            {row.docNumber}
                          </td>
                          <td className="px-2 py-2.5">
                            <span
                              className={cn(
                                "inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide",
                                row.channel === "Invoice"
                                  ? "bg-primary/15 text-primary"
                                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                              )}
                            >
                              {row.channel}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className="block truncate font-medium text-foreground"
                              title={row.customerName}
                            >
                              {row.customerName}
                            </span>
                            {row.customerTin && (
                              <span className="block truncate font-mono text-xs text-muted-foreground">
                                {activeTaxIdLabel} {row.customerTin}
                              </span>
                            )}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-foreground",
                              row.isVoidOrRefunded && "line-through",
                            )}
                          >
                            {formatPhp(row.grossAmount)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                            {row.vatAmount > 0 ? formatPhp(row.vatAmount) : "—"}
                          </td>
                          <td
                            className="truncate px-2 py-2.5 text-muted-foreground"
                            title={row.paymentMethod}
                          >
                            {row.paymentMethod}
                          </td>
                          <td className="px-2 py-2.5">
                            <InlineStatus
                              tone={
                                row.paymentStatus === "Paid"
                                  ? "nominal"
                                  : row.paymentStatus === "Partially Paid"
                                    ? "accent"
                                    : row.paymentStatus === "Late" ||
                                        row.paymentStatus === "Refunded"
                                      ? "danger"
                                      : row.paymentStatus === "Void"
                                        ? "muted"
                                        : "warning"
                              }
                            >
                              {row.paymentStatus}
                            </InlineStatus>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </LedgerSurface>
        </>
      )}

      {activeTab === "pos" && (
        <>
          <LedgerSurface className="flex items-center justify-between px-4 py-3 text-xs">
            <span className="font-medium text-muted-foreground">
              Shift / Filtered POS Total ({filtered.length} receipts)
            </span>
            <span className="font-display text-base font-bold tabular-nums text-foreground">
              {formatPhp(posShiftTotal)}
            </span>
          </LedgerSurface>

          <GroupCard>
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-7 text-center">
                <h2 className="font-display text-base font-bold text-foreground">
                  {dateWindow === "today" ? "No sales recorded today" : "No sales recorded"}
                </h2>
                {dateWindow === "today" && state.sales.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDateWindow("all")}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Show all dates ({state.sales.length})
                  </button>
                )}
              </div>
            ) : (
              filtered.map((sale) => (
                <ListRow
                  key={sale.id}
                  onClick={() => setSelected(sale)}
                  leading={
                    <IconTile
                      tone={
                        sale.status === "Refunded"
                          ? "red"
                          : sale.status === "Pay later"
                            ? "amber"
                            : "green"
                      }
                    >
                      <Receipt className="size-5" />
                    </IconTile>
                  }
                  title={`${sale.receiptNo} · ${sale.customerName}`}
                  subtitle={[
                    sale.timeLabel === "Queued offline"
                      ? "Queued offline"
                      : formatBusinessRelativeDateLabel(sale.createdAt, {
                          timeZone: tz,
                          todayKey,
                        }),
                    formatPaymentMethodSummaryLabel(
                      sale.method,
                      sale.paymentBreakdown,
                      sale.walletAccountName,
                    ),
                    formatSalePaymentReferenceSummary({
                      method: sale.method,
                      singleRef: sale.gcashRef,
                      paymentBreakdown: sale.paymentBreakdown,
                    }),
                    formatOrderFulfillmentSummary({
                      orderType: sale.orderType,
                      tableLabel: sale.tableLabel,
                      fulfillmentNote: sale.fulfillmentNote,
                    }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={
                    <div className="text-right">
                      <span className="block font-display text-[15px] font-bold tabular-nums text-foreground">
                        {formatPhp(sale.total)}
                      </span>
                      {sale.status !== "Paid" && (
                        <StatusPill tone={sale.status === "Refunded" ? "red" : "amber"}>
                          {sale.status}
                        </StatusPill>
                      )}
                    </div>
                  }
                  showChevron
                />
              ))
            )}
          </GroupCard>
        </>
      )}

      {activeTab === "invoices" && (
        <GroupCard>
          {filteredInvoices.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-7 text-center">
              <h2 className="font-display text-base font-bold text-foreground">
                No INV- invoices in this view
              </h2>
              <Link to="/invoices" className="text-xs font-semibold text-primary hover:underline">
                Open Invoices workspace
              </Link>
            </div>
          ) : (
            filteredInvoices.map((inv) => {
              const balance = Math.max(0, inv.amount - (inv.paid ?? 0));
              const overdue = isInvoiceOverdue(inv);
              return (
                <ListRow
                  key={inv.id}
                  onClick={() => void navigate({ to: "/invoices" })}
                  leading={
                    <IconTile tone={inv.status === "Paid" ? "green" : overdue ? "red" : "amber"}>
                      <FileText className="size-5" />
                    </IconTile>
                  }
                  title={`${inv.invoiceNumber} · ${inv.customerName}`}
                  subtitle={[
                    inv.issuedDate,
                    inv.sourceQuotationNumber ? `From ${inv.sourceQuotationNumber}` : null,
                    inv.status === "Partially Paid"
                      ? `Paid ${formatPhp(inv.paid ?? 0)} · Bal ${formatPhp(balance)}`
                      : inv.dueDate && inv.dueDate !== "—"
                        ? `Due ${inv.dueDate}`
                        : null,
                    overdue ? "Overdue" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={
                    <div className="text-right">
                      <span
                        className={cn(
                          "block font-display text-[15px] font-bold tabular-nums text-foreground",
                          inv.status === "Void" && "line-through text-muted-foreground",
                        )}
                      >
                        {formatPhp(inv.amount)}
                      </span>
                      <InlineStatus tone={getInvoiceStatusTone(inv.status)}>
                        {inv.status}
                      </InlineStatus>
                    </div>
                  }
                  showChevron
                />
              );
            })
          )}
        </GroupCard>
      )}

      {activeTab === "quotations" && (
        <GroupCard>
          {filteredQuotations.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-7 text-center">
              <h2 className="font-display text-base font-bold text-foreground">
                No QT- quotations in this view
              </h2>
              <Link to="/invoices" className="text-xs font-semibold text-primary hover:underline">
                Create or manage quotations
              </Link>
            </div>
          ) : (
            filteredQuotations.map((qt) => {
              const qStatus = qt.quotationStatus ?? "Draft";
              return (
                <ListRow
                  key={qt.id}
                  onClick={() => void navigate({ to: "/invoices" })}
                  leading={
                    <IconTile tone="blue">
                      <FileText className="size-5" />
                    </IconTile>
                  }
                  title={`${qt.invoiceNumber} · ${qt.customerName}`}
                  subtitle={[
                    `Issued ${qt.issuedDate}`,
                    qt.convertedInvoiceNumber
                      ? `Converted to ${qt.convertedInvoiceNumber}`
                      : qt.dueDate && qt.dueDate !== "—"
                        ? `Valid until ${qt.dueDate}`
                        : null,
                    "Quoted Total",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={
                    <div className="text-right">
                      <span className="block font-display text-[15px] font-bold tabular-nums text-foreground">
                        {formatPhp(qt.amount)}
                      </span>
                      <InlineStatus tone={getQuotationStatusTone(qStatus)}>{qStatus}</InlineStatus>
                    </div>
                  }
                  showChevron
                />
              );
            })
          )}
        </GroupCard>
      )}
    </PageStage>
  );
}
